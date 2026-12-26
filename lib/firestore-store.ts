import crypto from 'node:crypto';
import { FieldPath, type DocumentData, type Query, type Transaction } from 'firebase-admin/firestore';
import {
  computeLookupFingerprint,
  computeRemainingDays,
  generateClientSecretKey,
  hashSecret,
  isValidEmail,
  isValidPhone,
  maskSecretKey,
  normalizeEmail,
  normalizePhone,
  validateSecretKeyStrength,
  verifyLicenseSecretStrictly,
} from './auth';
import { buildSeedCategoryNodes, slugifyCategory } from './categories';
import { getAdminDb } from './firebase-admin';
import { openSecret, sealSecret } from './key-vault';
import type {
  AdminCatalogSection,
  CategoryNode,
  CategoryStatus,
  CollectionFolder,
  ContentItem,
  HistoryEntry,
  ImportBatchStaging,
  ImportHistoryEntry,
  KeywordItem,
  MappingProfile,
  ProductItem,
  ProductRequest,
  ProductRequestAdminView,
  ProductRequestPublic,
  ProductRequestStatus,
  ProductRequestType,
  ProductViewCatalogEntry,
  ProductViewData,
  PublicUserRecord,
  RegisteredUserInternal,
  SavedItem,
  StagedImportRow,
  SyncLogEntry,
} from './types';

export const COLLECTIONS = {
  system: 'system',
  licenses: 'licenses',
  keyFingerprints: 'keyFingerprints',
  users: 'users',
  categories: 'categories',
  videos: 'videos',
  products: 'products',
  keywords: 'keywords',
  productViews: 'productViews',
  mappingProfiles: 'mappingProfiles',
  imports: 'imports',
  importHistory: 'importHistory',
  syncLogs: 'syncLogs',
  idempotency: 'idempotency',
  productRequests: 'productRequests',
  rateLimits: 'rateLimits',
} as const;

export const MAX_BATCH_WRITES = 400;
export const SYSTEM_META_DOC_ID = 'meta';

export interface SystemMetaDoc {
  syncVersion: number;
  dailyProductRequestLimit: number;
  updatedAt: string;
  settings: Record<string, unknown>;
}

export interface LicenseDoc extends RegisteredUserInternal {
  boundUid: string | null;
  boundEmail?: string | null;
}

export interface UserProfileDoc {
  uid: string;
  email: string;
  name: string;
  role: 'admin' | 'member';
  licenseId: string | null;
  tokenVersion: number;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface PaginatedResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  pageSize: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
}

function sanitizeDocId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_.\-]/g, '_').slice(0, 120);
  return cleaned || newId('doc');
}

function assertDocUnderLimit(obj: unknown, label: string): void {
  const approxBytes = Buffer.byteLength(JSON.stringify(obj), 'utf8');
  // Batas aman di bawah limit 1 MiB Firestore
  if (approxBytes > 900_000) {
    throw new Error(`Dokumen ${label} melebihi batas ukuran aman Firestore (900 KB).`);
  }
}

export async function commitInChunks(
  operations: Array<(batch: FirebaseFirestore.WriteBatch) => void>
): Promise<void> {
  const db = getAdminDb();
  for (let i = 0; i < operations.length; i += MAX_BATCH_WRITES) {
    const chunk = operations.slice(i, i + MAX_BATCH_WRITES);
    const batch = db.batch();
    for (const op of chunk) op(batch);
    await batch.commit();
  }
}

function bumpMetaInTx(
  tx: Transaction,
  patch?: {
    dailyProductRequestLimit?: number;
    settings?: Record<string, unknown>;
    lastScope?: string;
    lastEventType?: string;
    lastTargetId?: string | null;
    lastUserId?: string | null;
  }
): Promise<number> {
  const ref = getAdminDb().collection(COLLECTIONS.system).doc(SYSTEM_META_DOC_ID);
  return tx.get(ref).then((snap) => {
    const cur = (snap.data() as Partial<SystemMetaDoc> | undefined) ?? {};
    const nextVersion = Number(cur.syncVersion ?? 1) + 1;
    const updatedAt = nowIso();
    tx.set(
      ref,
      {
        syncVersion: nextVersion,
        dailyProductRequestLimit:
          typeof patch?.dailyProductRequestLimit === 'number'
            ? patch.dailyProductRequestLimit
            : Number(cur.dailyProductRequestLimit ?? 10),
        settings: patch?.settings ?? cur.settings ?? {},
        updatedAt,
        lastScope: patch?.lastScope ?? 'all',
        lastEventType: patch?.lastEventType ?? 'catalog_updated',
        lastTargetId: patch?.lastTargetId ?? null,
        lastUserId: patch?.lastUserId ?? null,
      },
      { merge: true }
    );
    return nextVersion;
  });
}

export async function bumpSystemSyncVersion(patch?: {
  scope?: string;
  eventType?: string;
  targetId?: string | null;
  userId?: string | null;
}): Promise<number> {
  const db = getAdminDb();
  return db.runTransaction(async (tx) =>
    bumpMetaInTx(tx, {
      lastScope: patch?.scope,
      lastEventType: patch?.eventType,
      lastTargetId: patch?.targetId,
      lastUserId: patch?.userId,
    })
  );
}

/* =========================== SYSTEM META & HEALTH =========================== */

export async function getSystemMeta(): Promise<SystemMetaDoc> {
  const db = getAdminDb();
  const snap = await db.collection(COLLECTIONS.system).doc(SYSTEM_META_DOC_ID).get();
  if (!snap.exists) {
    return {
      syncVersion: 1,
      dailyProductRequestLimit: Number(process.env.MAX_DAILY_PRODUCT_REQUESTS ?? 10) || 10,
      updatedAt: nowIso(),
      settings: {},
    };
  }
  const data = snap.data() as Partial<SystemMetaDoc>;
  return {
    syncVersion: Number(data.syncVersion ?? 1),
    dailyProductRequestLimit: Math.max(1, Math.min(200, Number(data.dailyProductRequestLimit ?? 10))),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : nowIso(),
    settings: (data.settings && typeof data.settings === 'object' ? data.settings : {}) as Record<string, unknown>,
  };
}

export async function getDailyRequestLimitFs(): Promise<number> {
  const meta = await getSystemMeta();
  return meta.dailyProductRequestLimit;
}

export async function setDailyRequestLimitFs(limit: number, actor = 'admin'): Promise<number> {
  const normalized = Math.max(1, Math.min(200, Math.round(limit)));
  const db = getAdminDb();
  await db.runTransaction(async (tx) => {
    await bumpMetaInTx(tx, {
      dailyProductRequestLimit: normalized,
      lastScope: 'settings',
      lastEventType: 'admin_updated',
    });
    const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
    tx.set(logRef, {
      id: logRef.id,
      section: 'users',
      action: 'update',
      summary: `Batas kuota request harian diubah menjadi ${normalized}.`,
      count: 1,
      engine: 'typescript',
      actor,
      result: 'success',
      timestamp: nowIso(),
    });
  });
  return normalized;
}

export async function updateSystemSettingsFs(
  settings: Record<string, unknown>,
  actor = 'admin'
): Promise<SystemMetaDoc> {
  const db = getAdminDb();
  let updated: SystemMetaDoc = {
    syncVersion: 1,
    dailyProductRequestLimit: 10,
    updatedAt: nowIso(),
    settings,
  };
  await db.runTransaction(async (tx) => {
    const ref = db.collection(COLLECTIONS.system).doc(SYSTEM_META_DOC_ID);
    const snap = await tx.get(ref);
    const cur = (snap.data() as Partial<SystemMetaDoc> | undefined) ?? {};
    const nextVersion = Number(cur.syncVersion ?? 1) + 1;
    const mergedSettings = { ...(cur.settings ?? {}), ...settings };
    const dailyLimit =
      typeof settings.dailyProductRequestLimit === 'number'
        ? Math.max(1, Math.min(200, Math.round(settings.dailyProductRequestLimit)))
        : Number(cur.dailyProductRequestLimit ?? 10);
    updated = {
      syncVersion: nextVersion,
      dailyProductRequestLimit: dailyLimit,
      updatedAt: nowIso(),
      settings: mergedSettings,
    };
    tx.set(
      ref,
      {
        ...updated,
        lastScope: 'settings',
        lastEventType: 'admin_updated',
      },
      { merge: true }
    );
    const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
    tx.set(logRef, {
      id: logRef.id,
      section: 'users',
      action: 'update',
      summary: 'Pengaturan sistem diperbarui.',
      count: 1,
      engine: 'typescript',
      actor,
      result: 'success',
      timestamp: updated.updatedAt,
    });
  });
  return updated;
}

