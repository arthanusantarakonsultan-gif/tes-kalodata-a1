import fs from 'node:fs';
import path from 'node:path';
import {
  ensurePgSchema,
  getPgPool,
  getPgRowCounts,
  insertImportHistoryTx,
  insertSyncLogsTx,
  isPgConfigured,
  seedCategoriesTx,
  upsertCategoriesTx,
  upsertIdempotencyRecordsTx,
  upsertKeywordsTx,
  upsertMappingProfileTx,
  upsertProductRequestsTx,
  upsertProductsTx,
  upsertProductViewTx,
  upsertStoreMetaTx,
  upsertUsersTx,
  upsertVideosTx,
  withPgTransaction,
} from '../lib/pg-store';
import { buildSeedCategoryNodes } from '../lib/categories';
import type { PersistedStoreState } from '../lib/server-store';

interface CliOptions {
  dryRun: boolean;
  backup: boolean;
  rollback: boolean;
  jsonPath: string;
}

function parseCliArgs(argv: string[]): CliOptions {
  const defaultJson = path.resolve(process.cwd(), '.data', 'katalis-store.json');
  let jsonPath = defaultJson;
  let dryRun = false;
  let backup = false;
  let rollback = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') dryRun = true;
    else if (arg === '--backup') backup = true;
    else if (arg === '--rollback') rollback = true;
    else if (arg === '--json' && argv[i + 1]) {
      jsonPath = path.resolve(process.cwd(), argv[i + 1]);
      i += 1;
    }
  }
  return { dryRun, backup, rollback, jsonPath };
}

