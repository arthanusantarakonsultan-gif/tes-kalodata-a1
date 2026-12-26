import {
  ensurePgSchemaOnce,
  getPgProductById,
  getPgProductViewEntry,
  getPgStoreMeta,
  getPgUserByContact,
  getPgUserByFingerprint,
  getPgUserById,
  isPgConfigured,
  listPgKeywordsPaginated,
  listPgProductRequestsPaginated,
  listPgProductsPaginated,
  listPgUsersPaginated,
  listPgVideosPaginated,
  loadFullStoreFromPg,
  notifyPgSync,
  saveFullStoreToPgTx,
  seedCategoriesTx,
  upsertStoreMetaTx,
  withPgTransaction,
} from './pg-store';
import {
  computeRemainingDays,
  isAdminEmail,
  normalizeEmail,
  normalizePhone,
  sanitizeUserForAdmin,
  verifyLicenseSecretStrictly,
  verifySecretHash,
  computeLookupFingerprint,
} from './auth';
import { openSecret } from './key-vault';
import {
  fetchAndStoreThumbnail,
  fetchOEmbedThumbnail,
  runWithConcurrency,
} from './thumbnails';
import {
  authenticateUnifiedIdentifier,
  buildFallbackProductViewData,
  buildSeedStoreState,
  claimInitialAdminSecret,
  countUserRequestsToday,
  createCategoryNode,
  createProductRequest,
  createStoreBackup,
  deleteCatalogItem,
  deleteCategoryNode,
  deleteUser,
  getAdminOverview,
  getAdminProductView,
  getAdminSecurityInfo,
  getDailyRequestLimit,
  getHydratedPgMeta,
  getPgTxAls,
  getProductViewEntry,
  getStoreState,
  getSyncBus,
  getWorkspaceSnapshot,
  listAdminProductRequests,
  listCategories,
  listMyProductRequests,
  mergeCategoryNodes,
  needsAdminSetup,
  registerUser,
  restoreStoreBackup,
  revealUserSecretKey,
  rotateAdminSecretKey,
  rotateUserSecretKey,
  runSeedAndMigrateOnState,
  saveProductViewEntryFromLive,
  setDailyRequestLimit,
  setHydratedPgState,
  updateCategoryNode,
  updateProductRequestStatus,
  updateProductThumbnail,
  updateUser,
  updateVideoThumbnail,
  upsertCatalogItems,
  validateActiveAdminSession,
  validateActiveMemberSession,
  type PersistedStoreState,
  type RegisterUserInput,
  type RotateUserKeyInput,
  type SyncBusEvent,
  type UpdateUserInput,
} from './server-store';
import type {
  AdminCatalogSection,
  CategoryStatus,
  ProductViewData,
  PublicUserRecord,
  RegisteredUserInternal,
} from './types';

declare global {
  var __katalisPgHydratePromise: Promise<void> | undefined;
}

/**
 * Pastikan cache in-memory sinkron dengan PostgreSQL (bila DATABASE_URL diisi).
 * Pengecekan versi memakai single-row query super cepat pada store_meta (PK id=1).
 * Jika DATABASE_URL kosong, fungsi ini langsung kembali (mode JSON dev).
 */
export async function ensurePgHydrated(forceReload = false): Promise<void> {
  if (!isPgConfigured()) return;

  if (globalThis.__katalisPgHydratePromise) {
    return globalThis.__katalisPgHydratePromise;
  }

  const run = async () => {
    await ensurePgSchemaOnce();
    const meta = await getPgStoreMeta();
    const local = getHydratedPgMeta();
    if (
      !forceReload &&
      local.hasCache &&
      local.syncVersion === meta.syncVersion &&
      local.adminTokenVersion === meta.adminTokenVersion
    ) {
      return;
    }

    let loaded = await loadFullStoreFromPg();
    if (loaded.categories.length === 0) {
      const seed = buildSeedStoreState();
      await withPgTransaction(async (client) => {
        await client.query('SELECT id FROM store_meta WHERE id = 1 FOR UPDATE');
        await seedCategoriesTx(client);
        await upsertStoreMetaTx(client, {
          adminCredentialHash: seed.adminCredentialHash,
          adminTokenVersion: seed.adminTokenVersion,
          syncVersion: Math.max(1, meta.syncVersion),
          dailyProductRequestLimit: meta.dailyProductRequestLimit,
          settings: meta.settings,
          updatedAt: new Date().toISOString(),
          preserveExistingHash: true,
        });
      });
      loaded = await loadFullStoreFromPg();
    } else if (runSeedAndMigrateOnState(loaded)) {
      await withPgTransaction(async (client) => {
        await saveFullStoreToPgTx(client, loaded, { pruneMissing: false, preserveExistingHash: true });
      });
    }

    setHydratedPgState(loaded);
  };

  globalThis.__katalisPgHydratePromise = run().finally(() => {
    globalThis.__katalisPgHydratePromise = undefined;
  });
  return globalThis.__katalisPgHydratePromise;
}

