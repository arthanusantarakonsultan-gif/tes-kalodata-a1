// Test untuk jalur live Product View: deteksi SSR challenge marketplace,
// ekstraksi dari halaman hasil render browser (fixture nyata), dan
// penyimpanan hasil live ke katalog (cache + fallback stale).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  extractProductViewFromHtml,
  isMarketplaceChallengeHtml,
  parseProductInput,
} from './product-view-service';
import {
  looksLikeRealProductPage,
  closeSharedBrowserForTests,
} from './product-browser';
import { fetchProductViewLive } from './product-fetcher';
import {
  buildFallbackProductViewData,
  getProductViewEntry,
  saveProductViewEntryFromLive,
  resetStoreCacheForTests,
} from './server-store';

const FIXTURE_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'tests',
  'fixtures',
  'pdp-real-sample.html'
);

// Stub halaman SSR challenge Tokopedia persis seperti respons aslinya
// (HTTP 200, ~700 byte, tanpa konten produk).
const SSR_CHALLENGE_STUB = `<!doctype html>
<html>
  <head>
    <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
    <meta name="robots" content="noindex, nofollow">
    <meta
      name="ssr-challenge-config"
      content="eyJ2ZXJzaW9uIjoxLCJzZWVkIjoiOTA2MzQ1NzY5NTIxY2M1MThkNDk4ZTNmOWIyNWYwN2RkNTcwMjBlYiIsInBvdyI6eyJhbGciOiJzaGEyNTYtbGVhZGluZy16ZXJvLXYxIiwiZGlmZmljdWx0eSI6MTJ9fQ"
    >
    <script
      charset="utf-8"
      src="https://sf16-website-login.neutral.ttwstatic.com/obj/tiktok_web_login_static/oec/unisec/ssr/1.0.0.10/sg/index.js"
    ></script>
  </head>
  <body></body>
</html>`;

test('parseProductInput menerima bentuk URL /pdp/<id> milik Tokopedia Shop', () => {
  const parsed = parseProductInput('https://shop-id.tokopedia.com/pdp/1738843871477400700');
  assert.equal(parsed.kind, 'url');
  assert.equal(parsed.productId, '1738843871477400700');
  assert.equal(parsed.extractedUrl, 'https://shop-id.tokopedia.com/pdp/1738843871477400700');
});

test('isMarketplaceChallengeHtml mendeteksi stub SSR challenge Tokopedia (HTTP 200 tanpa konten)', () => {
  assert.equal(isMarketplaceChallengeHtml(SSR_CHALLENGE_STUB), true);
  assert.equal(isMarketplaceChallengeHtml(''), true);
  assert.equal(
    isMarketplaceChallengeHtml('<html><head><title>Security Check</title></head></html>'),
    true
  );
});

test('looksLikeRealProductPage menolak stub challenge dan menerima halaman PDP utuh', () => {
  assert.equal(looksLikeRealProductPage(SSR_CHALLENGE_STUB), false);
  assert.equal(looksLikeRealProductPage(''), false);
  assert.equal(looksLikeRealProductPage('<html><title>Security Check</title></html>'), false);

  const realHtml = readFileSync(FIXTURE_PATH, 'utf8');
  assert.equal(looksLikeRealProductPage(realHtml), true);
});

test('extractProductViewFromHtml mengekstrak data lengkap dari halaman PDP hasil render browser', () => {
  assert.equal(
    extractProductViewFromHtml(
      SSR_CHALLENGE_STUB,
      '1738843871477400700',
      'https://shop-id.tokopedia.com/pdp/1738843871477400700'
    ),
    null,
    'stub challenge tidak boleh menghasilkan data produk'
  );

  const realHtml = readFileSync(FIXTURE_PATH, 'utf8');
  const data = extractProductViewFromHtml(
    realHtml,
    '1738843871477400700',
    'https://shop-id.tokopedia.com/pdp/1738843871477400700'
  );
  assert.ok(data, 'halaman nyata harus menghasilkan data produk');
  assert.equal(data.extractionSource, 'loaderData');
  assert.equal(data.platform, 'tokopedia_shop');
  assert.ok(data.title.includes('Micellar Water'), `judul tak terduga: ${data.title}`);
  // Nilai harga/sales berubah setiap hari di marketplace — validasi bentuk dan
  // konsistensi, bukan angka statis.
  assert.match(data.price.realPrice, /^Rp[\d.]+$/);
  if (data.price.originalPrice !== undefined) {
    assert.match(data.price.originalPrice, /^Rp[\d.]+$/);
  }
  if (data.soldCount !== null) {
    assert.ok(Number.isInteger(data.soldCount) && data.soldCount >= 0);
  }
  if (data.rating !== null) {
    assert.ok(data.rating >= 0 && data.rating <= 5);
  }
  assert.ok(data.images.length >= 1);
  assert.ok(data.seller && data.seller.name.length > 0);
  assert.ok(data.categories.length >= 2);
  assert.ok(data.skus.length >= 1);
});

