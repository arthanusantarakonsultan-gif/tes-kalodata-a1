// Penyelesai SSR challenge Tokopedia/TikTok Shop (proof-of-work) TANPA browser.
//
// Marketplace kadang membalas halaman produk dengan "stub" SSR challenge
// kecil (meta `ssr-challenge-config` + cookie `ssr_challenge` + script solver
// unisec). Stub berisi PoW hashcash (sha256 leading-zero) yang oleh browser
// asli diselesaikan lewat WASM, lalu jawabannya dikirim sebagai cookie
// `__lucifer_ssr`. Modul ini menjalankan script solver RESMI dari CDN
// marketplace di dalam sandbox node:vm dengan DOM shim — sehingga challenge
// selesai ±1-4 detik tanpa Chromium, termasuk di lingkungan cloud yang tidak
// punya browser.
//
// Cookie `ssr_pass` hasil solve di-cache per registrable domain (maks 30
// menit) untuk jalur cepat request berikutnya (paritas cache cookie challenge
// di engine Rust).
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SOLVER_SCRIPT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const SOLVER_WAIT_TIMEOUT_MS = 12_000;
const POW_MAX_ROUNDS = 2;
const DOMAIN_COOKIE_TTL_MS = 30 * 60 * 1000;
const DEFAULT_POW_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// Header navigasi seperti browser sungguhan. Fetch Node/undici tanpa header
// ini sangat mudah dikenali WAF marketplace (Akamai) sehingga jauh lebih sering
// menerima challenge; meniru navigasi dokumen Chrome menurunkan rate-nya.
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

/** Benar bila body terlihat sebagai halaman Security Check / captcha tier-2. */
function looksLikeSecurityCheckBody(body: string): boolean {
  return /security check|captcha/i.test(body.slice(0, 4000));
}

// ---------------------------------------------------------------------------
// Cache cookie per registrable domain (paritas engine Rust).
// ---------------------------------------------------------------------------

interface StoredDomainCookie {
  name: string;
  value: string;
  expiresMs: number;
}

const domainCookies = new Map<string, StoredDomainCookie[]>();

// Cookie ssr_pass dipersist ke disk (best-effort) agar bertahan terhadap
// recycle instance cloud: instance baru memulai dengan sesi "hangat" dan
// jalur cepat langsung dipakai tanpa solve PoW (atau kena challenge) ulang.
const COOKIE_CACHE_FILENAME = 'ssr-cookies.json';

function cookieCacheFilePath(): string | null {
  try {
    if (process.env.KATALIS_COOKIE_CACHE_PATH) {
      return process.env.KATALIS_COOKIE_CACHE_PATH;
    }
    return path.resolve(process.cwd(), '.data', COOKIE_CACHE_FILENAME);
  } catch {
    return null;
  }
}

let persistedCookiesLoaded = false;

function loadPersistedDomainCookies(): void {
  if (persistedCookiesLoaded) return;
  persistedCookiesLoaded = true;
  const file = cookieCacheFilePath();
  if (!file) return;
  try {
    if (!existsSync(file)) return;
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as Record<
      string,
      StoredDomainCookie[]
    >;
    const now = Date.now();
    for (const [bucket, list] of Object.entries(parsed ?? {})) {
      if (!Array.isArray(list)) continue;
      const valid = list.filter(
        (c) =>
          c &&
          typeof c.name === 'string' &&
          typeof c.value === 'string' &&
          typeof c.expiresMs === 'number' &&
          c.expiresMs > now
      );
      if (valid.length > 0) domainCookies.set(bucket, valid);
    }
  } catch {
    // File korup / tidak terbaca — abaikan, cache memori tetap kosong.
  }
}

let persistTimerScheduled = false;

function schedulePersistDomainCookies(): void {
  if (persistTimerScheduled) return;
  persistTimerScheduled = true;
  const timer = setTimeout(() => {
    persistTimerScheduled = false;
    const file = cookieCacheFilePath();
    if (!file) return;
    try {
      const now = Date.now();
      const out: Record<string, StoredDomainCookie[]> = {};
      for (const [bucket, list] of domainCookies) {
        const valid = list.filter((c) => c.expiresMs > now);
        if (valid.length > 0) out[bucket] = valid;
      }
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(out), { encoding: 'utf8' });
    } catch {
      // Read-only filesystem / disk penuh — best effort saja.
    }
  }, 500);
  timer.unref?.();
}

function registrableDomain(url: string): string | null {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const parts = host.split('.').filter(Boolean);
    if (parts.length < 2) return null;
    if (parts.every((p) => /^\d+$/.test(p))) return null;
    return parts.slice(-2).join('.');
  } catch {
    return null;
  }
}

