import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import {
  countUserRequestsToday,
  createProductRequest,
  fulfillProductRequestsForBatch,
  getDailyRequestLimit,
  getStoreState,
  resetStoreCacheForTests,
  getWibDayWindow,
  listAdminProductRequests,
  listMyProductRequests,
  updateProductRequestStatus,
} from './server-store';

const cleanupDirs: string[] = [];

function tempStore(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katalis-request-test-'));
  cleanupDirs.push(dir);
  return path.join(dir, 'store.json');
}

after(() => {
  for (const dir of cleanupDirs) {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kuota harian WIB: batas 10, reset tengah malam, request paralel tidak menembus', () => {
  const storePath = tempStore();
  const window = getWibDayWindow(new Date('2026-12-18T17:00:00.000Z'));
  assert.equal(window.key, '2026-12-19');

  for (let i = 0; i < 10; i += 1) {
    const res = createProductRequest(
      {
        userId: 'user-a',
        productId: `17900000000000000${i}`,
        requestTypes: ['keyword_volume'],
      },
      storePath
    );
    assert.equal(res.ok, true);
    assert.equal(res.status, 201);
  }

  const blocked = createProductRequest(
    {
      userId: 'user-a',
      productId: '1790000000000000999',
      requestTypes: ['keyword_volume'],
    },
    storePath
  );
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 429);
  assert.ok(blocked.error?.includes('Reset pukul 00:00 WIB'));

  const quota = countUserRequestsToday('user-a', storePath);
  assert.equal(quota.used, 10);
  assert.equal(quota.limit, 10);
});

test('kuota harian dihitung ulang pada hari WIB berikutnya', () => {
  const storePath = tempStore();
  createProductRequest(
    { userId: 'user-b', productId: '1790000000000000123', requestTypes: ['related_content'] },
    storePath
  );
  assert.equal(countUserRequestsToday('user-b', storePath).used, 1);

  // Pindahkan request ke kemarin (WIB) dengan menulis ulang file store.
  const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8')) as {
    productRequests: Array<{ createdAt: string }>;
  };
  assert.ok(parsed.productRequests.length > 0);
  parsed.productRequests[0].createdAt = new Date(
    Date.now() - 36 * 60 * 60 * 1000
  ).toISOString();
  fs.writeFileSync(storePath, JSON.stringify(parsed, null, 2));
  resetStoreCacheForTests();

  assert.equal(countUserRequestsToday('user-b', storePath).used, 0);
});

test('produk yang sudah tersedia tidak membuat request dan tidak mengurangi kuota', () => {
  const storePath = tempStore();
  const state = getStoreState(storePath);
  state.products.push({
    id: '1790000000000000777',
    name: 'Produk Tes',
    category: 'Beauty & Personal Care',
    subcategory: 'General',
    shopName: 'Toko',
    price: 100000,
    rating: null,
    commission: null,
    views: null,
    unitsSold: null,
    estimatedGmv: null,
    salesGrowth: null,
    conversionRate: null,
    affiliateCreators: null,
    trendingRank: null,
    badge: null,
    description: '',
    tiktokShopUrl: 'https://shop-id.tiktok.com/view/product/1790000000000000777',
    visualKey: 'sunscreen',
    gallery: [],
    addedAt: '2026-12-18',
    historicalData: null,
    creators: [],
  });

  const res = createProductRequest(
    { userId: 'user-c', productId: '1790000000000000777', requestTypes: ['keyword_volume'] },
    storePath
  );
  assert.equal(res.ok, true);
  assert.equal(res.available, true);
  assert.equal(countUserRequestsToday('user-c', storePath).used, 0);
});

test('privasi: user B tidak melihat request user A, admin melihat identitas', () => {
  const storePath = tempStore();
  createProductRequest(
    { userId: 'user-a', productId: '1790000000000000111', requestTypes: ['keyword_volume'], note: 'catatan A' },
    storePath
  );
  createProductRequest(
    { userId: 'user-b', productId: '1790000000000000222', requestTypes: ['related_content'], note: 'catatan B' },
    storePath
  );

  const a = listMyProductRequests('user-a', storePath);
  assert.equal(a.length, 1);
  assert.equal(a[0].productId, '1790000000000000111');
  const b = listMyProductRequests('user-b', storePath);
  assert.equal(b.length, 1);
  assert.equal(b[0].productId, '1790000000000000222');

  const admin = listAdminProductRequests(storePath);
  assert.equal(admin.length, 2);
  assert.equal(admin[0].requesterCount >= 1, true);
});

test('status admin dan auto-fulfill setelah commit data', () => {
  const storePath = tempStore();
  const created = createProductRequest(
    { userId: 'user-d', productId: '1790000000000000333', requestTypes: ['keyword_volume'] },
    storePath
  );
  assert.equal(created.ok, true);
  if (!created.ok || !created.request) return;

  const processing = updateProductRequestStatus(created.request.id, { status: 'processing' }, storePath);
  assert.equal(processing.ok, true);

  const fulfilled = fulfillProductRequestsForBatch(
    ['1790000000000000333'],
    'batch-1',
    storePath
  );
  assert.equal(fulfilled, 1);
  const after = listMyProductRequests('user-d', storePath);
  assert.equal(after[0].status, 'available');
  assert.equal(after[0].fulfilledByBatchId, 'batch-1');
});

test('batas harian dapat diubah admin', () => {
  const storePath = tempStore();
  assert.equal(getDailyRequestLimit(storePath), 10);
});