/* =========================== RATE LIMITING (FIRESTORE) =========================== */

export async function checkFirestoreRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }> {
  const db = getAdminDb();
  const safeKey = crypto.createHash('sha256').update(bucketKey).digest('hex').slice(0, 48);
  const ref = db.collection(COLLECTIONS.rateLimits).doc(safeKey);
  const now = Date.now();
  const windowStart = now - windowMs;

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as { hits?: number[]; expiresAt?: number } | undefined;
    const hits = Array.isArray(data?.hits)
      ? data.hits.filter((ts) => typeof ts === 'number' && ts > windowStart)
      : [];

    if (hits.length >= maxRequests) {
      const oldest = hits[0] ?? now;
      const retryAfterMs = Math.max(1000, oldest + windowMs - now);
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
      };
    }

    hits.push(now);
    tx.set(ref, {
      hits: hits.slice(-Math.max(maxRequests + 5, 50)),
      updatedAt: nowIso(),
      expiresAt: now + windowMs * 2,
    });

    return {
      allowed: true,
      remaining: Math.max(0, maxRequests - hits.length),
      retryAfterSeconds: 0,
    };
  });
}

/* =========================== IDEMPOTENCY =========================== */

export async function checkOrRecordIdempotency(
  key: string,
  action: string,
  resourceId: string,
  status = 200
): Promise<{ existing: { resourceId: string; status: number } | null }> {
  const safeKey = sanitizeDocId(key);
  const db = getAdminDb();
  const ref = db.collection(COLLECTIONS.idempotency).doc(safeKey);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const d = snap.data() as { resourceId: string; status: number };
      return { existing: { resourceId: d.resourceId, status: d.status ?? 200 } };
    }
    tx.set(ref, {
      key: safeKey,
      action,
      resourceId,
      status,
      createdAt: nowIso(),
    });
    return { existing: null };
  });
}

/* =========================== LICENSES & USERS =========================== */

export function sanitizeLicenseForAdmin(
  doc: LicenseDoc
): PublicUserRecord & { boundUid: string | null; boundEmail?: string | null } {
  const { remainingDays, isExpired } = computeRemainingDays(doc.expiresAt);
  const hasSecretKey = Boolean(doc.secretKeyHash);
  return {
    id: doc.id,
    name: doc.name,
    email: doc.email,
    phone: doc.phone,
    secretKeyMasked: doc.secretKeyMasked,
    hasSecretKey,
    keyMode: doc.keyMode ?? (hasSecretKey ? 'custom' : 'none'),
    authMethod: 'secret_key',
    tokenVersion: doc.tokenVersion ?? 1,
    version: doc.version ?? 1,
    durationDays: doc.durationDays,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt ?? doc.createdAt,
    expiresAt: doc.expiresAt,
    status: doc.status,
    lastLoginAt: doc.lastLoginAt ?? null,
    note: doc.note,
    remainingDays,
    isExpired,
    boundUid: doc.boundUid ?? null,
    boundEmail: doc.boundEmail ?? null,
  };
}

export async function getUserProfileByUid(uid: string): Promise<UserProfileDoc | null> {
  const db = getAdminDb();
  const snap = await db.collection(COLLECTIONS.users).doc(uid).get();
  if (!snap.exists) return null;
  return snap.data() as UserProfileDoc;
}

export async function getLicenseById(licenseId: string): Promise<LicenseDoc | null> {
  const db = getAdminDb();
  const snap = await db.collection(COLLECTIONS.licenses).doc(licenseId).get();
  if (!snap.exists) return null;
  return snap.data() as LicenseDoc;
}

export async function validateActiveMemberByUid(uid: string): Promise<
  | { valid: true; license: LicenseDoc; profile: UserProfileDoc; user: PublicUserRecord }
  | { valid: false; code: string; reason: string; status: number }
> {
  const profile = await getUserProfileByUid(uid);
  if (!profile || !profile.licenseId) {
    return {
      valid: false,
      code: 'LICENSE_REQUIRED',
      reason: 'Akun Anda belum terhubung dengan lisensi aktif. Masukkan Secret Key dari Admin untuk mengaktifkan akses.',
      status: 403,
    };
  }

  const license = await getLicenseById(profile.licenseId);
  if (!license) {
    return {
      valid: false,
      code: 'USER_DELETED',
      reason: 'Lisensi Anda telah dihapus oleh Admin.',
      status: 403,
    };
  }

  if (license.boundUid && license.boundUid !== uid) {
    return {
      valid: false,
      code: 'LICENSE_BOUND_OTHER',
      reason: 'Lisensi ini terikat ke akun lain.',
      status: 403,
    };
  }

  if (license.status !== 'active') {
    return {
      valid: false,
      code: 'USER_REVOKED',
      reason: 'Akses lisensi Anda telah dinonaktifkan oleh Admin.',
      status: 403,
    };
  }

  if ((profile.tokenVersion ?? 1) !== (license.tokenVersion ?? 1)) {
    return {
      valid: false,
      code: 'TOKEN_VERSION_MISMATCH',
      reason: 'Sesi Anda telah dihentikan karena Secret Key akun diganti oleh Admin.',
      status: 401,
    };
  }

  if (computeRemainingDays(license.expiresAt).isExpired) {
    return {
      valid: false,
      code: 'ACCESS_EXPIRED',
      reason: 'Masa aktif lisensi Anda telah berakhir. Hubungi Admin untuk perpanjangan.',
      status: 403,
    };
  }

  return {
    valid: true,
    license,
    profile,
    user: sanitizeLicenseForAdmin(license),
  };
}

/**
 * Mengikat satu Secret Key lisensi (`CAT-...`) ke tepat satu Firebase `uid` secara atomik.
 * Menutup jalur bypass: key wajib cocok terhadap `scrypt` hash & fingerprint HMAC.
 */
export async function activateLicenseForUid(input: {
  uid: string;
  email: string;
  displayName?: string;
  secretKey: string;
}): Promise<
  | { ok: true; license: LicenseDoc; user: PublicUserRecord }
  | { ok: false; status: number; code: string; error: string }