/** Simpan cookie (mis. ssr_pass) untuk domain URL — dipanggil setelah solve sukses. */
export function rememberDomainCookies(url: string, setCookies: string[]): void {
  const bucket = registrableDomain(url);
  if (!bucket || setCookies.length === 0) return;
  const now = Date.now();
  const stored: StoredDomainCookie[] = [];
  for (const raw of setCookies) {
    const first = raw.split(';')[0];
    const eq = first.indexOf('=');
    if (eq <= 0) continue;
    const name = first.slice(0, eq).trim();
    const value = first.slice(eq + 1).trim();
    if (!name || !value) continue;
    const maxAge = Number((raw.match(/;\s*Max-Age=(\d+)/i) || [])[1] ?? 0);
    const expiresMs = (
      Number.isFinite(maxAge) && maxAge > 0 ? now + maxAge * 1000 : now + DOMAIN_COOKIE_TTL_MS
    );
    stored.push({
      name,
      value,
      expiresMs: Math.min(expiresMs, now + DOMAIN_COOKIE_TTL_MS),
    });
  }
  if (stored.length > 0) {
    domainCookies.set(bucket, stored);
    schedulePersistDomainCookies();
  }
}

/** Header Cookie untuk fetch langsung bila cache domain masih valid. */
export function domainCookieHeader(url: string): string | null {
  loadPersistedDomainCookies();
  const bucket = registrableDomain(url);
  if (!bucket) return null;
  const stored = domainCookies.get(bucket);
  if (!stored || stored.length === 0) return null;
  const now = Date.now();
  const parts = stored.filter((c) => c.expiresMs > now).map((c) => `${c.name}=${c.value}`);
  return parts.length > 0 ? parts.join('; ') : null;
}

/** Buang cache cookie domain (saat marketplace menantang ulang). */
export function invalidateDomainCookies(url: string): void {
  const bucket = registrableDomain(url);
  if (bucket) domainCookies.delete(bucket);
}

// ---------------------------------------------------------------------------
// Deteksi stub SSR challenge.
// ---------------------------------------------------------------------------

export interface SsrStubInfo {
  metaConfig: string;
  solverScriptUrl: string;
}

/** Benar bila body adalah stub SSR challenge PoW (meta ssr-challenge-config). */
export function isSsrPowStubHtml(html: string): boolean {
  return html.includes('ssr-challenge-config');
}

export function extractSsrStubInfo(html: string): SsrStubInfo | null {
  const meta = html.match(/name="ssr-challenge-config"\s+content="([^"]+)"/);
  if (!meta) return null;
  const script = html.match(
    /<script[^>]+src="(https:\/\/[^"]+\/unisec\/ssr\/[^"]+\/index\.js)"/i
  );
  if (!script) return null;
  return { metaConfig: meta[1], solverScriptUrl: script[1] };
}

// ---------------------------------------------------------------------------
// Unduhan + cache script solver (CDN ttwstatic milik marketplace).
// ---------------------------------------------------------------------------

const solverScriptCache = new Map<string, { code: string; fetchedAt: number }>();