/**
 * Jalankan operasi baca dengan memastikan hidrasi PG (saat DATABASE_URL aktif).
 */
export async function withPgStoreRead<T>(fn: () => T): Promise<T> {
  await ensurePgHydrated();
  return fn();
}

/**
 * Jalankan mutasi secara atomik dalam transaksi PostgreSQL dengan row lock pada store_meta.
 * - Tidak memperbarui cache atau memicu SSE/NOTIFY sebelum COMMIT berhasil.
 * - Jika PostgreSQL gagal, transaksi di-ROLLBACK dan error diteruskan (tidak pernah sukses palsu).
 * - Bila DATABASE_URL tidak diisi, langsung berjalan terhadap store JSON dev lokal.
 */
export async function withPgStoreWrite<T>(
  fn: () => T,
  options?: { pruneMissing?: boolean }
): Promise<T> {
  if (!isPgConfigured()) {
    return fn();
  }

  await ensurePgSchemaOnce();
  let committedState: PersistedStoreState | null = null;
  let queuedEvents: SyncBusEvent[] = [];

  const result = await withPgTransaction(async (client) => {
    // Kunci baris singleton agar kenaikan sync_version & penulisan antar-instance konsisten.
    await client.query(
      `INSERT INTO store_meta (id, admin_token_version, sync_version, daily_product_request_limit, settings, updated_at)
       VALUES (1, 1, 1, 10, '{}'::jsonb, NOW())
       ON CONFLICT (id) DO NOTHING`
    );
    const metaRes = await client.query<{
      sync_version: number;
      admin_token_version: number;
    }>('SELECT sync_version, admin_token_version FROM store_meta WHERE id = 1 FOR UPDATE');

    const dbSync = Number(metaRes.rows[0]?.sync_version ?? 1);
    const dbAdminTv = Number(metaRes.rows[0]?.admin_token_version ?? 1);
    const local = getHydratedPgMeta();

    let baseState: PersistedStoreState;
    if (local.hasCache && local.syncVersion === dbSync && local.adminTokenVersion === dbAdminTv) {
      baseState = getStoreState();
    } else {
      baseState = await loadFullStoreFromPg();
      if (baseState.categories.length === 0) {
        await seedCategoriesTx(client);
        baseState.categories = buildSeedStoreState().categories;
      }
      runSeedAndMigrateOnState(baseState);
    }

    const draft = structuredClone(baseState);
    const txCtx = { draft, dirty: false, events: [] as SyncBusEvent[] };
    const out = getPgTxAls().run(txCtx, fn);

    if (txCtx.dirty) {
      await saveFullStoreToPgTx(client, txCtx.draft, {
        pruneMissing: options?.pruneMissing,
      });
      committedState = txCtx.draft;
      queuedEvents = txCtx.events;
    }

    return out;
  });

  if (committedState) {
    setHydratedPgState(committedState);
    const bus = getSyncBus();
    for (const ev of queuedEvents) {
      bus.emit('sync', ev);
      await notifyPgSync(ev as unknown as Record<string, unknown>);
    }
  }

  return result;
}

/* ===================== AUTH FAST-PATHS (tanpa memuat katalog penuh) ===================== */

export async function validateActiveAdminSessionAsync(tokenVersion?: number) {
  if (!isPgConfigured()) {
    return validateActiveAdminSession(tokenVersion);
  }
  const meta = await getPgStoreMeta();
  if (typeof tokenVersion !== 'number' || tokenVersion !== meta.adminTokenVersion) {
    return {
      valid: false as const,
      reason: 'Sesi Administrator telah diganti atau dicabut. Silakan masuk kembali.',
    };
  }
  return { valid: true as const };
}

