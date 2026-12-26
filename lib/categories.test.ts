import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import {
  buildSeedCategoryNodes,
  damerauLevenshtein,
  mapLegacyItemCategory,
  MAX_AUTO_CATEGORIES_PER_BATCH,
  resolveCategoryInTree,
  REVIEW_CATEGORY_LABEL,
  sanitizeCategoryLabel,
  slugifyCategory,
} from './categories';
import { createImportPreviewStaging, commitImportStaging } from './import-service';
import {
  createCategoryNode,
  deleteCategoryNode,
  listCategories,
  mergeCategoryNodes,
  updateCategoryNode,
  upsertCatalogItems,
} from './server-store';
import type { ContentItem } from './types';

const cleanupDirs: string[] = [];

function createTempStorePath(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katalis-cat-test-'));
  cleanupDirs.push(dir);
  return path.join(dir, 'store.json');
}

after(() => {
  for (const d of cleanupDirs) {
    if (d && fs.existsSync(d)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  }
});

describe('Taksonomi 28 Kategori TikTok Shop Indonesia & CRUD Dinamis', () => {
  it('seeds exactly 28 canonical main categories + subcategories with safe sanitization & slugs', () => {
    const nodes = buildSeedCategoryNodes();
    const mains = nodes.filter((n) => n.parentId === null);
    const subs = nodes.filter((n) => n.parentId !== null);
    assert.equal(mains.length, 28);
    assert.ok(subs.length >= 60);

    assert.equal(sanitizeCategoryLabel('  Serum <script> Wajah \n Anti Flek  '), 'Serum script Wajah Anti Flek');
    assert.equal(sanitizeCategoryLabel('A'.repeat(90)).length, 60);
    assert.equal(slugifyCategory('Buku, Majalah & Audio'), 'buku-majalah-audio');
  });

  it('resolves aliases and minor typos via Damerau-Levenshtein fuzzy match', () => {
    const nodes = buildSeedCategoryNodes();
    const aliasHit = resolveCategoryInTree('Beauty & Personal Care', 'Skin Care', nodes);
    assert.equal(aliasHit.matched, true);
    assert.equal(aliasHit.category, 'Beauty & Personal Care');
    assert.equal(aliasHit.subCategory, 'Skincare');
    assert.equal(aliasHit.categoryId, 'cat_beauty-personal-care');
    assert.equal(aliasHit.subcategoryId, 'sub_beauty-personal-care_skincare');

    // Alias Indonesia
    assert.equal(resolveCategoryInTree('kecantikan', undefined, nodes).category, 'Beauty & Personal Care');
    assert.equal(resolveCategoryInTree('hijab', undefined, nodes).category, 'Muslim Fashion');

    // Minor typo (1 transposition) matches fuzzy
    assert.equal(damerauLevenshtein('elketronik', 'elektronik'), 1);
    const fuzzyHit = resolveCategoryInTree('Elketronik', undefined, nodes);
    assert.equal(fuzzyHit.matched, true);
    assert.equal(fuzzyHit.category, 'Phones & Electronics');
  });

  it('migrates legacy 10-category labels cleanly (Fashion -> Perlu Tinjau, Home & Living Air Purifier -> Home Supplies)', () => {
    const fashionRes = mapLegacyItemCategory('Fashion');
    assert.equal(fashionRes.category, REVIEW_CATEGORY_LABEL);

    const beautyRes = mapLegacyItemCategory('Beauty & Skincare');
    assert.equal(beautyRes.category, 'Beauty & Personal Care');

    const purifierRes = mapLegacyItemCategory('Home & Living', '', 'HEPA Air Purifier Kamar');
    assert.equal(purifierRes.category, 'Home Supplies');
  });

  it('supports CRUD, duplicate rejection, rename preserving slug, merge with alias, and delete-to-review', () => {
    const storePath = createTempStorePath();
    const initial = listCategories({ includeHidden: true, includePending: true }, storePath);
    assert.equal(initial.tree.length, 28);

    // Duplicate main name rejected (case-insensitive)
    const dupRes = createCategoryNode({ name: 'kecantikan' }, storePath);
    assert.equal(dupRes.ok, false);

    // Create custom main + sub
    const cMain = createCategoryNode({ name: 'Kriya Nusantara' }, storePath);
    assert.equal(cMain.ok, true);
    if (!cMain.ok) return;
    const origSlug = cMain.category.slug;
    assert.equal(origSlug, 'kriya-nusantara');

    // Insert content item under custom category
    upsertCatalogItems(
      'content',
      [
        {
          id: '7710000000000000001',
          type: 'video',
          caption: 'Tenun ikat viral',
          creatorHandle: '@kriya.id',
          publishedAt: '2026-12-10',
          duration: '00:25',
          durationSeconds: 25,
          label: null,
          source: 'Creator Affiliate',
          category: 'Kriya Nusantara',
          categoryId: cMain.category.id,
          views: 15000,
          likes: 500,
          comments: 20,
          shares: 10,
          engagementRate: 3.53,
          sales: 120,
          estimatedGmv: 12000000,
          productId: '1738327764336346660',
          visualKey: 'video_hijab',
          tiktokUrl: 'https://www.tiktok.com/@kriya.id/video/7710000000000000001',
        } satisfies ContentItem,
      ],
      'typescript',
      'create',
      storePath
    );

    // Rename preserves slug & cascades to content item
    const renamed = updateCategoryNode(cMain.category.id, { name: 'Kerajinan Tangan Lokal' }, storePath);
    assert.equal(renamed.ok, true);
    if (!renamed.ok) return;
    assert.equal(renamed.category.slug, origSlug);

    // Merge into Collectibles -> moves item + adds old name alias
    const merged = mergeCategoryNodes(
      { sourceId: cMain.category.id, targetId: 'cat_collectibles' },
      storePath
    );
    assert.equal(merged.ok, true);
    if (!merged.ok) return;
    assert.equal(merged.movedCount, 1);
    assert.ok((merged.target.aliases ?? []).includes('kerajinan tangan lokal'));

    // Delete category used by item requires reassignToReview=true -> moves to Perlu Tinjau
    const delBlocked = deleteCategoryNode('cat_collectibles', {}, storePath);
    assert.equal(delBlocked.ok, false);

    const delOk = deleteCategoryNode('cat_collectibles', { reassignToReview: true }, storePath);
    assert.equal(delOk.ok, true);
  });

  it('caps auto-created categories at 20 per import batch', async () => {
    const storePath = createTempStorePath();
    const rows = Array.from({ length: MAX_AUTO_CATEGORIES_PER_BATCH + 2 }, (_, i) => ({
      video_id: `7799000000000000${String(i + 10).padStart(2, '0')}`,
      total_sales: 50,
      gmv_idr: 5000000,
      product_id: '1737796693388133506',
      category: `Kategori Eksperimen Unik ${i + 1}`,
    }));

    const prev = await createImportPreviewStaging({
      rawInput: JSON.stringify(rows),
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(prev.ok, true);
    if (!prev.ok) return;

    assert.ok(prev.staging.pendingNewCategories.length > MAX_AUTO_CATEGORIES_PER_BATCH);
    const blocked = commitImportStaging(prev.staging.importId, {
      revision: prev.staging.revision,
      confirmAutoCreateCategories: true,
      actor: 'admin@test',
      storePath,
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.status, 400);
      assert.ok(blocked.error.includes('Maksimal 20'));
    }
  });
});
