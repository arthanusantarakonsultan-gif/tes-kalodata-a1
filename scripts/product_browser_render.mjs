// Bridge render headless-browser untuk server Rust (Katalis).
// Replikasi renderProductPageWithBrowser dari lib/product-browser.ts untuk SATU URL:
// challenge proof-of-work marketplace diselesaikan otomatis oleh browser asli.
//
// Pakai: node scripts/product_browser_render.mjs <url> [deadlineMs]
// Output stdout: JSON {ok:true, html, finalUrl} | {ok:false, error, detail}
// Error: 'UNAVAILABLE' | 'TIMEOUT' | 'CHALLENGE_PERSISTENT' | 'NAV_ERROR'
import { existsSync, readdirSync, writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const GOTO_TIMEOUT_MS = 12_000;
const POLL_INTERVAL_MS = 1_500;
const ROUND_BUDGET_MS = 18_000;
const MAX_ROUNDS = 2;
const MIN_REAL_HTML_LENGTH = 30_000;

// Port isMarketplaceChallengeHtml (lib/product-view-service.ts)
function isMarketplaceChallengeHtml(html) {
  if (!html) return true;
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] ?? '').trim().toLowerCase();
  if (
    title === 'security check' ||
    title.includes('captcha') ||
    title.includes('access denied') ||
    title.includes('verify to continue')
  ) {
    return true;
  }
  if (
    html.includes('ssr-challenge-config') ||
    html.includes('ssr_challenge') ||
    html.includes('__PROMISE_LUCIFER') ||
    html.includes('unisec/ssr')
  ) {
    return true;
  }
  if (
    html.length < 12000 &&
    (html.includes('captcha-verify') ||
      html.includes('tt-captcha') ||
      html.includes('Security Check'))
  ) {
    return true;
  }
  return false;
}