export async function validateActiveMemberSessionAsync(
  userId: string,
  tokenVersion?: number
): Promise<
  | { valid: true; user: PublicUserRecord }
  | { valid: false; reason: string; code?: string }
> {
  if (!isPgConfigured()) {
    return validateActiveMemberSession(userId, tokenVersion);
  }
  const user = await getPgUserById(userId);
  if (!user) {
    return {
      valid: false,
      code: 'USER_DELETED',
      reason: 'Akun sudah dihapus oleh Admin.',
    };
  }
  if (user.status !== 'active') {
    return {
      valid: false,
      code: 'USER_REVOKED',
      reason: 'Akses akun dinonaktifkan oleh Admin.',
    };
  }
  const currentTv = user.tokenVersion ?? 1;
  if (typeof tokenVersion === 'number' && tokenVersion !== currentTv) {
    return {
      valid: false,
      code: 'TOKEN_VERSION_MISMATCH',
      reason: 'Sesi Anda telah dihentikan karena Secret Key akun diganti oleh Admin.',
    };
  }
  const { isExpired } = computeRemainingDays(user.expiresAt);
  if (isExpired) {
    return {
      valid: false,
      code: 'ACCESS_EXPIRED',
      reason: 'Durasi akses Anda telah berakhir.',
    };
  }
  return { valid: true, user: sanitizeUserForAdmin(user) };
}

export async function needsAdminSetupAsync() {
  return {
    needsAdminSetup: false,
    envAdminConfigured: false,
  };
}

export async function claimInitialAdminSecretAsync(
  _secret: string,
  _options?: { bootstrapToken?: string }
) {
  void _secret;
  void _options;
  return {
    ok: false as const,
    status: 410,
    error: 'Bootstrap Admin Secret Key telah dihapus. Gunakan Firebase Auth + env ADMIN_EMAIL.',
  };
}

export async function getAdminSecurityInfoAsync() {
  return {
    defaultAdminEmail: '',
    hasStoredAdminSecret: false,
    envAdminSecretConfigured: false,
  };
}

export async function rotateAdminSecretKeyAsync(_customSecret?: string, _actor = 'admin') {
  void _customSecret;
  void _actor;
  return {
    ok: false as const,
    status: 410,
    error: 'Rotasi Admin Secret Key telah dihapus. Gunakan Firebase Auth + env ADMIN_EMAIL.',
  };
}

/**
 * Jalur login legacy telah ditutup (fail-closed):
 * - Tidak pernah mengizinkan login hanya dengan email/HP (bahkan bila secretKeyHash kosong/null).
 * - Tidak pernah menerima ADMIN_SECRET_KEY atau email Admin.
 * - Wajib menggunakan Firebase Auth (Google / Email+Password verified) + /api/auth/activate.
 */
