// Bridge penyelesai SSR challenge PoW (Tanpa Browser) untuk server Rust (Katalis).
// Menjalankan solver resmi unisec marketplace di sandbox node:vm sehingga
// halaman produk Tokopedia bisa diambil TANPA Chromium — cocok untuk
// lingkungan cloud tanpa browser.
//
// Pakai: node scripts/product_pow_render.mjs <url> [deadlineMs] [userAgent]
// Output stdout: JSON {ok:true, html, finalUrl, cookies, durationMs}
//                     | {ok:false, error, detail}
// Error: 'UNAVAILABLE' | 'TIMEOUT' | 'CHALLENGE_PERSISTENT' | 'NAV_ERROR'
import { writeSync } from 'node:fs';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SOLVER_WAIT_TIMEOUT_MS = 12_000;
const MAX_ROUNDS = 2;

function emit(result) {
  let payload;
  try {
    payload = JSON.stringify(result);
  } catch {
    payload = '{"ok":false,"error":"NAV_ERROR","detail":"Hasil tidak dapat diserialisasi."}';
  }
  try {
    writeSync(1, payload);
  } catch {
    // EPIPE — abaikan.
  }
  process.exit(0);
}

const targetUrl = process.argv[2];
const deadlineMs = Number(process.argv[3] ?? 20_000) || 20_000;
const userAgent = process.argv[4] || DEFAULT_UA;

if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
  emit({ ok: false, error: 'NAV_ERROR', detail: 'URL target tidak valid.' });
}

const startedAt = Date.now();
const deadline = startedAt + deadlineMs;

function isSsrPowStubHtml(html) {
  return typeof html === 'string' && html.includes('ssr-challenge-config');
}

function extractSsrStubInfo(html) {
  const meta = html.match(/name="ssr-challenge-config"\s+content="([^"]+)"/s);
  if (!meta) return null;
  const script = html.match(/<script[^>]+src="(https:\/\/[^"]+\/unisec\/ssr\/[^"]+\/index\.js)"/i);
  if (!script) return null;
  return { metaConfig: meta[1], solverScriptUrl: script[1] };
}

async function getSolverScript(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const code = await res.text();
    return code.includes('__lucifer_ssr') ? code : null;
  } catch {
    return null;
  }
}