test('fetchProductViewLive mengembalikan ACCESS_RESTRICTED yang akurat saat marketplace memicu SSR challenge dan browser tidak tersedia', async () => {
  const originalFetch = globalThis.fetch;
  const originalDisable = process.env.KATALIS_DISABLE_BROWSER_RENDER;
  const originalChromium = process.env.KATALIS_CHROMIUM_PATH;

  process.env.KATALIS_DISABLE_BROWSER_RENDER = '1';
  delete process.env.KATALIS_CHROMIUM_PATH;
  await closeSharedBrowserForTests();

  globalThis.fetch = (async () =>
    new Response(SSR_CHALLENGE_STUB, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    })) as typeof fetch;

  try {
    const result = await fetchProductViewLive(
      'https://shop-id.tokopedia.com/pdp/1738843871477400700'
    );
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.code, 'ACCESS_RESTRICTED');
      assert.equal(result.status, 502);
      // Pesan harus menjelaskan bahwa semua jalur (termasuk ladder PoW
      // gigih) sudah dicoba dan menyebut opsi data katalog tersimpan.
      assert.ok(result.error.includes('dibatasi ketat'));
      assert.ok(result.error.includes('katalog'));
    }
  } finally {
    globalThis.fetch = originalFetch;
    if (originalDisable === undefined) delete process.env.KATALIS_DISABLE_BROWSER_RENDER;
    else process.env.KATALIS_DISABLE_BROWSER_RENDER = originalDisable;
    if (originalChromium === undefined) delete process.env.KATALIS_CHROMIUM_PATH;
    else process.env.KATALIS_CHROMIUM_PATH = originalChromium;
    await closeSharedBrowserForTests();
  }
});

test('fetchProductViewLive tetap sukses saat marketplace mengirim halaman utuh tanpa challenge', async () => {
  const originalFetch = globalThis.fetch;
  const realHtml = readFileSync(FIXTURE_PATH, 'utf8');

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    // Redirect DNS/redirect manual chain: balaskan halaman utuh untuk
    // semua kandidat yang diizinkan kebijakan domain.
    assert.ok(
      url.includes('tokopedia.com') || url.includes('tiktok.com'),
      `URL tidak terduga: ${url}`
    );
    return new Response(realHtml, {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }) as typeof fetch;

  try {
    // Matikan browser agar fase fallback tidak menyala (tidak diperlukan).
    process.env.KATALIS_DISABLE_BROWSER_RENDER = '1';
    await closeSharedBrowserForTests();

    const result = await fetchProductViewLive(
      'https://shop-id.tokopedia.com/pdp/1738843871477400700'
    );
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.ok(result.data.title.includes('Micellar Water'));
      assert.match(result.data.price.realPrice, /^Rp[\d.]+$/);
    }
  } finally {
    delete process.env.KATALIS_DISABLE_BROWSER_RENDER;
    globalThis.fetch = originalFetch;
    await closeSharedBrowserForTests();
  }
});

test('saveProductViewEntryFromLive menyimpan cache katalog dan fallback stale tetap bisa dibangun', () => {
  const realHtml = readFileSync(FIXTURE_PATH, 'utf8');
  const data = extractProductViewFromHtml(
    realHtml,
    '1738843871477400700',
    'https://shop-id.tokopedia.com/pdp/1738843871477400700'
  );
  assert.ok(data);

  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'katalis-pv-test-'));
  const storePath = path.join(tmpDir, 'store.json');
  resetStoreCacheForTests();

  try {
    const saved = saveProductViewEntryFromLive(data, storePath);
    assert.equal(saved.ok, true);

    const expectedHarga = Number(data.price.realPrice.replace(/[^\d]/g, ''));
    const entry = getProductViewEntry('1738843871477400700', storePath);
    assert.ok(entry, 'entry harus tersimpan di katalog');
    assert.equal(entry.campaign.harga_idr, expectedHarga);
    assert.equal(entry.campaign.total_sales, data.soldCount ?? 0);
    assert.ok(entry.campaign.kategori.length > 0);
    assert.ok(entry.customProductView?.title?.includes('Micellar Water'));

    const fallback = buildFallbackProductViewData(entry, storePath);
    assert.ok(fallback.title.includes('Micellar Water'));
    assert.equal(fallback.price.realPrice, `Rp${expectedHarga.toLocaleString('id-ID')}`);
    assert.equal(fallback.soldCount, data.soldCount ?? 0);
    assert.ok(fallback.images.length >= 1);
  } finally {
    resetStoreCacheForTests();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