export async function authenticateUnifiedIdentifierAsync(
  identifier: string,
  options?: { secretKey?: string }
) {
  const raw = identifier.trim();
  const suppliedSecret = options?.secretKey?.trim() || '';

  if (!suppliedSecret) {
    return {
      ok: false as const,
      status: 401,
      error: 'Secret Key wajib diisi. Login hanya dengan email atau nomor HP telah dinonaktifkan.',
      reason: 'SECRET_KEY_REQUIRED' as const,
    };
  }

  if (raw.includes('@') && isAdminEmail(normalizeEmail(raw))) {
    return {
      ok: false as const,
      status: 401,
      error: 'Akun Admin wajib masuk melalui Firebase Authentication (email terverifikasi).',
      reason: 'ADMIN_FIREBASE_AUTH_REQUIRED' as const,
    };
  }

  if (!isPgConfigured()) {
    // Tetap fail-closed untuk akun tanpa secretKeyHash
    return {
      ok: false as const,
      status: 410,
      error: 'Gunakan Firebase Authentication dan POST /api/auth/activate untuk mengakses LarisData.',
      reason: 'LEGACY_AUTH_DISABLED' as const,
    };
  }

  let user: RegisteredUserInternal | null = null;
  let matchedBy: 'secret_key' | 'email' | 'phone' = 'secret_key';

  const fp = computeLookupFingerprint(suppliedSecret);
  const byFp = await getPgUserByFingerprint(fp);
  if (byFp && verifyLicenseSecretStrictly(suppliedSecret, byFp.secretKeyHash)) {
    user = byFp;
    matchedBy = 'secret_key';
  }

  if (!user && raw.includes('@')) {
    const normEmail = normalizeEmail(raw);
    const byEmail = await getPgUserByContact(normEmail, undefined);
    if (byEmail) {
      if (!verifyLicenseSecretStrictly(suppliedSecret, byEmail.secretKeyHash)) {
        return {
          ok: false as const,
          status: 401,
          error: byEmail.secretKeyHash
            ? 'Secret Key tidak cocok untuk akun ini.'
            : 'Akun belum memiliki Secret Key aktif. Hubungi Admin untuk menerbitkan Secret Key.',
          reason: byEmail.secretKeyHash ? ('INVALID_SECRET_KEY' as const) : ('SECRET_KEY_REQUIRED' as const),
        };
      }
      user = byEmail;
      matchedBy = 'email';
    }
  } else if (!user) {
    const normPhone = normalizePhone(raw);
    if (normPhone.length >= 8) {
      const byPhone = await getPgUserByContact(undefined, normPhone);
      if (byPhone) {
        if (!verifyLicenseSecretStrictly(suppliedSecret, byPhone.secretKeyHash)) {
          return {
            ok: false as const,
            status: 401,
            error: byPhone.secretKeyHash
              ? 'Secret Key tidak cocok untuk akun ini.'
              : 'Akun belum memiliki Secret Key aktif. Hubungi Admin untuk menerbitkan Secret Key.',
            reason: byPhone.secretKeyHash ? ('INVALID_SECRET_KEY' as const) : ('SECRET_KEY_REQUIRED' as const),
          };
        }
        user = byPhone;
        matchedBy = 'phone';
      }
    }
  }

  if (!user) {
    return {
      ok: false as const,
      status: 401,
      error: 'Secret Key tidak terdaftar.',
      reason: 'NOT_FOUND' as const,
    };
  }
  if (user.status === 'revoked') {
    return {
      ok: false as const,
      status: 403,
      error: 'Akses akun Anda telah dinonaktifkan oleh Admin.',
      reason: 'REVOKED' as const,
    };
  }
  if (computeRemainingDays(user.expiresAt).isExpired) {
    return {
      ok: false as const,
      status: 403,
      error: 'Masa aktif akses Anda telah berakhir.',
      reason: 'EXPIRED' as const,
    };
  }

  return {
    ok: true as const,
    role: 'member' as const,
    matchedBy,
    user,
  };
}

/* ===================== USERS & KEY VAULT ===================== */

export async function registerUserAsync(input: RegisterUserInput) {
  return withPgStoreWrite(() => registerUser(input));
}

export async function updateUserAsync(id: string, input: UpdateUserInput) {
  return withPgStoreWrite(() => updateUser(id, input));
}

export async function rotateUserSecretKeyAsync(id: string, input: RotateUserKeyInput) {
  return withPgStoreWrite(() => rotateUserSecretKey(id, input));
}

export async function deleteUserAsync(id: string, actor = 'admin') {
  return withPgStoreWrite(() => deleteUser(id, undefined, actor), { pruneMissing: true });
}

export async function revealUserSecretKeyAsync(userId: string, actor = 'admin') {
  if (!isPgConfigured()) {
    return revealUserSecretKey(userId, actor);
  }
  const user = await getPgUserById(userId);
  if (!user) return { ok: false as const, error: 'Klien tidak ditemukan.', status: 404 };
  const key = user.secretKeyEnc ? openSecret(user.secretKeyEnc) : null;
  if (!key) {
    return {
      ok: false as const,
      error: 'Key klien ini dibuat sebelum fitur salin ulang. Tekan "Ganti Key" sekali, setelah itu bisa disalin kapan saja.',
      status: 409,
    };
  }
  // Catat log audit reveal-key secara transaksional di PostgreSQL
  await withPgStoreWrite(() => revealUserSecretKey(userId, actor));
  return { ok: true as const, key };
}