async function runSolverInVm(code, { ssrChallengeValue, metaConfig, url }) {
  const captured = [];
  let reloadResolve = null;
  const reloaded = new Promise((resolve) => {
    reloadResolve = resolve;
  });

  const metaEl = {
    name: 'ssr-challenge-config',
    content: metaConfig,
    getAttribute: (n) => (n === 'content' ? metaConfig : null),
  };
  const documentShim = {
    _cookieStr: 'ssr_challenge=' + ssrChallengeValue,
    querySelector(sel) {
      return typeof sel === 'string' && sel.includes('ssr-challenge-config') ? metaEl : null;
    },
    querySelectorAll: () => [],
    getElementsByTagName(t) {
      return t === 'meta' ? [metaEl] : [];
    },
    getElementsByName(n) {
      return n === 'ssr-challenge-config' ? [metaEl] : [];
    },
    createElement: () => ({ style: {}, setAttribute() {}, appendChild() {}, append() {}, addEventListener() {} }),
    createTextNode: () => ({}),
    documentElement: { getAttribute: () => null, style: {} },
    head: { appendChild() {}, append() {} },
    body: { appendChild() {}, append() {} },
    addEventListener(type, cb) {
      if (type === 'DOMContentLoaded' || type === 'load') setTimeout(() => cb(), 0);
    },
    removeEventListener() {},
    currentScript: null,
    readyState: 'complete',
    visibilityState: 'visible',
    hidden: false,
  };
  Object.defineProperty(documentShim, 'cookie', {
    get() {
      return this._cookieStr;
    },
    set(v) {
      this._cookieStr += '; ' + v;
      captured.push(v);
    },
    configurable: true,
  });

  const pageUrl = new URL(url);
  const context = {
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
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    structuredClone,
    performance: { now: () => Date.now(), timing: {}, getEntriesByType: () => [] },
    requestAnimationFrame: (cb) => setTimeout(cb, 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    navigator: {
      userAgent: DEFAULT_UA,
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
    addEventListener(type, cb) {
      if (type === 'load' || type === 'DOMContentLoaded') setTimeout(() => cb(), 0);
    },
    removeEventListener() {},
    dispatchEvent: () => true,
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    localStorage: (() => {
      const data = new Map();
      return {
        getItem: (k) => (data.has(k) ? data.get(k) : null),
        setItem: (k, v) => data.set(k, String(v)),
        removeItem: (k) => data.delete(k),
        clear: () => data.clear(),
        key: (i) => Array.from(data.keys())[i] ?? null,
      };
    })(),
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: {
      protocol: 'https:',
      host: pageUrl.host,
      hostname: pageUrl.hostname,
      href: url,
      origin: pageUrl.origin,
      pathname: pageUrl.pathname,
      search: '',
      hash: '',
      reload() {
        reloadResolve();
      },
      replace() {},
      assign() {},
      toString: () => url,
    },
    document: documentShim,
  };
  // window = context penuh (paritas run-solver.js yang terbukti bekerja).
  context.window = context;
  context.self = context;
  context.globalThis = context;
  context.top = context;
  context.parent = context;
  context.frames = context;

  const sandbox = vm.createContext(context);
  try {
    vm.runInContext(code, sandbox, { filename: 'unisec-ssr-solver.js', timeout: 30_000 });
  } catch (err) {
    if (process.env.POW_DEBUG) {
      writeSync(2, 'VM_ERROR: ' + String(err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err) + '\n');
    }
    return null;
  }

  // Cookie __lucifer_ssr bisa terwujud SETELAH reload() dipanggil (set
  // asynchronous di rantai promise solver) — maka tunggu dengan polling, bukan
  // resolve-on-reload (paritas flat-wait 4s yang terbukti bekerja).
  void reloaded;
  const parseCaptured = () => {
    const parsed = {};
    for (const c of captured) {
      const m = c.match(/^([^=;\s]+)=([^;]*)/);
      if (m) parsed[m[1]] = m[2];
    }
    return parsed;
  };
  const waitStart = Date.now();
  let parsed = {};
  while (Date.now() - waitStart < SOLVER_WAIT_TIMEOUT_MS) {
    await new Promise((r) => setTimeout(r, 150));
    parsed = parseCaptured();
    if (parsed['__lucifer_ssr']) break;
  }
  if (process.env.POW_DEBUG) {
    writeSync(2, 'VM_DEBUG: tunggu=' + (Date.now() - waitStart) + 'ms captured=' + JSON.stringify(captured.map((c) => c.split('=')[0])) + '\n');
  }
  if (!parsed['__lucifer_ssr']) return null;
  return { lucifer: parsed['__lucifer_ssr'], luciferRetry: parsed['__lucifer_ssr_retry'] ?? null };
}

async function fetchOnce(extraCookies) {
  const parts = [...extraCookies];
  const res = await fetch(targetUrl, {
    redirect: 'manual',
    headers: {
      'User-Agent': userAgent,
      'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      ...(parts.length ? { Cookie: parts.join('; ') } : {}),
    },
    signal: AbortSignal.timeout(Math.max(2_000, deadline - Date.now())),
  });
  const setCookies = res.headers.getSetCookie?.() ?? [];
  const body = await res.text();
  return { res, setCookies, body };
}

try {
  let lastBody = '';
  for (let round = 0; round <= MAX_ROUNDS; round++) {
    if (Date.now() > deadline) {
      emit({ ok: false, error: 'TIMEOUT', detail: 'Batas waktu solve PoW terlampaui.' });
    }
    const { res, setCookies, body } = await fetchOnce([]);
    lastBody = body;
    if (!isSsrPowStubHtml(body)) {
      const stillChallenge = /security check|captcha/i.test(body.slice(0, 4000));
      if (stillChallenge) {
        emit({
          ok: false,
          error: 'CHALLENGE_PERSISTENT',
          detail: 'Halaman final masih Security Check (jenis non-PoW).',
        });
      }
      // Halaman final: kirim balik cookie (mis. ssr_pass) untuk cache server.
      const cookiePairs = setCookies
        .filter((c) => c.startsWith('ssr_pass='))
        .map((c) => c.split(';')[0]);
      emit({
        ok: true,
        html: body,
        finalUrl: targetUrl,
        durationMs: Date.now() - startedAt,
        cookies: cookiePairs.map((p) => {
          const eq = p.indexOf('=');
          return { name: p.slice(0, eq), value: p.slice(eq + 1), expires: -1, domain: pageUrlHost() };
        }),
      });
    }

    if (round === MAX_ROUNDS) break;

    const stub = extractSsrStubInfo(body);
    const ssrCookieRaw = setCookies.find((c) => c.startsWith('ssr_challenge='));
    if (!stub || !ssrCookieRaw) {
      emit({ ok: false, error: 'CHALLENGE_PERSISTENT', detail: 'Stub PoW tidak dikenali.' });
    }
    const solverCode = await getSolverScript(stub.solverScriptUrl);
    if (!solverCode) {
      emit({ ok: false, error: 'UNAVAILABLE', detail: 'Script solver tidak dapat diunduh.' });
    }
    const ssrValue = ssrCookieRaw.split(';')[0].replace('ssr_challenge=', '');
    const solved = await runSolverInVm(solverCode, {
      ssrChallengeValue: ssrValue,
      metaConfig: stub.metaConfig,
      url: targetUrl,
    });
    if (!solved) {
      emit({ ok: false, error: 'CHALLENGE_PERSISTENT', detail: 'Solver PoW gagal menghasilkan jawaban.' });
    }

    const extra = [`ssr_challenge=${ssrValue}`, `__lucifer_ssr=${solved.lucifer}`];
    if (solved.luciferRetry) extra.push(`__lucifer_ssr_retry=${solved.luciferRetry}`);
    const round2 = await fetchOnce(extra);
    if (!isSsrPowStubHtml(round2.body)) {
      const stillChallenge = /security check|captcha/i.test(round2.body.slice(0, 4000));
      if (stillChallenge) {
        emit({
          ok: false,
          error: 'CHALLENGE_PERSISTENT',
          detail: 'Halaman final masih Security Check (jenis non-PoW).',
        });
      }
      const cookiePairs = round2.setCookies
        .filter((c) => c.startsWith('ssr_pass='))
        .map((c) => c.split(';')[0]);
      emit({
        ok: true,
        html: round2.body,
        finalUrl: targetUrl,
        durationMs: Date.now() - startedAt,
        cookies: cookiePairs.map((p) => {
          const eq = p.indexOf('=');
          return { name: p.slice(0, eq), value: p.slice(eq + 1), expires: -1, domain: pageUrlHost() };
        }),
      });
    }
    // Masih stub setelah solve — keluar (server menaikkan challenge).
  }
  emit({
    ok: false,
    error: 'CHALLENGE_PERSISTENT',
    detail: 'Masih menerima stub PoW setelah semua ronde.' + (lastBody ? ` (${lastBody.length}B)` : ''),
  });
} catch (err) {
  emit({ ok: false, error: 'NAV_ERROR', detail: String(err && err.message ? err.message : err) });
}

function pageUrlHost() {
  try {
    return new URL(targetUrl).hostname;
  } catch {
    return '';
  }
}