> {
  const cleanedKey = input.secretKey.trim();
  if (!cleanedKey) {
    return { ok: false, status: 400, code: 'EMPTY_KEY', error: 'Secret Key wajib diisi.' };
  }

  const db = getAdminDb();
  const fp = computeLookupFingerprint(cleanedKey);
  const fpRef = db.collection(COLLECTIONS.keyFingerprints).doc(fp);

  try {
    const result = await db.runTransaction(async (tx) => {
      const fpSnap = await tx.get(fpRef);
      if (!fpSnap.exists) {
        return {
          ok: false as const,
          status: 401,
          code: 'INVALID_SECRET_KEY',
          error: 'Secret Key tidak valid atau tidak terdaftar.',
        };
      }

      const { licenseId } = fpSnap.data() as { licenseId: string };
      const licRef = db.collection(COLLECTIONS.licenses).doc(licenseId);
      const licSnap = await tx.get(licRef);
      if (!licSnap.exists) {
        return {
          ok: false as const,
          status: 401,
          code: 'INVALID_SECRET_KEY',
          error: 'Lisensi tidak ditemukan.',
        };
      }

      const license = licSnap.data() as LicenseDoc;
      if (!verifyLicenseSecretStrictly(cleanedKey, license.secretKeyHash)) {
        return {
          ok: false as const,
          status: 401,
          code: 'INVALID_SECRET_KEY',
          error: 'Secret Key tidak cocok.',
        };
      }

      if (license.status !== 'active') {
        return {
          ok: false as const,
          status: 403,
          code: 'USER_REVOKED',
          error: 'Lisensi ini telah dinonaktifkan oleh Admin.',
        };
      }

      if (computeRemainingDays(license.expiresAt).isExpired) {
        return {
          ok: false as const,
          status: 403,
          code: 'ACCESS_EXPIRED',
          error: 'Masa aktif lisensi ini sudah berakhir.',
        };
      }

      if (license.boundUid && license.boundUid !== input.uid) {
        return {
          ok: false as const,
          status: 409,
          code: 'LICENSE_ALREADY_BOUND',
          error: 'Secret Key ini sudah digunakan oleh akun lain. Setiap lisensi hanya berlaku untuk satu akun.',
        };
      }

      const userRef = db.collection(COLLECTIONS.users).doc(input.uid);
      const userSnap = await tx.get(userRef);
      const existingProfile = userSnap.data() as Partial<UserProfileDoc> | undefined;
      const now = nowIso();
      const nextTokenVersion = license.tokenVersion ?? 1;

      const updatedLicense: LicenseDoc = {
        ...license,
        boundUid: input.uid,
        boundEmail: normalizeEmail(input.email),
        email: license.email || normalizeEmail(input.email),
        lastLoginAt: now,
        updatedAt: now,
      };

      tx.set(licRef, updatedLicense, { merge: true });
      tx.set(
        userRef,
        {
          uid: input.uid,
          email: normalizeEmail(input.email),
          name: input.displayName?.trim() || license.name || normalizeEmail(input.email),
          role: 'member',
          licenseId: license.id,
          tokenVersion: nextTokenVersion,
          createdAt: existingProfile?.createdAt ?? now,
          updatedAt: now,
          lastLoginAt: now,
        } satisfies UserProfileDoc,
        { merge: true }
      );

      await bumpMetaInTx(tx, {
        lastScope: 'users',
        lastEventType: 'admin_updated',
        lastTargetId: license.id,
        lastUserId: input.uid,
      });

      return {
        ok: true as const,
        license: updatedLicense,
        user: sanitizeLicenseForAdmin(updatedLicense),
      };
    });

    return result;
  } catch (err) {
    return {
      ok: false,
      status: 500,
      code: 'ACTIVATION_ERROR',
      error: err instanceof Error ? err.message : 'Gagal mengaktifkan lisensi.',
    };
  }
}

export async function createLicenseFs(input: {
  name: string;
  email?: string;
  phone?: string;
  durationDays: number;
  customSecretKey?: string;
  keyMode?: 'auto' | 'custom';
  note?: string;
  actor?: string;
}): Promise<
  | { ok: true; license: LicenseDoc; plainSecretKey: string; user: PublicUserRecord }
  | { ok: false; status: number; error: string }
> {
  const name = input.name.trim();
  if (!name) return { ok: false, status: 400, error: 'Nama klien wajib diisi.' };

  const email = input.email ? normalizeEmail(input.email) : '';
  if (email && !isValidEmail(email)) {
    return { ok: false, status: 400, error: 'Format email klien tidak valid.' };
  }

  const phone = input.phone ? normalizePhone(input.phone) : '';
  if (phone && !isValidPhone(phone)) {
    return { ok: false, status: 400, error: 'Format nomor HP tidak valid.' };
  }

  const durationDays = Math.max(1, Math.min(3650, Math.round(Number(input.durationDays) || 30)));
  let plainKey: string;
  const keyMode: 'auto' | 'custom' = input.keyMode === 'custom' && input.customSecretKey ? 'custom' : 'auto';
  if (keyMode === 'custom' && input.customSecretKey) {
    const strength = validateSecretKeyStrength(input.customSecretKey);
    if (!strength.valid) {
      return { ok: false, status: 400, error: strength.error ?? 'Secret Key lemah.' };
    }
    plainKey = strength.canonical;
  } else {
    plainKey = generateClientSecretKey();
  }

  const fp = computeLookupFingerprint(plainKey);
  const hash = hashSecret(plainKey);
  const masked = maskSecretKey(plainKey);
  const enc = sealSecret(plainKey);
  const id = newId('lic');
  const now = nowIso();
  const expiresAt = new Date(Date.now() + durationDays * 86_400_000).toISOString();

  const db = getAdminDb();
  const fpRef = db.collection(COLLECTIONS.keyFingerprints).doc(fp);
  const licRef = db.collection(COLLECTIONS.licenses).doc(id);

  const txRes = await db.runTransaction(async (tx) => {
    const fpSnap = await tx.get(fpRef);
    if (fpSnap.exists) {
      return { ok: false as const, status: 409, error: 'Secret Key sudah terdaftar untuk klien lain.' };
    }

    const doc: LicenseDoc = {
      id,
      name,
      email,
      phone,
      secretKeyHash: hash,
      secretKeyFingerprint: fp,
      secretKeyMasked: masked,
      secretKeyEnc: enc,
      keyMode,
      authMethod: 'secret_key',
      tokenVersion: 1,
      version: 1,
      durationDays,
      createdAt: now,
      updatedAt: now,
      expiresAt,
      status: 'active',
      lastLoginAt: null,
      note: input.note?.trim() ?? '',
      boundUid: null,
      boundEmail: null,
    };

    tx.set(licRef, doc);
    tx.set(fpRef, { licenseId: id, createdAt: now });
    const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
    tx.set(logRef, {
      id: logRef.id,
      section: 'users',
      action: 'create',
      summary: `Lisensi klien baru "${name}" dibuat (${durationDays} hari).`,
      count: 1,
      engine: 'typescript',
      actor: input.actor ?? 'admin',
      targetId: id,
      result: 'success',
      timestamp: now,
    });
    await bumpMetaInTx(tx, {
      lastScope: 'users',
      lastEventType: 'admin_updated',
      lastTargetId: id,
    });

    return { ok: true as const, license: doc };
  });

  if (!txRes.ok) return txRes;
  return {
    ok: true,
    license: txRes.license,
    plainSecretKey: plainKey,
    user: sanitizeLicenseForAdmin(txRes.license),
  };
}

export async function updateLicenseFs(
  id: string,
  input: {
    name?: string;
    email?: string;
    phone?: string;
    note?: string;
    status?: 'active' | 'revoked';
    durationDays?: number;
    extendDays?: number;
    expectedVersion?: number;
    actor?: string;
  }
): Promise<
  | { ok: true; license: LicenseDoc; user: PublicUserRecord }
  | { ok: false; status: number; error: string; code?: string }