/* ===================== CATALOG, CATEGORIES, PRODUCT VIEW ===================== */

export async function upsertCatalogItemsAsync(
  section: AdminCatalogSection,
  items: Parameters<typeof upsertCatalogItems>[1],
  engine: 'python' | 'typescript',
  action: 'create' | 'update' | 'json-import' = 'json-import'
) {
  return withPgStoreWrite(() => upsertCatalogItems(section, items, engine, action));
}

export async function deleteCatalogItemAsync(section: AdminCatalogSection, id: string) {
  return withPgStoreWrite(() => deleteCatalogItem(section, id), { pruneMissing: true });
}

export async function getWorkspaceSnapshotAsync(opts?: {
  scope?: string;
  page?: number;
  pageSize?: number;
  search?: string;
  category?: string;
}) {
  const scope = opts?.scope ?? 'all';
  const hasPagination =
    typeof opts?.page === 'number' &&
    Number.isFinite(opts.page) &&
    typeof opts?.pageSize === 'number' &&
    Number.isFinite(opts.pageSize);

  if (isPgConfigured() && hasPagination && scope !== 'all') {
    const meta = await getPgStoreMeta();
    const page = Math.max(1, opts!.page!);
    const pageSize = Math.max(1, Math.min(200, opts!.pageSize!));
    if (scope === 'content') {
      const res = await listPgVideosPaginated({ page, pageSize, search: opts?.search, category: opts?.category });
      return {
        videos: res.items,
        pagination: { page: res.page, pageSize: res.pageSize, total: res.total, totalPages: Math.max(1, Math.ceil(res.total / res.pageSize)) },
        syncVersion: meta.syncVersion,
        updatedAt: meta.updatedAt,
      };
    }
    if (scope === 'products') {
      const res = await listPgProductsPaginated({ page, pageSize, search: opts?.search, category: opts?.category });
      return {
        products: res.items,
        pagination: { page: res.page, pageSize: res.pageSize, total: res.total, totalPages: Math.max(1, Math.ceil(res.total / res.pageSize)) },
        syncVersion: meta.syncVersion,
        updatedAt: meta.updatedAt,
      };
    }
    if (scope === 'keywords') {
      const res = await listPgKeywordsPaginated({ page, pageSize, search: opts?.search });
      return {
        keywords: res.items,
        pagination: { page: res.page, pageSize: res.pageSize, total: res.total, totalPages: Math.max(1, Math.ceil(res.total / res.pageSize)) },
        syncVersion: meta.syncVersion,
        updatedAt: meta.updatedAt,
      };
    }
  }

  return withPgStoreRead(() => getWorkspaceSnapshot());
}

export async function getAdminOverviewAsync(
  pythonAvailable: boolean,
  opts?: { page?: number; pageSize?: number; search?: string; status?: 'all' | 'active' | 'revoked' | 'expired' }
) {
  await ensurePgHydrated();
  const base = getAdminOverview(pythonAvailable);
  if (isPgConfigured() && opts?.page && opts?.pageSize) {
    const paged = await listPgUsersPaginated({
      page: opts.page,
      pageSize: opts.pageSize,
      search: opts.search,
      status: opts.status,
    });
    return {
      ...base,
      users: paged.items.map((u) => sanitizeUserForAdmin(u)),
      usersPagination: {
        page: paged.page,
        pageSize: paged.pageSize,
        total: paged.total,
        totalPages: Math.max(1, Math.ceil(paged.total / paged.pageSize)),
      },
    };
  }
  return base;
}

export async function listCategoriesAsync(options?: {
  includeHidden?: boolean;
  includePending?: boolean;
}) {
  return withPgStoreRead(() => listCategories(options));
}

export async function createCategoryNodeAsync(input: {
  name: string;
  parentId?: string | null;
  sortOrder?: number;
  status?: CategoryStatus;
  isAutoCreated?: boolean;
  aliases?: string[];
  visualKey?: string;
  actor?: string;
}) {
  return withPgStoreWrite(() => createCategoryNode(input));
}

export async function updateCategoryNodeAsync(
  id: string,
  input: {
    name?: string;
    sortOrder?: number;
    isActive?: boolean;
    status?: CategoryStatus;
    moveDirection?: 'up' | 'down';
    actor?: string;
  }
) {
  return withPgStoreWrite(() => updateCategoryNode(id, input));
}