async function getSolverScript(url: string): Promise<string | null> {
  const cached = solverScriptCache.get(url);
  if (cached && Date.now() - cached.fetchedAt < SOLVER_SCRIPT_CACHE_TTL_MS) {
    return cached.code;
  }
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const code = await res.text();
    if (!code.includes('__lucifer_ssr')) return null;
    solverScriptCache.set(url, { code, fetchedAt: Date.now() });
    return code;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Sandbox node:vm dengan DOM shim — menjalankan solver resmi.
// ---------------------------------------------------------------------------

export interface SsrSolveResult {
  lucifer: string;
  luciferRetry: string | null;
}

async function runSolverInVm(
  code: string,
  opts: { ssrChallengeValue: string; metaConfig: string; url: string }
): Promise<SsrSolveResult | null> {
  const captured: string[] = [];
  let reloadResolve: (() => void) | null = null;
  const reloaded = new Promise<void>((resolve) => {
    reloadResolve = resolve;
  });

  const metaEl = {
    name: 'ssr-challenge-config',
    content: opts.metaConfig,
    getAttribute: (n: string) => (n === 'content' ? opts.metaConfig : null),
  };

  const documentShim: Record<string, unknown> = {
    _cookieStr: 'ssr_challenge=' + opts.ssrChallengeValue,
    querySelector(sel: string) {
      return typeof sel === 'string' && sel.includes('ssr-challenge-config') ? metaEl : null;
    },
    querySelectorAll: () => [],
    getElementsByTagName(t: string) {
      return t === 'meta' ? [metaEl] : [];
    },
    getElementsByName(n: string) {
      return n === 'ssr-challenge-config' ? [metaEl] : [];
    },
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, append() {}, addEventListener() {} }),
    createTextNode: () => ({}),
    documentElement: { getAttribute: () => null, style: {} },
    head: { appendChild() {}, append() {} },
    body: { appendChild() {}, append() {} },
    addEventListener(type: string, cb: () => void) {
      if (type === 'DOMContentLoaded' || type === 'load') setTimeout(() => cb(), 0);
    },
    removeEventListener() {},
    currentScript: null,
    readyState: 'complete',
    visibilityState: 'visible',
    hidden: false,
  };
  Object.defineProperty(documentShim, 'cookie', {
    get(this: Record<string, unknown>) {
      return this._cookieStr;
    },
    set(this: Record<string, unknown>, v: string) {
      this._cookieStr = (this._cookieStr as string) + '; ' + v;
      captured.push(v);
    },
    configurable: true,
  });

  let pageUrl: URL;
  try {
    pageUrl = new URL(opts.url);
  } catch {
    return null;
  }

  const context: Record<string, unknown> = {
    console,
    Date,
    Math,
    crypto: webcrypto,
    JSON,
    Promise,
    Uint8Array,
    Uint16Array,
    Uint32Array,
    Int8Array,
    Int16Array,
    Int32Array,
    Float32Array,
    Float64Array,
    ArrayBuffer,
    DataView,
    TextEncoder,
    TextDecoder,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Symbol,
    Proxy,
    Reflect,
    RegExp,
    Error,
    TypeError,
    RangeError,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Function,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
    encodeURI,
    decodeURI,
    btoa: (s: string) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s: string) => Buffer.from(s, 'base64').toString('binary'),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    structuredClone,
    performance: { now: () => Date.now(), timing: {}, getEntriesByType: () => [] },
    requestAnimationFrame: (cb: () => void) => setTimeout(cb, 16),
    cancelAnimationFrame: (id: unknown) => clearTimeout(id as number),
    navigator: {
      userAgent: DEFAULT_POW_USER_AGENT,
      language: 'id-ID',
      languages: ['id-ID', 'id', 'en-US', 'en'],
      platform: 'Win32',
      hardwareConcurrency: 8,
      cookieEnabled: true,
      product: 'Gecko',
      vendor: 'Google Inc.',
      maxTouchPoints: 0,
      plugins: [],
      mimeTypes: [],
    },
    screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1040, colorDepth: 24, pixelDepth: 24 },
    history: { length: 1, pushState() {}, replaceState() {} },
    addEventListener(type: string, cb: () => void) {
      if (type === 'load' || type === 'DOMContentLoaded') setTimeout(() => cb(), 0);
    },
    removeEventListener() {},
    dispatchEvent: () => true,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    localStorage: (() => {
      const data = new Map<string, string>();
      return {
        getItem: (k: string) => (data.has(k) ? data.get(k) : null),
        setItem: (k: string, v: string) => data.set(k, String(v)),
        removeItem: (k: string) => data.delete(k),
        clear: () => data.clear(),
        key: (i: number) => Array.from(data.keys())[i] ?? null,
      };
    })(),
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: {
      protocol: 'https:',
      host: pageUrl.host,
      hostname: pageUrl.hostname,
      href: opts.url,
      origin: pageUrl.origin,
      pathname: pageUrl.pathname,
      search: '',
      hash: '',
      reload() {
        reloadResolve?.();
      },
      replace() {},
      assign() {},
      toString: () => opts.url,
    },
    document: documentShim,
  };
  // window harus sama dengan context penuh (paritas run-solver.js yang sudah
  // terbukti): script solver membaca banyak global (console, WebAssembly via
  // global, setTimeout, dst.) lewat window dan globalThis.
  context.window = context;
  context.self = context;
  context.globalThis = context;
  context.top = context;
  context.parent = context;
  context.frames = context;

  const sandbox = vm.createContext(context as vm.Context);

  try {
    vm.runInContext(code, sandbox, { filename: 'unisec-ssr-solver.js', timeout: 30_000 });
  } catch {
    return null;
  }

  // Cookie __lucifer_ssr bisa terwujud SETELAH reload() dipanggil (set
  // asynchronous di rantai promise solver) — maka tunggu dengan polling, bukan
  // resolve-on-reload (paritas flat-wait 4s yang terbukti bekerja).
  void reloaded;
  const parseCaptured = (): Record<string, string> => {
    const parsed: Record<string, string> = {};
    for (const c of captured) {
      const m = c.match(/^([^=;\s]+)=([^;]*)/);
      if (m) parsed[m[1]] = m[2];
    }
    return parsed;
  };
  const waitStart = Date.now();
  let parsed = parseCaptured();
  while (Date.now() - waitStart < SOLVER_WAIT_TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, 150));
    parsed = parseCaptured();
    if (parsed['__lucifer_ssr']) break;
  }
  const lucifer = parsed['__lucifer_ssr'];
  if (!lucifer) return null;
  return { lucifer, luciferRetry: parsed['__lucifer_ssr_retry'] ?? null };
}