> {
  const db = getAdminDb();
  const licRef = db.collection(COLLECTIONS.licenses).doc(id);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(licRef);
    if (!snap.exists) {
      return { ok: false as const, status: 404, error: 'Lisensi klien tidak ditemukan.' };
    }
    const cur = snap.data() as LicenseDoc;
    if (
      typeof input.expectedVersion === 'number' &&
      (cur.version ?? 1) !== input.expectedVersion
    ) {
      return {
        ok: false as const,
        status: 409,
        code: 'VERSION_CONFLICT',
        error: 'Data klien baru saja diubah oleh sesi lain. Muat ulang dan coba kembali.',
      };
    }

    const now = nowIso();
    let expiresAt = cur.expiresAt;
    let durationDays = cur.durationDays;

    if (typeof input.extendDays === 'number' && Number.isFinite(input.extendDays)) {
      const baseMs = Math.max(Date.now(), Date.parse(cur.expiresAt) || Date.now());
      expiresAt = new Date(baseMs + Math.round(input.extendDays) * 86_400_000).toISOString();
      durationDays = Math.max(1, durationDays + Math.round(input.extendDays));
    } else if (typeof input.durationDays === 'number' && Number.isFinite(input.durationDays)) {
      durationDays = Math.max(1, Math.min(3650, Math.round(input.durationDays)));
      expiresAt = new Date(Date.now() + durationDays * 86_400_000).toISOString();
    }

    const statusChangedToRevoked = input.status === 'revoked' && cur.status !== 'revoked';
    const nextTokenVersion = statusChangedToRevoked
      ? (cur.tokenVersion ?? 1) + 1
      : (cur.tokenVersion ?? 1);

    const updated: LicenseDoc = {
      ...cur,
      name: typeof input.name === 'string' && input.name.trim() ? input.name.trim() : cur.name,
      email: typeof input.email === 'string' ? normalizeEmail(input.email) : cur.email,
      phone: typeof input.phone === 'string' ? normalizePhone(input.phone) : cur.phone,
      note: typeof input.note === 'string' ? input.note.trim() : cur.note,
      status: input.status ?? cur.status,
      durationDays,
      expiresAt,
      tokenVersion: nextTokenVersion,
      version: (cur.version ?? 1) + 1,
      updatedAt: now,
    };

    tx.set(licRef, updated);

    if (statusChangedToRevoked && cur.boundUid) {
      const userRef = db.collection(COLLECTIONS.users).doc(cur.boundUid);
      tx.set(userRef, { tokenVersion: nextTokenVersion, updatedAt: now }, { merge: true });
    }

    const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
    tx.set(logRef, {
      id: logRef.id,
      section: 'users',
      action: 'update',
      summary: statusChangedToRevoked
        ? `Lisensi "${updated.name}" dicabut dan sesi langsung dihentikan.`
        : `Lisensi "${updated.name}" diperbarui.`,
      count: 1,
      engine: 'typescript',
      actor: input.actor ?? 'admin',
      targetId: id,
      result: 'success',
      timestamp: now,
    });

    await bumpMetaInTx(tx, {
      lastScope: 'users',
      lastEventType: statusChangedToRevoked ? 'session_invalidated' : 'admin_updated',
      lastTargetId: id,
      lastUserId: cur.boundUid ?? null,
    });

    return { ok: true as const, license: updated, user: sanitizeLicenseForAdmin(updated) };
  });
}

export async function rotateLicenseKeyFs(
  id: string,
  input: { customSecretKey?: string; actor?: string }
): Promise<
  | { ok: true; license: LicenseDoc; plainSecretKey: string; user: PublicUserRecord }
  | { ok: false; status: number; error: string }
> {
  let plainKey: string;
  let keyMode: 'auto' | 'custom' = 'auto';
  if (input.customSecretKey && input.customSecretKey.trim()) {
    const strength = validateSecretKeyStrength(input.customSecretKey);
    if (!strength.valid) {
      return { ok: false, status: 400, error: strength.error ?? 'Secret Key lemah.' };
    }
    plainKey = strength.canonical;
    keyMode = 'custom';
  } else {
    plainKey = generateClientSecretKey();
  }

  const newFp = computeLookupFingerprint(plainKey);
  const newHash = hashSecret(plainKey);
  const newMasked = maskSecretKey(plainKey);
  const newEnc = sealSecret(plainKey);
  const db = getAdminDb();

  return db.runTransaction(async (tx) => {
    const licRef = db.collection(COLLECTIONS.licenses).doc(id);
    const snap = await tx.get(licRef);
    if (!snap.exists) {
      return { ok: false as const, status: 404, error: 'Lisensi klien tidak ditemukan.' };
    }
    const cur = snap.data() as LicenseDoc;

    const newFpRef = db.collection(COLLECTIONS.keyFingerprints).doc(newFp);
    const fpCheck = await tx.get(newFpRef);
    if (fpCheck.exists && (fpCheck.data() as { licenseId?: string })?.licenseId !== id) {
      return { ok: false as const, status: 409, error: 'Secret Key sudah dipakai klien lain.' };
    }

    if (cur.secretKeyFingerprint && cur.secretKeyFingerprint !== newFp) {
      tx.delete(db.collection(COLLECTIONS.keyFingerprints).doc(cur.secretKeyFingerprint));
    }

    const now = nowIso();
    const nextTokenVersion = (cur.tokenVersion ?? 1) + 1;
    const updated: LicenseDoc = {
      ...cur,
      secretKeyHash: newHash,
      secretKeyFingerprint: newFp,
      secretKeyMasked: newMasked,
      secretKeyEnc: newEnc,
      keyMode,
      tokenVersion: nextTokenVersion,
      version: (cur.version ?? 1) + 1,
      updatedAt: now,
    };

    tx.set(licRef, updated);
    tx.set(newFpRef, { licenseId: id, createdAt: now });

    if (cur.boundUid) {
      tx.set(
        db.collection(COLLECTIONS.users).doc(cur.boundUid),
        { tokenVersion: nextTokenVersion, updatedAt: now },
        { merge: true }
      );
    }

    const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
    tx.set(logRef, {
      id: logRef.id,
      section: 'users',
      action: 'rotate-key',
      summary: `Secret Key untuk "${updated.name}" diganti; sesi lama diputus.`,
      count: 1,
      engine: 'typescript',
      actor: input.actor ?? 'admin',
      targetId: id,
      result: 'success',
      timestamp: now,
    });

    await bumpMetaInTx(tx, {
      lastScope: 'users',
      lastEventType: 'session_invalidated',
      lastTargetId: id,
      lastUserId: cur.boundUid ?? null,
    });

    return {
      ok: true as const,
      license: updated,
      plainSecretKey: plainKey,
      user: sanitizeLicenseForAdmin(updated),
    };
  });
}

export async function revealLicenseKeyFs(
  id: string,
  actor = 'admin'
): Promise<{ ok: true; key: string } | { ok: false; status: number; error: string }> {
  const db = getAdminDb();
  const lic = await getLicenseById(id);
  if (!lic) return { ok: false, status: 404, error: 'Klien tidak ditemukan.' };
  const key = lic.secretKeyEnc ? openSecret(lic.secretKeyEnc) : null;
  if (!key) {
    return {
      ok: false,
      status: 409,
      error: 'Key belum tersimpan di vault terenkripsi. Tekan "Ganti Key" untuk membuat key baru.',
    };
  }
  const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
  await logRef.set({
    id: logRef.id,
    section: 'users',
    action: 'reveal-key',
    summary: `Admin melihat ulang Secret Key milik "${lic.name}".`,
    count: 1,
    engine: 'typescript',
    actor,
    targetId: id,
    result: 'success',
    timestamp: nowIso(),
  });
  return { ok: true, key };
}

export async function deleteLicenseFs(
  id: string,
  actor = 'admin'
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const db = getAdminDb();
  return db.runTransaction(async (tx) => {
    const licRef = db.collection(COLLECTIONS.licenses).doc(id);
    const snap = await tx.get(licRef);
    if (!snap.exists) {
      return { ok: false as const, status: 404, error: 'Klien tidak ditemukan.' };
    }
    const cur = snap.data() as LicenseDoc;
    if (cur.secretKeyFingerprint) {
      tx.delete(db.collection(COLLECTIONS.keyFingerprints).doc(cur.secretKeyFingerprint));
    }
    if (cur.boundUid) {
      tx.set(
        db.collection(COLLECTIONS.users).doc(cur.boundUid),
        {
          licenseId: null,
          tokenVersion: (cur.tokenVersion ?? 1) + 1,
          updatedAt: nowIso(),
        },
        { merge: true }
      );
    }
    tx.delete(licRef);
    const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
    tx.set(logRef, {
      id: logRef.id,
      section: 'users',
      action: 'delete',
      summary: `Lisensi klien "${cur.name}" dihapus.`,
      count: 1,
      engine: 'typescript',
      actor,
      targetId: id,
      result: 'success',
      timestamp: nowIso(),
    });
    await bumpMetaInTx(tx, {
      lastScope: 'users',
      lastEventType: 'session_invalidated',
      lastTargetId: id,
      lastUserId: cur.boundUid ?? null,
    });
    return { ok: true as const };
  });
}