export async function mergeCategoryNodesAsync(input: {
  sourceId: string;
  targetId: string;
  actor?: string;
}) {
  return withPgStoreWrite(() => mergeCategoryNodes(input), { pruneMissing: true });
}

export async function deleteCategoryNodeAsync(
  id: string,
  options?: { reassignToReview?: boolean; actor?: string }
) {
  return withPgStoreWrite(() => deleteCategoryNode(id, options), { pruneMissing: true });
}

export async function getProductViewLookupAsync(productId: string) {
  if (!isPgConfigured()) {
    await ensurePgHydrated();
    const direct = getProductViewEntry(productId);
    const adminView = getAdminProductView(productId);
    return { direct, adminView };
  }

  // Fast indexed direct PG lookup without loading the whole DB
  const [entry, product] = await Promise.all([
    getPgProductViewEntry(productId),
    getPgProductById(productId),
  ]);

  let adminView: ReturnType<typeof getAdminProductView> = null;
  if (entry && !entry.extra?.extractionSource) {
    adminView = {
      data: buildFallbackProductViewData(entry),
      campaignInsight: entry.campaign,
    };
  } else if (!entry && product) {
    const synthetic = {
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
    adminView = {
      data: buildFallbackProductViewData(synthetic),
      campaignInsight: null,
    };
  }

  return { direct: entry, adminView };
}

export async function saveProductViewEntryFromLiveAsync(data: ProductViewData) {
  return withPgStoreWrite(() => saveProductViewEntryFromLive(data));
}

export async function updateVideoThumbnailAsync(
  videoId: string,
  patch: Parameters<typeof updateVideoThumbnail>[1]
) {
  return withPgStoreWrite(() => updateVideoThumbnail(videoId, patch));
}

export async function updateProductThumbnailAsync(
  productId: string,
  patch: Parameters<typeof updateProductThumbnail>[1]
) {
  return withPgStoreWrite(() => updateProductThumbnail(productId, patch));
}

export async function enrichPendingThumbnailsAsync(
  options?: { limit?: number }
): Promise<{ processed: number; ok: number; failed: number }> {
  await ensurePgHydrated();
  const state = getStoreState();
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
          await updateVideoThumbnailAsync(video.id, {
            key: stored.key,
            status: 'ok',
            source: 'url',
          });
          return stored.key;
        } catch {
          if (video.tiktokUrl?.trim()) {
            const remote = await fetchOEmbedThumbnail(video.tiktokUrl);
            if (remote) {
              const stored = await fetchAndStoreThumbnail(remote);
              await updateVideoThumbnailAsync(video.id, {
                key: stored.key,
                status: 'ok',
                source: 'oembed',
              });
              return stored.key;
            }
          }
          await updateVideoThumbnailAsync(video.id, { status: 'failed', source: 'url' });
          throw new Error(`Thumbnail video ${video.id} gagal dirender.`);
        }
      }
      const remote = await fetchOEmbedThumbnail(String(video.tiktokUrl));
      if (!remote) {
        await updateVideoThumbnailAsync(video.id, { status: 'missing', source: 'oembed' });
        throw new Error(`Cover oEmbed video ${video.id} tidak tersedia.`);
      }
      const stored = await fetchAndStoreThumbnail(remote);
      await updateVideoThumbnailAsync(video.id, {
        key: stored.key,
        status: 'ok',
        source: 'oembed',
      });
      return stored.key;
    }),
    ...productCandidates.map((product) => async () => {
      try {
        const stored = await fetchAndStoreThumbnail(String(product.image), {
          shape: 'square',
        });
        await updateProductThumbnailAsync(product.id, {
          key: stored.key,
          status: 'ok',
          source: 'url',
        });
        return stored.key;
      } catch {
        await updateProductThumbnailAsync(product.id, { status: 'failed' });
        throw new Error(`Thumbnail produk ${product.id} gagal dirender.`);
      }
    }),
  ]);

  for (const r of results) {
    if (r.ok) ok += 1;
    else failed += 1;
  }
  return { processed: videoCandidates.length + productCandidates.length, ok, failed };
}