// ---------------------------------------------------------------------------
// Alur fetch + solve PoW.
// ---------------------------------------------------------------------------

export interface PowFetchResult {
  ok: boolean;
  status: number;
  body: string;
  finalUrl: string;
  solvedRounds: number;
}

/**
 * Ambil HTML dengan penyelesaian SSR challenge PoW secara otomatis (tanpa
 * browser). Mengembalikan body final; cookie `ssr_pass` otomatis dicache.
 * `ok:false` berarti halaman final bukan data terstruktur (mis. Security
 * Check jenis lain yang butuh browser).
 */
export async function fetchHtmlWithSsrPow(
  url: string,
  options: { userAgent?: string; budgetMs?: number } = {}
): Promise<PowFetchResult> {
  const ua = options.userAgent ?? DEFAULT_POW_USER_AGENT;
  const deadline = Date.now() + Math.min(options.budgetMs ?? 18_000, 30_000);
  let cookieHeader = domainCookieHeader(url) ?? '';

  const fetchOnce = async (extraCookies: string[]) => {
    const headerParts = [cookieHeader, ...extraCookies].filter(Boolean);
    const res = await fetch(url, {
      redirect: 'manual',
      headers: {
        'User-Agent': ua,
        'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ...BROWSER_NAVIGATION_HEADERS,
        ...(headerParts.length > 0 ? { Cookie: headerParts.join('; ') } : {}),
      },
      signal: AbortSignal.timeout(Math.max(2_000, deadline - Date.now())),
    });
    const setCookies = res.headers.getSetCookie?.() ?? [];
    const body = await res.text();
    return { res, setCookies, body };
  };

  let solvedRounds = 0;
  for (let round = 0; round <= POW_MAX_ROUNDS; round++) {
    const { res, setCookies, body } = await fetchOnce([]);
    if (!isSsrPowStubHtml(body)) {
      // Halaman final (bisa jadi produk, 404, atau challenge jenis lain).
      if (setCookies.some((c) => c.startsWith('ssr_pass='))) {
        rememberDomainCookies(url, setCookies.filter((c) => c.startsWith('ssr_pass=')));
      }
      return { ok: !looksLikeSecurityCheckBody(body), status: res.status, body, finalUrl: url, solvedRounds };
    }

    if (round === POW_MAX_ROUNDS) break;
    if (Date.now() > deadline) break;

    const stub = extractSsrStubInfo(body);
    const ssrCookieRaw = setCookies.find((c) => c.startsWith('ssr_challenge='));
    if (!stub || !ssrCookieRaw) {
      return { ok: false, status: res.status, body, finalUrl: url, solvedRounds };
    }

    const solverCode = await getSolverScript(stub.solverScriptUrl);
    if (!solverCode) {
      return { ok: false, status: res.status, body, finalUrl: url, solvedRounds };
    }

    const ssrValue = ssrCookieRaw.split(';')[0].replace('ssr_challenge=', '');
    const solved = await runSolverInVm(solverCode, {
      ssrChallengeValue: ssrValue,
      metaConfig: stub.metaConfig,
      url,
    });
    if (!solved) {
      return { ok: false, status: res.status, body, finalUrl: url, solvedRounds };
    }
    solvedRounds++;

    // Fetch ulang dengan jawaban PoW.
    const extra = [`ssr_challenge=${ssrValue}`, `__lucifer_ssr=${solved.lucifer}`];
    if (solved.luciferRetry) extra.push(`__lucifer_ssr_retry=${solved.luciferRetry}`);
    const round2 = await fetchOnce(extra);
    if (!isSsrPowStubHtml(round2.body)) {
      if (round2.setCookies.some((c) => c.startsWith('ssr_pass='))) {
        rememberDomainCookies(url, round2.setCookies.filter((c) => c.startsWith('ssr_pass=')));
      }
      // ok:false ketika halaman final ternyata Security Check tier-2 —
      // pemanggil (ladder PoW) tahu harus mencoba challenge segar, bukan
      // menganggap halaman ini sebagai data yang bisa diekstrak.
      return {
        ok: !looksLikeSecurityCheckBody(round2.body),
        status: round2.res.status,
        body: round2.body,
        finalUrl: url,
        solvedRounds,
      };
    }
    // Masih stub: ronde berikutnya memakai cookie yang sama; input baru dari
    // body terakhir (server kadang menaikkan kesulitan di ronde lanjutan).
    return { ok: false, status: round2.res.status, body: round2.body, finalUrl: url, solvedRounds };
  }

  return { ok: false, status: 502, body: '', finalUrl: url, solvedRounds };
}