export async function listLicensesPaginated(opts?: {
  pageSize?: number;
  cursor?: string | null;
  status?: 'all' | 'active' | 'revoked' | 'expired';
  search?: string;
}): Promise<PaginatedResult<ReturnType<typeof sanitizeLicenseForAdmin>>> {
  const db = getAdminDb();
  const pageSize = Math.max(1, Math.min(100, opts?.pageSize ?? 25));
  let q: Query<DocumentData> = db.collection(COLLECTIONS.licenses);
  if (opts?.status === 'active' || opts?.status === 'revoked') {
    q = q.where('status', '==', opts.status);
  }
  q = q.orderBy('createdAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
  if (opts?.cursor) {
    const curSnap = await db.collection(COLLECTIONS.licenses).doc(opts.cursor).get();
    if (curSnap.exists) q = q.startAfter(curSnap);
  }
  const snap = await q.limit(pageSize + 1).get();
  const rawDocs = snap.docs.slice(0, pageSize).map((d) => d.data() as LicenseDoc);
  let items = rawDocs.map((d) => sanitizeLicenseForAdmin(d));
  if (opts?.status === 'expired') {
    items = items.filter((u) => u.isExpired);
  }
  if (opts?.search?.trim()) {
    const needle = opts.search.trim().toLowerCase();
    items = items.filter(
      (u) =>
        u.name.toLowerCase().includes(needle) ||
        u.email.toLowerCase().includes(needle) ||
        u.phone.includes(needle) ||
        (u.boundEmail ?? '').toLowerCase().includes(needle)
    );
  }
  const hasMore = snap.docs.length > pageSize;
  const nextCursor = hasMore ? rawDocs[rawDocs.length - 1]?.id ?? null : null;
  return { items, nextCursor, hasMore, pageSize };
}

/* =========================== USER COLLECTIONS & HISTORY =========================== */

export async function listUserCollections(uid: string): Promise<CollectionFolder[]> {
  const db = getAdminDb();
  const snap = await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection('collections')
    .orderBy('createdAt', 'desc')
    .limit(100)
    .get();
  return snap.docs.map((d) => d.data() as CollectionFolder);
}

export async function upsertUserCollection(
  uid: string,
  folder: CollectionFolder
): Promise<CollectionFolder> {
  const db = getAdminDb();
  const id = sanitizeDocId(folder.id || newId('col'));
  const doc: CollectionFolder = {
    id,
    name: folder.name.trim().slice(0, 80),
    description: (folder.description ?? '').trim().slice(0, 240),
    createdAt: folder.createdAt || nowIso(),
  };
  await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection('collections')
    .doc(id)
    .set(doc, { merge: true });
  return doc;
}

export async function listUserSavedItems(uid: string): Promise<SavedItem[]> {
  const db = getAdminDb();
  const snap = await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection('savedItems')
    .orderBy('savedAt', 'desc')
    .limit(300)
    .get();
  return snap.docs.map((d) => d.data() as SavedItem);
}

export async function upsertUserSavedItem(uid: string, item: SavedItem): Promise<SavedItem> {
  const db = getAdminDb();
  const id = sanitizeDocId(item.id || newId('sav'));
  const doc: SavedItem = {
    ...item,
    id,
    label: (item.label ?? '').slice(0, 240),
    savedAt: item.savedAt || nowIso(),
  };
  await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection('savedItems')
    .doc(id)
    .set(doc, { merge: true });
  return doc;
}

export async function deleteUserSavedItem(uid: string, itemId: string): Promise<void> {
  const db = getAdminDb();
  await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection('savedItems')
    .doc(sanitizeDocId(itemId))
    .delete();
}

export async function listUserHistory(uid: string, limitCount = 100): Promise<HistoryEntry[]> {
  const db = getAdminDb();
  const snap = await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection('history')
    .orderBy('timestamp', 'desc')
    .limit(Math.max(1, Math.min(200, limitCount)))
    .get();
  return snap.docs.map((d) => d.data() as HistoryEntry);
}

export async function addUserHistory(uid: string, entry: HistoryEntry): Promise<HistoryEntry> {
  const db = getAdminDb();
  const id = sanitizeDocId(entry.id || newId('his'));
  const doc: HistoryEntry = {
    ...entry,
    id,
    title: (entry.title ?? '').slice(0, 240),
    timestamp: entry.timestamp || nowIso(),
  };
  await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection('history')
    .doc(id)
    .set(doc);
  return doc;
}

export async function deleteUserHistoryEntry(uid: string, entryId: string): Promise<void> {
  const db = getAdminDb();
  await db
    .collection(COLLECTIONS.users)
    .doc(uid)
    .collection('history')
    .doc(sanitizeDocId(entryId))
    .delete();
}

export async function clearUserHistory(uid: string): Promise<void> {
  const db = getAdminDb();
  const col = db.collection(COLLECTIONS.users).doc(uid).collection('history');
  const snap = await col.limit(400).get();
  if (snap.empty) return;
  await commitInChunks(snap.docs.map((d) => (batch) => batch.delete(d.ref)));
}

/* =========================== CATEGORIES =========================== */

export async function listCategoriesFs(opts?: {
  includeHidden?: boolean;
  includePending?: boolean;
}): Promise<CategoryNode[]> {
  const db = getAdminDb();
  const snap = await db.collection(COLLECTIONS.categories).limit(500).get();
  let nodes = snap.docs.map((d) => d.data() as CategoryNode);
  nodes = nodes.filter((c) => {
    if (!opts?.includeHidden && (c.status === 'hidden' || !c.isActive)) return false;
    if (!opts?.includePending && c.status === 'pending_review') return false;
    return true;
  });
  nodes.sort((a, b) => (a.sortOrder ?? 100) - (b.sortOrder ?? 100) || a.name.localeCompare(b.name));
  return nodes;
}

export async function seedTaxonomyCategoriesIfEmpty(): Promise<number> {
  const db = getAdminDb();
  const existing = await db.collection(COLLECTIONS.categories).limit(1).get();
  if (!existing.empty) return 0;
  const seeds = buildSeedCategoryNodes();
  await commitInChunks(
    seeds.map((cat) => (batch) => batch.set(db.collection(COLLECTIONS.categories).doc(cat.id), cat))
  );
  await bumpSystemSyncVersion({ scope: 'categories', eventType: 'catalog_updated' });
  return seeds.length;
}

export async function createCategoryFs(input: {
  name: string;
  parentId?: string | null;
  sortOrder?: number;
  status?: CategoryStatus;
  aliases?: string[];
  visualKey?: string;
  actor?: string;
}): Promise<{ ok: true; category: CategoryNode } | { ok: false; status: number; error: string }> {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (!name) return { ok: false, status: 400, error: 'Nama kategori wajib diisi.' };
  const slug = slugifyCategory(name);
  const id = input.parentId ? `${input.parentId}__${slug}` : `cat_${slug}`;
  const now = nowIso();
  const node: CategoryNode = {
    id: sanitizeDocId(id),
    parentId: input.parentId ?? null,
    name,
    slug,
    sortOrder: Number.isFinite(input.sortOrder) ? Number(input.sortOrder) : 100,
    isActive: (input.status ?? 'active') === 'active',
    status: input.status ?? 'active',
    source: 'admin',
    aliases: input.aliases ?? [],
    visualKey: input.visualKey ?? 'default',
    createdAt: now,
    updatedAt: now,
  };
  const db = getAdminDb();
  try {
    await db.runTransaction(async (tx) => {
      const ref = db.collection(COLLECTIONS.categories).doc(node.id);
      const snap = await tx.get(ref);
      if (snap.exists) {
        throw new Error('DUPLICATE_CATEGORY');
      }
      tx.set(ref, node);
      await bumpMetaInTx(tx, {
        lastScope: 'categories',
        lastEventType: 'catalog_updated',
        lastTargetId: node.id,
      });
    });
    return { ok: true, category: node };
  } catch (err) {
    if (err instanceof Error && err.message === 'DUPLICATE_CATEGORY') {
      return { ok: false, status: 409, error: 'Kategori sudah ada.' };
    }
    throw err;
  }
}

export async function updateCategoryFs(
  id: string,
  input: {
    name?: string;
    sortOrder?: number;
    isActive?: boolean;
    status?: CategoryStatus;
    actor?: string;
  }
): Promise<{ ok: true; category: CategoryNode } | { ok: false; status: number; error: string }> {
  const db = getAdminDb();
  const ref = db.collection(COLLECTIONS.categories).doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return { ok: false as const, status: 404, error: 'Kategori tidak ditemukan.' };
    const cur = snap.data() as CategoryNode;
    const nextName = input.name ? input.name.trim().replace(/\s+/g, ' ') : cur.name;
    const nextStatus = input.status ?? cur.status;
    const updated: CategoryNode = {
      ...cur,
      name: nextName,
      slug: input.name ? slugifyCategory(nextName) : cur.slug,
      sortOrder: typeof input.sortOrder === 'number' ? input.sortOrder : cur.sortOrder,
      status: nextStatus,
      isActive: typeof input.isActive === 'boolean' ? input.isActive : nextStatus === 'active',
      updatedAt: nowIso(),
    };
    tx.set(ref, updated);
    await bumpMetaInTx(tx, {
      lastScope: 'categories',
      lastEventType: 'catalog_updated',
      lastTargetId: id,
    });
    return { ok: true as const, category: updated };
  });
}