export function scheduleThumbnailEnrichmentAsync(): void {
  setTimeout(() => {
    void enrichPendingThumbnailsAsync({ limit: 24 }).catch(() => {});
  }, 0);
}

export async function enrichOEmbedThumbnailAsync(videoId: string): Promise<boolean> {
  await ensurePgHydrated();
  const video = getStoreState().videos.find((v) => v.id === videoId);
  if (!video) return false;
  const remote = await fetchOEmbedThumbnail(video.tiktokUrl);
  if (!remote) {
    await updateVideoThumbnailAsync(videoId, { status: 'missing', source: 'oembed' });
    return false;
  }
  try {
    const stored = await fetchAndStoreThumbnail(remote);
    await updateVideoThumbnailAsync(videoId, {
      key: stored.key,
      status: 'ok',
      source: 'oembed',
    });
    return true;
  } catch {
    await updateVideoThumbnailAsync(videoId, { status: 'failed', source: 'oembed' });
    return false;
  }
}

export async function enrichThumbnailFromUrlAsync(
  videoId: string,
  url: string,
  source: 'url' | 'oembed' = 'url'
): Promise<boolean> {
  try {
    const stored = await fetchAndStoreThumbnail(url);
    await updateVideoThumbnailAsync(videoId, { key: stored.key, status: 'ok', source });
    return true;
  } catch {
    await updateVideoThumbnailAsync(videoId, { status: 'failed', source });
    return false;
  }
}

export async function enrichProductThumbnailFromUrlAsync(
  productId: string,
  url: string
): Promise<boolean> {
  try {
    const stored = await fetchAndStoreThumbnail(url, { shape: 'square' });
    await updateProductThumbnailAsync(productId, {
      key: stored.key,
      status: 'ok',
      source: 'url',
    });
    return true;
  } catch {
    await updateProductThumbnailAsync(productId, { status: 'failed' });
    return false;
  }
}

/* ===================== PRODUCT REQUESTS & SETTINGS ===================== */

export async function getDailyRequestLimitAsync() {
  if (!isPgConfigured()) return getDailyRequestLimit();
  const meta = await getPgStoreMeta();
  return meta.dailyProductRequestLimit;
}

export async function setDailyRequestLimitAsync(limit: number) {
  return withPgStoreWrite(() => setDailyRequestLimit(limit));
}

export async function countUserRequestsTodayAsync(userId: string) {
  return withPgStoreRead(() => countUserRequestsToday(userId));
}

export async function createProductRequestAsync(
  input: Parameters<typeof createProductRequest>[0]
) {
  return withPgStoreWrite(() => createProductRequest(input));
}

export async function listMyProductRequestsAsync(userId: string) {
  if (isPgConfigured()) {
    await ensurePgHydrated();
  }
  return listMyProductRequests(userId);
}

export async function listAdminProductRequestsAsync(opts?: {
  page?: number;
  pageSize?: number;
  status?: string;
}) {
  await ensurePgHydrated();
  const all = listAdminProductRequests();
  if (isPgConfigured() && opts?.page && opts?.pageSize) {
    const paged = await listPgProductRequestsPaginated({
      page: opts.page,
      pageSize: opts.pageSize,
      status: opts.status,
    });
    const allowedIds = new Set(paged.items.map((i) => i.id));
    return {
      requests: all.filter((r) => allowedIds.has(r.id)),
      total: paged.total,
      allRequests: all,
    };
  }
  return { requests: all, total: all.length, allRequests: all };
}

export async function updateProductRequestStatusAsync(
  id: string,
  patch: Parameters<typeof updateProductRequestStatus>[1]
) {
  return withPgStoreWrite(() => updateProductRequestStatus(id, patch));
}

/* ===================== BACKUP & RESTORE ===================== */

export async function createStoreBackupAsync() {
  if (isPgConfigured()) {
    const fresh = await loadFullStoreFromPg();
    setHydratedPgState(fresh);
    return {
      format: 'larisdata-store-backup' as const,
      version: 1 as const,
      createdAt: new Date().toISOString(),
      store: fresh,
    };
  }
  return createStoreBackup();
}

export async function restoreStoreBackupAsync(raw: unknown) {
  return withPgStoreWrite(() => restoreStoreBackup(raw), { pruneMissing: true });
}