function extractTitle(html) {
  return (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim();
}

function looksLikeRealProductPage(html) {
  if (!html || html.length < MIN_REAL_HTML_LENGTH) return false;
  if (isMarketplaceChallengeHtml(html)) return false;
  const title = extractTitle(html).toLowerCase();
  if (!title || title.includes('security check') || title.includes('404 not found')) {
    return false;
  }
  return true;
}

function findMsPlaywrightChromium() {
  const bases = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright'),
  ].filter(Boolean);
  for (const base of bases) {
    if (!existsSync(base)) continue;
    let dirs = [];
    try {
      dirs = readdirSync(base).filter((d) => d.startsWith('chromium-'));
    } catch {
      continue;
    }
    dirs.sort((a, b) => Number(b.split('-')[1] ?? 0) - Number(a.split('-')[1] ?? 0));
    for (const dir of dirs) {
      for (const sub of ['chrome-linux64', 'chrome-linux', 'chrome-win64', 'chrome-win', 'chrome-mac']) {
        const candidate = path.join(base, dir, sub, process.platform === 'win32' ? 'chrome.exe' : 'chrome');
        if (existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

function findSystemChromium() {
  const candidates = [
    '/usr/local/bin/chromium',
    '/usr/local/bin/chromium-browser',
    '/usr/local/bin/google-chrome',
    '/usr/local/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/snap/bin/chromium',
  ];
  return candidates.find((c) => existsSync(c)) ?? null;
}

function findAgentBrowserChrome() {
  const base = path.join(os.homedir(), '.agent-browser', 'browsers');
  if (!existsSync(base)) return null;
  let dirs = [];
  try {
    dirs = readdirSync(base).filter((d) => d.startsWith('chrome-'));
  } catch {
    return null;
  }
  dirs.sort().reverse();
  for (const dir of dirs) {
    const candidate = path.join(base, dir, process.platform === 'win32' ? 'chrome.exe' : 'chrome');
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveChromiumPath() {
  const envPath = process.env.KATALIS_CHROMIUM_PATH?.trim();
  return (
    (envPath && existsSync(envPath) ? envPath : null) ??
    findMsPlaywrightChromium() ??
    findSystemChromium() ??
    findAgentBrowserChrome()
  );
}

async function loadPlaywrightCore() {
  // Resolusi playwright-core dari node_modules proyek (cwd = root proyek).
  // createRequire memakai resolusi standar Node (CJS) — paling andal antar versi.
  try {
    const { createRequire } = await import('node:module');
    const { pathToFileURL } = await import('node:url');
    const anchor = path.join(process.cwd(), 'noop-anchor.js');
    const req = createRequire(pathToFileURL(anchor).href);
    return req('playwright-core');
  } catch {
    return null;
  }
}

const deadlineMs = Number(process.argv[3] ?? 80_000) || 80_000;
const startedAt = Date.now();
const deadline = startedAt + deadlineMs;

// PENTING: stdout bila di-pipe (dipanggil dari server Rust) adalah ASYNC.
// process.exit() segera setelah write() memotong payload besar (HTML produk
// ±200KB) sehingga server menerima stdout kosong — akar bug "produk view
// belum berfungsi". writeSync ke fd 1 menjamin flush sebelum exit.
function emit(result) {
  let payload;
  try {
    payload = JSON.stringify(result);
  } catch {
    payload = '{"ok":false,"error":"NAV_ERROR","detail":"Hasil render tidak dapat diserialisasi."}';
  }
  try {
    writeSync(1, payload);
  } catch {
    // EPIPE / fd tertutup — tidak ada lagi yang bisa dilakukan.
  }
  try {
    writeSync(2, '\n');
  } catch {
    // abaikan
  }
  process.exit(0);
}

const targetUrl = process.argv[2];
if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
  emit({ ok: false, error: 'NAV_ERROR', detail: 'URL target tidak valid.' });
}

if (process.env.KATALIS_DISABLE_BROWSER_RENDER === '1') {
  emit({ ok: false, error: 'UNAVAILABLE', detail: 'Render browser dinonaktifkan lewat KATALIS_DISABLE_BROWSER_RENDER.' });
}

const exe = resolveChromiumPath();
const pw = await loadPlaywrightCore();
if (!exe || !pw) {
  emit({ ok: false, error: 'UNAVAILABLE', detail: 'Chromium atau playwright-core tidak tersedia.' });
}

let browser = null;
let lastHtml = '';
try {
  browser = await pw.chromium.launch({
    executablePath: exe,
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-blink-features=AutomationControlled',
      '--disable-features=IsolateOrigins,site-per-process',
    ],
  });

  for (let round = 0; round < MAX_ROUNDS && Date.now() < deadline; round++) {
    const roundDeadline = Math.min(deadline, Date.now() + ROUND_BUDGET_MS);
    let context = null;
    let cookies = [];
    try {
      context = await browser.newContext({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        locale: 'id-ID',
        viewport: { width: 1280, height: 900 },
        extraHTTPHeaders: { 'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8' },
      });
      const page = await context.newPage();
      try {
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: GOTO_TIMEOUT_MS });
      } catch {
        // Navigation bisa timeout saat challenge me-reload; lanjut polling.
      }

      while (Date.now() < roundDeadline) {
        let snapshot = null;
        try {
          await page.waitForLoadState('domcontentloaded', { timeout: 5_000 }).catch(() => undefined);
          snapshot = { html: await page.content(), url: page.url() };
        } catch {
          snapshot = null;
        }
        if (snapshot) {
          lastHtml = snapshot.html;
          if (looksLikeRealProductPage(snapshot.html)) {
            // Cookie sesi hasil penyelesaian challenge PoW dikirim balik ke
            // server Rust untuk dipakai ulang oleh fetch langsung (tanpa
            // browser) pada request berikutnya — jalur cepat real-time.
            try {
              cookies = await context.cookies();
            } catch {
              cookies = [];
            }
            emit({
              ok: true,
              html: snapshot.html,
              finalUrl: snapshot.url,
              durationMs: Date.now() - startedAt,
              cookies,
            });
          }
        }
        await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
      }
    } finally {
      if (context) {
        await context.close().catch(() => undefined);
      }
    }
  }

  if (lastHtml && isMarketplaceChallengeHtml(lastHtml)) {
    emit({ ok: false, error: 'CHALLENGE_PERSISTENT', detail: 'Halaman tetap menampilkan security check setelah semua percobaan.' });
  }
  emit({ ok: false, error: 'TIMEOUT', detail: 'Batas waktu render halaman terlampaui.' });
} catch (err) {
  emit({
    ok: false,
    error: 'NAV_ERROR',
    detail: err instanceof Error ? err.message : 'Kesalahan tidak diketahui saat render.',
  });
} finally {
  if (browser) {
    await browser.close().catch(() => undefined);
  }
}