export async function deleteCategoryFs(id: string): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const db = getAdminDb();
  const ref = db.collection(COLLECTIONS.categories).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return { ok: false, status: 404, error: 'Kategori tidak ditemukan.' };
  await ref.delete();
  await bumpSystemSyncVersion({ scope: 'categories', eventType: 'catalog_updated', targetId: id });
  return { ok: true };
}

export async function mergeCategoriesFs(
  sourceId: string,
  targetId: string
): Promise<{ ok: true; reassigned: number } | { ok: false; status: number; error: string }> {
  if (sourceId === targetId) {
    return { ok: false, status: 400, error: 'Kategori sumber dan tujuan tidak boleh sama.' };
  }
  const db = getAdminDb();
  const [srcSnap, tgtSnap] = await Promise.all([
    db.collection(COLLECTIONS.categories).doc(sourceId).get(),
    db.collection(COLLECTIONS.categories).doc(targetId).get(),
  ]);
  if (!srcSnap.exists || !tgtSnap.exists) {
    return { ok: false, status: 404, error: 'Kategori sumber atau tujuan tidak ditemukan.' };
  }
  const target = tgtSnap.data() as CategoryNode;
  const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];
  let reassigned = 0;

  for (const colName of [COLLECTIONS.videos, COLLECTIONS.products, COLLECTIONS.keywords] as const) {
    const q1 = await db.collection(colName).where('categoryId', '==', sourceId).limit(300).get();
    for (const d of q1.docs) {
      reassigned += 1;
      ops.push((b) =>
        b.set(d.ref, { categoryId: target.id, category: target.name, updatedAt: nowIso() }, { merge: true })
      );
    }
    const q2 = await db.collection(colName).where('subcategoryId', '==', sourceId).limit(300).get();
    for (const d of q2.docs) {
      reassigned += 1;
      ops.push((b) =>
        b.set(d.ref, { subcategoryId: target.id, subCategory: target.name, updatedAt: nowIso() }, { merge: true })
      );
    }
  }
  ops.push((b) => b.delete(srcSnap.ref));
  await commitInChunks(ops);
  await bumpSystemSyncVersion({ scope: 'categories', eventType: 'catalog_updated', targetId });
  return { ok: true, reassigned };
}

/* =========================== CATALOG CRUD + CURSOR PAGINATION =========================== */

function collectionForSection(section: AdminCatalogSection): string {
  switch (section) {
    case 'content':
      return COLLECTIONS.videos;
    case 'products':
      return COLLECTIONS.products;
    case 'keywords':
      return COLLECTIONS.keywords;
    case 'product-view':
      return COLLECTIONS.productViews;
  }
}

export async function listCatalogPaginated<T>(
  section: AdminCatalogSection,
  opts?: {
    pageSize?: number;
    cursor?: string | null;
    categoryId?: string;
    category?: string;
    productId?: string;
    search?: string;
  }
): Promise<PaginatedResult<T>> {
  const db = getAdminDb();
  const colName = collectionForSection(section);
  const pageSize = Math.max(1, Math.min(100, opts?.pageSize ?? 24));
  let q: Query<DocumentData> = db.collection(colName);

  if (opts?.categoryId) {
    q = q.where('categoryId', '==', opts.categoryId);
  } else if (opts?.category && section !== 'product-view') {
    q = q.where('category', '==', opts.category);
  }
  if (opts?.productId && section === 'keywords') {
    q = q.where('productId', '==', opts.productId);
  }

  q = q.orderBy('updatedAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
  if (opts?.cursor) {
    const curSnap = await db.collection(colName).doc(opts.cursor).get();
    if (curSnap.exists) {
      q = q.startAfter(curSnap);
    }
  }

  const snap = await q.limit(pageSize + 1).get();
  let items = snap.docs.slice(0, pageSize).map((d) => d.data() as T);

  if (opts?.search?.trim()) {
    const needle = opts.search.trim().toLowerCase();
    items = items.filter((item) => JSON.stringify(item).toLowerCase().includes(needle));
  }

  const hasMore = snap.docs.length > pageSize;
  const lastDoc = snap.docs[Math.min(pageSize, snap.docs.length) - 1];
  const nextCursor = hasMore && lastDoc ? lastDoc.id : null;
  return { items, nextCursor, hasMore, pageSize };
}

export async function upsertCatalogItemsFs(
  section: AdminCatalogSection,
  items: Array<Record<string, unknown>>,
  opts?: { actor?: string; action?: 'create' | 'update' | 'json-import' | 'bulk-commit' }
): Promise<{ savedCount: number; ids: string[]; syncVersion: number }> {
  if (items.length === 0) {
    const meta = await getSystemMeta();
    return { savedCount: 0, ids: [], syncVersion: meta.syncVersion };
  }

  const db = getAdminDb();
  const colName = collectionForSection(section);
  const now = nowIso();
  const ids: string[] = [];
  const ops: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];

  for (const raw of items) {
    const rawId =
      section === 'product-view'
        ? String(raw.product_id ?? raw.productId ?? raw.id ?? '')
        : String(raw.id ?? '');
    const id = sanitizeDocId(rawId || newId(section.slice(0, 3)));
    const payload = { ...raw, updatedAt: now };
    if (section === 'product-view') {
      (payload as Record<string, unknown>).product_id = id;
    } else {
      (payload as Record<string, unknown>).id = id;
    }
    assertDocUnderLimit(payload, `${colName}/${id}`);
    ids.push(id);
    const ref = db.collection(colName).doc(id);
    ops.push((batch) => batch.set(ref, payload, { merge: true }));
  }

  await commitInChunks(ops);
  const syncVersion = await bumpSystemSyncVersion({
    scope: section === 'content' ? 'content' : section,
    eventType: 'catalog_updated',
    targetId: ids[0] ?? null,
  });

  const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
  await logRef.set({
    id: logRef.id,
    section,
    action: opts?.action ?? 'json-import',
    summary: `Menyimpan ${ids.length} item ke ${section}.`,
    count: ids.length,
    engine: 'typescript',
    actor: opts?.actor ?? 'admin',
    result: 'success',
    timestamp: now,
  });

  return { savedCount: ids.length, ids, syncVersion };
}

export async function deleteCatalogItemFs(
  section: AdminCatalogSection,
  id: string,
  actor = 'admin'
): Promise<{ ok: true; syncVersion: number }> {
  const db = getAdminDb();
  const colName = collectionForSection(section);
  await db.collection(colName).doc(sanitizeDocId(id)).delete();
  const syncVersion = await bumpSystemSyncVersion({
    scope: section === 'content' ? 'content' : section,
    eventType: 'catalog_updated',
    targetId: id,
  });
  const logRef = db.collection(COLLECTIONS.syncLogs).doc(newId('log'));
  await logRef.set({
    id: logRef.id,
    section,
    action: 'delete',
    summary: `Menghapus item ${id} dari ${section}.`,
    count: 1,
    engine: 'typescript',
    actor,
    targetId: id,
    result: 'success',
    timestamp: nowIso(),
  });
  return { ok: true, syncVersion };
}

export async function getProductByIdFs(productId: string): Promise<ProductItem | null> {
  const snap = await getAdminDb().collection(COLLECTIONS.products).doc(sanitizeDocId(productId)).get();
  return snap.exists ? (snap.data() as ProductItem) : null;
}

