/**
 * Skrip migrasi idempoten dari file JSON lokal (.data/store.json) ke Cloud Firestore.
 * Jalankan secara manual:
 *   npx tsx scripts/migrate-to-firestore.ts [path/to/store.json]
 *
 * Aman dijalankan berulang kali: setiap dokumen ditulis dengan ID deterministik dan merge: true.
 */
import fs from 'node:fs';
import path from 'node:path';
import { getAdminDb } from '../lib/firebase-admin';
import { COLLECTIONS, MAX_BATCH_WRITES, SYSTEM_META_DOC_ID } from '../lib/firestore-store';
interface LegacyStoreSnapshot {
  categories?: unknown[];
  videos?: unknown[];
  products?: unknown[];
  keywords?: unknown[];
  productViewRecords?: Record<string, unknown>;
  users?: Array<{ id: string; secretKeyFingerprint?: string; createdAt?: string; [k: string]: unknown }>;
  mappingProfiles?: Record<string, unknown>;
  importHistory?: unknown[];
  productRequests?: unknown[];
  syncVersion?: number;
  dailyProductRequestLimit?: number;
}

function sanitizeId(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_.\-]/g, '_').slice(0, 120);
}

async function writeChunked(ops: Array<(batch: FirebaseFirestore.WriteBatch) => void>) {
  const db = getAdminDb();
  for (let i = 0; i < ops.length; i += MAX_BATCH_WRITES) {
    const chunk = ops.slice(i, i + MAX_BATCH_WRITES);
    const batch = db.batch();
    for (const op of chunk) op(batch);
    await batch.commit();
  }
}

async function main() {
  const sourcePath = path.resolve(
    process.cwd(),
    process.argv[2] || process.env.KATALIS_STORE_PATH || '.data/store.json'
  );
  if (!fs.existsSync(sourcePath)) {
    console.log(`[migrate] File sumber tidak ditemukan: ${sourcePath}. Tidak ada data untuk dimigrasikan.`);
    return;
  }

  const raw = fs.readFileSync(sourcePath, 'utf8');
  const data = JSON.parse(raw) as LegacyStoreSnapshot;
  const db = getAdminDb();
  const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
  const counts: Record<string, number> = {};

  const pushDocs = (col: string, items: Array<Record<string, unknown>>, idField: string) => {
    let c = 0;
    for (const item of items) {
      const id = sanitizeId(String(item[idField] ?? ''));
      if (!id) continue;
      ops.push((b) => b.set(db.collection(col).doc(id), item, { merge: true }));
      c += 1;
    }
    counts[col] = c;
  };

  if (Array.isArray(data.categories)) pushDocs(COLLECTIONS.categories, data.categories as unknown as Array<Record<string, unknown>>, 'id');
  if (Array.isArray(data.videos)) pushDocs(COLLECTIONS.videos, data.videos as unknown as Array<Record<string, unknown>>, 'id');
  if (Array.isArray(data.products)) pushDocs(COLLECTIONS.products, data.products as unknown as Array<Record<string, unknown>>, 'id');
  if (Array.isArray(data.keywords)) pushDocs(COLLECTIONS.keywords, data.keywords as unknown as Array<Record<string, unknown>>, 'id');
  if (data.productViewRecords && typeof data.productViewRecords === 'object') {
    pushDocs(
      COLLECTIONS.productViews,
      Object.values(data.productViewRecords) as unknown as Array<Record<string, unknown>>,
      'product_id'
    );
  }
  if (Array.isArray(data.users)) {
    let licCount = 0;
    for (const u of data.users) {
      const id = sanitizeId(u.id);
      if (!id) continue;
      ops.push((b) =>
        b.set(
          db.collection(COLLECTIONS.licenses).doc(id),
          { ...u, boundUid: null, boundEmail: null },
          { merge: true }
        )
      );
      const fp = u.secretKeyFingerprint;
      if (fp) {
        ops.push((b) =>
          b.set(
            db.collection(COLLECTIONS.keyFingerprints).doc(fp),
            { licenseId: id, createdAt: u.createdAt || new Date().toISOString() },
            { merge: true }
          )
        );
      }
      licCount += 1;
    }
    counts[COLLECTIONS.licenses] = licCount;
  }
  if (data.mappingProfiles && typeof data.mappingProfiles === 'object') {
    pushDocs(
      COLLECTIONS.mappingProfiles,
      Object.values(data.mappingProfiles) as unknown as Array<Record<string, unknown>>,
      'profileKey'
    );
  }
  if (Array.isArray(data.importHistory)) pushDocs(COLLECTIONS.importHistory, data.importHistory as unknown as Array<Record<string, unknown>>, 'id');
  if (Array.isArray(data.productRequests)) pushDocs(COLLECTIONS.productRequests, data.productRequests as unknown as Array<Record<string, unknown>>, 'id');

  ops.push((b) =>
    b.set(
      db.collection(COLLECTIONS.system).doc(SYSTEM_META_DOC_ID),
      {
        syncVersion: Math.max(1, Number(data.syncVersion ?? 1)),
        dailyProductRequestLimit: Math.max(1, Number(data.dailyProductRequestLimit ?? 10)),
        updatedAt: new Date().toISOString(),
        lastScope: 'all',
        lastEventType: 'catalog_updated',
      },
      { merge: true }
    )
  );

  await writeChunked(ops);
  console.log('[migrate] Migrasi idempoten selesai:', counts);
}

main().catch((err) => {
  console.error('[migrate] Gagal migrasi ke Firestore:', err);
  process.exit(1);
});
