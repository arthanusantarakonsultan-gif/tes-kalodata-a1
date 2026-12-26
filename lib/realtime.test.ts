import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { buildCategoryTreeWithCounts, buildSeedCategoryNodes } from './categories';
import { getSyncBus, createCategoryNode, getWorkspaceSnapshot } from './server-store';

const cleanupDirs: string[] = [];
function tempStore(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katalis-realtime-test-'));
  cleanupDirs.push(dir);
  return path.join(dir, 'store.json');
}

after(() => {
  for (const dir of cleanupDirs) {
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('event realtime bertipe dan bercakupan, tanpa data admin-only', () => {
  const storePath = tempStore();
  const bus = getSyncBus();
  const events: Array<Record<string, unknown>> = [];
  const listener = (event: Record<string, unknown>) => events.push(event);
  bus.on('sync', listener);

  const res = createCategoryNode({ name: 'Kategori Uji Realtime' }, storePath);
  assert.equal(res.ok, true);

  bus.off('sync', listener);

  const event = events.find((e) => e.type === 'catalog_updated');
  assert.ok(event);
  assert.equal(event?.scope, 'categories');
  assert.equal(typeof event?.syncVersion, 'number');
  // Tidak boleh membawa identitas pemohon/catatan internal.
  assert.equal('userId' in (event ?? {}), false);
  assert.equal('adminNote' in (event ?? {}), false);
});

test('pohon kategori menghitung item per kategori dan subkategori', () => {
  const nodes = buildSeedCategoryNodes();
  const beauty = nodes.find((n) => n.name === 'Beauty & Personal Care')!;
  const skincare = nodes.find((n) => n.name === 'Skincare')!;
  const tree = buildCategoryTreeWithCounts(
    nodes,
    {
      videos: [
        { categoryId: beauty.id, subcategoryId: skincare.id },
        { categoryId: beauty.id },
      ],
      products: [{ categoryId: beauty.id }],
      keywords: [{ categoryId: beauty.id }],
    },
    {}
  );
  const group = tree.find((g) => g.main.id === beauty.id)!;
  assert.equal(group.counts.content, 2);
  assert.equal(group.counts.products, 1);
  assert.equal(group.counts.keywords, 1);
  assert.equal(group.counts.total, 4);
  const sub = group.subcategories.find((s) => s.id === skincare.id)!;
  assert.equal(sub.counts.content, 1);
});

test('snapshot workspace hanya memuat kategori aktif', () => {
  const storePath = tempStore();
  const snap = getWorkspaceSnapshot(storePath);
  assert.ok(Array.isArray(snap.categories));
  assert.ok(snap.categories.length > 0);
  for (const category of snap.categories) {
    assert.equal(category.isActive, true);
    assert.equal(category.status, 'active');
  }
});
