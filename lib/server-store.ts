import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  computeLookupFingerprint,
  computeRemainingDays,
  generateClientSecretKey,
  getAdminEmails,
  getVaultSecret,
  hashSecret,
  isAdminEmail,
  isValidEmail,
  isValidPhone,
  maskSecretKey,
  normalizeEmail,
  normalizePhone,
  sanitizeUserForAdmin,
  validateSecretKeyStrength,
  verifyConstantTimeDigest,
  verifyLicenseSecretStrictly,
  verifySecretHash,
} from './auth';
import {
  buildCategoryTreeWithCounts,
  buildSeedCategoryNodes,
  mapLegacyItemCategory,
  resolveCategoryInTree,
  REVIEW_CATEGORY_LABEL,
  sanitizeCategoryLabel,
  slugifyCategory,
} from './categories';
import type {
  AdminCatalogSection,
  AffiliateCampaignProduct,
  CategoryNode,
  CategoryStatus,
  ClientKeyMode,
  ContentItem,
  ImportBatchStaging,
  ImportHistoryEntry,
  KeywordItem,
  MappingProfile,
  PendingAutoCategoryProposal,
  ProductItem,
  ProductViewCatalogEntry,
  ProductViewData,
  PublicUserRecord,
  RegisteredUserInternal,
  SyncLogEntry,
  ProductRequest,
  ProductRequestType,
} from './types';
import {
  fetchAndStoreThumbnail,
  fetchOEmbedThumbnail,
  runWithConcurrency,
} from './thumbnails';
import { isPgConfigured, notifyPgSync } from './pg-store';
import { openSecret, sealSecret } from './key-vault';
import { getThumbnailStorage } from './thumbnails';

export interface IdempotencyRecord {
  action: string;
  resourceId: string;
  status: number;
  createdAt: string;
}

export interface PersistedStoreState {
  adminCredentialHash: string | null;
  adminTokenVersion: number;
  categories: CategoryNode[];
  users: RegisteredUserInternal[];
  videos: ContentItem[];
  products: ProductItem[];
  keywords: KeywordItem[];
  productViewRecords: Record<string, ProductViewCatalogEntry>;
  syncLogs: SyncLogEntry[];
  mappingProfiles: Record<string, MappingProfile>;
  importHistory: ImportHistoryEntry[];
  idempotencyRecords: Record<string, IdempotencyRecord>;
  productRequests: ProductRequest[];
  settings: {
    dailyProductRequestLimit: number;
  };
  syncVersion: number;
  updatedAt: string;
}

export interface SyncBusEvent {
  type: 'catalog_updated' | 'admin_updated' | 'session_invalidated' | 'request_updated';
  syncVersion: number;
  section?: AdminCatalogSection | 'users' | 'bulk-import' | 'categories' | 'thumbnails';
  scope?: 'content' | 'products' | 'keywords' | 'categories' | 'product_view' | 'all';
  ids?: string[];
  userId?: string;
  timestamp: string;
}

const DEFAULT_STORE_PATH = path.resolve(
  process.cwd(),
  '.data',
  'katalis-store.json'
);

export interface PgTxContext {
  draft: PersistedStoreState;
  dirty: boolean;
  events: SyncBusEvent[];
}

declare global {
  var __katalisStoreCache: PersistedStoreState | undefined;
  var __katalisStorePath: string | undefined;
  var __katalisStoreMtimeMs: number | undefined;
  var __katalisPgLoadedSyncVersion: number | undefined;
  var __katalisPgLoadedAdminTv: number | undefined;
  var __katalisSyncBus: EventEmitter | undefined;
  var __katalisStagingStore: Map<string, ImportBatchStaging> | undefined;
  var __katalisPgTxAls: AsyncLocalStorage<PgTxContext> | undefined;
}

export function getPgTxAls(): AsyncLocalStorage<PgTxContext> {
  if (!globalThis.__katalisPgTxAls) {
    globalThis.__katalisPgTxAls = new AsyncLocalStorage<PgTxContext>();
  }
  return globalThis.__katalisPgTxAls;
}

export function setHydratedPgState(state: PersistedStoreState): void {
  globalThis.__katalisStoreCache = state;
  globalThis.__katalisStorePath = DEFAULT_STORE_PATH;
  globalThis.__katalisStoreMtimeMs = undefined;
  globalThis.__katalisPgLoadedSyncVersion = state.syncVersion;
  globalThis.__katalisPgLoadedAdminTv = state.adminTokenVersion;
}

export function getHydratedPgMeta(): {
  hasCache: boolean;
  syncVersion: number;
  adminTokenVersion: number;
} {
  return {
    hasCache:
      Boolean(globalThis.__katalisStoreCache) &&
      globalThis.__katalisStorePath === DEFAULT_STORE_PATH,
    syncVersion: globalThis.__katalisPgLoadedSyncVersion ?? -1,
    adminTokenVersion: globalThis.__katalisPgLoadedAdminTv ?? -1,
  };
}

export function buildSeedStoreState(): PersistedStoreState {
  return buildSeedState();
}

export function runSeedAndMigrateOnState(state: PersistedStoreState): boolean {
  return ensureCategoriesSeededAndMigrated(state);
}

export function getDefaultStorePath(): string {
  return DEFAULT_STORE_PATH;
}

export function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  );
}

export function assertStoreConfigurationReady(
  storePath = DEFAULT_STORE_PATH
): void {
  if (!isProductionRuntime()) return;
  const isCustomTestPath = storePath !== DEFAULT_STORE_PATH;
  if (isCustomTestPath) return;

  // Validate signing secret fails closed in production
  getVaultSecret();

  const hasDb = Boolean(process.env.DATABASE_URL?.trim());
  const allowJsonProd = process.env.KATALIS_ALLOW_JSON_IN_PROD === 'true';
  if (!hasDb && !allowJsonProd) {
    throw new Error(
      'Konfigurasi produksi tidak valid: DATABASE_URL wajib diatur di NODE_ENV=production.'
    );
  }
}

export function getSyncBus(): EventEmitter {
  if (!globalThis.__katalisSyncBus) {
    const bus = new EventEmitter();
    bus.setMaxListeners(100);
    globalThis.__katalisSyncBus = bus;
  }
  return globalThis.__katalisSyncBus;
}

function ensureCategoriesSeededAndMigrated(state: PersistedStoreState): boolean {
  let changed = false;
  if (!Array.isArray(state.categories)) {
    state.categories = [];
    changed = true;
  }

  // Idempotently insert missing seed categories without overwriting existing admin edits
  const seedNodes = buildSeedCategoryNodes();
  const existingById = new Set(state.categories.map((c) => c.id));
  const existingSlugKeys = new Set(
    state.categories.map((c) => `${c.parentId ?? 'root'}::${c.slug}`)
  );

  for (const seed of seedNodes) {
    const slugKey = `${seed.parentId ?? 'root'}::${seed.slug}`;
    if (!existingById.has(seed.id) && !existingSlugKeys.has(slugKey)) {
      state.categories.push(seed);
      existingById.add(seed.id);
      existingSlugKeys.add(slugKey);
      changed = true;
    }
  }

  // Idempotently migrate legacy 10-category names on videos, products, keywords, productViewRecords
  for (const v of state.videos) {
    const mapped = mapLegacyItemCategory(v.category, v.subCategory, v.caption);
    if (mapped.migrated) {
      v.category = mapped.category;
      if (mapped.subCategory && !v.subCategory) v.subCategory = mapped.subCategory;
      if (mapped.categoryId && !v.categoryId) v.categoryId = mapped.categoryId;
      changed = true;
    } else if (!v.categoryId) {
      const resolved = resolveCategoryInTree(v.category, v.subCategory, state.categories);
      if (resolved.matched && resolved.categoryId) {
        v.categoryId = resolved.categoryId;
        if (resolved.subcategoryId) v.subcategoryId = resolved.subcategoryId;
        changed = true;
      }
    }
  }

  for (const p of state.products) {
    const mapped = mapLegacyItemCategory(p.category, p.subCategory || p.subcategory, p.name);
    if (mapped.migrated) {
      p.category = mapped.category;
      if (mapped.subCategory && !p.subCategory) p.subCategory = mapped.subCategory;
      if (mapped.categoryId && !p.categoryId) p.categoryId = mapped.categoryId;
      changed = true;
    } else if (!p.categoryId) {
      const resolved = resolveCategoryInTree(p.category, p.subCategory || p.subcategory, state.categories);
      if (resolved.matched && resolved.categoryId) {
        p.categoryId = resolved.categoryId;
        if (resolved.subcategoryId) p.subcategoryId = resolved.subcategoryId;
        changed = true;
      }
    }
  }

  for (const k of state.keywords) {
    if (k.category) {
      const mapped = mapLegacyItemCategory(k.category, k.subCategory, k.keyword);
      if (mapped.migrated) {
        k.category = mapped.category;
        if (mapped.categoryId && !k.categoryId) k.categoryId = mapped.categoryId;
        changed = true;
      }
    }
  }

  for (const pv of Object.values(state.productViewRecords)) {
    if (pv?.campaign?.kategori) {
      const mapped = mapLegacyItemCategory(
        pv.campaign.kategori,
        pv.campaign.subCategory,
        pv.campaign.analisis
      );
      if (mapped.migrated) {
        pv.campaign.kategori = mapped.category;
        changed = true;
      }
    }
  }

  return changed;
}

// Store baru selalu mulai dari keadaan kosong: admin mengisi data riil
// melalui alur impor/panel admin. Hanya taksonomi kategori yang di-seed.
function buildSeedState(): PersistedStoreState {
  const state: PersistedStoreState = {
    adminCredentialHash: null,
    adminTokenVersion: 1,
    categories: buildSeedCategoryNodes(),
    users: [],
    videos: [],
    products: [],
    keywords: [],
    productViewRecords: {},
    syncLogs: [],
    mappingProfiles: {},
    importHistory: [],
    idempotencyRecords: {},
    productRequests: [],
    settings: { dailyProductRequestLimit: 10 },
    syncVersion: 1,
    updatedAt: new Date().toISOString(),
  };
  ensureCategoriesSeededAndMigrated(state);
  return state;
}

function writeStoreAtomic(state: PersistedStoreState, storePath: string): void {
  const tx = getPgTxAls().getStore();
  if (tx && storePath === DEFAULT_STORE_PATH) {
    tx.dirty = true;
    return;
  }
  if (isPgConfigured() && storePath === DEFAULT_STORE_PATH) {
    // Jangan tulis ke file JSON saat PostgreSQL aktif; pemanggil wajib memakai transaksi PG.
    throw new Error(
      'Penulisan langsung ke file JSON dinonaktifkan saat DATABASE_URL (PostgreSQL) aktif.'
    );
  }
  const dir = path.dirname(storePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const tmpPath = `${storePath}.tmp.${process.pid}.${Date.now()}.${crypto.randomBytes(2).toString('hex')}`;
  fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmpPath, storePath);
  try {
    globalThis.__katalisStoreMtimeMs = fs.statSync(storePath).mtimeMs;
  } catch {
    globalThis.__katalisStoreMtimeMs = undefined;
  }
}

