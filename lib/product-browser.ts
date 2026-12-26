// Headless-browser fallback untuk mengambil halaman produk marketplace yang
// memicu SSR challenge (security check) terhadap fetch biasa. Browser asli
// akan menyelesaikan challenge secara otomatis sehingga halaman penuh bisa
// diekstrak. Modul ini bersifat opsional: bila playwright-core / Chromium
// tidak tersedia di lingkungan deployment, sistem kembali ke jalur error
// yang jelas tanpa membuat request gagal total.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { isMarketplaceChallengeHtml } from './product-view-service';

import type { Browser, BrowserContext } from 'playwright-core';

const RENDER_CONCURRENCY = 2;
const BROWSER_IDLE_TTL_MS = 90_000;
const GOTO_TIMEOUT_MS = 20_000;
const POLL_INTERVAL_MS = 1_500;
// Anggaran waktu per ronde (satu context segar): cukup untuk 1x navigasi +
// beberapa siklus solve-and-reload challenge sebelum sesi dibuang.
const ROUND_BUDGET_MS = 28_000;
const MIN_REAL_HTML_LENGTH = 30_000;

export interface BrowserRenderSuccess {
  ok: true;
  html: string;
  finalUrl: string;
  durationMs: number;
}

export interface BrowserRenderFailure {
  ok: false;
  error: 'UNAVAILABLE' | 'TIMEOUT' | 'CHALLENGE_PERSISTENT' | 'NAV_ERROR';
  detail: string;
}

export type BrowserRenderResult = BrowserRenderSuccess | BrowserRenderFailure;

let chromiumPathCache: string | null | undefined;

function looksLikeChromiumBinary(filePath: string): boolean {
  return existsSync(filePath);
}

function findMsPlaywrightChromium(): string | null {
  const bases = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'),
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright'),
  ].filter((b): b is string => Boolean(b));

  for (const base of bases) {
    if (!existsSync(base)) continue;
    let dirs: string[] = [];
    try {
      dirs = readdirSync(base).filter((d) => d.startsWith('chromium-'));
    } catch {
      continue;
    }
    // Ambil versi tertinggi agar konsisten bila ada beberapa install
    dirs.sort((a, b) => Number(b.split('-')[1] ?? 0) - Number(a.split('-')[1] ?? 0));
    for (const dir of dirs) {
      for (const sub of ['chrome-linux64', 'chrome-linux', 'chrome-win64', 'chrome-win', 'chrome-mac']) {
        const candidate = path.join(base, dir, sub, process.platform === 'win32' ? 'chrome.exe' : 'chrome');
        if (looksLikeChromiumBinary(candidate)) return candidate;
      }
    }
  }
  return null;
}

function findSystemChromium(): string | null {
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
  return candidates.find((c) => looksLikeChromiumBinary(c)) ?? null;
}

function findAgentBrowserChrome(): string | null {
  const base = path.join(os.homedir(), '.agent-browser', 'browsers');
  if (!existsSync(base)) return null;
  let dirs: string[] = [];
  try {
    dirs = readdirSync(base).filter((d) => d.startsWith('chrome-'));
  } catch {
    return null;
  }
  dirs.sort().reverse();
  for (const dir of dirs) {
    const candidate = path.join(base, dir, process.platform === 'win32' ? 'chrome.exe' : 'chrome');
    if (looksLikeChromiumBinary(candidate)) return candidate;
  }
  return null;
}

export function resolveChromiumPath(): string | null {
  if (chromiumPathCache !== undefined) return chromiumPathCache;
  const envPath = process.env.KATALIS_CHROMIUM_PATH?.trim();
  chromiumPathCache =
    (envPath && looksLikeChromiumBinary(envPath) ? envPath : null) ??
    findMsPlaywrightChromium() ??
    findSystemChromium() ??
    findAgentBrowserChrome();
  return chromiumPathCache;
}

export function isBrowserRenderingAvailable(): boolean {
  if (process.env.KATALIS_DISABLE_BROWSER_RENDER === '1') return false;
  return resolveChromiumPath() !== null;
}

async function loadPlaywrightCore(): Promise<{
  chromium: { launch(options: Record<string, unknown>): Promise<Browser> };
} | null> {
  try {
    const mod = (await import(/* webpackIgnore: true */ 'playwright-core')) as unknown as {
      chromium: { launch(options: Record<string, unknown>): Promise<Browser> };
    };
    return mod;
  } catch {
    return null;
  }
}

let sharedBrowser: Browser | null = null;
let sharedBrowserTouchedAt = 0;
let reaperTimer: ReturnType<typeof setInterval> | null = null;
// Guard in-flight: pemanggil paralel berbagi satu proses launch agar tidak
// meluncurkan dua Chromium sekaligus (kebocoran browser).
let browserLaunchPromise: Promise<Browser> | null = null;

