import crypto from 'node:crypto';
import type { PublicUserRecord, RegisteredUserInternal } from './types';

declare global {
  var __larisdataVaultFallbackSecret: string | undefined;
}

/**
 * Mengambil kunci rahasia server untuk enkripsi AES-256-GCM (Key Vault) dan HMAC fingerprint.
 * Di produksi wajib diset melalui env KEY_VAULT_SECRET (atau SESSION_SIGNING_SECRET sebagai alias)
 * minimal 32 karakter. Di dev/test tanpa env, memakai secret acak di memori (tidak ditulis ke disk).
 */
export function getVaultSecret(): string {
  const envSecret = (
    process.env.KEY_VAULT_SECRET?.trim() ||
    process.env.SESSION_SIGNING_SECRET?.trim() ||
    ''
  );
  if (envSecret && envSecret.length >= 32) {
    return envSecret;
  }

  const isProduction =
    process.env.NODE_ENV === 'production' &&
    process.env.NEXT_PHASE !== 'phase-production-build';

  if (isProduction) {
    throw new Error(
      'KEY_VAULT_SECRET (atau SESSION_SIGNING_SECRET) minimal 32 karakter wajib dikonfigurasi di produksi.'
    );
  }

  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }

  if (!globalThis.__larisdataVaultFallbackSecret) {
    globalThis.__larisdataVaultFallbackSecret = crypto.randomBytes(32).toString('hex');
  }
  return globalThis.__larisdataVaultFallbackSecret;
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/**
 * Admin ditentukan HANYA dari environment variable ADMIN_EMAIL (bisa dipisah koma).
 * Tidak ada lagi DEFAULT_ADMIN_EMAIL hardcoded di kode sumber.
 */
export function getAdminEmails(): string[] {
  return (process.env.ADMIN_EMAIL ?? '')
    .split(',')
    .map((e) => normalizeEmail(e))
    .filter((e) => e.length > 0 && e.includes('@'));
}

export function isAdminEmail(raw: string): boolean {
  const normalized = normalizeEmail(raw);
  if (!normalized || !normalized.includes('@')) return false;
  const admins = getAdminEmails();
  if (admins.length === 0) return false;
  return admins.includes(normalized);
}

const BASE32_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function encodeUnbiasedBase32(bytes: Buffer): string {
  let out = '';
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += BASE32_ALPHABET[(buffer >>> bits) & 0x1f];
    }
  }
  return out;
}

/**
 * Menghasilkan Secret Key lisensi CSPRNG 160-bit dalam format:
 * CAT-XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX
 */
export function generateClientSecretKey(): string {
  const random = crypto.randomBytes(20);
  const encoded = encodeUnbiasedBase32(random).slice(0, 32);
  return `CAT-${encoded.slice(0, 8)}-${encoded.slice(8, 16)}-${encoded.slice(16, 24)}-${encoded.slice(24, 32)}`;
}

export function generateSha256SecretKey(): {
  key: string;
  sha256Digest: string;
} {
  const key = generateClientSecretKey();
  const sha256Digest = crypto.createHash('sha256').update(key).digest('hex');
  return { key, sha256Digest };
}

export function validateSecretKeyStrength(rawKey: string): {
  valid: boolean;
  canonical: string;
  error?: string;
} {
  const canonical = rawKey.trim();
  if (!canonical) {
    return { valid: false, canonical, error: 'Secret Key tidak boleh kosong.' };
  }
  if (/\s/.test(canonical)) {
    return {
      valid: false,
      canonical,
      error: 'Secret Key tidak boleh mengandung spasi atau karakter baris baru.',
    };
  }
  if (canonical.length < 16) {
    return {
      valid: false,
      canonical,
      error: 'Secret Key minimal harus 16 karakter.',
    };
  }
  if (canonical.length > 128) {
    return {
      valid: false,
      canonical,
      error: 'Secret Key maksimal 128 karakter.',
    };
  }
  const uniqueChars = new Set(canonical).size;
  if (uniqueChars < 6) {
    return {
      valid: false,
      canonical,
      error: 'Secret Key terlalu lemah (minimal memiliki 6 karakter unik).',
    };
  }
  const weakPatterns = [
    /^12345678/,
    /password/i,
    /qwerty/i,
    /abcdefg/i,
    /katalis123/i,
    /larisdata123/i,
  ];
  if (weakPatterns.some((re) => re.test(canonical))) {
    return {
      valid: false,
      canonical,
      error: 'Secret Key menggunakan pola yang mudah ditebak. Gunakan generator.',
    };
  }
  let classes = 0;
  if (/[a-z]/.test(canonical)) classes += 1;
  if (/[A-Z]/.test(canonical)) classes += 1;
  if (/\d/.test(canonical)) classes += 1;
  if (/[^a-zA-Z0-9]/.test(canonical)) classes += 1;
  if (classes < 2) {
    return {
      valid: false,
      canonical,
      error: 'Secret Key harus memadukan minimal 2 jenis karakter (huruf besar/kecil, angka, atau simbol).',
    };
  }
  return { valid: true, canonical };
}