export async function getProductViewEntryFs(
  productId: string
): Promise<ProductViewCatalogEntry | null> {
  const snap = await getAdminDb()
    .collection(COLLECTIONS.productViews)
    .doc(sanitizeDocId(productId))
    .get();
  return snap.exists ? (snap.data() as ProductViewCatalogEntry) : null;
}

export async function saveProductViewFromLiveFs(data: ProductViewData): Promise<void> {
  const id = sanitizeDocId(data.productId);
  const existing = await getProductViewEntryFs(id);
  const entry: ProductViewCatalogEntry = {
    product_id: id,
    campaign: existing?.campaign ?? {
      product_id: id,
      harga_idr: 0,
      komisi_persen: 0,
      komisi_idr: 0,
      total_sales: data.soldCount ?? 0,
      tren: 'live',
      pertumbuhan_persen: 0,
      analisis: `Diekstrak langsung dari ${data.platform} pada ${data.fetchedAt}.`,
      tingkat_keyakinan: data.extractionSource,
      market: 'ID',
      periode: data.fetchedAt.slice(0, 10),
      kategori: data.categories[0] ?? 'Lainnya',
      catatan: 'Sumber: ekstraksi halaman produk resmi.',
      videos: [],
    },
    customProductView: data,
    extra: { extractionSource: data.extractionSource, fetchedAt: data.fetchedAt },
    updatedAt: nowIso(),
  };
  await upsertCatalogItemsFs('product-view', [entry as unknown as Record<string, unknown>], {
    action: 'update',
    actor: 'system',
  });
}

export async function updateMediaThumbnailFs(
  kind: 'video' | 'product',
  id: string,
  patch: {
    key?: string;
    status: 'ok' | 'ready' | 'failed' | 'missing' | 'pending';
    source?: 'cdn' | 'upload' | 'url' | 'oembed' | 'manual';
  }
): Promise<void> {
  const colName = kind === 'video' ? COLLECTIONS.videos : COLLECTIONS.products;
  const now = nowIso();
  const normalizedStatus = patch.status === 'ok' ? 'ready' : patch.status;
  const update: Record<string, unknown> = {
    thumbnailStatus: normalizedStatus,
    thumbnailUpdatedAt: now,
    updatedAt: now,
  };
  if (patch.key) {
    update.thumbnailKey = patch.key;
    update.image = `/api/thumbs/${encodeURIComponent(patch.key)}`;
  }
  if (patch.source) {
    update.thumbnailSource = patch.source;
  }
  await getAdminDb().collection(colName).doc(sanitizeDocId(id)).set(update, { merge: true });
  await bumpSystemSyncVersion({
    scope: kind === 'video' ? 'content' : 'products',
    eventType: 'catalog_updated',
    targetId: id,
  });
}

/* =========================== IMPORTS STAGING (SUBCOLLECTION) =========================== */

export async function saveImportBatchStagingFs(batch: ImportBatchStaging): Promise<void> {
  const db = getAdminDb();
  const { rows, ...meta } = batch;
  assertDocUnderLimit(meta, `imports/${batch.importId}`);
  const batchRef = db.collection(COLLECTIONS.imports).doc(batch.importId);
  await batchRef.set({ ...meta, rowCount: rows.length, updatedAt: nowIso() });

  const ops: Array<(wb: FirebaseFirestore.WriteBatch) => void> = rows.map((row) => (wb) => {
    assertDocUnderLimit(row, `imports/${batch.importId}/rows/${row.rowId}`);
    wb.set(batchRef.collection('rows').doc(sanitizeDocId(row.rowId)), row);
  });
  await commitInChunks(ops);
}

export async function loadImportBatchStagingFs(importId: string): Promise<ImportBatchStaging | null> {
  const db = getAdminDb();
  const batchRef = db.collection(COLLECTIONS.imports).doc(sanitizeDocId(importId));
  const snap = await batchRef.get();
  if (!snap.exists) return null;
  const meta = snap.data() as Omit<ImportBatchStaging, 'rows'>;
  const rowsSnap = await batchRef.collection('rows').orderBy('sourceRowNumber', 'asc').limit(2000).get();
  const rows = rowsSnap.docs.map((d) => d.data() as StagedImportRow);
  return { ...meta, rows };
}

export async function saveMappingProfileFs(profile: MappingProfile): Promise<void> {
  await getAdminDb()
    .collection(COLLECTIONS.mappingProfiles)
    .doc(sanitizeDocId(profile.profileKey))
    .set({ ...profile, updatedAt: nowIso() }, { merge: true });
}

export async function listMappingProfilesFs(): Promise<Record<string, MappingProfile>> {
  const snap = await getAdminDb().collection(COLLECTIONS.mappingProfiles).limit(100).get();
  const out: Record<string, MappingProfile> = {};
  for (const d of snap.docs) {
    const p = d.data() as MappingProfile;
    out[p.profileKey] = p;
  }
  return out;
}

export async function recordImportHistoryFs(entry: ImportHistoryEntry): Promise<void> {
  await getAdminDb()
    .collection(COLLECTIONS.importHistory)
    .doc(sanitizeDocId(entry.id))
    .set(entry);
}

export async function listImportHistoryFs(limitCount = 50): Promise<ImportHistoryEntry[]> {
  const snap = await getAdminDb()
    .collection(COLLECTIONS.importHistory)
    .orderBy('createdAt', 'desc')
    .limit(limitCount)
    .get();
  return snap.docs.map((d) => d.data() as ImportHistoryEntry);
}

export async function listSyncLogsFs(limitCount = 50): Promise<SyncLogEntry[]> {
  const snap = await getAdminDb()
    .collection(COLLECTIONS.syncLogs)
    .orderBy('timestamp', 'desc')
    .limit(limitCount)
    .get();
  return snap.docs.map((d) => d.data() as SyncLogEntry);
}

/* =========================== PRODUCT REQUESTS (TRANSACTIONAL QUOTA) =========================== */

function startOfTodayIso(): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

export async function countUserRequestsTodayFs(userId: string): Promise<number> {
  const snap = await getAdminDb()
    .collection(COLLECTIONS.productRequests)
    .where('userId', '==', userId)
    .where('createdAt', '>=', startOfTodayIso())
    .count()
    .get();
  return snap.data().count;
}

export async function createProductRequestFs(input: {
  userId: string;
  productId: string;
  productUrlRaw?: string;
  requestTypes: ProductRequestType[];
  note?: string;
}): Promise<
  | { ok: true; request: ProductRequest; remainingQuota: number }
  | { ok: false; status: number; code: string; error: string }
> {
  const db = getAdminDb();
  const todayStart = startOfTodayIso();

  return db.runTransaction(async (tx) => {
    const metaRef = db.collection(COLLECTIONS.system).doc(SYSTEM_META_DOC_ID);
    const metaSnap = await tx.get(metaRef);
    const dailyLimit = Math.max(
      1,
      Math.min(200, Number((metaSnap.data() as Partial<SystemMetaDoc> | undefined)?.dailyProductRequestLimit ?? 10))
    );

    const todayQ = db
      .collection(COLLECTIONS.productRequests)
      .where('userId', '==', input.userId)
      .where('createdAt', '>=', todayStart);
    const todaySnap = await tx.get(todayQ);
    if (todaySnap.size >= dailyLimit) {
      return {
        ok: false as const,
        status: 429,
        code: 'DAILY_QUOTA_EXCEEDED',
        error: `Kuota request harian (${dailyLimit}/hari) Anda sudah habis. Coba lagi besok.`,
      };
    }

    const reqRef = db.collection(COLLECTIONS.productRequests).doc(newId('req'));
    const now = nowIso();
    const request: ProductRequest = {
      id: reqRef.id,
      userId: input.userId,
      productId: input.productId.trim(),
      productUrlRaw: (input.productUrlRaw ?? '').trim().slice(0, 500),
      requestTypes: input.requestTypes,
      note: (input.note ?? '').trim().slice(0, 500),
      status: 'pending',
      adminNote: '',
      publicNote: '',
      createdAt: now,
      resolvedAt: null,
      fulfilledByBatchId: null,
    };

    tx.set(reqRef, request);
    await bumpMetaInTx(tx, {
      lastScope: 'requests',
      lastEventType: 'request_updated',
      lastTargetId: reqRef.id,
      lastUserId: input.userId,
    });

    return {
      ok: true as const,
      request,
      remainingQuota: Math.max(0, dailyLimit - todaySnap.size - 1),
    };
  });
}