export async function runMigrationCli(argv: string[]): Promise<{
  ok: boolean;
  dryRun: boolean;
  sourceCounts: Record<string, number>;
  pgCounts?: Record<string, number>;
  backupPath?: string;
  message: string;
}> {
  const opts = parseCliArgs(argv);

  if (!fs.existsSync(opts.jsonPath)) {
    return {
      ok: false,
      dryRun: opts.dryRun,
      sourceCounts: {},
      message: `File JSON sumber tidak ditemukan: ${opts.jsonPath}`,
    };
  }

  const raw = fs.readFileSync(opts.jsonPath, 'utf8');
  const parsed = JSON.parse(raw) as Partial<PersistedStoreState>;
  const state: PersistedStoreState = {
    adminCredentialHash: parsed.adminCredentialHash ?? null,
    adminTokenVersion: parsed.adminTokenVersion ?? 1,
    categories:
      Array.isArray(parsed.categories) && parsed.categories.length > 0
        ? parsed.categories
        : buildSeedCategoryNodes(),
    users: Array.isArray(parsed.users) ? parsed.users : [],
    videos: Array.isArray(parsed.videos) ? parsed.videos : [],
    products: Array.isArray(parsed.products) ? parsed.products : [],
    keywords: Array.isArray(parsed.keywords) ? parsed.keywords : [],
    productViewRecords:
      parsed.productViewRecords && typeof parsed.productViewRecords === 'object'
        ? parsed.productViewRecords
        : {},
    syncLogs: Array.isArray(parsed.syncLogs) ? parsed.syncLogs : [],
    mappingProfiles:
      parsed.mappingProfiles && typeof parsed.mappingProfiles === 'object'
        ? parsed.mappingProfiles
        : {},
    importHistory: Array.isArray(parsed.importHistory)
      ? parsed.importHistory
      : [],
    idempotencyRecords:
      parsed.idempotencyRecords && typeof parsed.idempotencyRecords === 'object'
        ? parsed.idempotencyRecords
        : {},
    productRequests: Array.isArray(parsed.productRequests)
      ? parsed.productRequests
      : [],
    settings: {
      dailyProductRequestLimit:
        typeof parsed.settings?.dailyProductRequestLimit === 'number' &&
        parsed.settings.dailyProductRequestLimit > 0
          ? parsed.settings.dailyProductRequestLimit
          : 10,
    },
    syncVersion: typeof parsed.syncVersion === 'number' ? parsed.syncVersion : 1,
    updatedAt: parsed.updatedAt ?? new Date().toISOString(),
  };

  const sourceCounts = {
    categories: state.categories.length,
    users: state.users.length,
    usersWithSecretKeyEnc: state.users.filter((u) => Boolean(u.secretKeyEnc)).length,
    videos: state.videos.length,
    products: state.products.length,
    keywords: state.keywords.length,
    productViewRecords: Object.keys(state.productViewRecords).length,
    productRequests: state.productRequests.length,
    mappingProfiles: Object.keys(state.mappingProfiles).length,
    importHistory: state.importHistory.length,
    syncLogs: state.syncLogs.length,
    idempotencyRecords: Object.keys(state.idempotencyRecords).length,
  };

  let backupPath: string | undefined;
  if (opts.backup && !opts.dryRun) {
    backupPath = `${opts.jsonPath}.bak.${Date.now()}`;
    fs.copyFileSync(opts.jsonPath, backupPath);
  }

  if (opts.dryRun) {
    return {
      ok: true,
      dryRun: true,
      sourceCounts,
      message: `Dry-run migrasi siap: ${sourceCounts.users} klien (${sourceCounts.usersWithSecretKeyEnc} dengan secretKeyEnc), ${sourceCounts.videos} konten, ${sourceCounts.products} produk, ${sourceCounts.keywords} keyword, ${sourceCounts.productViewRecords} product-view, ${sourceCounts.productRequests} request produk, ${sourceCounts.importHistory} riwayat impor, ${sourceCounts.syncLogs} log, ${sourceCounts.idempotencyRecords} idempotency.`,
    };
  }

  if (!isPgConfigured()) {
    return {
      ok: false,
      dryRun: false,
      sourceCounts,
      backupPath,
      message: 'DATABASE_URL belum diatur. Gunakan --dry-run atau atur DATABASE_URL terlebih dahulu.',
    };
  }

  if (opts.rollback) {
    await ensurePgSchema();
    await withPgTransaction(async (client) => {
      await client.query(
        'TRUNCATE TABLE users, videos, products, keywords, product_view_records, product_requests, mapping_profiles, import_history, sync_logs, idempotency_records'
      );
    });
    return {
      ok: true,
      dryRun: false,
      sourceCounts,
      backupPath,
      message: 'Rollback selesai: tabel PostgreSQL telah dibersihkan (store_meta & categories dipertahankan).',
    };
  }

  await ensurePgSchema();
  await withPgTransaction(async (client) => {
    const existingMetaRes = await client.query<{
      admin_token_version: number;
      sync_version: number;
      settings: Record<string, unknown> | null;
    }>(
      'SELECT admin_token_version, sync_version, settings FROM store_meta WHERE id = 1 FOR UPDATE'
    );
    const existingMeta = existingMetaRes.rows[0];
    await upsertStoreMetaTx(client, {
      adminCredentialHash: state.adminCredentialHash,
      adminTokenVersion: Math.max(
        Number(existingMeta?.admin_token_version ?? 1),
        state.adminTokenVersion
      ),
      syncVersion: Math.max(Number(existingMeta?.sync_version ?? 1), state.syncVersion),
      dailyProductRequestLimit: state.settings.dailyProductRequestLimit,
      settings: {
        ...(existingMeta?.settings ?? {}),
        ...state.settings,
      },
      updatedAt: new Date().toISOString(),
      preserveExistingHash: true,
    });

    await seedCategoriesTx(client);
    await upsertCategoriesTx(client, state.categories);
    const validCategoryIds = new Set(state.categories.map((c) => c.id));
    await upsertUsersTx(client, state.users);
    await upsertVideosTx(client, state.videos, validCategoryIds);
    await upsertProductsTx(client, state.products, validCategoryIds);
    await upsertKeywordsTx(client, state.keywords, validCategoryIds);
    await upsertProductViewTx(client, Object.values(state.productViewRecords));
    await upsertProductRequestsTx(client, state.productRequests);

    for (const profile of Object.values(state.mappingProfiles)) {
      await upsertMappingProfileTx(client, profile);
    }
    for (const h of state.importHistory) {
      await insertImportHistoryTx(client, h);
    }
    await insertSyncLogsTx(client, state.syncLogs);
    await upsertIdempotencyRecordsTx(client, state.idempotencyRecords);
  });

  const pgCounts = await getPgRowCounts();
  return {
    ok: true,
    dryRun: false,
    sourceCounts,
    pgCounts,
    backupPath,
    message: 'Migrasi JSON ke PostgreSQL selesai dan jumlah baris diverifikasi.',
  };
}

const isDirectMain =
  typeof process !== 'undefined' &&
  process.argv[1]?.includes('migrate-json-to-pg');

if (isDirectMain) {
  runMigrationCli(process.argv.slice(2))
    .then(async (res) => {
      console.log(JSON.stringify(res, null, 2));
      if (isPgConfigured()) {
        await getPgPool().end().catch(() => {});
      }
      process.exit(res.ok ? 0 : 1);
    })
    .catch((err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    });
}
