import {
  ensurePgSchemaOnce,
  getPgRowCounts,
  isPgConfigured,
} from './pg-store';
import {
  assertStoreConfigurationReady,
  getCatalogStateSnapshot,
  isProductionRuntime,
} from './server-store';

export type ActiveStorageBackend = 'postgres' | 'json-dev';

export interface StorageBackendStatus {
  backend: ActiveStorageBackend;
  pgConfigured: boolean;
  productionMode: boolean;
  ready: boolean;
  message: string;
}

export function getStorageBackendStatus(storePath?: string): StorageBackendStatus {
  const pgConfigured = isPgConfigured();
  const productionMode = isProductionRuntime();

  if (pgConfigured) {
    return {
      backend: 'postgres',
      pgConfigured: true,
      productionMode,
      ready: true,
      message: 'PostgreSQL aktif sebagai sumber data utama melalui DATABASE_URL.',
    };
  }

  try {
    assertStoreConfigurationReady(storePath);
    return {
      backend: 'json-dev',
      pgConfigured: false,
      productionMode,
      ready: true,
      message: 'Mode pengembangan memakai store JSON lokal terisolasi (DATABASE_URL kosong).',
    };
  } catch (err) {
    return {
      backend: 'json-dev',
      pgConfigured: false,
      productionMode,
      ready: false,
      message:
        err instanceof Error
          ? err.message
          : 'Konfigurasi database produksi belum siap.',
    };
  }
}

export async function verifyPersistenceConnectivity(): Promise<{
  ok: boolean;
  backend: ActiveStorageBackend;
  counts?: Record<string, number>;
  error?: string;
}> {
  const status = getStorageBackendStatus();
  if (!status.ready) {
    return { ok: false, backend: status.backend, error: status.message };
  }

  if (status.backend === 'postgres') {
    try {
      await ensurePgSchemaOnce();
      const counts = await getPgRowCounts();
      return { ok: true, backend: 'postgres', counts };
    } catch (err) {
      return {
        ok: false,
        backend: 'postgres',
        error: err instanceof Error ? err.message : 'Koneksi PostgreSQL gagal.',
      };
    }
  }

  const snap = getCatalogStateSnapshot();
  return {
    ok: true,
    backend: 'json-dev',
    counts: {
      categories: snap.categories.length,
      videos: snap.videos.length,
      products: snap.products.length,
      keywords: snap.keywords.length,
      productViewRecords: Object.keys(snap.productViewRecords).length,
      mappingProfiles: Object.keys(snap.mappingProfiles).length,
      importHistory: snap.importHistory.length,
    },
  };
}