export function getStoreState(storePath = DEFAULT_STORE_PATH): PersistedStoreState {
  assertStoreConfigurationReady(storePath);

  if (storePath === DEFAULT_STORE_PATH) {
    const tx = getPgTxAls().getStore();
    if (tx) {
      return tx.draft;
    }
    if (isPgConfigured()) {
      if (
        globalThis.__katalisStoreCache &&
        globalThis.__katalisStorePath === DEFAULT_STORE_PATH
      ) {
        return globalThis.__katalisStoreCache;
      }
      throw new Error(
        'Store PostgreSQL belum dihidrasi. Panggil ensurePgHydrated() sebelum membaca data.'
      );
    }
  }

  if (
    globalThis.__katalisStoreCache &&
    globalThis.__katalisStorePath === storePath
  ) {
    try {
      if (fs.existsSync(storePath)) {
        const mtime = fs.statSync(storePath).mtimeMs;
        if (mtime === globalThis.__katalisStoreMtimeMs) {
          return globalThis.__katalisStoreCache;
        }
      } else {
        return globalThis.__katalisStoreCache;
      }
    } catch {
      return globalThis.__katalisStoreCache;
    }
  }

  if (fs.existsSync(storePath)) {
    try {
      const stat = fs.statSync(storePath);
      const raw = fs.readFileSync(storePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedStoreState>;
      const seed = buildSeedState();
      const loaded: PersistedStoreState = {
        adminCredentialHash:
          typeof parsed.adminCredentialHash === 'string'
            ? parsed.adminCredentialHash
            : null,
        adminTokenVersion:
          typeof parsed.adminTokenVersion === 'number'
            ? parsed.adminTokenVersion
            : 1,
        categories: Array.isArray(parsed.categories)
          ? parsed.categories
          : buildSeedCategoryNodes(),
        users: Array.isArray(parsed.users) ? parsed.users : [],
        videos: Array.isArray(parsed.videos) ? parsed.videos : seed.videos,
        products: Array.isArray(parsed.products) ? parsed.products : seed.products,
        keywords: Array.isArray(parsed.keywords) ? parsed.keywords : seed.keywords,
        productViewRecords:
          parsed.productViewRecords &&
          typeof parsed.productViewRecords === 'object'
            ? parsed.productViewRecords
            : seed.productViewRecords,
        syncLogs: Array.isArray(parsed.syncLogs) ? parsed.syncLogs : [],
        mappingProfiles:
          parsed.mappingProfiles && typeof parsed.mappingProfiles === 'object'
            ? parsed.mappingProfiles
            : {},
        importHistory: Array.isArray(parsed.importHistory)
          ? parsed.importHistory
          : [],
        idempotencyRecords:
          parsed.idempotencyRecords &&
          typeof parsed.idempotencyRecords === 'object'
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
        syncVersion:
          typeof parsed.syncVersion === 'number' ? parsed.syncVersion : 1,
        updatedAt:
          typeof parsed.updatedAt === 'string'
            ? parsed.updatedAt
            : new Date().toISOString(),
      };
      if (ensureCategoriesSeededAndMigrated(loaded)) {
        writeStoreAtomic(loaded, storePath);
      } else {
        globalThis.__katalisStoreMtimeMs = stat.mtimeMs;
      }
      globalThis.__katalisStoreCache = loaded;
      globalThis.__katalisStorePath = storePath;
      return loaded;
    } catch {
      // Fall back to fresh seed if corrupted in dev/test
      if (isProductionRuntime() && storePath === DEFAULT_STORE_PATH) {
        throw new Error('Gagal memuat berkas store persisten.');
      }
    }
  }

  const fresh = buildSeedState();
  writeStoreAtomic(fresh, storePath);
  globalThis.__katalisStoreCache = fresh;
  globalThis.__katalisStorePath = storePath;
  return fresh;
}

export function resetStoreCacheForTests(): void {
  globalThis.__katalisStoreCache = undefined;
  globalThis.__katalisStorePath = undefined;
  globalThis.__katalisStoreMtimeMs = undefined;
  globalThis.__katalisStagingStore?.clear();
}

function pruneIdempotency(state: PersistedStoreState): void {
  const entries = Object.entries(state.idempotencyRecords);
  if (entries.length <= 500) return;
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const kept: Record<string, IdempotencyRecord> = {};
  for (const [k, v] of entries) {
    if (Date.parse(v.createdAt) >= cutoff) {
      kept[k] = v;
    }
  }
  state.idempotencyRecords = kept;
}

function saveAndEmit(
  state: PersistedStoreState,
  event: Omit<SyncBusEvent, 'syncVersion' | 'timestamp'>,
  storePath = DEFAULT_STORE_PATH
): void {
  state.syncVersion += 1;
  state.updatedAt = new Date().toISOString();
  pruneIdempotency(state);

  const tx = getPgTxAls().getStore();
  if (tx && storePath === DEFAULT_STORE_PATH) {
    tx.dirty = true;
    tx.events.push({
      ...event,
      syncVersion: state.syncVersion,
      timestamp: state.updatedAt,
    });
    return;
  }

  writeStoreAtomic(state, storePath);

  const payload = {
    ...event,
    syncVersion: state.syncVersion,
    timestamp: state.updatedAt,
  } satisfies SyncBusEvent;
  getSyncBus().emit('sync', payload);
  // Multi-instance: publikasikan event ke semua instance lewat LISTEN/NOTIFY Postgres.
  void notifyPgSync(payload as unknown as Record<string, unknown>);
}

function addSyncLog(
  state: PersistedStoreState,
  entry: Omit<SyncLogEntry, 'id' | 'timestamp'>
): void {
  state.syncLogs.unshift({
    id: `log_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    ...entry,
    timestamp: new Date().toISOString(),
  });
  if (state.syncLogs.length > 100) {
    state.syncLogs = state.syncLogs.slice(0, 100);
  }
}

export function needsAdminSetup(_storePath = DEFAULT_STORE_PATH): {
  needsAdminSetup: boolean;
  envAdminConfigured: boolean;
} {
  void _storePath;
  return {
    needsAdminSetup: false,
    envAdminConfigured: getAdminEmails().length > 0,
  };
}

export function claimInitialAdminSecret(
  _secret: string,
  _storePath = DEFAULT_STORE_PATH,
  _options?: { bootstrapToken?: string }
): { ok: true; adminTokenVersion: number } | { ok: false; error: string; status: number } {
  void _secret;
  void _storePath;
  void _options;
  return {
    ok: false,
    error: 'Bootstrap Admin Secret Key telah dihapus. Gunakan Firebase Auth dengan env ADMIN_EMAIL.',
    status: 410,
  };
}

export function authenticateAdmin(
  _secret: string,
  _storePath = DEFAULT_STORE_PATH
): { ok: true; adminTokenVersion: number } | { ok: false; error: string; status: number } {
  void _secret;
  void _storePath;
  return {
    ok: false,
    error: 'Login Admin Secret Key telah dihapus. Gunakan Firebase Auth dengan email terverifikasi.',
    status: 410,
  };
}

export function getAdminSecurityInfo(_storePath = DEFAULT_STORE_PATH): {
  defaultAdminEmail: string;
  hasStoredAdminSecret: boolean;
  envAdminSecretConfigured: boolean;
  adminSecretMasked?: string;
} {
  void _storePath;
  return {
    defaultAdminEmail: '',
    hasStoredAdminSecret: false,
    envAdminSecretConfigured: getAdminEmails().length > 0,
  };
}

export function rotateAdminSecretKey(
  customSecret?: string,
  storePath = DEFAULT_STORE_PATH,
  actor = 'admin'
):
  | { ok: true; key: string; masked: string; adminTokenVersion: number }
  | { ok: false; error: string; status: number } {
  let finalKey: string;
  if (customSecret && customSecret.trim()) {
    const check = validateSecretKeyStrength(customSecret);
    if (!check.valid) {
      return {
        ok: false,
        error: check.error || 'Admin Secret Key tidak memenuhi syarat kekuatan.',
        status: 400,
      };
    }
    finalKey = check.canonical;
  } else {
    finalKey = generateClientSecretKey();
  }

  const state = getStoreState(storePath);
  state.adminCredentialHash = hashSecret(finalKey);
  state.adminTokenVersion = (state.adminTokenVersion ?? 1) + 1;
  addSyncLog(state, {
    section: 'users',
    action: 'rotate-key',
    actor,
    targetId: 'admin',
    result: 'success',
    summary: 'Admin Secret Key diperbarui (sesi admin lama dihentikan)',
    count: 1,
    engine: 'typescript',
  });
  state.syncVersion += 1;
  state.updatedAt = new Date().toISOString();
  writeStoreAtomic(state, storePath);

  return {
    ok: true,
    key: finalKey,
    masked: maskSecretKey(finalKey),
    adminTokenVersion: state.adminTokenVersion,
  };
}

export interface RegisterUserInput {
  name: string;
  email?: string;
  phone?: string;
  secretKey?: string;
  keyMode?: ClientKeyMode;
  generateKey?: boolean;
  hasVerifiedAuthMethod?: boolean;
  durationDays: number;
  note?: string;
  idempotencyKey?: string;
  actor?: string;
}

export type RegisterUserResult =
  | {
      ok: true;
      user: PublicUserRecord;
      issuedKey: string | null;
      idempotentReplay?: boolean;
    }
  | { ok: false; error: string; status: number };

export function registerUser(
  input: RegisterUserInput,
  storePath = DEFAULT_STORE_PATH,
  keyFilePath?: string
): RegisterUserResult {
  const state = getStoreState(storePath);

  const idemKey = input.idempotencyKey?.trim();
  if (idemKey) {
    const existingRecord = state.idempotencyRecords[`create_user:${idemKey}`];
    if (existingRecord) {
      const existingUser = state.users.find(
        (u) => u.id === existingRecord.resourceId
      );
      if (existingUser) {
        return {
          ok: true,
          user: sanitizeUserForAdmin(existingUser),
          issuedKey: null,
          idempotentReplay: true,
        };
      }
    }
  }

  const name = input.name.trim();
  if (!name) {
    return { ok: false, error: 'Nama klien wajib diisi.', status: 400 };
  }

  const rawEmail = input.email?.trim() ?? '';
  const rawPhone = input.phone?.trim() ?? '';
  const rawKeyInput = input.secretKey?.trim() ?? '';

  // Resolve and validate explicit key options without conflicts
  const hasExplicitKeyMode =
    input.keyMode === 'auto' ||
    input.keyMode === 'custom' ||
    input.keyMode === 'none';

  if (input.keyMode !== undefined && !hasExplicitKeyMode) {
    return {
      ok: false,
      error: 'Opsi mode key tidak dikenali.',
      status: 400,
    };
  }

  if (input.keyMode === 'none' && (input.generateKey === true || rawKeyInput)) {
    return {
      ok: false,
      error:
        'Opsi bertentangan: mode Tanpa Key tidak dapat digabung dengan Secret Key atau pembuatan key otomatis.',
      status: 400,
    };
  }

  if (input.keyMode === 'custom' && input.generateKey === true) {
    return {
      ok: false,
      error:
        'Opsi bertentangan: mode Key Kustom tidak dapat digabung dengan generateKey=true.',
      status: 400,
    };
  }

  if (input.keyMode === 'auto' && input.generateKey === false) {
    return {
      ok: false,
      error:
        'Opsi bertentangan: mode Buat Key Otomatis bertentangan dengan generateKey=false.',
      status: 400,
    };
  }

  let resolvedMode: ClientKeyMode;
  if (input.keyMode) {
    resolvedMode = input.keyMode;
  } else if (input.generateKey === true) {
    resolvedMode = 'auto';
  } else if (rawKeyInput) {
    resolvedMode = 'custom';
  } else if (input.generateKey === false) {
    resolvedMode = 'none';
  } else {
    // Default secure mode for new clients when unspecified
    resolvedMode = 'auto';
  }

  if (resolvedMode === 'none' && !input.hasVerifiedAuthMethod) {
    return {
      ok: false,
      error:
        'Mode Tanpa Key ditolak: akun harus memiliki metode autentikasi alternatif yang terverifikasi oleh server.',
      status: 400,
    };
  }

  const email = rawEmail ? normalizeEmail(rawEmail) : '';
  if (email && !isValidEmail(email)) {
    return { ok: false, error: 'Format Gmail / Email tidak valid.', status: 400 };
  }
  if (email && isAdminEmail(email)) {
    return {
      ok: false,
      error: `Email ${email} terdaftar sebagai Administrator sistem.`,
      status: 409,
    };
  }

  const phone = rawPhone ? normalizePhone(rawPhone) : '';
  if (rawPhone && !isValidPhone(rawPhone)) {
    return {
      ok: false,
      error: 'Nomor HP harus terdiri dari 9–15 digit angka.',
      status: 400,
    };
  }

  const durationDays = Math.round(Number(input.durationDays));
  if (!Number.isFinite(durationDays) || durationDays < 1 || durationDays > 3650) {
    return {
      ok: false,
      error: 'Durasi akses harus antara 1 hingga 3650 hari.',
      status: 400,
    };
  }

  let finalKey = '';
  if (resolvedMode === 'custom') {
    if (!rawKeyInput) {
      return {
        ok: false,
        error: 'Secret Key kustom wajib diisi saat memilih mode Key Kustom.',
        status: 400,
      };
    }
    const strength = validateSecretKeyStrength(rawKeyInput);
    if (!strength.valid) {
      return {
        ok: false,
        error: strength.error || 'Secret Key tidak memenuhi kebijakan keamanan.',
        status: 400,
      };
    }
    finalKey = strength.canonical;
  } else if (resolvedMode === 'auto') {
    if (rawKeyInput) {
      // Honor key already generated in form without generating a second key
      const strength = validateSecretKeyStrength(rawKeyInput);
      if (!strength.valid) {
        return {
          ok: false,
          error:
            strength.error ||
            'Key otomatis dari formulir tidak memenuhi kebijakan kekuatan minimum.',
          status: 400,
        };
      }
      finalKey = strength.canonical;
    } else {
      // Generate once on server using >= 128-bit CSPRNG, retry on collision
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = generateClientSecretKey();
        const fpCandidate = computeLookupFingerprint(candidate, keyFilePath);
        const dup = state.users.some(
          (u) => u.secretKeyFingerprint === fpCandidate
        );
        if (!dup) {
          finalKey = candidate;
          break;
        }
      }
      if (!finalKey) {
        return {
          ok: false,
          error: 'Gagal menghasilkan Secret Key unik. Silakan coba lagi.',
          status: 500,
        };
      }
    }
  }

  const fingerprint = finalKey
    ? computeLookupFingerprint(finalKey, keyFilePath)
    : undefined;

  for (const existing of state.users) {
    if (email && existing.email && existing.email === email) {
      return {
        ok: false,
        error: `Email ${email} sudah terdaftar.`,
        status: 409,
      };
    }
    if (phone && existing.phone && existing.phone === phone) {
      return {
        ok: false,
        error: `Nomor HP ${phone} sudah terdaftar.`,
        status: 409,
      };
    }
    if (
      fingerprint &&
      existing.secretKeyFingerprint &&
      existing.secretKeyFingerprint === fingerprint
    ) {
      return {
        ok: false,
        error: 'Secret Key tersebut sudah digunakan klien lain.',
        status: 409,
      };
    }
  }

  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = new Date(now + durationDays * 86_400_000).toISOString();

  const newUser: RegisteredUserInternal = {
    id: `usr_${now}_${crypto.randomBytes(3).toString('hex')}`,
    name,
    email,
    phone,
    ...(finalKey
      ? {
          secretKeyHash: hashSecret(finalKey),
          secretKeyFingerprint: fingerprint,
          secretKeyMasked: maskSecretKey(finalKey),
          secretKeyEnc: sealSecret(finalKey),
        }
      : {}),
    keyMode: resolvedMode,
    authMethod: finalKey ? 'secret_key' : 'verified_contact',
    tokenVersion: 1,
    version: 1,
    durationDays,
    createdAt,
    updatedAt: createdAt,
    expiresAt,
    status: 'active',
    lastLoginAt: null,
    note: input.note?.trim() || undefined,
  };

  state.users.unshift(newUser);
  if (idemKey) {
    // Store metadata ONLY; NEVER store plaintext key in idempotency cache
    state.idempotencyRecords[`create_user:${idemKey}`] = {
      action: 'create_user',
      resourceId: newUser.id,
      status: 201,
      createdAt,
    };
  }

  addSyncLog(state, {
    section: 'users',
    action: 'create',
    actor: input.actor ?? 'admin',
    targetId: newUser.id,
    result: 'success',
    summary: `Registrasi klien ${name} (${durationDays} hari · mode ${resolvedMode})`,
    count: 1,
    engine: 'typescript',
  });
  saveAndEmit(state, { type: 'admin_updated', section: 'users' }, storePath);

  return {
    ok: true,
    user: sanitizeUserForAdmin(newUser),
    issuedKey: finalKey || null,
  };
}

export interface RotateUserKeyInput {
  mode?: 'auto' | 'custom';
  generateKey?: boolean;
  secretKey?: string;
  expectedVersion?: number;
  idempotencyKey?: string;
  actor?: string;
}

export type RotateUserKeyResult =
  | {
      ok: true;
      user: PublicUserRecord;
      issuedKey: string | null;
      idempotentReplay?: boolean;
    }
  | { ok: false; error: string; status: number };

export function rotateUserSecretKey(
  userId: string,
  input: RotateUserKeyInput,
  storePath = DEFAULT_STORE_PATH,
  keyFilePath?: string
): RotateUserKeyResult {
  const state = getStoreState(storePath);
  const idx = state.users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    return { ok: false, error: 'Klien tidak ditemukan.', status: 404 };
  }

  const idemKey = input.idempotencyKey?.trim();
  if (idemKey) {
    const rec = state.idempotencyRecords[`rotate_key:${userId}:${idemKey}`];
    if (rec) {
      return {
        ok: true,
        user: sanitizeUserForAdmin(state.users[idx]),
        issuedKey: null,
        idempotentReplay: true,
      };
    }
  }

  const current = { ...state.users[idx] };
  const currentVersion = current.version ?? 1;

  if (
    typeof input.expectedVersion === 'number' &&
    currentVersion !== input.expectedVersion
  ) {
    addSyncLog(state, {
      section: 'users',
      action: 'rotate-key',
      actor: input.actor ?? 'admin',
      targetId: userId,
      result: 'conflict',
      summary: `Konflik versi rotasi key klien ${current.name}`,
      count: 1,
      engine: 'typescript',
    });
    writeStoreAtomic(state, storePath);
    return {
      ok: false,
      error:
        'Data klien telah diubah oleh sesi lain. Muat ulang daftar sebelum mengganti key.',
      status: 409,
    };
  }

  const rawKey = input.secretKey?.trim() ?? '';
  if (input.mode === 'custom' && input.generateKey === true) {
    return {
      ok: false,
      error: 'Opsi bertentangan: mode kustom tidak dapat digabung dengan generateKey=true.',
      status: 400,
    };
  }
  if (input.mode === 'auto' && input.generateKey === false) {
    return {
      ok: false,
      error: 'Opsi bertentangan: mode otomatis bertentangan dengan generateKey=false.',
      status: 400,
    };
  }

  const resolvedMode: 'auto' | 'custom' =
    input.mode === 'custom' || (input.mode !== 'auto' && Boolean(rawKey) && input.generateKey !== true)
      ? 'custom'
      : 'auto';

  let finalKey = '';
  if (resolvedMode === 'custom') {
    if (!rawKey) {
      return {
        ok: false,
        error: 'Secret Key baru wajib diisi pada mode key kustom.',
        status: 400,
      };
    }
    const strength = validateSecretKeyStrength(rawKey);
    if (!strength.valid) {
      return {
        ok: false,
        error: strength.error || 'Secret Key baru tidak memenuhi kebijakan keamanan.',
        status: 400,
      };
    }
    finalKey = strength.canonical;
  } else if (rawKey) {
    const strength = validateSecretKeyStrength(rawKey);
    if (!strength.valid) {
      return {
        ok: false,
        error: strength.error || 'Secret Key otomatis tidak memenuhi kebijakan keamanan.',
        status: 400,
      };
    }
    finalKey = strength.canonical;
  } else {
    finalKey = generateClientSecretKey();
  }

  if (
    current.secretKeyHash &&
    verifySecretHash(finalKey, current.secretKeyHash)
  ) {
    return {
      ok: false,
      error: 'Key baru harus berbeda dari Secret Key aktif sebelumnya.',
      status: 400,
    };
  }

  const fp = computeLookupFingerprint(finalKey, keyFilePath);
  if (
    state.users.some(
      (u) => u.id !== userId && u.secretKeyFingerprint === fp
    )
  ) {
    return {
      ok: false,
      error: 'Secret Key tersebut sudah digunakan klien lain.',
      status: 409,
    };
  }

  const nowIso = new Date().toISOString();
  const hadKey = Boolean(current.secretKeyHash);
  current.secretKeyHash = hashSecret(finalKey);
  current.secretKeyFingerprint = fp;
  current.secretKeyMasked = maskSecretKey(finalKey);
  current.secretKeyEnc = sealSecret(finalKey);
  current.keyMode = resolvedMode;
  current.authMethod = 'secret_key';
  current.tokenVersion = (current.tokenVersion ?? 1) + 1;
  current.version = currentVersion + 1;
  current.updatedAt = nowIso;

  state.users[idx] = current;

  if (idemKey) {
    state.idempotencyRecords[`rotate_key:${userId}:${idemKey}`] = {
      action: 'rotate_key',
      resourceId: userId,
      status: 200,
      createdAt: nowIso,
    };
  }

  addSyncLog(state, {
    section: 'users',
    action: 'rotate-key',
    actor: input.actor ?? 'admin',
    targetId: userId,
    result: 'success',
    summary: `${hadKey ? 'Rotasi' : 'Penerbitan'} Secret Key klien ${current.name} (sesi lama dibatalkan)`,
    count: 1,
    engine: 'typescript',
  });

  saveAndEmit(
    state,
    {
      type: 'session_invalidated',
      section: 'users',
      userId: current.id,
    },
    storePath
  );

  return {
    ok: true,
    user: sanitizeUserForAdmin(current),
    issuedKey: finalKey,
  };
}

export interface UpdateUserInput {
  name?: string;
  email?: string;
  phone?: string;
  secretKey?: string;
  durationDays?: number;
  extendDays?: number;
  status?: 'active' | 'revoked';
  note?: string;
  expectedVersion?: number;
  actor?: string;
}

export function updateUser(
  userId: string,
  patch: UpdateUserInput,
  storePath = DEFAULT_STORE_PATH,
  keyFilePath?: string
):
  | { ok: true; user: PublicUserRecord; issuedKey?: string | null }
  | { ok: false; error: string; status: number } {
  const state = getStoreState(storePath);
  const idx = state.users.findIndex((u) => u.id === userId);
  if (idx === -1) {
    return { ok: false, error: 'Klien tidak ditemukan.', status: 404 };
  }

  const current = { ...state.users[idx] };
  const currentVersion = current.version ?? 1;
  if (
    typeof patch.expectedVersion === 'number' &&
    currentVersion !== patch.expectedVersion
  ) {
    return {
      ok: false,
      error: 'Konflik versi data klien. Muat ulang daftar klien terlebih dahulu.',
      status: 409,
    };
  }

  if (typeof patch.name === 'string') {
    const trimmed = patch.name.trim();
    if (!trimmed) {
      return { ok: false, error: 'Nama klien tidak boleh kosong.', status: 400 };
    }
    current.name = trimmed;
  }

  if (typeof patch.email === 'string') {
    const trimmed = patch.email.trim();
    const normalized = trimmed ? normalizeEmail(trimmed) : '';
    if (normalized && !isValidEmail(normalized)) {
      return { ok: false, error: 'Format Gmail / Email tidak valid.', status: 400 };
    }
    if (normalized && isAdminEmail(normalized)) {
      return {
        ok: false,
        error: `Email ${normalized} terdaftar sebagai Administrator sistem.`,
        status: 409,
      };
    }
    if (
      normalized &&
      state.users.some((u) => u.id !== userId && u.email === normalized)
    ) {
      return { ok: false, error: `Email ${normalized} sudah digunakan.`, status: 409 };
    }
    current.email = normalized;
  }

  if (typeof patch.phone === 'string') {
    const trimmed = patch.phone.trim();
    const normalized = trimmed ? normalizePhone(trimmed) : '';
    if (trimmed && !isValidPhone(trimmed)) {
      return { ok: false, error: 'Nomor HP tidak valid.', status: 400 };
    }
    if (
      normalized &&
      state.users.some((u) => u.id !== userId && u.phone === normalized)
    ) {
      return { ok: false, error: `Nomor HP ${normalized} sudah digunakan.`, status: 409 };
    }
    current.phone = normalized;
  }

  let shouldInvalidateSession = false;
  let issuedKey: string | null = null;

  if (typeof patch.secretKey === 'string' && patch.secretKey.trim()) {
    const strength = validateSecretKeyStrength(patch.secretKey);
    if (!strength.valid) {
      return {
        ok: false,
        error: strength.error || 'Secret Key tidak memenuhi kebijakan keamanan.',
        status: 400,
      };
    }
    const key = strength.canonical;
    const fp = computeLookupFingerprint(key, keyFilePath);
    if (
      state.users.some((u) => u.id !== userId && u.secretKeyFingerprint === fp)
    ) {
      return { ok: false, error: 'Secret Key sudah dipakai klien lain.', status: 409 };
    }
    current.secretKeyHash = hashSecret(key);
    current.secretKeyFingerprint = fp;
    current.secretKeyMasked = maskSecretKey(key);
    current.secretKeyEnc = sealSecret(key);
    current.keyMode = 'custom';
    current.authMethod = 'secret_key';
    current.tokenVersion = (current.tokenVersion ?? 1) + 1;
    shouldInvalidateSession = true;
    issuedKey = key;
  }

  if (!current.email && !current.phone && !current.secretKeyHash) {
    return {
      ok: false,
      error: 'Klien wajib memiliki minimal satu kredensial aktif.',
      status: 400,
    };
  }

  if (typeof patch.extendDays === 'number' && Number.isFinite(patch.extendDays)) {
    const addDays = Math.round(patch.extendDays);
    if (addDays < 1 || addDays > 3650) {
      return { ok: false, error: 'Perpanjangan durasi tidak valid.', status: 400 };
    }
    const baseMs = Math.max(Date.now(), Date.parse(current.expiresAt) || Date.now());
    current.expiresAt = new Date(baseMs + addDays * 86_400_000).toISOString();
    current.durationDays += addDays;
  } else if (
    typeof patch.durationDays === 'number' &&
    Number.isFinite(patch.durationDays)
  ) {
    const days = Math.round(patch.durationDays);
    if (days < 1 || days > 3650) {
      return { ok: false, error: 'Durasi akses harus 1–3650 hari.', status: 400 };
    }
    current.durationDays = days;
    current.expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();
  }

  if (patch.status === 'active' || patch.status === 'revoked') {
    if (patch.status === 'revoked' && current.status !== 'revoked') {
      current.tokenVersion = (current.tokenVersion ?? 1) + 1;
      shouldInvalidateSession = true;
    }
    current.status = patch.status;
  }

  if (typeof patch.note === 'string') {
    current.note = patch.note.trim() || undefined;
  }

  current.version = currentVersion + 1;
  current.updatedAt = new Date().toISOString();
  state.users[idx] = current;

  addSyncLog(state, {
    section: 'users',
    action: 'update',
    actor: patch.actor ?? 'admin',
    targetId: current.id,
    result: 'success',
    summary: `Update akses ${current.name} (${current.status})`,
    count: 1,
    engine: 'typescript',
  });

  saveAndEmit(
    state,
    {
      type: shouldInvalidateSession ? 'session_invalidated' : 'admin_updated',
      section: 'users',
      userId: current.id,
    },
    storePath
  );

  return {
    ok: true,
    user: sanitizeUserForAdmin(current),
    ...(issuedKey ? { issuedKey } : {}),
  };
}

export function deleteUser(
  userId: string,
  storePath = DEFAULT_STORE_PATH,
  actor = 'admin'
): { ok: true } | { ok: false; error: string; status: number } {
  const state = getStoreState(storePath);
  const target = state.users.find((u) => u.id === userId);
  if (!target) {
    return { ok: false, error: 'Klien tidak ditemukan.', status: 404 };
  }

  state.users = state.users.filter((u) => u.id !== userId);
  addSyncLog(state, {
    section: 'users',
    action: 'delete',
    actor,
    targetId: userId,
    result: 'success',
    summary: `Hapus klien ${target.name}`,
    count: 1,
    engine: 'typescript',
  });
  saveAndEmit(
    state,
    {
      type: 'session_invalidated',
      section: 'users',
      userId,
    },
    storePath
  );
  return { ok: true };
}

export interface LoginAuthOptions {
  secretKey?: string;
  verifiedContactProof?: boolean;
}

export function findMemberForLogin(
  rawIdentifier: string,
  storePath = DEFAULT_STORE_PATH,
  keyFilePath?: string,
  nowMs = Date.now(),
  options?: LoginAuthOptions
):
  | { ok: true; user: RegisteredUserInternal; matchedBy: 'secretKey' | 'verified_contact' }
  | { ok: false; error: string; status: number } {
  const cleaned = rawIdentifier.trim();
  const explicitSecret = options?.secretKey?.trim() ?? '';

  if (!cleaned && !explicitSecret) {
    return {
      ok: false,
      error: 'Masukkan Secret Key akses Anda.',
      status: 400,
    };
  }

  const state = getStoreState(storePath);
  let matchedUser: RegisteredUserInternal | undefined;
  let matchedBy: 'secretKey' | 'verified_contact' = 'secretKey';

  const secretCandidate = explicitSecret || cleaned;
  const looksLikeEmail = isValidEmail(cleaned);
  const looksLikePhone =
    !looksLikeEmail &&
    /^[\d\s+\-().]{7,20}$/.test(cleaned) &&
    isValidPhone(cleaned);

  // If user entered email/phone ONLY without a secretKey or verifiedContactProof -> REJECT!
  if ((looksLikeEmail || looksLikePhone) && !explicitSecret) {
    const email = looksLikeEmail ? normalizeEmail(cleaned) : '';
    const phone = looksLikePhone ? normalizePhone(cleaned) : '';
    const contactUser = state.users.find(
      (u) => (email && u.email === email) || (phone && u.phone === phone)
    );
    if (
      contactUser &&
      contactUser.authMethod === 'verified_contact' &&
      options?.verifiedContactProof === true
    ) {
      matchedUser = contactUser;
      matchedBy = 'verified_contact';
    } else {
      return {
        ok: false,
        error:
          'Login hanya dengan Email atau Nomor HP tidak diizinkan. Masukkan Secret Key Anda untuk verifikasi.',
        status: 401,
      };
    }
  }

  if (!matchedUser && secretCandidate) {
    const fp = computeLookupFingerprint(secretCandidate, keyFilePath);
    const byFp = state.users.find(
      (u) => u.secretKeyFingerprint && u.secretKeyFingerprint === fp
    );
    if (
      byFp &&
      byFp.secretKeyHash &&
      verifySecretHash(secretCandidate, byFp.secretKeyHash)
    ) {
      // If email/phone was also supplied, ensure it belongs to the same user
      if (looksLikeEmail && byFp.email && byFp.email !== normalizeEmail(cleaned)) {
        return {
          ok: false,
          error: 'Kombinasi Email dan Secret Key tidak cocok.',
          status: 401,
        };
      }
      if (looksLikePhone && byFp.phone && byFp.phone !== normalizePhone(cleaned)) {
        return {
          ok: false,
          error: 'Kombinasi Nomor HP dan Secret Key tidak cocok.',
          status: 401,
        };
      }
      matchedUser = byFp;
      matchedBy = 'secretKey';
    } else {
      // Legacy compatibility scan for users whose fingerprint predates signing key rotation
      const byHash = state.users.find(
        (u) => u.secretKeyHash && verifySecretHash(secretCandidate, u.secretKeyHash)
      );
      if (byHash) {
        matchedUser = byHash;
        matchedBy = 'secretKey';
      }
    }
  }

  if (!matchedUser) {
    return {
      ok: false,
      error:
        'Akses ditolak. Secret Key tidak terdaftar atau tidak valid.',
      status: 401,
    };
  }

  if (matchedUser.status !== 'active') {
    return {
      ok: false,
      error:
        'Akses diblokir. Akun Anda sedang dinonaktifkan oleh administrator.',
      status: 403,
    };
  }

  const { isExpired } = computeRemainingDays(matchedUser.expiresAt, nowMs);
  if (isExpired) {
    return {
      ok: false,
      error:
        'Masa aktif berakhir. Durasi akses Anda telah habis, hubungi administrator untuk perpanjangan.',
      status: 403,
    };
  }

  matchedUser.lastLoginAt = new Date(nowMs).toISOString();
  writeStoreAtomic(state, storePath);

  return { ok: true, user: matchedUser, matchedBy };
}

export type UnifiedAuthResult =
  | {
      ok: true;
      role: 'admin';
      matchedBy: 'admin_secret';
      identifier: string;
      adminTokenVersion: number;
    }
  | {
      ok: true;
      role: 'member';
      matchedBy: 'secretKey' | 'verified_contact';
      user: RegisteredUserInternal;
    }
  | {
      ok: false;
      error: string;
      status: number;
      reason:
        | 'invalid_input'
        | 'not_registered'
        | 'revoked'
        | 'expired'
        | 'admin_secret_required';
    };

export function authenticateUnifiedIdentifier(
  rawIdentifier: string,
  storePath = DEFAULT_STORE_PATH,
  keyFilePath?: string,
  nowMs = Date.now(),
  options?: LoginAuthOptions
): UnifiedAuthResult {
  const cleaned = rawIdentifier.trim();
  const explicitSecret = options?.secretKey?.trim() ?? '';
  if (!cleaned && !explicitSecret) {
    return {
      ok: false,
      error: 'Masukkan Secret Key akses Anda.',
      status: 400,
      reason: 'invalid_input',
    };
  }

  // 1. Admin login via secret/email is disabled — must use verified Firebase Auth
  if (cleaned && isAdminEmail(cleaned)) {
    return {
      ok: false,
      error: 'Login Administrator wajib menggunakan Firebase Authentication dengan email terverifikasi.',
      status: 401,
      reason: 'admin_secret_required',
    };
  }

  // 3. Member verification (Secret Key or verified alternative auth only)
  const memberResult = findMemberForLogin(
    cleaned,
    storePath,
    keyFilePath,
    nowMs,
    options
  );
  if (!memberResult.ok) {
    const reason:
      | 'invalid_input'
      | 'not_registered'
      | 'revoked'
      | 'expired' =
      memberResult.status === 400
        ? 'invalid_input'
        : memberResult.error.toLowerCase().includes('diblokir') ||
          memberResult.error.toLowerCase().includes('dinonaktifkan')
        ? 'revoked'
        : memberResult.error.toLowerCase().includes('berakhir')
        ? 'expired'
        : 'not_registered';

    return {
      ok: false,
      error: memberResult.error,
      status: memberResult.status,
      reason,
    };
  }

  return {
    ok: true,
    role: 'member',
    matchedBy: memberResult.matchedBy,
    user: memberResult.user,
  };
}

export function validateActiveAdminSession(
  tokenVersion?: number,
  storePath = DEFAULT_STORE_PATH
): { valid: true } | { valid: false; reason: string } {
  const state = getStoreState(storePath);
  const currentTv = state.adminTokenVersion ?? 1;
  if (typeof tokenVersion === 'number' && tokenVersion !== currentTv) {
    return {
      valid: false,
      reason: 'Sesi Administrator telah berakhir karena Admin Secret Key dirotasi.',
    };
  }
  return { valid: true };
}

export function validateActiveMemberSession(
  userId: string,
  tokenVersion?: number,
  storePath = DEFAULT_STORE_PATH,
  nowMs = Date.now()
):
  | { valid: true; user: PublicUserRecord }
  | { valid: false; reason: string; code?: string } {
  const state = getStoreState(storePath);
  const found = state.users.find((u) => u.id === userId);
  if (!found) {
    return {
      valid: false,
      reason: 'Akun sudah dihapus oleh Admin.',
      code: 'USER_DELETED',
    };
  }
  if (found.status !== 'active') {
    return {
      valid: false,
      reason: 'Akses akun dinonaktifkan oleh Admin.',
      code: 'USER_REVOKED',
    };
  }
  const currentTv = found.tokenVersion ?? 1;
  if (typeof tokenVersion === 'number' && tokenVersion !== currentTv) {
    return {
      valid: false,
      reason:
        'Sesi Anda telah dihentikan karena Secret Key akun diganti oleh Admin.',
      code: 'TOKEN_VERSION_MISMATCH',
    };
  }
  const { isExpired } = computeRemainingDays(found.expiresAt, nowMs);
  if (isExpired) {
    return {
      valid: false,
      reason: 'Durasi akses Anda telah berakhir.',
      code: 'ACCESS_EXPIRED',
    };
  }
  return { valid: true, user: sanitizeUserForAdmin(found, nowMs) };
}

export function upsertCatalogItems(
  section: AdminCatalogSection,
  items: (ContentItem | ProductItem | KeywordItem | ProductViewCatalogEntry)[],
  engine: 'python' | 'typescript',
  action: 'create' | 'update' | 'json-import' = 'json-import',
  storePath = DEFAULT_STORE_PATH
): { syncVersion: number; count: number; thumbPending: number } {
  const state = getStoreState(storePath);
  let thumbPending = 0;

  if (section === 'content') {
    const incoming = items as ContentItem[];
    for (const rawItem of incoming) {
      const linkedProd = rawItem.productId
        ? state.products.find((p) => p.id === rawItem.productId)
        : undefined;
      const linkedPv = rawItem.productId
        ? state.productViewRecords[rawItem.productId]
        : undefined;
      const refPrice = linkedProd?.price ?? linkedPv?.campaign.harga_idr ?? null;

      const item: ContentItem = {
        ...rawItem,
        estimatedGmv:
          rawItem.estimatedGmv !== null && rawItem.estimatedGmv > 0
            ? rawItem.estimatedGmv
            : (rawItem.sales ?? 0) > 0 && refPrice && refPrice > 0
            ? (rawItem.sales ?? 0) * refPrice
            : rawItem.estimatedGmv ?? null,
        shopVerified: Boolean(rawItem.shopVerified),
      };

      // Jadwalkan render thumbnail otomatis bila belum ready.
      const hasRemoteImage =
        typeof item.image === 'string' && item.image.startsWith('https://');
      if (
        item.thumbnailStatus !== 'ready' &&
        !item.thumbnailKey &&
        (hasRemoteImage || item.tiktokUrl?.trim())
      ) {
        item.thumbnailStatus = 'pending';
        thumbPending += 1;
      }
      if (!hasRemoteImage && !item.tiktokUrl?.trim() && !item.thumbnailKey) {
        item.thumbnailStatus = 'missing';
      }

      const idx = state.videos.findIndex((v) => v.id === item.id);
      if (idx >= 0) {
        // Pertahankan thumbnail ready bila item baru TIDAK membawa gambar baru;
        // gambar baru (https) selalu dirender ulang agar tidak ada thumbnail basi.
        const prev = state.videos[idx];
        if (
          prev.thumbnailStatus === 'ready' &&
          prev.thumbnailKey &&
          !hasRemoteImage
        ) {
          item.thumbnailKey = prev.thumbnailKey;
          item.image = prev.image;
          item.thumbnailStatus = 'ready';
          item.thumbnailSource = prev.thumbnailSource;
          item.thumbnailUpdatedAt = prev.thumbnailUpdatedAt;
        }
        state.videos[idx] = item;
      } else {
        state.videos.unshift(item);
      }
    }
    const autoCatCount = incoming.filter((i) => i.autoCategorized).length;
    addSyncLog(state, {
      section,
      action,
      summary: `Sinkron ${incoming.length} Trending Content${
        autoCatCount > 0 ? ` (${autoCatCount} auto-kategori)` : ''
      }`,
      count: incoming.length,
      engine,
    });
  } else if (section === 'products') {
    const incoming = items as ProductItem[];
    for (const item of incoming) {
      // Jadwalkan render thumbnail otomatis bila belum ready.
      const hasRemoteImage =
        typeof item.image === 'string' && item.image.startsWith('https://');
      if (
        item.thumbnailStatus !== 'ready' &&
        !item.thumbnailKey &&
        hasRemoteImage
      ) {
        item.thumbnailStatus = 'pending';
        thumbPending += 1;
      }
      if (!hasRemoteImage && !item.thumbnailKey) {
        item.thumbnailStatus = 'missing';
      }

      const idx = state.products.findIndex((p) => p.id === item.id);
      if (idx >= 0) {
        // Gambar baru (https) selalu dirender ulang; tanpa gambar, pakai thumbnail lama.
        const prev = state.products[idx];
        if (
          prev.thumbnailStatus === 'ready' &&
          prev.thumbnailKey &&
          !hasRemoteImage
        ) {
          item.thumbnailKey = prev.thumbnailKey;
          item.image = prev.image;
          item.thumbnailStatus = 'ready';
          item.thumbnailSource = prev.thumbnailSource;
          item.thumbnailUpdatedAt = prev.thumbnailUpdatedAt;
        }
        state.products[idx] = item;
      } else {
        state.products.unshift(item);
      }
    }
    addSyncLog(state, {
      section,
      action,
      summary: `Sinkron ${incoming.length} Trending Products`,
      count: incoming.length,
      engine,
    });
  } else if (section === 'keywords') {
    const incoming = items as KeywordItem[];
    for (const item of incoming) {
      const idx = state.keywords.findIndex((k) => k.id === item.id);
      if (idx >= 0) {
        state.keywords[idx] = item;
      } else {
        state.keywords.unshift(item);
      }
    }
    addSyncLog(state, {
      section,
      action,
      summary: `Sinkron ${incoming.length} Keyword Volume`,
      count: incoming.length,
      engine,
    });
  } else if (section === 'product-view') {
    const incoming = items as ProductViewCatalogEntry[];
    for (const entry of incoming) {
      const existing = state.productViewRecords[entry.product_id];
      state.productViewRecords[entry.product_id] = {
        ...entry,
        customProductView:
          entry.customProductView ?? existing?.customProductView,
      };
    }
    addSyncLog(state, {
      section,
      action,
      summary: `Sinkron ${incoming.length} Product View & Relevansi Konten`,
      count: incoming.length,
      engine,
    });
  }

  saveAndEmit(
    state,
    { type: 'catalog_updated', section },
    storePath
  );

  return { syncVersion: state.syncVersion, count: items.length, thumbPending };
}

export function deleteCatalogItem(
  section: AdminCatalogSection,
  id: string,
  storePath = DEFAULT_STORE_PATH
): boolean {
  const state = getStoreState(storePath);
  let removed = false;

  if (section === 'content') {
    const before = state.videos.length;
    const target = state.videos.find((v) => v.id === id);
    state.videos = state.videos.filter((v) => v.id !== id);
    removed = state.videos.length < before;
    if (removed && target?.thumbnailKey) {
      const stillUsed =
        state.videos.some((v) => v.thumbnailKey === target.thumbnailKey) ||
        state.products.some((p) => p.thumbnailKey === target.thumbnailKey);
      if (!stillUsed) {
        void getThumbnailStorage().delete(target.thumbnailKey).catch(() => {});
        void getThumbnailStorage().delete(`${target.thumbnailKey.replace(/\.webp$/, '')}-sm.webp`).catch(() => {});
      }
    }
  } else if (section === 'products') {
    const before = state.products.length;
    state.products = state.products.filter((p) => p.id !== id);
    removed = state.products.length < before;
  } else if (section === 'keywords') {
    const before = state.keywords.length;
    state.keywords = state.keywords.filter((k) => k.id !== id);
    removed = state.keywords.length < before;
  } else if (section === 'product-view') {
    if (state.productViewRecords[id]) {
      delete state.productViewRecords[id];
      removed = true;
    }
  }

  if (removed) {
    addSyncLog(state, {
      section,
      action: 'delete',
      summary: `Hapus item ${id} dari ${section}`,
      count: 1,
      engine: 'typescript',
    });
    saveAndEmit(state, { type: 'catalog_updated', section }, storePath);
  }
  return removed;
}

export function getWorkspaceSnapshot(storePath = DEFAULT_STORE_PATH) {
  const state = getStoreState(storePath);
  const activeCategories = state.categories.filter(
    (c) => c.isActive && c.status === 'active'
  );
  return {
    categories: activeCategories,
    videos: state.videos,
    products: state.products,
    keywords: state.keywords,
    productViewRecords: state.productViewRecords,
    syncVersion: state.syncVersion,
    updatedAt: state.updatedAt,
  };
}

export function getAdminOverview(
  pythonAvailable: boolean,
  storePath = DEFAULT_STORE_PATH
) {
  const state = getStoreState(storePath);
  const now = Date.now();
  const users = state.users.map((u) => sanitizeUserForAdmin(u, now));
  const activeUsers = users.filter((u) => u.status === 'active' && !u.isExpired).length;
  const expiredUsers = users.filter((u) => u.isExpired).length;

  return {
    users,
    categories: state.categories,
    categoryTree: buildCategoryTreeWithCounts(
      state.categories,
      { videos: state.videos, products: state.products, keywords: state.keywords },
      { includeHidden: true, includePending: true }
    ),
    stats: {
      totalUsers: users.length,
      activeUsers,
      expiredUsers,
      videosCount: state.videos.length,
      productsCount: state.products.length,
      keywordsCount: state.keywords.length,
      productViewCount: Object.keys(state.productViewRecords).length,
      syncVersion: state.syncVersion,
      pythonAvailable,
      updatedAt: state.updatedAt,
    },
    videos: state.videos,
    products: state.products,
    keywords: state.keywords,
    productViewRecords: state.productViewRecords,
    syncLogs: state.syncLogs,
    importHistory: state.importHistory.slice(0, 30),
    mappingProfiles: Object.values(state.mappingProfiles),
  };
}

export function getStagingStore(): Map<string, ImportBatchStaging> {
  if (!globalThis.__katalisStagingStore) {
    globalThis.__katalisStagingStore = new Map<string, ImportBatchStaging>();
  }
  // Prune expired staging batches (TTL 2 hours)
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, batch] of globalThis.__katalisStagingStore.entries()) {
    if (Date.parse(batch.createdAt) < cutoff && batch.status !== 'committed') {
      globalThis.__katalisStagingStore.delete(id);
    }
  }
  return globalThis.__katalisStagingStore;
}

export function getCatalogStateSnapshot(storePath = DEFAULT_STORE_PATH) {
  const state = getStoreState(storePath);
  return {
    categories: state.categories,
    videos: state.videos,
    products: state.products,
    keywords: state.keywords,
    productViewRecords: state.productViewRecords,
    mappingProfiles: state.mappingProfiles,
    importHistory: state.importHistory,
    syncVersion: state.syncVersion,
    updatedAt: state.updatedAt,
  };
}

export function listCategories(
  options?: { includeHidden?: boolean; includePending?: boolean },
  storePath = DEFAULT_STORE_PATH
) {
  const state = getStoreState(storePath);
  const tree = buildCategoryTreeWithCounts(
    state.categories,
    { videos: state.videos, products: state.products, keywords: state.keywords },
    options
  );
  const nodes = state.categories.filter((c) => {
    if (!options?.includeHidden && (!c.isActive || c.status === 'hidden')) return false;
    if (!options?.includePending && c.status === 'pending_review') return false;
    return true;
  });
  return { nodes, tree, syncVersion: state.syncVersion };
}

export function createCategoryNode(
  input: {
    name: string;
    parentId?: string | null;
    sortOrder?: number;
    status?: CategoryStatus;
    isAutoCreated?: boolean;
    aliases?: string[];
    visualKey?: string;
    actor?: string;
  },
  storePath = DEFAULT_STORE_PATH
): { ok: true; category: CategoryNode; syncVersion: number } | { ok: false; error: string; status: number } {
  const state = getStoreState(storePath);
  const cleanName = sanitizeCategoryLabel(input.name ?? '');
  if (!cleanName || cleanName.length < 2) {
    return { ok: false, error: 'Nama kategori minimal 2 karakter.', status: 400 };
  }
  if (cleanName.toLowerCase() === REVIEW_CATEGORY_LABEL.toLowerCase() || cleanName.toLowerCase() === 'review') {
    return { ok: false, error: 'Nama kategori tersebut dicadangkan untuk antrean tinjauan.', status: 400 };
  }

  const parentId = input.parentId?.trim() || null;
  let parentNode: CategoryNode | undefined;
  if (parentId) {
    parentNode = state.categories.find((c) => c.id === parentId);
    if (!parentNode) {
      return { ok: false, error: 'Kategori induk tidak ditemukan.', status: 404 };
    }
    if (parentNode.parentId !== null) {
      return { ok: false, error: 'Maksimal kedalaman kategori adalah 2 tingkat (Utama -> Subkategori).', status: 400 };
    }
  }

  const dup = state.categories.find(
    (c) =>
      (c.parentId ?? null) === parentId &&
      c.name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (dup) {
    return {
      ok: false,
      error: `Kategori "${dup.name}" sudah ada pada tingkat yang sama.`,
      status: 409,
    };
  }

  // Tolak nama yang merupakan alias kategori lain pada tingkat yang sama,
  // agar tidak terjadi duplikat beda kapitalisasi/alias.
  const aliasDup = state.categories.find(
    (c) =>
      (c.parentId ?? null) === parentId &&
      (c.aliases ?? []).some(
        (alias) => alias.trim().toLowerCase() === cleanName.toLowerCase()
      )
  );
  if (aliasDup) {
    return {
      ok: false,
      error: `"${cleanName}" adalah alias dari kategori "${aliasDup.name}". Gunakan kategori yang sudah ada.`,
      status: 409,
    };
  }

  let slug = slugifyCategory(cleanName);
  let suffix = 2;
  while (
    state.categories.some(
      (c) => (c.parentId ?? null) === parentId && c.slug === slug
    )
  ) {
    slug = `${slugifyCategory(cleanName).slice(0, 52)}-${suffix}`;
    suffix += 1;
  }

  const maxSort = state.categories
    .filter((c) => (c.parentId ?? null) === parentId)
    .reduce((acc, c) => Math.max(acc, c.sortOrder), 0);

  const nowIso = new Date().toISOString();
  const status: CategoryStatus = input.status ?? 'active';
  const node: CategoryNode = {
    id: `${parentId ? 'sub' : 'cat'}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    parentId,
    name: cleanName,
    slug,
    sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : maxSort + 10,
    isActive: status !== 'hidden',
    status,
    source: input.isAutoCreated ? 'auto' : 'admin',
    isAutoCreated: Boolean(input.isAutoCreated),
    visualKey: input.visualKey ?? parentNode?.visualKey ?? 'video_skincare',
    aliases: input.aliases ?? [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  state.categories.push(node);
  addSyncLog(state, {
    section: 'categories',
    action: 'create',
    actor: input.actor ?? 'admin',
    targetId: node.id,
    result: 'success',
    summary: `Tambah ${parentId ? 'subkategori' : 'kategori'} "${node.name}"`,
    count: 1,
    engine: 'typescript',
  });
  saveAndEmit(
    state,
    { type: 'catalog_updated', section: 'categories', scope: 'categories', ids: [node.id] },
    storePath
  );

  return { ok: true, category: node, syncVersion: state.syncVersion };
}

export function updateCategoryNode(
  id: string,
  patch: {
    name?: string;
    sortOrder?: number;
    isActive?: boolean;
    status?: CategoryStatus;
    moveDirection?: 'up' | 'down';
    actor?: string;
  },
  storePath = DEFAULT_STORE_PATH
): { ok: true; category: CategoryNode; syncVersion: number } | { ok: false; error: string; status: number } {
  const state = getStoreState(storePath);
  const target = state.categories.find((c) => c.id === id);
  if (!target) {
    return { ok: false, error: 'Kategori tidak ditemukan.', status: 404 };
  }

  const nowIso = new Date().toISOString();

  if (patch.name !== undefined) {
    const cleanName = sanitizeCategoryLabel(patch.name);
    if (!cleanName || cleanName.length < 2) {
      return { ok: false, error: 'Nama kategori minimal 2 karakter.', status: 400 };
    }
    const dup = state.categories.find(
      (c) =>
        c.id !== id &&
        (c.parentId ?? null) === (target.parentId ?? null) &&
        c.name.trim().toLowerCase() === cleanName.toLowerCase()
    );
    if (dup) {
      return {
        ok: false,
        error: `Nama kategori "${dup.name}" sudah digunakan di tingkat yang sama.`,
        status: 409,
      };
    }

    const oldName = target.name;
    if (oldName !== cleanName) {
      target.name = cleanName;
      // Preserve slug when renaming per requirement
      if (target.parentId === null) {
        for (const v of state.videos) {
          if (v.categoryId === target.id || v.category.toLowerCase() === oldName.toLowerCase()) {
            v.category = cleanName;
            v.categoryId = target.id;
          }
        }
        for (const p of state.products) {
          if (p.categoryId === target.id || p.category.toLowerCase() === oldName.toLowerCase()) {
            p.category = cleanName;
            p.categoryId = target.id;
          }
        }
        for (const k of state.keywords) {
          if (k.categoryId === target.id || k.category?.toLowerCase() === oldName.toLowerCase()) {
            k.category = cleanName;
            k.categoryId = target.id;
          }
        }
        for (const pv of Object.values(state.productViewRecords)) {
          if (pv.campaign.kategori?.toLowerCase() === oldName.toLowerCase()) {
            pv.campaign.kategori = cleanName;
          }
        }
      } else {
        for (const v of state.videos) {
          if (v.subcategoryId === target.id || v.subCategory?.toLowerCase() === oldName.toLowerCase()) {
            v.subCategory = cleanName;
            v.subcategoryId = target.id;
          }
        }
        for (const p of state.products) {
          if (
            p.subcategoryId === target.id ||
            (p.subCategory || p.subcategory)?.toLowerCase() === oldName.toLowerCase()
          ) {
            p.subCategory = cleanName;
            p.subcategory = cleanName;
            p.subcategoryId = target.id;
          }
        }
        for (const k of state.keywords) {
          if (k.subcategoryId === target.id || k.subCategory?.toLowerCase() === oldName.toLowerCase()) {
            k.subCategory = cleanName;
            k.subcategoryId = target.id;
          }
        }
      }
    }
  }

  if (patch.moveDirection) {
    const siblings = state.categories
      .filter((c) => (c.parentId ?? null) === (target.parentId ?? null))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'id'));
    const idx = siblings.findIndex((c) => c.id === target.id);
    const swapIdx = patch.moveDirection === 'up' ? idx - 1 : idx + 1;
    if (idx >= 0 && swapIdx >= 0 && swapIdx < siblings.length) {
      const other = siblings[swapIdx];
      const tempOrder = target.sortOrder;
      target.sortOrder = other.sortOrder === tempOrder ? (patch.moveDirection === 'up' ? tempOrder - 1 : tempOrder + 1) : other.sortOrder;
      other.sortOrder = tempOrder;
      other.updatedAt = nowIso;
    }
  } else if (typeof patch.sortOrder === 'number' && Number.isFinite(patch.sortOrder)) {
    target.sortOrder = Math.round(patch.sortOrder);
  }

  if (patch.status) {
    target.status = patch.status;
    target.isActive = patch.status === 'active';
  }
  if (typeof patch.isActive === 'boolean') {
    target.isActive = patch.isActive;
    if (!patch.status) {
      target.status = patch.isActive ? 'active' : 'hidden';
    }
  }

  target.updatedAt = nowIso;
  addSyncLog(state, {
    section: 'categories',
    action: 'update',
    actor: patch.actor ?? 'admin',
    targetId: target.id,
    result: 'success',
    summary: `Perbarui kategori "${target.name}" (${target.status})`,
    count: 1,
    engine: 'typescript',
  });
  saveAndEmit(
    state,
    { type: 'catalog_updated', section: 'categories', scope: 'categories', ids: [target.id] },
    storePath
  );

  return { ok: true, category: target, syncVersion: state.syncVersion };
}

export function mergeCategoryNodes(
  input: { sourceId: string; targetId: string; actor?: string },
  storePath = DEFAULT_STORE_PATH
): { ok: true; movedCount: number; target: CategoryNode; syncVersion: number } | { ok: false; error: string; status: number } {
  const state = getStoreState(storePath);
  if (input.sourceId === input.targetId) {
    return { ok: false, error: 'Kategori sumber dan tujuan tidak boleh sama.', status: 400 };
  }
  const source = state.categories.find((c) => c.id === input.sourceId);
  const target = state.categories.find((c) => c.id === input.targetId);
  if (!source || !target) {
    return { ok: false, error: 'Kategori sumber atau tujuan tidak ditemukan.', status: 404 };
  }

  let movedCount = 0;
  const targetParent =
    target.parentId !== null
      ? state.categories.find((c) => c.id === target.parentId)
      : null;

  const isSourceMain = source.parentId === null;
  const isTargetMain = target.parentId === null;

  if (isSourceMain && isTargetMain) {
    // Re-parent any child subcategories from source to target (deduplicating matching names)
    const childSubs = state.categories.filter((c) => c.parentId === source.id);
    for (const sub of childSubs) {
      const targetSibling = state.categories.find(
        (c) => c.parentId === target.id && c.name.toLowerCase() === sub.name.toLowerCase()
      );
      if (targetSibling) {
        for (const v of state.videos) {
          if (v.subcategoryId === sub.id) v.subcategoryId = targetSibling.id;
        }
        for (const p of state.products) {
          if (p.subcategoryId === sub.id) p.subcategoryId = targetSibling.id;
        }
        for (const k of state.keywords) {
          if (k.subcategoryId === sub.id) k.subcategoryId = targetSibling.id;
        }
        state.categories = state.categories.filter((c) => c.id !== sub.id);
      } else {
        sub.parentId = target.id;
      }
    }
  }

  for (const v of state.videos) {
    if (isSourceMain) {
      if (v.categoryId === source.id || v.category.toLowerCase() === source.name.toLowerCase()) {
        v.category = isTargetMain ? target.name : targetParent?.name ?? target.name;
        v.categoryId = isTargetMain ? target.id : targetParent?.id ?? target.id;
        if (!isTargetMain) {
          v.subCategory = target.name;
          v.subcategoryId = target.id;
        }
        movedCount += 1;
      }
    } else if (v.subcategoryId === source.id || v.subCategory?.toLowerCase() === source.name.toLowerCase()) {
      v.subCategory = target.name;
      v.subcategoryId = isTargetMain ? undefined : target.id;
      if (isTargetMain) {
        v.category = target.name;
        v.categoryId = target.id;
        v.subCategory = undefined;
      } else if (targetParent) {
        v.category = targetParent.name;
        v.categoryId = targetParent.id;
      }
      movedCount += 1;
    }
  }

  for (const p of state.products) {
    if (isSourceMain) {
      if (p.categoryId === source.id || p.category.toLowerCase() === source.name.toLowerCase()) {
        p.category = isTargetMain ? target.name : targetParent?.name ?? target.name;
        p.categoryId = isTargetMain ? target.id : targetParent?.id ?? target.id;
        if (!isTargetMain) {
          p.subCategory = target.name;
          p.subcategory = target.name;
          p.subcategoryId = target.id;
        }
        movedCount += 1;
      }
    } else if (
      p.subcategoryId === source.id ||
      (p.subCategory || p.subcategory)?.toLowerCase() === source.name.toLowerCase()
    ) {
      if (isTargetMain) {
        p.category = target.name;
        p.categoryId = target.id;
        p.subCategory = undefined;
        p.subcategory = 'General';
        p.subcategoryId = undefined;
      } else {
        p.subCategory = target.name;
        p.subcategory = target.name;
        p.subcategoryId = target.id;
        if (targetParent) {
          p.category = targetParent.name;
          p.categoryId = targetParent.id;
        }
      }
      movedCount += 1;
    }
  }

  for (const k of state.keywords) {
    if (isSourceMain) {
      if (k.categoryId === source.id || k.category?.toLowerCase() === source.name.toLowerCase()) {
        k.category = isTargetMain ? target.name : targetParent?.name ?? target.name;
        k.categoryId = isTargetMain ? target.id : targetParent?.id ?? target.id;
        movedCount += 1;
      }
    } else if (k.subcategoryId === source.id || k.subCategory?.toLowerCase() === source.name.toLowerCase()) {
      k.subCategory = isTargetMain ? undefined : target.name;
      k.subcategoryId = isTargetMain ? undefined : target.id;
      if (isTargetMain) {
        k.category = target.name;
        k.categoryId = target.id;
      } else if (targetParent) {
        k.category = targetParent.name;
        k.categoryId = targetParent.id;
      }
      movedCount += 1;
    }
  }

  for (const pv of Object.values(state.productViewRecords)) {
    if (isSourceMain && pv.campaign.kategori?.toLowerCase() === source.name.toLowerCase()) {
      pv.campaign.kategori = isTargetMain ? target.name : targetParent?.name ?? target.name;
    }
  }

  // Record source name as alias on target so future imports auto-resolve
  const mergedAliases = new Set([...(target.aliases ?? []), source.name.toLowerCase()]);
  target.aliases = Array.from(mergedAliases);
  target.updatedAt = new Date().toISOString();

  state.categories = state.categories.filter((c) => c.id !== source.id);

  addSyncLog(state, {
    section: 'categories',
    action: 'merge',
    actor: input.actor ?? 'admin',
    targetId: target.id,
    result: 'success',
    summary: `Gabung kategori "${source.name}" -> "${target.name}" (${movedCount} item dipindahkan)`,
    count: movedCount,
    engine: 'typescript',
  });
  saveAndEmit(
    state,
    { type: 'catalog_updated', section: 'categories', scope: 'categories', ids: [target.id] },
    storePath
  );

  return { ok: true, movedCount, target, syncVersion: state.syncVersion };
}

export function deleteCategoryNode(
  id: string,
  options?: { reassignToReview?: boolean; actor?: string },
  storePath = DEFAULT_STORE_PATH
): { ok: true; syncVersion: number; reassignedCount: number } | { ok: false; error: string; status: number } {
  const state = getStoreState(storePath);
  const target = state.categories.find((c) => c.id === id);
  if (!target) {
    return { ok: false, error: 'Kategori tidak ditemukan.', status: 404 };
  }

  const hasChildren = state.categories.some((c) => c.parentId === id);
  if (hasChildren && !options?.reassignToReview) {
    return {
      ok: false,
      error: 'Kategori masih memiliki subkategori. Hapus/gabungkan subkategori terlebih dahulu.',
      status: 409,
    };
  }

  const targetNameLow = target.name.toLowerCase();
  let usedCount = 0;
  for (const v of state.videos) {
    if (
      (target.parentId === null && (v.categoryId === id || v.category.toLowerCase() === targetNameLow)) ||
      (target.parentId !== null && (v.subcategoryId === id || v.subCategory?.toLowerCase() === targetNameLow))
    ) {
      usedCount += 1;
    }
  }
  for (const p of state.products) {
    if (
      (target.parentId === null && (p.categoryId === id || p.category.toLowerCase() === targetNameLow)) ||
      (target.parentId !== null && (p.subcategoryId === id || p.subCategory?.toLowerCase() === targetNameLow))
    ) {
      usedCount += 1;
    }
  }

  if (usedCount > 0 && !options?.reassignToReview) {
    return {
      ok: false,
      error: `Kategori "${target.name}" masih dipakai oleh ${usedCount} item. Gunakan fitur Gabungkan atau konfirmasi pindah ke Perlu Tinjau.`,
      status: 409,
    };
  }

  if (usedCount > 0) {
    for (const v of state.videos) {
      if (target.parentId === null && (v.categoryId === id || v.category.toLowerCase() === targetNameLow)) {
        v.category = REVIEW_CATEGORY_LABEL;
        v.categoryId = undefined;
        v.subCategory = undefined;
        v.subcategoryId = undefined;
      } else if (target.parentId !== null && (v.subcategoryId === id || v.subCategory?.toLowerCase() === targetNameLow)) {
        v.subCategory = undefined;
        v.subcategoryId = undefined;
      }
    }
    for (const p of state.products) {
      if (target.parentId === null && (p.categoryId === id || p.category.toLowerCase() === targetNameLow)) {
        p.category = REVIEW_CATEGORY_LABEL;
        p.categoryId = undefined;
        p.subCategory = undefined;
        p.subcategoryId = undefined;
      } else if (target.parentId !== null && (p.subcategoryId === id || p.subCategory?.toLowerCase() === targetNameLow)) {
        p.subCategory = undefined;
        p.subcategory = 'General';
        p.subcategoryId = undefined;
      }
    }
  }

  state.categories = state.categories.filter((c) => c.id !== id && c.parentId !== id);
  addSyncLog(state, {
    section: 'categories',
    action: 'delete',
    actor: options?.actor ?? 'admin',
    targetId: id,
    result: 'success',
    summary: `Hapus kategori "${target.name}"`,
    count: usedCount,
    engine: 'typescript',
  });
  saveAndEmit(
    state,
    { type: 'catalog_updated', section: 'categories', scope: 'categories', ids: [id] },
    storePath
  );

  return { ok: true, syncVersion: state.syncVersion, reassignedCount: usedCount };
}

export interface CommitBulkCatalogInput {
  batchId: string;
  targetSyncVersion?: number;
  idempotencyKey?: string;
  actor?: string;
  sourceName: string;
  videos: ContentItem[];
  products: ProductItem[];
  keywords: KeywordItem[];
  productViewEntries: ProductViewCatalogEntry[];
  autoCreateCategories?: PendingAutoCategoryProposal[];
  mappingProfile?: MappingProfile;
  summary: {
    totalRows: number;
    newCount: number;
    updatedCount: number;
    skippedCount: number;
    reviewCount: number;
    invalidCount: number;
  };
  simulateFailureAfterStage?: boolean;
}

export type CommitBulkCatalogResult =
  | {
      ok: true;
      syncVersion: number;
      historyEntry: ImportHistoryEntry;
      idempotentReplay?: boolean;
    }
  | { ok: false; error: string; status: number };

export function commitBulkCatalogTransaction(
  input: CommitBulkCatalogInput,
  storePath = DEFAULT_STORE_PATH
): CommitBulkCatalogResult {
  const state = getStoreState(storePath);

  const idemKey = input.idempotencyKey?.trim();
  if (idemKey) {
    const existing = state.idempotencyRecords[`bulk_commit:${idemKey}`];
    if (existing) {
      const existingHistory =
        state.importHistory.find((h) => h.id === existing.resourceId) ??
        state.importHistory[0];
      if (existingHistory) {
        return {
          ok: true,
          syncVersion: state.syncVersion,
          historyEntry: existingHistory,
          idempotentReplay: true,
        };
      }
    }
  }

  if (
    typeof input.targetSyncVersion === 'number' &&
    state.syncVersion !== input.targetSyncVersion
  ) {
    return {
      ok: false,
      error:
        'Katalog telah berubah oleh sesi lain sejak preview dibuat. Muat ulang dan periksa konflik sebelum menyimpan.',
      status: 409,
    };
  }

  // Work on cloned draft collections so any failure rolls back completely
  const draftCategories = structuredClone(state.categories);
  const draftVideos = structuredClone(state.videos);
  const draftProducts = structuredClone(state.products);
  const draftKeywords = structuredClone(state.keywords);
  const draftPv = structuredClone(state.productViewRecords);
  const draftProfiles = structuredClone(state.mappingProfiles);

  try {
    const nowIso = new Date().toISOString();
    const todayIso = nowIso.slice(0, 10);
    const explicitProductIds = new Set<string>();

    // Auto-create confirmed unknown categories/subcategories with status='pending_review'
    if (Array.isArray(input.autoCreateCategories) && input.autoCreateCategories.length > 0) {
      const insertCategoryDraft = (name: string, parentId: string | null): CategoryNode => {
        const cleanName = sanitizeCategoryLabel(name);
        const existing = draftCategories.find(
          (c) =>
            (c.parentId ?? null) === parentId &&
            c.name.trim().toLowerCase() === cleanName.toLowerCase()
        );
        if (existing) return existing;

        let slug = slugifyCategory(cleanName);
        let suffix = 2;
        while (
          draftCategories.some(
            (c) => (c.parentId ?? null) === parentId && c.slug === slug
          )
        ) {
          slug = `${slugifyCategory(cleanName).slice(0, 52)}-${suffix}`;
          suffix += 1;
        }
        const maxSort = draftCategories
          .filter((c) => (c.parentId ?? null) === parentId)
          .reduce((acc, c) => Math.max(acc, c.sortOrder), 0);
        const parentNode = parentId
          ? draftCategories.find((c) => c.id === parentId)
          : undefined;
        const created: CategoryNode = {
          id: `${parentId ? 'sub' : 'cat'}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
          parentId,
          name: cleanName,
          slug,
          sortOrder: maxSort + 10,
          isActive: true,
          status: 'pending_review',
          source: 'auto',
          isAutoCreated: true,
          visualKey: parentNode?.visualKey ?? 'video_skincare',
          aliases: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        draftCategories.push(created);
        return created;
      };

      const mainProposals = input.autoCreateCategories.filter((p) => !p.parentName);
      const subProposals = input.autoCreateCategories.filter((p) => Boolean(p.parentName));

      for (const prop of mainProposals) {
        if (prop.name && prop.name.toLowerCase() !== REVIEW_CATEGORY_LABEL.toLowerCase()) {
          insertCategoryDraft(prop.name, null);
        }
      }
      for (const prop of subProposals) {
        if (!prop.name || !prop.parentName) continue;
        const parentLookup = resolveCategoryInTree(prop.parentName, undefined, draftCategories);
        let parentId = parentLookup.matched ? parentLookup.categoryId ?? null : null;
        if (!parentId) {
          const createdParent = insertCategoryDraft(prop.parentName, null);
          parentId = createdParent.id;
        }
        insertCategoryDraft(prop.name, parentId);
      }
    }

    const stampCategoryIds = <T extends { category?: string; subCategory?: string; categoryId?: string; subcategoryId?: string }>(
      rec: T
    ): T => {
      if (!rec.category || rec.category === REVIEW_CATEGORY_LABEL || rec.category === 'REVIEW') {
        return rec;
      }
      const lookup = resolveCategoryInTree(rec.category, rec.subCategory, draftCategories);
      if (lookup.matched) {
        return {
          ...rec,
          category: lookup.category,
          ...(lookup.subCategory ? { subCategory: lookup.subCategory } : {}),
          ...(lookup.categoryId ? { categoryId: lookup.categoryId } : {}),
          ...(lookup.subcategoryId ? { subcategoryId: lookup.subcategoryId } : {}),
        };
      }
      return rec;
    };

    for (const rawProduct of input.products) {
      const item = stampCategoryIds(rawProduct);
      explicitProductIds.add(item.id);
      const stamped: ProductItem = {
        ...item,
        updatedAt: nowIso,
      };
      const idx = draftProducts.findIndex((p) => p.id === stamped.id);
      if (idx >= 0) draftProducts[idx] = stamped;
      else draftProducts.unshift(stamped);
    }

    for (const rawItemUnstamped of input.videos) {
      const rawItem = stampCategoryIds(rawItemUnstamped);
      const linkedProd = rawItem.productId
        ? draftProducts.find((p) => p.id === rawItem.productId)
        : undefined;
      const linkedPv = rawItem.productId ? draftPv[rawItem.productId] : undefined;
      const refPrice = linkedProd?.price ?? linkedPv?.campaign.harga_idr ?? null;

      const item: ContentItem = {
        ...rawItem,
        estimatedGmv:
          rawItem.estimatedGmv !== null && rawItem.estimatedGmv > 0
            ? rawItem.estimatedGmv
            : (rawItem.sales ?? 0) > 0 && refPrice && refPrice > 0
            ? (rawItem.sales ?? 0) * refPrice
            : rawItem.estimatedGmv ?? null,
        shopVerified: Boolean(rawItem.shopVerified),
        updatedAt: nowIso,
      };
      const idx = draftVideos.findIndex((v) => v.id === item.id);
      if (idx >= 0) draftVideos[idx] = item;
      else draftVideos.unshift(item);
    }

    if (input.simulateFailureAfterStage) {
      throw new Error('Simulasi kegagalan transaksi setelah tahap produk.');
    }

    for (const rawKw of input.keywords) {
      const item = stampCategoryIds(rawKw);
      const stamped: KeywordItem = {
        ...item,
        updatedAt: nowIso,
      };
      const idx = draftKeywords.findIndex((k) => k.id === stamped.id);
      if (idx >= 0) draftKeywords[idx] = stamped;
      else draftKeywords.unshift(stamped);
    }

    for (const entry of input.productViewEntries) {
      const existing = draftPv[entry.product_id];
      draftPv[entry.product_id] = {
        ...entry,
        customProductView: entry.customProductView ?? existing?.customProductView,
        updatedAt: nowIso,
      };
    }

    // Companion commission propagation & partial ProductItem stubs for video productIds
    const videosByPid = new Map<string, ContentItem[]>();
    for (const v of input.videos) {
      const pid = String(v.productId ?? '').trim();
      if (!pid) continue;
      const arr = videosByPid.get(pid) ?? [];
      arr.push(v);
      videosByPid.set(pid, arr);
    }

    for (const [pid, groupVideos] of videosByPid.entries()) {
      let totalVideoSales = 0;
      let totalVideoGmv = 0;
      let latestCommission: number | null = null;
      let bestCategory = '';
      let bestSubCategory = '';
      let bestVisualKey = 'video_skincare';
      let bestImage = '';

      for (const gv of groupVideos) {
        totalVideoSales += gv.sales ?? 0;
        totalVideoGmv += gv.estimatedGmv || 0;
        if (typeof gv.commission === 'number' && Number.isFinite(gv.commission)) {
          latestCommission = gv.commission;
        }
        if (!bestCategory && gv.category && gv.category !== 'REVIEW' && gv.category !== REVIEW_CATEGORY_LABEL) {
          bestCategory = gv.category;
        }
        if (!bestSubCategory && gv.subCategory) {
          bestSubCategory = gv.subCategory;
        }
        if (gv.visualKey) bestVisualKey = gv.visualKey;
        if (!bestImage && gv.image) bestImage = gv.image;
      }

      const existingProdIdx = draftProducts.findIndex((p) => p.id === pid);
      if (existingProdIdx >= 0) {
        if (!explicitProductIds.has(pid)) {
          const prev = draftProducts[existingProdIdx];
          let changed = false;
          const nextProd: ProductItem = { ...prev };
          if (latestCommission !== null && prev.commission !== latestCommission) {
            nextProd.commission = latestCommission;
            changed = true;
          }
          if (bestSubCategory && !prev.subCategory) {
            nextProd.subCategory = bestSubCategory;
            if (!prev.subcategory || prev.subcategory === 'General') {
              nextProd.subcategory = bestSubCategory;
            }
            changed = true;
          }
          if (changed) {
            nextProd.updatedAt = nowIso;
            draftProducts[existingProdIdx] = nextProd;
          }
        }
      } else {
        const stubLookup = bestCategory
          ? resolveCategoryInTree(bestCategory, bestSubCategory || undefined, draftCategories)
          : null;
        const stub: ProductItem = {
          id: pid,
          name: `Produk TikTok Shop #${pid.slice(-6)}`,
          category: stubLookup?.matched ? stubLookup.category : bestCategory || REVIEW_CATEGORY_LABEL,
          ...(stubLookup?.categoryId ? { categoryId: stubLookup.categoryId } : {}),
          subcategory: bestSubCategory || 'General',
          ...(bestSubCategory ? { subCategory: bestSubCategory } : {}),
          ...(stubLookup?.subcategoryId ? { subcategoryId: stubLookup.subcategoryId } : {}),
          shopName: '—',
          price: null,
          rating: null,
          commission: latestCommission,
          views: null,
          unitsSold: totalVideoSales > 0 ? totalVideoSales : null,
          estimatedGmv: totalVideoGmv > 0 ? totalVideoGmv : null,
          salesGrowth: null,
          conversionRate: null,
          affiliateCreators: null,
          trendingRank: null,
          badge: null,
          description: `Ringkasan produk otomatis dari ${groupVideos.length} video affiliate terimpor.`,
          tiktokShopUrl: `https://shop-id.tiktok.com/view/product/${pid}`,
          ...(bestImage ? { image: bestImage } : {}),
          visualKey: bestVisualKey,
          gallery: [
            {
              id: 'g1',
              label: 'Primary',
              ...(bestImage ? { image: bestImage } : {}),
              visualKey: bestVisualKey,
            },
          ],
          addedAt: todayIso,
          historicalData: null,
          creators: [],
          autoCategorized: false,
          categoryReason: bestCategory
            ? `Diwariskan dari video batch (${bestCategory})`
            : 'Stub otomatis dari video affiliate',
          categorySource: 'manual',
          shopVerified: false,
          validationStatus: 'partial',
          updatedAt: nowIso,
        };
        draftProducts.unshift(stub);
      }

      if (draftPv[pid]) {
        const prevPv = draftPv[pid];
        const nextCamp = { ...prevPv.campaign };
        if (!explicitProductIds.has(pid) && latestCommission !== null) {
          nextCamp.komisi_persen = latestCommission;
          if (nextCamp.harga_idr > 0) {
            nextCamp.komisi_idr = Math.round((nextCamp.harga_idr * latestCommission) / 100);
          }
        }
        const existingRelIds = new Set(nextCamp.relevantContentIds ?? []);
        const existingVidIds = new Set((nextCamp.videos ?? []).map((vv) => vv.video_id));
        const nextVideos = [...(nextCamp.videos ?? [])];
        for (const gv of groupVideos) {
          existingRelIds.add(gv.id);
          if (!existingVidIds.has(gv.id)) {
            nextVideos.push({
              video_id: gv.id,
              sales: gv.sales ?? 0,
              engagement_rate: gv.engagementRate,
            });
            existingVidIds.add(gv.id);
          }
        }
        nextCamp.relevantContentIds = Array.from(existingRelIds);
        nextCamp.videos = nextVideos;
        draftPv[pid] = {
          ...prevPv,
          campaign: nextCamp,
          updatedAt: nowIso,
        };
      }
    }

    if (input.mappingProfile) {
      draftProfiles[input.mappingProfile.profileKey] = input.mappingProfile;
    }

    const totalSaved =
      input.videos.length +
      input.products.length +
      input.keywords.length +
      input.productViewEntries.length;

    const historyEntry: ImportHistoryEntry = {
      id: `imp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      batchId: input.batchId,
      actor: input.actor ?? 'admin',
      sourceName: input.sourceName,
      totalRows: input.summary.totalRows,
      savedCount: totalSaved,
      newCount: input.summary.newCount,
      updatedCount: input.summary.updatedCount,
      skippedCount: input.summary.skippedCount,
      reviewCount: input.summary.reviewCount,
      invalidCount: input.summary.invalidCount,
      syncVersionAfter: state.syncVersion + 1,
      status: 'committed',
      createdAt: new Date().toISOString(),
    };

    // Commit draft atomically
    state.categories = draftCategories;
    state.videos = draftVideos;
    state.products = draftProducts;
    state.keywords = draftKeywords;
    state.productViewRecords = draftPv;
    state.mappingProfiles = draftProfiles;
    state.importHistory.unshift(historyEntry);
    if (state.importHistory.length > 50) {
      state.importHistory = state.importHistory.slice(0, 50);
    }
    if (idemKey) {
      state.idempotencyRecords[`bulk_commit:${idemKey}`] = {
        action: 'bulk_commit',
        resourceId: historyEntry.id,
        status: 200,
        createdAt: historyEntry.createdAt,
      };
    }

    addSyncLog(state, {
      section: 'bulk-import',
      action: 'bulk-import',
      actor: input.actor ?? 'admin',
      targetId: historyEntry.id,
      result: 'success',
      summary: `Impor massal "${input.sourceName}": ${input.summary.newCount} baru, ${input.summary.updatedCount} diperbarui (${totalSaved} total disimpan)`,
      count: totalSaved,
      engine: 'typescript',
    });

    saveAndEmit(
      state,
      { type: 'catalog_updated', section: 'bulk-import', scope: 'all' },
      storePath
    );

    return {
      ok: true,
      syncVersion: state.syncVersion,
      historyEntry,
    };
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Transaksi dibatalkan (rollback): ${err.message}`
          : 'Transaksi impor gagal dan seluruh perubahan dibatalkan.',
      status: 500,
    };
  }
}

/** Ambil ulang Secret Key klien (khusus Admin) dan catat di log audit. */
export function revealUserSecretKey(
  userId: string,
  actor = 'admin',
  storePath = DEFAULT_STORE_PATH
): { ok: true; key: string } | { ok: false; error: string; status: number } {
  const state = getStoreState(storePath);
  const user = state.users.find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'Klien tidak ditemukan.', status: 404 };
  const key = user.secretKeyEnc ? openSecret(user.secretKeyEnc) : null;
  if (!key) {
    return {
      ok: false,
      error: 'Key klien ini dibuat sebelum fitur salin ulang. Tekan "Ganti Key" sekali, setelah itu bisa disalin kapan saja.',
      status: 409,
    };
  }
  addSyncLog(state, {
    section: 'users',
    action: 'reveal-key',
    actor,
    targetId: userId,
    result: 'success',
    summary: `Secret Key klien ${user.name} disalin ulang`,
    count: 1,
    engine: 'typescript',
  });
  saveAndEmit(state, { type: 'admin_updated', section: 'users' }, storePath);
  return { ok: true, key };
}

/** Data Product View dari input Admin (record atau produk katalog) tanpa menunggu marketplace.
 *  Mengembalikan null bila ID belum pernah diinput. */
export function getAdminProductView(productId: string, storePath = DEFAULT_STORE_PATH) {
  const state = getStoreState(storePath);
  const entry = state.productViewRecords[productId];
  // Record hasil fetch live tetap diperbarui dari marketplace.
  if (entry && !entry.extra?.extractionSource) {
    return { data: buildFallbackProductViewData(entry, storePath), campaignInsight: entry.campaign };
  }
  const product = state.products.find((p) => p.id === productId);
  if (entry || !product) return null;
  const synthetic: ProductViewCatalogEntry = {
    product_id: product.id,
    campaign: {
      product_id: product.id,
      harga_idr: product.price ?? 0,
      komisi_persen: product.commission ?? 0,
      komisi_idr: Math.round(((product.price ?? 0) * (product.commission ?? 0)) / 100),
      total_sales: product.unitsSold ?? 0,
      tren: 'katalog',
      pertumbuhan_persen: 0,
      analisis: product.description ?? product.name,
      tingkat_keyakinan: 'data-admin',
      market: 'ID',
      periode: 'katalog',
      kategori: product.category ?? 'Lainnya',
      catatan: '',
      videos: [],
    },
    updatedAt: new Date().toISOString(),
  };
  return { data: buildFallbackProductViewData(synthetic, storePath), campaignInsight: null };
}

export function getProductViewEntry(
  productId: string,
  storePath = DEFAULT_STORE_PATH
): ProductViewCatalogEntry | null {
  const state = getStoreState(storePath);
  return state.productViewRecords[productId] ?? null;
}

export function buildFallbackProductViewData(
  entry: ProductViewCatalogEntry,
  storePath = DEFAULT_STORE_PATH
): ProductViewData {
  const state = getStoreState(storePath);
  const catalogProduct = state.products.find((p) => p.id === entry.product_id);
  const custom = entry.customProductView;

  const title =
    custom?.title ||
    catalogProduct?.name ||
    `TikTok Shop Product ${entry.product_id} (${entry.campaign.kategori})`;

  const formattedPrice = `Rp${entry.campaign.harga_idr.toLocaleString('id-ID')}`;
  const images =
    custom?.images && custom.images.length > 0
      ? custom.images
      : catalogProduct?.image
      ? [catalogProduct.image]
      : [];

  return {
    productId: entry.product_id,
    platform: 'tiktok_shop',
    canonicalUrl: `https://shop-id.tiktok.com/view/product/${entry.product_id}`,
    semanticUrl: `https://shop-id.tokopedia.com/pdp/product/${entry.product_id}`,
    extractionSource: 'loaderData',
    title,
    descriptionText:
      custom?.descriptionText ||
      catalogProduct?.description ||
      entry.campaign.analisis,
    descriptionBlocks:
      custom?.descriptionBlocks && custom.descriptionBlocks.length > 0
        ? custom.descriptionBlocks
        : [
            {
              type: 'text',
              text: entry.campaign.analisis || catalogProduct?.description || title,
            },
          ],
    images,
    thumbnails: images,
    price: custom?.price ?? {
      realPrice: formattedPrice,
      currency: 'IDR',
    },
    soldCount: entry.campaign.total_sales ?? catalogProduct?.unitsSold ?? null,
    totalStock: custom?.totalStock ?? null,
    rating: custom?.rating ?? catalogProduct?.rating ?? null,
    reviewCount: custom?.reviewCount ?? null,
    categories:
      custom?.categories && custom.categories.length > 0
        ? custom.categories
        : [entry.campaign.kategori],
    saleProps: custom?.saleProps ?? [],
    skus: custom?.skus ?? [],
    specifications: custom?.specifications ?? [],
    seller: custom?.seller ?? {
      name: catalogProduct?.shopName ?? 'Toko Terkurasi Admin',
      rating: catalogProduct?.rating ?? null,
    },
    reviews: custom?.reviews ?? [],
    fetchedAt: entry.updatedAt,
  };
}

function parsePriceTextToIdr(text: string | undefined | null): number {
  if (!text) return 0;
  const digits = text.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const value = Number(digits);
  return Number.isFinite(value) ? Math.round(value) : 0;
}

/**
 * Menyimpan hasil fetch live Product View ke katalog sehingga tampilan
 * berikutnya instan, dan data "stale" tetap bisa ditampilkan bila marketplace
 * sedang memicu security check. Tidak fatal bila gagal (read-only mode).
 */
export function saveProductViewEntryFromLive(
  data: ProductViewData,
  storePath = DEFAULT_STORE_PATH
): { ok: boolean } {
  try {
    const state = getStoreState(storePath);
    const now = new Date().toISOString();
    const existing = state.productViewRecords[data.productId];

    const livePriceIdr =
      parsePriceTextToIdr(data.price?.realPrice) ||
      parsePriceTextToIdr(data.price?.minSkuPrice) ||
      parsePriceTextToIdr(data.price?.maxSkuPrice);

    const { productId: _ignored, fetchedAt: _fetchedAt, ...restOfData } = data;

    const campaign: AffiliateCampaignProduct = {
      product_id: data.productId,
      harga_idr:
        livePriceIdr > 0 ? livePriceIdr : (existing?.campaign.harga_idr ?? 0),
      komisi_persen: existing?.campaign.komisi_persen ?? 0,
      komisi_idr: existing?.campaign.komisi_idr ?? 0,
      total_sales: data.soldCount ?? existing?.campaign.total_sales ?? 0,
      tren: existing?.campaign.tren ?? 'live',
      pertumbuhan_persen: existing?.campaign.pertumbuhan_persen ?? 0,
      analisis:
        data.descriptionText?.slice(0, 400) ||
        existing?.campaign.analisis ||
        data.title,
      tingkat_keyakinan: existing?.campaign.tingkat_keyakinan ?? 'data-live',
      market: existing?.campaign.market ?? 'ID',
      periode: existing?.campaign.periode ?? 'live',
      kategori: data.categories?.[0] ?? existing?.campaign.kategori ?? 'Lainnya',
      subCategory: data.categories?.[1] ?? existing?.campaign.subCategory,
      catatan: existing?.campaign.catatan ?? '',
      videos: existing?.campaign.videos ?? [],
    };

    state.productViewRecords[data.productId] = {
      product_id: data.productId,
      campaign,
      customProductView: {
        ...restOfData,
      },
      extra: {
        ...(existing?.extra ?? {}),
        fetchedAtLive: data.fetchedAt ?? now,
        extractionSource: data.extractionSource,
      },
      updatedAt: now,
    };

    addSyncLog(state, {
      section: 'product-view',
      action: 'update',
      summary: `Data live Product View tersimpan: ${data.title.slice(0, 80)}`,
      count: 1,
      engine: 'typescript',
      targetId: data.productId,
      result: 'success',
    });

    saveAndEmit(
      state,
      {
        type: 'catalog_updated',
        section: 'product-view',
        scope: 'product_view',
        ids: [data.productId],
      },
      storePath
    );
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

// ---------------------------------------------------------------------------
// Thumbnail helpers
// ---------------------------------------------------------------------------

export function updateVideoThumbnail(
  videoId: string,
  patch: {
    key?: string;
    status?: 'ok' | 'pending' | 'failed' | 'missing';
    source?: 'upload' | 'url' | 'oembed';
    error?: string;
  },
  storePath = DEFAULT_STORE_PATH
): boolean {
  const state = getStoreState(storePath);
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return false;

  if (patch.key) {
    video.thumbnailKey = patch.key;
    video.image = `/api/thumbs/${encodeURIComponent(patch.key)}`;
    video.thumbnailStatus = patch.status === 'failed' ? 'failed' : 'ready';
    video.thumbnailSource = patch.source;
    video.thumbnailUpdatedAt = new Date().toISOString();
  } else if (patch.status) {
    video.thumbnailStatus = patch.status === 'ok' ? 'ready' : patch.status;
    if (patch.source) video.thumbnailSource = patch.source;
    if (patch.status === 'missing' || patch.status === 'failed') {
      video.thumbnailUpdatedAt = new Date().toISOString();
    }
  }

  addSyncLog(state, {
    section: 'thumbnails',
    action: 'update',
    summary: `Thumbnail video ${videoId}: ${patch.key ? 'tersimpan' : patch.status}`,
    count: 1,
    engine: 'typescript',
    targetId: videoId,
    result: patch.status === 'failed' ? 'rejected' : 'success',
  });
  saveAndEmit(
    state,
    {
      type: 'catalog_updated',
      section: 'content',
      scope: 'content',
      ids: [videoId],
    },
    storePath
  );
  return true;
}

export function updateProductThumbnail(
  productId: string,
  patch: {
    key?: string;
    status?: 'ok' | 'pending' | 'failed' | 'missing';
    source?: 'upload' | 'url' | 'oembed';
  },
  storePath = DEFAULT_STORE_PATH
): boolean {
  const state = getStoreState(storePath);
  const product = state.products.find((p) => p.id === productId);
  if (!product) return false;
  if (patch.key) {
    product.thumbnailKey = patch.key;
    product.image = `/api/thumbs/${encodeURIComponent(patch.key)}`;
    product.thumbnailStatus = 'ready';
    product.thumbnailSource = patch.source;
    product.thumbnailUpdatedAt = new Date().toISOString();
  } else if (patch.status) {
    product.thumbnailStatus = patch.status === 'ok' ? 'ready' : patch.status;
  }
  addSyncLog(state, {
    section: 'thumbnails',
    action: 'update',
    summary: `Thumbnail produk ${productId}: ${patch.key ? 'tersimpan' : patch.status}`,
    count: 1,
    engine: 'typescript',
    targetId: productId,
    result: 'success',
  });
  saveAndEmit(
    state,
    { type: 'catalog_updated', section: 'products', scope: 'products', ids: [productId] },
    storePath
  );
  return true;
}

export async function enrichPendingThumbnails(
  options?: { limit?: number; storePath?: string }
): Promise<{ processed: number; ok: number; failed: number }> {
  const storePath = options?.storePath ?? DEFAULT_STORE_PATH;
  const state = getStoreState(storePath);
  const limit = options?.limit ?? 24;
  const isHttpsImage = (v: string | undefined): v is string =>
    typeof v === 'string' && v.startsWith('https://');

  const videoCandidates = state.videos
    .filter(
      (v) =>
        (v.thumbnailStatus === 'pending' || v.thumbnailStatus === 'missing') &&
        (isHttpsImage(v.image) || Boolean(v.tiktokUrl?.trim()))
    )
    .slice(0, limit);
  const productCandidates = state.products
    .filter(
      (p) =>
        (p.thumbnailStatus === 'pending' || p.thumbnailStatus === 'missing') &&
        isHttpsImage(p.image)
    )
    .slice(0, limit);

  let ok = 0;
  let failed = 0;
  const results = await runWithConcurrency([
    ...videoCandidates.map((video) => async () => {
      if (isHttpsImage(video.image)) {
        try {
          const stored = await fetchAndStoreThumbnail(video.image);
          updateVideoThumbnail(
            video.id,
            { key: stored.key, status: 'ok', source: 'url' },
            storePath
          );
          return stored.key;
        } catch {
          // Gagal unduh langsung: coba oEmbed sebagai fallback bila ada URL TikTok.
          if (video.tiktokUrl?.trim()) {
            const remote = await fetchOEmbedThumbnail(video.tiktokUrl);
            if (remote) {
              const stored = await fetchAndStoreThumbnail(remote);
              updateVideoThumbnail(
                video.id,
                { key: stored.key, status: 'ok', source: 'oembed' },
                storePath
              );
              return stored.key;
            }
          }
          updateVideoThumbnail(video.id, { status: 'failed', source: 'url' }, storePath);
          throw new Error(`Thumbnail video ${video.id} gagal dirender.`);
        }
      }
      // Tanpa gambar tetapi ada URL TikTok: ambil cover via oEmbed.
      const remote = await fetchOEmbedThumbnail(String(video.tiktokUrl));
      if (!remote) {
        updateVideoThumbnail(
          video.id,
          { status: 'missing', source: 'oembed' },
          storePath
        );
        throw new Error(`Cover oEmbed video ${video.id} tidak tersedia.`);
      }
      const stored = await fetchAndStoreThumbnail(remote);
      updateVideoThumbnail(
        video.id,
        { key: stored.key, status: 'ok', source: 'oembed' },
        storePath
      );
      return stored.key;
    }),
    ...productCandidates.map((product) => async () => {
      const stored = await fetchAndStoreThumbnail(String(product.image), {
        shape: 'square',
      });
      updateProductThumbnail(
        product.id,
        { key: stored.key, status: 'ok', source: 'url' },
        storePath
      );
      return stored.key;
    }),
  ]);
  for (const r of results) {
    if (r.ok) ok += 1;
    else failed += 1;
  }
  // Pastikan produk yang gagal unduh berstatus failed (task produk melempar tanpa menandai).
  const postState = getStoreState(storePath);
  for (const product of productCandidates) {
    const current = postState.products.find((p) => p.id === product.id);
    if (current?.thumbnailStatus === 'pending' || current?.thumbnailStatus === 'missing') {
      updateProductThumbnail(product.id, { status: 'failed' }, storePath);
    }
  }
  return { processed: videoCandidates.length + productCandidates.length, ok, failed };
}

/**
 * Jadwalkan pipeline thumbnail berjalan di latar belakang setelah data katalog
 * disimpan (input manual / API). Aman dipanggil berkali-kali — item yang sudah
 * ready dilewati. Tidak pernah melempar error ke pemanggil.
 */
export function scheduleThumbnailEnrichment(
  storePath: string = DEFAULT_STORE_PATH
): void {
  setTimeout(() => {
    void enrichPendingThumbnails({ limit: 24, storePath }).catch(() => {});
  }, 0);
}

export async function enrichOEmbedThumbnail(videoId: string): Promise<boolean> {
  const state = getStoreState();
  const video = state.videos.find((v) => v.id === videoId);
  if (!video) return false;
  const remote = await fetchOEmbedThumbnail(video.tiktokUrl);
  if (!remote) {
    updateVideoThumbnail(videoId, { status: 'missing', source: 'oembed' });
    return false;
  }
  try {
    const stored = await fetchAndStoreThumbnail(remote);
    updateVideoThumbnail(videoId, { key: stored.key, status: 'ok', source: 'oembed' });
    return true;
  } catch {
    updateVideoThumbnail(videoId, { status: 'failed', source: 'oembed' });
    return false;
  }
}

export async function enrichThumbnailFromUrl(
  videoId: string,
  url: string,
  source: 'url' | 'oembed' = 'url'
): Promise<boolean> {
  try {
    const stored = await fetchAndStoreThumbnail(url);
    updateVideoThumbnail(videoId, { key: stored.key, status: 'ok', source });
    return true;
  } catch {
    updateVideoThumbnail(videoId, { status: 'failed', source });
    return false;
  }
}

/** Render ulang thumbnail produk dari URL (potongan persegi 1:1). */
export async function enrichProductThumbnailFromUrl(
  productId: string,
  url: string
): Promise<boolean> {
  try {
    const stored = await fetchAndStoreThumbnail(url, { shape: 'square' });
    updateProductThumbnail(productId, {
      key: stored.key,
      status: 'ok',
      source: 'url',
    });
    return true;
  } catch {
    updateProductThumbnail(productId, { status: 'failed' });
    return false;
  }
}

// ---------------------------------------------------------------------------
// Product requests (user -> admin)
// ---------------------------------------------------------------------------

export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getWibDayWindow(now = new Date()): { start: number; end: number; key: string } {
  const shifted = now.getTime() + WIB_OFFSET_MS;
  const dayStart = Date.UTC(
    new Date(shifted).getUTCFullYear(),
    new Date(shifted).getUTCMonth(),
    new Date(shifted).getUTCDate()
  );
  return {
    start: dayStart - WIB_OFFSET_MS,
    end: dayStart + 86_400_000 - WIB_OFFSET_MS,
    key: new Date(shifted).toISOString().slice(0, 10),
  };
}

export function getDailyRequestLimit(storePath = DEFAULT_STORE_PATH): number {
  const state = getStoreState(storePath);
  const envLimit = Number(process.env.MAX_DAILY_PRODUCT_REQUESTS ?? '0');
  if (Number.isFinite(envLimit) && envLimit > 0) return Math.floor(envLimit);
  return state.settings.dailyProductRequestLimit || 10;
}

export function setDailyRequestLimit(
  limit: number,
  storePath = DEFAULT_STORE_PATH
): number {
  const state = getStoreState(storePath);
  const clean = Math.max(1, Math.min(100, Math.round(limit)));
  state.settings.dailyProductRequestLimit = clean;
  addSyncLog(state, {
    section: 'users',
    action: 'update',
    summary: `Batas harian request produk diubah menjadi ${clean}`,
    count: 1,
    engine: 'typescript',
  });
  saveAndEmit(state, { type: 'admin_updated', section: 'users' }, storePath);
  return clean;
}

export function countUserRequestsToday(
  userId: string,
  storePath = DEFAULT_STORE_PATH
): { used: number; limit: number; resetAt: string } {
  const state = getStoreState(storePath);
  const window = getWibDayWindow();
  const used = state.productRequests.filter((r) => {
    const t = Date.parse(r.createdAt);
    return r.userId === userId && t >= window.start && t < window.end;
  }).length;
  return {
    used,
    limit: getDailyRequestLimit(storePath),
    resetAt: new Date(window.end).toISOString(),
  };
}

function normalizeRequestTypes(input: unknown): ProductRequestType[] {
  const allowed: ProductRequestType[] = [
    'keyword_volume',
    'related_content',
    'product_view',
  ];
  if (!Array.isArray(input)) return [];
  const set = new Set<ProductRequestType>();
  for (const value of input) {
    const v = String(value).trim().toLowerCase();
    if (allowed.includes(v as ProductRequestType)) set.add(v as ProductRequestType);
  }
  return Array.from(set);
}

export function extractProductIdFromInput(raw: string): string {
  const text = String(raw ?? '').trim();
  if (!text) return '';
  const urlMatch = text.match(/\/product\/(\d{8,24})/i);
  if (urlMatch) return urlMatch[1];
  const digits = text.match(/(\d{8,24})/);
  return digits ? digits[1] : '';
}

export function isProductDataAvailable(
  productId: string,
  storePath = DEFAULT_STORE_PATH
): boolean {
  const state = getStoreState(storePath);
  if (state.products.some((p) => p.id === productId)) return true;
  if (state.keywords.some((k) => k.productId === productId)) return true;
  if (state.videos.some((v) => v.productId === productId)) return true;
  if (state.productViewRecords[productId]) return true;
  return false;
}

export interface CreateProductRequestResult {
  ok: boolean;
  status: number;
  error?: string;
  request?: ProductRequest;
  available?: boolean;
  remaining?: number;
  limit?: number;
  resetAt?: string;
}

export function createProductRequest(
  input: {
    userId: string;
    productId: string;
    productUrlRaw?: string;
    requestTypes: unknown;
    note?: string;
  },
  storePath = DEFAULT_STORE_PATH
): CreateProductRequestResult {
  const state = getStoreState(storePath);
  const productId = extractProductIdFromInput(input.productId || input.productUrlRaw || '');
  if (!productId) {
    return { ok: false, status: 400, error: 'Product ID atau URL TikTok Shop tidak valid (8-24 digit).' };
  }
  const requestTypes = normalizeRequestTypes(input.requestTypes);
  if (requestTypes.length === 0) {
    return {
      ok: false,
      status: 400,
      error: 'Pilih minimal satu jenis data (Keyword volume, Konten relevan, atau Product view).',
    };
  }
  const note = String(input.note ?? '').trim().slice(0, 280);

  // Jika data sudah tersedia, jangan buat request & jangan kurangi kuota.
  if (isProductDataAvailable(productId, storePath)) {
    return {
      ok: true,
      status: 200,
      available: true,
      ...countUserRequestsToday(input.userId, storePath),
    };
  }

  const quota = countUserRequestsToday(input.userId, storePath);
  if (quota.used >= quota.limit) {
    return {
      ok: false,
      status: 429,
      error: `Batas ${quota.limit} permintaan per hari tercapai. Reset pukul 00:00 WIB.`,
      remaining: 0,
      limit: quota.limit,
      resetAt: quota.resetAt,
    };
  }

  const now = new Date().toISOString();
  const request: ProductRequest = {
    id: `req_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    userId: input.userId,
    productId,
    productUrlRaw: String(input.productUrlRaw ?? '').slice(0, 500),
    requestTypes,
    note,
    status: 'pending',
    adminNote: '',
    publicNote: '',
    createdAt: now,
    resolvedAt: null,
    fulfilledByBatchId: null,
  };
  state.productRequests.push(request);
  addSyncLog(state, {
    section: 'bulk-import',
    action: 'create',
    summary: `Permintaan produk ${productId} (${requestTypes.join(', ')})`,
    count: 1,
    engine: 'typescript',
    actor: input.userId,
    targetId: request.id,
    result: 'success',
  });
  saveAndEmit(
    state,
    {
      type: 'request_updated',
      section: 'users',
      userId: input.userId,
      ids: [request.id],
    },
    storePath
  );
  return {
    ok: true,
    status: 201,
    request,
    remaining: quota.limit - quota.used - 1,
    limit: quota.limit,
    resetAt: quota.resetAt,
  };
}

export function listMyProductRequests(
  userId: string,
  storePath = DEFAULT_STORE_PATH
): Array<Omit<ProductRequest, 'userId' | 'adminNote'>> {
  const state = getStoreState(storePath);
  return state.productRequests
    .filter((r) => r.userId === userId)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((r) => ({
      id: r.id,
      productId: r.productId,
      productUrlRaw: r.productUrlRaw,
      requestTypes: r.requestTypes,
      note: r.note,
      status: r.status,
      publicNote: r.publicNote,
      createdAt: r.createdAt,
      resolvedAt: r.resolvedAt,
      fulfilledByBatchId: r.fulfilledByBatchId,
    }));
}

export interface AdminProductRequestView extends ProductRequest {
  requesterName: string;
  requesterEmail: string;
  requesterCount: number;
  productName?: string;
  productImage?: string;
  productPrice?: number | null;
  categoryName?: string;
}

export function listAdminProductRequests(
  storePath = DEFAULT_STORE_PATH
): AdminProductRequestView[] {
  const state = getStoreState(storePath);
  const requesterCountByProduct = new Map<string, Set<string>>();
  for (const r of state.productRequests) {
    if (!requesterCountByProduct.has(r.productId)) {
      requesterCountByProduct.set(r.productId, new Set());
    }
    requesterCountByProduct.get(r.productId)?.add(r.userId);
  }
  return state.productRequests
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((r) => {
      const requester = state.users.find((u) => u.id === r.userId);
      const product = state.products.find((p) => p.id === r.productId);
      return {
        ...r,
        requesterName: requester?.name ?? 'Pengguna',
        requesterEmail: requester?.email ?? '',
        requesterCount: requesterCountByProduct.get(r.productId)?.size ?? 0,
        productName: product?.name,
        productImage: product?.image,
        productPrice: product?.price ?? null,
        categoryName: product?.category,
      };
    });
}

export function updateProductRequestStatus(
  id: string,
  patch: {
    status?: 'processing' | 'available' | 'rejected';
    adminNote?: string;
    publicNote?: string;
    fulfilledByBatchId?: string;
  },
  storePath = DEFAULT_STORE_PATH
): { ok: boolean; error?: string; status: number; request?: ProductRequest } {
  const state = getStoreState(storePath);
  const request = state.productRequests.find((r) => r.id === id);
  if (!request) return { ok: false, error: 'Permintaan tidak ditemukan.', status: 404 };
  if (patch.status) request.status = patch.status;
  if (patch.adminNote !== undefined) request.adminNote = String(patch.adminNote).slice(0, 500);
  if (patch.publicNote !== undefined) request.publicNote = String(patch.publicNote).slice(0, 280);
  if (patch.fulfilledByBatchId !== undefined) {
    request.fulfilledByBatchId = patch.fulfilledByBatchId;
  }
  if (patch.status === 'available' || patch.status === 'rejected') {
    request.resolvedAt = new Date().toISOString();
  }
  addSyncLog(state, {
    section: 'bulk-import',
    action: 'update',
    summary: `Status permintaan ${request.productId} -> ${request.status}`,
    count: 1,
    engine: 'typescript',
    targetId: id,
    result: 'success',
  });
  saveAndEmit(
    state,
    {
      type: 'request_updated',
      section: 'users',
      userId: request.userId,
      ids: [id],
    },
    storePath
  );
  return { ok: true, status: 200, request };
}

export function fulfillProductRequestsForBatch(
  productIds: string[],
  batchId: string,
  storePath = DEFAULT_STORE_PATH
): number {
  const state = getStoreState(storePath);
  const idSet = new Set(productIds.filter(Boolean));
  if (idSet.size === 0) return 0;
  let fulfilled = 0;
  for (const request of state.productRequests) {
    if (idSet.has(request.productId) && (request.status === 'pending' || request.status === 'processing')) {
      request.status = 'available';
      request.resolvedAt = new Date().toISOString();
      request.fulfilledByBatchId = batchId;
      fulfilled += 1;
    }
  }
  if (fulfilled > 0) {
    saveAndEmit(
      state,
      { type: 'request_updated', section: 'users', ids: Array.from(idSet) },
      storePath
    );
  }
  return fulfilled;
}

/* ===================== BACKUP & RESTORE JSON (Admin Studio) ===================== */

export interface StoreBackupPayload {
  format: 'larisdata-store-backup';
  version: 1;
  createdAt: string;
  store: PersistedStoreState;
}

/** Buat snapshot backup seluruh store (untuk tombol Backup JSON Admin Studio). */
export function createStoreBackup(
  storePath = DEFAULT_STORE_PATH
): StoreBackupPayload {
  const state = getStoreState(storePath);
  return {
    format: 'larisdata-store-backup',
    version: 1,
    createdAt: new Date().toISOString(),
    store: state,
  };
}

export type RestoreBackupResult =
  | { ok: true; restored: { users: number; products: number; videos: number; keywords: number; categories: number; requests: number } }
  | { ok: false; status: number; error: string };

/** Pulihkan store dari backup hasil createStoreBackup (tombol Restore). */
export function restoreStoreBackup(
  raw: unknown,
  storePath = DEFAULT_STORE_PATH
): RestoreBackupResult {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, status: 400, error: 'Payload backup tidak valid.' };
  }
  const payload = raw as Partial<StoreBackupPayload>;
  if (payload.format !== 'larisdata-store-backup' || payload.version !== 1) {
    return {
      ok: false,
      status: 400,
      error: 'Berkas bukan backup LarisData yang valid (format/version tidak cocok).',
    };
  }
  const store = payload.store;
  if (!store || typeof store !== 'object') {
    return { ok: false, status: 400, error: 'Data store tidak ditemukan dalam backup.' };
  }
  if (
    !Array.isArray(store.categories) ||
    !Array.isArray(store.users) ||
    !Array.isArray(store.products) ||
    !Array.isArray(store.videos) ||
    !Array.isArray(store.keywords)
  ) {
    return {
      ok: false,
      status: 400,
      error: 'Struktur backup tidak lengkap (kategori/user/produk/video/keyword wajib ada).',
    };
  }

  // Validasi bentuk dasar setiap koleksi agar store tidak rusak.
  for (const u of store.users) {
    if (!u || typeof u.id !== 'string' || typeof u.name !== 'string') {
      return { ok: false, status: 400, error: 'Data user pada backup tidak valid.' };
    }
  }
  for (const p of store.products) {
    if (!p || typeof p.id !== 'string' || typeof p.name !== 'string') {
      return { ok: false, status: 400, error: 'Data produk pada backup tidak valid.' };
    }
  }

  const current = getStoreState(storePath);
  // Keamanan: kredensial admin & versi token TIDAK diambil dari backup —
  // mencegah rollback Secret Key lama dan memastikan sesi admin yang sedang
  // melakukan restore tetap aktif.
  const next: PersistedStoreState = {
    ...current,
    adminCredentialHash: current.adminCredentialHash,
    adminTokenVersion: current.adminTokenVersion,
    categories: store.categories,
    users: store.users,
    videos: store.videos,
    products: store.products,
    keywords: store.keywords,
    productViewRecords: store.productViewRecords ?? {},
    syncLogs: store.syncLogs ?? [],
    mappingProfiles: store.mappingProfiles ?? {},
    importHistory: store.importHistory ?? [],
    idempotencyRecords: store.idempotencyRecords ?? {},
    productRequests: Array.isArray(store.productRequests) ? store.productRequests : [],
    settings: {
      dailyProductRequestLimit:
        store.settings?.dailyProductRequestLimit ??
        current.settings.dailyProductRequestLimit,
    },
    syncVersion: (store.syncVersion ?? current.syncVersion) + 1,
    updatedAt: new Date().toISOString(),
  };

  // Salinan cadangan otomatis sebelum menimpa (safety-net restore, hanya mode JSON lokal).
  const tx = getPgTxAls().getStore();
  if (!tx && !isPgConfigured()) {
    try {
      const backupDir = path.join(path.dirname(storePath), 'restore-backups');
      if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
      const autoBackup = path.join(
        backupDir,
        `pre-restore-${Date.now()}.json`
      );
      fs.writeFileSync(autoBackup, JSON.stringify(current, null, 2), { mode: 0o600 });
    } catch {
      // Cadangan best-effort; restore tetap berlanjut.
    }
  }

  if (tx && storePath === DEFAULT_STORE_PATH) {
    tx.draft = next;
    tx.dirty = true;
    tx.events.push({
      type: 'catalog_updated',
      syncVersion: next.syncVersion,
      section: 'bulk-import',
      scope: 'all',
      timestamp: next.updatedAt,
    });
  } else {
    writeStoreAtomic(next, storePath);
    globalThis.__katalisStoreCache = next;
    globalThis.__katalisStorePath = storePath;

    // Umumkan perubahan ke semua klien SSE.
    getSyncBus().emit('sync', {
      type: 'catalog_updated',
      syncVersion: next.syncVersion,
      section: 'bulk-import',
      scope: 'all',
      timestamp: next.updatedAt,
    } as SyncBusEvent);
  }

  return {
    ok: true,
    restored: {
      users: next.users.length,
      products: next.products.length,
      videos: next.videos.length,
      keywords: next.keywords.length,
      categories: next.categories.length,
      requests: next.productRequests.length,
    },
  };
}
