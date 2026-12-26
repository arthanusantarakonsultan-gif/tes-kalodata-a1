import dns from 'node:dns/promises';
import net from 'node:net';
import {
  buildCandidateUrls,
  extractProductIdFromUrl,
  extractProductViewFromHtml,
  isAllowedMarketplaceUrl,
  isMarketplaceChallengeHtml,
  isProductNotFoundHtml,
  parseProductInput,
} from './product-view-service';
import {
  domainCookieHeader,
  fetchHtmlWithSsrPow,
  invalidateDomainCookies,
} from './ssr-pow';
import {
  isBrowserRenderingAvailable,
  renderProductPageWithBrowser,
} from './product-browser';
import type { ProductViewData } from './types';

export type ProductViewErrorCode =
  | 'INVALID_INPUT'
  | 'DISALLOWED_DOMAIN'
  | 'NOT_FOUND'
  | 'PRODUCT_INACTIVE'
  | 'TIMEOUT'
  | 'NO_STRUCTURED_DATA'
  | 'ACCESS_RESTRICTED'
  | 'FETCH_FAILED';

export type ProductFetchResult =
  | { ok: true; data: ProductViewData }
  | { ok: false; status: number; code: ProductViewErrorCode; error: string };

const SHORTLINK_TIMEOUT_MS = 8_000;
const PRODUCT_FETCH_TIMEOUT_MS = 10_000;
const MAX_REDIRECT_HOPS = 6;
// Anggaran waktu total fase fetch langsung. Respons challenge marketplace
// biasanya pulih dalam <1 detik, jadi 20 detik sudah sangat longgar; bila
// koneksi menggantung, fase browser tetap mendapat jatah waktunya.
const DIRECT_PHASE_BUDGET_MS = 20_000;
// Fase ladder PoW gigih: selesai challenge stub biasanya hanya butuh 1-4
// detik per attempt, namun WAF kadang "menghukum" IP dengan Security Check
// tier-2 (captcha) selama beberapa detik-menit. Percobaan solve yang diberi
// jeda bertingkat (1.5s → 3s → 6s) terbukti lolos dari jendela hukuman itu
// tanpa memborbardir IP dengan burst (yang justru memperburuk reputasi).
// Ini jalur utama lingkungan TANPA Chromium (deploy cloud) — keberhasilannya
// ~2/3 per attempt sehingga 4 attempt mencapai >98% bila IP tidak dihukum.
const POW_LADDER_BUDGET_MS = 45_000;
const POW_LADDER_MAX_ATTEMPTS = 4;
// Anggaran waktu total fase render browser (dibagi untuk semua kandidat URL).
// Tantangan keamanan marketplace biasanya selesai dalam 30-60 detik karena
// prosesnya memerlukan beberapa siklus solve-and-reload di browser.
const BROWSER_RENDER_BUDGET_MS = 60_000;

const FETCH_USER_AGENTS = [
  'Discordbot/2.0',
  'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
];

// Header navigasi dokumen Chrome. WAF marketplace (Akamai) mengenali fetch
// Node tanpa header ini sebagai bot hampir seketika; UA Chrome tanpa header
// sec-fetch/sec-ch-ua justru lebih mencurigakan daripada UA bot jujur.
const BROWSER_NAVIGATION_HEADERS: Record<string, string> = {
  'sec-ch-ua': '"Chromium";v="131", "Not_A Brand";v="24"',
  'sec-ch-ua-mobile': '?0',
  'sec-ch-ua-platform': '"Windows"',
  'Upgrade-Insecure-Requests': '1',
  'Sec-Fetch-Dest': 'document',
  'Sec-Fetch-Mode': 'navigate',
  'Sec-Fetch-Site': 'none',
  'Sec-Fetch-User': '?1',
};