export function isValidEmail(raw: string): boolean {
  const normalized = normalizeEmail(raw);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

export function normalizePhone(raw: string): string {
  const digitsOnly = raw.replace(/[^\d]/g, '');
  if (!digitsOnly) return '';
  if (digitsOnly.startsWith('0')) {
    return `62${digitsOnly.slice(1)}`;
  }
  if (digitsOnly.startsWith('8') && digitsOnly.length >= 8) {
    return `62${digitsOnly}`;
  }
  return digitsOnly;
}

export function isValidPhone(raw: string): boolean {
  const normalized = normalizePhone(raw);
  return /^\d{9,15}$/.test(normalized);
}

export function maskSecretKey(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (cleaned.length <= 4) {
    return '••••';
  }
  return `••••${cleaned.slice(-4)}`;
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret.trim(), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecretHash(secret: string, storedHash: string): boolean {
  if (!secret || !secret.trim() || !storedHash) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derived = crypto.scryptSync(secret.trim(), salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function computeLookupFingerprint(secret: string, secretOverride?: string): string {
  const key = secretOverride ?? getVaultSecret();
  return crypto
    .createHmac('sha256', key)
    .update(secret.trim())
    .digest('hex');
}

export function verifyConstantTimeDigest(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Verifikasi ketat lisensi klien: wajib memiliki secretKeyHash valid dan cocok.
 * Jalur login email/HP tanpa secretKeyHash ditutup sepenuhnya (fail-closed).
 */
export function verifyLicenseSecretStrictly(
  suppliedSecret: string | undefined | null,
  storedHash: string | undefined | null
): boolean {
  if (typeof suppliedSecret !== 'string' || !suppliedSecret.trim()) {
    return false;
  }
  if (typeof storedHash !== 'string' || !storedHash.trim()) {
    return false;
  }
  return verifySecretHash(suppliedSecret, storedHash);
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.get('authorization');
  if (!auth) return null;
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

export function computeRemainingDays(
  expiresAtIso: string,
  nowMs = Date.now()
): { remainingDays: number; isExpired: boolean } {
  const expMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expMs)) {
    return { remainingDays: 0, isExpired: true };
  }
  const diff = expMs - nowMs;
  if (diff <= 0) {
    return { remainingDays: 0, isExpired: true };
  }
  return {
    remainingDays: Math.max(1, Math.ceil(diff / 86_400_000)),
    isExpired: false,
  };
}

export function sanitizeUserForAdmin(
  user: RegisteredUserInternal,
  nowMs = Date.now()
): PublicUserRecord {
  const { remainingDays, isExpired } = computeRemainingDays(user.expiresAt, nowMs);
  const hasSecretKey = Boolean(user.secretKeyHash);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    secretKeyMasked: user.secretKeyMasked,
    hasSecretKey,
    keyMode: user.keyMode ?? (hasSecretKey ? 'custom' : 'none'),
    authMethod: 'secret_key',
    tokenVersion: user.tokenVersion ?? 1,
    version: user.version ?? 1,
    durationDays: user.durationDays,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt ?? user.createdAt,
    expiresAt: user.expiresAt,
    status: user.status,
    lastLoginAt: user.lastLoginAt ?? null,
    note: user.note,
    remainingDays,
    isExpired,
  };
}