async function getSharedBrowser(): Promise<Browser | null> {
  const exe = resolveChromiumPath();
  if (!exe) return null;
  const pw = await loadPlaywrightCore();
  if (!pw) return null;

  if (sharedBrowser && sharedBrowser.isConnected()) {
    sharedBrowserTouchedAt = Date.now();
    return sharedBrowser;
  }

  if (!browserLaunchPromise) {
    browserLaunchPromise = pw.chromium
      .launch({
        executablePath: exe,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-dev-shm-usage',
          '--disable-blink-features=AutomationControlled',
          '--disable-features=IsolateOrigins,site-per-process',
        ],
      })
      .then((browser) => {
        sharedBrowser = browser;
        sharedBrowserTouchedAt = Date.now();

        if (!reaperTimer) {
          reaperTimer = setInterval(() => {
            if (sharedBrowser && Date.now() - sharedBrowserTouchedAt > BROWSER_IDLE_TTL_MS) {
              void sharedBrowser
                .close()
                .catch(() => undefined)
                .finally(() => {
                  sharedBrowser = null;
                });
            }
          }, 30_000);
          reaperTimer.unref?.();
        }

        return browser;
      })
      .finally(() => {
        browserLaunchPromise = null;
      });
  }

  return browserLaunchPromise;
}

let activeRenders = 0;
const waiters: Array<() => void> = [];

async function acquireSlot(): Promise<void> {
  if (activeRenders < RENDER_CONCURRENCY) {
    activeRenders += 1;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  activeRenders += 1;
}

function releaseSlot(): void {
  activeRenders = Math.max(0, activeRenders - 1);
  const next = waiters.shift();
  if (next) next();
}

function extractTitle(html: string): string {
  return (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim();
}

export function looksLikeRealProductPage(html: string): boolean {
  if (!html || html.length < MIN_REAL_HTML_LENGTH) return false;
  if (isMarketplaceChallengeHtml(html)) return false;
  const title = extractTitle(html).toLowerCase();
  if (!title || title.includes('security check') || title.includes('404 not found')) {
    return false;
  }
  return true;
}

/**
 * Render halaman marketplace dengan headless Chromium sehingga challenge
 * keamanan (proof-of-work) diselesaikan secara otomatis. Memiliki batas
 * waktu total dan jumlah percobaan navigasi agar latensi tetap terkendali.
 */
export async function renderProductPageWithBrowser(
  url: string,
  options: { deadlineMs?: number } = {}
): Promise<BrowserRenderResult> {
  const startedAt = Date.now();
  const deadline = startedAt + (options.deadlineMs ?? 90_000);

  if (process.env.KATALIS_DISABLE_BROWSER_RENDER === '1') {
    return { ok: false, error: 'UNAVAILABLE', detail: 'Render browser dinonaktifkan lewat KATALIS_DISABLE_BROWSER_RENDER.' };
  }

  // Kegagalan launch Chromium (binary hilang, sandbox, OOM) harus mengikuti
  // kontrak render — kembalikan hasil terstruktur, jangan biarkan exception
  // mentah menembus sampai handler menjadi 500.
  let browser: Browser | null;
  try {
    browser = await getSharedBrowser();
  } catch (err) {
    return {
      ok: false,
      error: 'UNAVAILABLE',
      detail: `Gagal meluncurkan Chromium: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!browser) {
    return { ok: false, error: 'UNAVAILABLE', detail: 'Chromium atau playwright-core tidak tersedia.' };
  }

  await acquireSlot();
  let lastHtml = '';
  try {
    // Setiap ronde memakai context BARU (cookie bersih). Cookie challenge yang
    // gagal bisa membuat server terus menantang sesi yang sama, jadi sesi
    // segar tiap ronde terbukti jauh lebih andal.
    for (let round = 0; Date.now() < deadline; round++) {
      const roundDeadline = Math.min(deadline, Date.now() + ROUND_BUDGET_MS);
      let context: BrowserContext | null = null;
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
          await page.goto(url, {
            waitUntil: 'domcontentloaded',
            timeout: GOTO_TIMEOUT_MS,
          });
        } catch (err) {
          // Navigation bisa timeout saat challenge me-reload halaman; lanjut
          // polling karena halaman mungkin tetap selesai dimuat.
          void err;
        }

        while (Date.now() < roundDeadline) {
          let snapshot: { html: string; url: string } | null = null;
          try {
            await page
              .waitForLoadState('domcontentloaded', { timeout: 5_000 })
              .catch(() => undefined);
            snapshot = { html: await page.content(), url: page.url() };
          } catch {
            snapshot = null;
          }
          if (snapshot) {
            lastHtml = snapshot.html;
            if (looksLikeRealProductPage(snapshot.html)) {
              return {
                ok: true,
                html: snapshot.html,
                finalUrl: snapshot.url,
                durationMs: Date.now() - startedAt,
              };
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
      return {
        ok: false,
        error: 'CHALLENGE_PERSISTENT',
        detail: 'Halaman tetap menampilkan security check setelah semua percobaan.',
      };
    }
    return { ok: false, error: 'TIMEOUT', detail: 'Batas waktu render halaman terlampaui.' };
  } catch (err) {
    return {
      ok: false,
      error: 'NAV_ERROR',
      detail: err instanceof Error ? err.message : 'Kesalahan tidak diketahui saat render.',
    };
  } finally {
    releaseSlot();
  }
}

/**
 * Untuk pengujian: menutup browser bersama dan mereset cache path.
 */
export async function closeSharedBrowserForTests(): Promise<void> {
  if (sharedBrowser) {
    await sharedBrowser.close().catch(() => undefined);
    sharedBrowser = null;
  }
  chromiumPathCache = undefined;
}