function extraHeadersForUserAgent(userAgent: string): Record<string, string> {
  return /Chrome|Chromium|Mozilla/i.test(userAgent)
    ? BROWSER_NAVIGATION_HEADERS
    : {};
}

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fe80:') ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd')
    ) {
      return true;
    }
    // IPv4-mapped IPv6 (::ffff:a.b.c.d): evaluasi alamat IPv4 yang dipetakan
    // dengan aturan blok privat lengkap — paritas dengan to_ipv4_mapped di Rust.
    // Tanpa ini, ::ffff:172.16.x.x / ::ffff:100.64.x.x lolos begitu saja.
    const mapped = normalized.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (mapped && net.isIPv4(mapped[1])) {
      return isPrivateOrBlockedIp(mapped[1]);
    }
    return false;
  }

  return true;
}

async function assertSafeOutboundUrl(rawUrl: string): Promise<void> {
  if (!isAllowedMarketplaceUrl(rawUrl)) {
    throw new Error('DISALLOWED_DOMAIN');
  }

  const parsed = new URL(rawUrl);
  const host = parsed.hostname;
  if (net.isIP(host)) {
    throw new Error('DISALLOWED_DOMAIN');
  }

  const records = await dns.lookup(host, { all: true });
  if (!records || records.length === 0) {
    throw new Error('FETCH_FAILED');
  }
  for (const record of records) {
    if (isPrivateOrBlockedIp(record.address)) {
      throw new Error('DISALLOWED_DOMAIN');
    }
  }
}

async function safeFetchWithRedirects(
  startUrl: string,
  userAgent: string,
  timeoutMs: number,
  cookieHeader?: string | null
): Promise<{ status: number; finalUrl: string; body: string }> {
  let currentUrl = startUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      await assertSafeOutboundUrl(currentUrl);

      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': userAgent,
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
          Accept:
            'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Cache-Control': 'no-cache',
          ...extraHeadersForUserAgent(userAgent),
          ...(cookieHeader ? { Cookie: cookieHeader } : {}),
        },
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get('location')
      ) {
        const locationHeader = response.headers.get('location')!;
        const nextUrl = new URL(locationHeader, currentUrl).toString();
        if (!isAllowedMarketplaceUrl(nextUrl)) {
          throw new Error('DISALLOWED_DOMAIN');
        }
        currentUrl = nextUrl;
        continue;
      }

      const body = await response.text();
      return { status: response.status, finalUrl: currentUrl, body };
    }

    throw new Error('TOO_MANY_REDIRECTS');
  } finally {
    clearTimeout(timer);
  }
}

async function resolveShortlinkUrl(
  shortUrl: string
): Promise<{ resolvedUrl: string; productId: string | null; html?: string }> {
  const result = await safeFetchWithRedirects(
    shortUrl,
    FETCH_USER_AGENTS[2],
    SHORTLINK_TIMEOUT_MS
  );
  const productId = extractProductIdFromUrl(result.finalUrl);
  return { resolvedUrl: result.finalUrl, productId, html: result.body };
}

async function resolveShortlinkUrlViaBrowser(
  shortUrl: string
): Promise<{ resolvedUrl: string; productId: string | null; html: string | null }> {
  const result = await renderProductPageWithBrowser(shortUrl, {
    deadlineMs: Math.min(BROWSER_RENDER_BUDGET_MS, 60_000),
  });
  if (!result.ok) {
    throw new Error(`BROWSER_${result.error}`);
  }
  const productId = extractProductIdFromUrl(result.finalUrl);
  return { resolvedUrl: result.finalUrl, productId, html: result.html };
}