export async function listMyProductRequestsFs(userId: string): Promise<ProductRequestPublic[]> {
  const snap = await getAdminDb()
    .collection(COLLECTIONS.productRequests)
    .where('userId', '==', userId)
    .orderBy('createdAt', 'desc')
    .limit(50)
    .get();
  return snap.docs.map((d) => {
    const r = d.data() as ProductRequest;
    return {
      id: r.id,
      productId: r.productId,
      requestTypes: r.requestTypes,
      note: r.note,
      status: r.status,
      publicNote: r.publicNote ?? '',
      createdAt: r.createdAt,
      resolvedAt: r.resolvedAt ?? null,
      requesterCount: 1,
    };
  });
}

export async function listAdminProductRequestsFs(opts?: {
  status?: ProductRequestStatus | 'all';
  pageSize?: number;
  cursor?: string | null;
}): Promise<PaginatedResult<ProductRequestAdminView>> {
  const db = getAdminDb();
  const pageSize = Math.max(1, Math.min(100, opts?.pageSize ?? 25));
  let q: Query<DocumentData> = db.collection(COLLECTIONS.productRequests);
  if (opts?.status && opts.status !== 'all') {
    q = q.where('status', '==', opts.status);
  }
  q = q.orderBy('createdAt', 'desc').orderBy(FieldPath.documentId(), 'desc');
  if (opts?.cursor) {
    const curSnap = await db.collection(COLLECTIONS.productRequests).doc(opts.cursor).get();
    if (curSnap.exists) q = q.startAfter(curSnap);
  }
  const snap = await q.limit(pageSize + 1).get();
  const docs = snap.docs.slice(0, pageSize).map((d) => d.data() as ProductRequest);

  const uniqueUids = Array.from(new Set(docs.map((d) => d.userId)));
  const profileMap = new Map<string, UserProfileDoc>();
  await Promise.all(
    uniqueUids.map(async (uid) => {
      const p = await getUserProfileByUid(uid);
      if (p) profileMap.set(uid, p);
    })
  );

  const items: ProductRequestAdminView[] = docs.map((r) => {
    const profile = profileMap.get(r.userId);
    return {
      ...r,
      requesterName: profile?.name ?? 'Member',
      requesterEmail: profile?.email ?? '',
      requesterCount: 1,
    };
  });

  const hasMore = snap.docs.length > pageSize;
  const nextCursor = hasMore ? docs[docs.length - 1]?.id ?? null : null;
  return { items, nextCursor, hasMore, pageSize };
}

export async function updateProductRequestStatusFs(
  id: string,
  patch: {
    status: ProductRequestStatus;
    adminNote?: string;
    publicNote?: string;
    fulfilledByBatchId?: string | null;
    actor?: string;
  }
): Promise<{ ok: true; request: ProductRequest } | { ok: false; status: number; error: string }> {
  const db = getAdminDb();
  const ref = db.collection(COLLECTIONS.productRequests).doc(sanitizeDocId(id));
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) {
      return { ok: false as const, status: 404, error: 'Request tidak ditemukan.' };
    }
    const cur = snap.data() as ProductRequest;
    const now = nowIso();
    const updated: ProductRequest = {
      ...cur,
      status: patch.status,
      adminNote: typeof patch.adminNote === 'string' ? patch.adminNote.slice(0, 500) : cur.adminNote,
      publicNote: typeof patch.publicNote === 'string' ? patch.publicNote.slice(0, 500) : cur.publicNote,
      resolvedAt:
        patch.status === 'available' || patch.status === 'rejected'
          ? now
          : cur.resolvedAt,
      fulfilledByBatchId:
        patch.fulfilledByBatchId !== undefined ? patch.fulfilledByBatchId : cur.fulfilledByBatchId,
    };
    tx.set(ref, updated);
    await bumpMetaInTx(tx, {
      lastScope: 'requests',
      lastEventType: 'request_updated',
      lastTargetId: id,
      lastUserId: cur.userId,
    });
    return { ok: true as const, request: updated };
  });
}

/* =========================== OVERVIEW & COUNTS =========================== */

export async function getAdminCountsFs() {
  const db = getAdminDb();
  const [videos, products, keywords, productViews, categories, licenses, pendingRequests, meta] =
    await Promise.all([
      db.collection(COLLECTIONS.videos).count().get(),
      db.collection(COLLECTIONS.products).count().get(),
      db.collection(COLLECTIONS.keywords).count().get(),
      db.collection(COLLECTIONS.productViews).count().get(),
      db.collection(COLLECTIONS.categories).count().get(),
      db.collection(COLLECTIONS.licenses).count().get(),
      db.collection(COLLECTIONS.productRequests).where('status', '==', 'pending').count().get(),
      getSystemMeta(),
    ]);

  return {
    videos: videos.data().count,
    products: products.data().count,
    keywords: keywords.data().count,
    productViews: productViews.data().count,
    categories: categories.data().count,
    licenses: licenses.data().count,
    pendingRequests: pendingRequests.data().count,
    syncVersion: meta.syncVersion,
    updatedAt: meta.updatedAt,
    dailyProductRequestLimit: meta.dailyProductRequestLimit,
  };
}

/* =========================== BACKUP & RESTORE =========================== */

const BACKUP_COLLECTIONS = [
  COLLECTIONS.system,
  COLLECTIONS.categories,
  COLLECTIONS.licenses,
  COLLECTIONS.keyFingerprints,
  COLLECTIONS.videos,
  COLLECTIONS.products,
  COLLECTIONS.keywords,
  COLLECTIONS.productViews,
  COLLECTIONS.mappingProfiles,
  COLLECTIONS.importHistory,
  COLLECTIONS.productRequests,
] as const;

export async function createFirestoreBackup() {
  const db = getAdminDb();
  const collections: Record<string, Array<{ id: string; data: Record<string, unknown> }>> = {};
  for (const name of BACKUP_COLLECTIONS) {
    const snap = await db.collection(name).limit(2000).get();
    collections[name] = snap.docs.map((d) => ({ id: d.id, data: d.data() }));
  }
  return {
    format: 'larisdata-firestore-backup' as const,
    version: 2 as const,
    createdAt: nowIso(),
    collections,
  };
}

export async function restoreFirestoreBackup(raw: unknown): Promise<{
  ok: true;
  restoredCount: number;
  counts: Record<string, number>;
}> {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Format backup tidak valid.');
  }
  const obj = raw as {
    format?: string;
    collections?: Record<string, Array<{ id: string; data: Record<string, unknown> }>>;
  };
  if (obj.format !== 'larisdata-firestore-backup' || !obj.collections) {
    throw new Error('Backup harus berformat larisdata-firestore-backup v2.');
  }

  const db = getAdminDb();
  const ops: Array<(wb: FirebaseFirestore.WriteBatch) => void> = [];
  const counts: Record<string, number> = {};
  let restoredCount = 0;

  for (const name of BACKUP_COLLECTIONS) {
    const rows = obj.collections[name];
    if (!Array.isArray(rows)) continue;
    counts[name] = rows.length;
    for (const row of rows) {
      if (!row || typeof row.id !== 'string' || !row.data || typeof row.data !== 'object') continue;
      assertDocUnderLimit(row.data, `${name}/${row.id}`);
      const ref = db.collection(name).doc(sanitizeDocId(row.id));
      ops.push((wb) => wb.set(ref, row.data));
      restoredCount += 1;
    }
  }

  await commitInChunks(ops);
  await bumpSystemSyncVersion({ scope: 'all', eventType: 'catalog_updated' });
  return { ok: true, restoredCount, counts };
}

export type { ContentItem, KeywordItem, ProductItem };