export async function fetchProductViewLive(
  rawQuery: string
): Promise<ProductFetchResult> {
  const parsed = parseProductInput(rawQuery);
  if (parsed.kind === 'invalid') {
    const isDomainError = Boolean(
      parsed.extractedUrl && !isAllowedMarketplaceUrl(parsed.extractedUrl)
    );
    return {
      ok: false,
      status: 400,
      code: isDomainError ? 'DISALLOWED_DOMAIN' : 'INVALID_INPUT',
      error: parsed.error ?? 'Input Product ID atau URL tidak valid.',
    };
  }

  let productId = parsed.productId;
  let originalUrl = parsed.extractedUrl;
  let shortlinkHtml: string | null = null;

  if (parsed.kind === 'shortlink' && originalUrl) {
    try {
      const resolved = await resolveShortlinkUrl(originalUrl);
      originalUrl = resolved.resolvedUrl;
      if (resolved.productId) {
        productId = resolved.productId;
      }
      shortlinkHtml = resolved.html ?? null;
    } catch (err) {
      shortlinkHtml = null;
      const msg = err instanceof Error ? err.message : '';
      if (err instanceof Error && err.name === 'AbortError') {
        return {
          ok: false,
          status: 504,
          code: 'TIMEOUT',
          error: 'Shortlink timeout setelah 8 detik saat menyelesaikan redirect.',
        };
      }
      if (msg === 'DISALLOWED_DOMAIN') {
        return {
          ok: false,
          status: 400,
          code: 'DISALLOWED_DOMAIN',
          error:
            'Redirect menuju domain yang tidak diizinkan oleh kebijakan keamanan.',
        };
      }
      // Biarkan error lain lanjut ke fase render browser di bawah karena
      // shortlink juga bisa terkena challenge keamanan marketplace.
      void msg;
    }
  }

  if (!productId && !originalUrl) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: 'Tidak dapat menemukan Product ID dari input yang diberikan.',
    };
  }

  const candidates = buildCandidateUrls(productId, originalUrl);
  if (candidates.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_INPUT',
      error: 'URL produk tidak valid.',
    };
  }

  // Coba ekstraksi dari HTML shortlink yang sudah di-resolve (bila shortlink
  // berhasil diambil lewat fetch biasa sebelumnya).
  if (shortlinkHtml) {
    const fromShortlink = extractProductViewFromHtml(
      shortlinkHtml,
      productId ?? 'unknown',
      originalUrl ?? ''
    );
    if (fromShortlink) {
      return { ok: true, data: fromShortlink };
    }
  }

  let sawChallenge = false;
  let sawNotFound = false;
  let sawTimeout = false;
  let sawHtmlWithoutData = false;
  let lastDisallowed = false;
  const directDeadline = Date.now() + DIRECT_PHASE_BUDGET_MS;

  // Try prioritized candidate URLs with rotating User-Agents
  outer: for (const candidateUrl of candidates) {
    // Jalur cepat: cookie ssr_pass hasil solve PoW sebelumnya (per domain).
    const fastCookieHeader = domainCookieHeader(candidateUrl);
    for (const ua of FETCH_USER_AGENTS) {
      if (Date.now() > directDeadline) break outer;
      try {
        const res = await safeFetchWithRedirects(
          candidateUrl,
          ua,
          Math.min(PRODUCT_FETCH_TIMEOUT_MS, Math.max(1_000, directDeadline - Date.now())),
          fastCookieHeader
        );

        const resolvedId =
          productId ?? extractProductIdFromUrl(res.finalUrl) ?? 'unknown';

        if (isProductNotFoundHtml(res.body, res.status)) {
          sawNotFound = true;
          break; // no need to try other UAs on definitive 404
        }

        if (res.status === 403 || res.status === 429 || isMarketplaceChallengeHtml(res.body)) {
          sawChallenge = true;
          // Sesi cookie basi/dicabut WAF — buang agar solve berikutnya mulai baru.
          invalidateDomainCookies(candidateUrl);
          // Berhenti langsung: burst fetch justru memperburuk reputasi IP di
          // Akamai. Seluruh penyelesaian challenge (stub PoW + ladder gigih)
          // ditangani fase khusus setelah spray ini selesai.
          break outer;
        }

        const extracted = extractProductViewFromHtml(
          res.body,
          resolvedId,
          res.finalUrl
        );
        if (extracted) {
          return { ok: true, data: extracted };
        }

        sawHtmlWithoutData = true;
      } catch (err) {
        if (err instanceof Error) {
          if (err.name === 'AbortError') {
            sawTimeout = true;
          } else if (err.message === 'DISALLOWED_DOMAIN') {
            lastDisallowed = true;
            break;
          }
        }
      }
    }
  }

  if (lastDisallowed) {
    return {
      ok: false,
      status: 400,
      code: 'DISALLOWED_DOMAIN',
      error: 'Domain tujuan tidak diizinkan untuk pengambilan data produk.',
    };
  }

  if (sawNotFound && !sawChallenge) {
    return {
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      error:
        'Produk tidak ditemukan, nonaktif, atau tidak bersifat publik di TikTok Shop / Tokopedia Shop.',
    };
  }

  // -------------------------------------------------------------------------
  // Fase ladder PoW gigih (TANPA browser). Stub SSR challenge PoW (Tokopedia)
  // diselesaikan oleh solver resmi unisec di sandbox node:vm — realtime 1-4
  // detik per attempt dan bekerja di lingkungan cloud tanpa Chromium. WAF
  // kadang mengangkat tantangan ke Security Check tier-2 (captcha) selama
  // beberapa detik; ladder ini mencoba ulang dengan jeda bertingkat sehingga
  // selalu ada attempt yang jatuh di luar jendela hukuman. Cookie ssr_pass
  // hasil solve sukses di-cache (dan dipersist) sehingga request berikutnya
  // kembali instan.
  // -------------------------------------------------------------------------
  if (sawChallenge) {
    // Stub PoW hanya diterbitkan domain Tokopedia shop-id; kandidat lain
    // (mis. shop.tiktok.com) hanya menampilkan halaman Security Check yang
    // tidak bisa diselesaikan tanpa browser — pastikan ladder membidik URL
    // yang benar-benar bisa di-solve.
    const powTarget =
      candidates.find((c) => /shop-id\.tokopedia\.com/i.test(c)) ??
      originalUrl ??
      candidates[0];
    const ladderDeadline = Date.now() + POW_LADDER_BUDGET_MS;

    for (let attempt = 0; attempt < POW_LADDER_MAX_ATTEMPTS; attempt++) {
      const remainingMs = ladderDeadline - Date.now();
      if (remainingMs < 6_000) break;
      try {
        const pow = await fetchHtmlWithSsrPow(powTarget, {
          userAgent: FETCH_USER_AGENTS[2],
          budgetMs: Math.min(18_000, remainingMs),
        });
        if (pow.body) {
          if (isProductNotFoundHtml(pow.body, pow.status)) {
            sawNotFound = true;
            break;
          }
          const resolvedIdPow =
            productId ?? extractProductIdFromUrl(pow.finalUrl) ?? 'unknown';
          const extractedPow = extractProductViewFromHtml(
            pow.body,
            resolvedIdPow,
            pow.finalUrl
          );
          if (extractedPow) {
            return { ok: true, data: extractedPow };
          }
          // Halaman bukan challenge dan bukan produk (HTML tanpa structured
          // data) — catat agar error akhirnya akurat.
          if (!isMarketplaceChallengeHtml(pow.body)) {
            sawHtmlWithoutData = true;
          }
        }
      } catch {
        // Solver gagal di attempt ini — jeda lalu coba challenge segar.
      }
      if (attempt >= POW_LADDER_MAX_ATTEMPTS - 1) break;
      const waitMs = Math.min(
        1_500 * 2 ** attempt,
        Math.max(0, ladderDeadline - Date.now())
      );
      if (waitMs > 0) {
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }

  if (sawNotFound && sawChallenge) {
    // Ladder menemukan 404 setelah challenge terlewati — produk benar-benar
    // tidak ada, bukan sekadar dibatasi WAF.
    return {
      ok: false,
      status: 404,
      code: 'NOT_FOUND',
      error:
        'Produk tidak ditemukan, nonaktif, atau tidak bersifat publik di TikTok Shop / Tokopedia Shop.',
    };
  }

  // -------------------------------------------------------------------------
  // Fase render browser: dipakai saat marketplace memicu security check atau
  // mengirim HTML tanpa structured data. Headless Chromium akan menyelesaikan
  // challenge proof-of-work secara otomatis sehingga halaman penuh bisa
  // diekstrak. Bila Chromium/playwright-core tidak tersedia, fase ini dilewati
  // dengan cepat dan error yang informatif tetap dikembalikan.
  // -------------------------------------------------------------------------
  if (sawChallenge || sawHtmlWithoutData || sawTimeout) {
    const browserAvailable = isBrowserRenderingAvailable();
    if (browserAvailable) {
      // URL asli pengguna paling akurat (bisa berisi sku_id/slug). Tambahkan
      // maksimal satu kandidat kanonik agar total request ke marketplace
      // tetap rendah — burst hanya memicu challenge tambahan.
      const primaryUrl = originalUrl ?? candidates[0];
      const fallbackUrl = candidates.find((c) => c !== primaryUrl);
      const browserCandidates = [primaryUrl, fallbackUrl].filter(
        (u): u is string => Boolean(u && isAllowedMarketplaceUrl(u))
      );
      const browserPhaseDeadline = Date.now() + BROWSER_RENDER_BUDGET_MS;

      let browserSawChallenge = false;
      for (const candidateUrl of browserCandidates) {
        const remainingMs = browserPhaseDeadline - Date.now();
        if (remainingMs < 8_000) break;

        const rendered = await renderProductPageWithBrowser(candidateUrl, {
          deadlineMs: remainingMs,
        });
        if (!rendered.ok) {
          if (rendered.error === 'CHALLENGE_PERSISTENT') browserSawChallenge = true;
          if (rendered.error === 'UNAVAILABLE') break;
          continue;
        }

        const resolvedId =
          productId ?? extractProductIdFromUrl(rendered.finalUrl) ?? 'unknown';
        const extracted = extractProductViewFromHtml(
          rendered.html,
          resolvedId,
          rendered.finalUrl
        );
        if (extracted) {
          return { ok: true, data: extracted };
        }
        browserSawChallenge = isMarketplaceChallengeHtml(rendered.html);
      }

      if (browserSawChallenge) {
        return {
          ok: false,
          status: 502,
          code: 'ACCESS_RESTRICTED',
          error:
            'Marketplace masih menampilkan Security Check untuk halaman ini. Coba ulang beberapa saat lagi, atau gunakan data produk yang sudah tersimpan di katalog.',
        };
      }
    }
  }

  if (sawChallenge) {
    return {
      ok: false,
      status: 502,
      code: 'ACCESS_RESTRICTED',
      error:
        'Akses ke halaman produk sedang dibatasi ketat oleh sistem keamanan marketplace meskipun sudah dicoba berkali-kali. Tunggu 1-2 menit lalu coba lagi, atau gunakan data produk yang sudah tersimpan di katalog.',
    };
  }

  if (sawTimeout && !sawHtmlWithoutData) {
    return {
      ok: false,
      status: 504,
      code: 'TIMEOUT',
      error: 'Permintaan ke halaman produk melebihi batas waktu (termasuk fase render browser).',
    };
  }

  if (sawHtmlWithoutData) {
    return {
      ok: false,
      status: 422,
      code: 'NO_STRUCTURED_DATA',
      error:
        'Halaman berhasil dimuat, namun structured data produk (loaderData / JSON-LD) tidak ditemukan.',
    };
  }

  return {
    ok: false,
    status: 502,
    code: 'FETCH_FAILED',
    error: 'Gagal mengambil halaman produk dari marketplace.',
  };
}
