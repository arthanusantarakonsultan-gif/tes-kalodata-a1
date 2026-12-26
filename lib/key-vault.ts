import crypto from 'node:crypto';
import { getVaultSecret } from './auth';

/**
 * Enkripsi dua arah (AES-256-GCM) untuk Secret Key klien agar Admin bisa melihat ulang
 * dan menyalinnya kembali. Verifikasi aktivasi tetap memakai hash scrypt & fingerprint HMAC.
 * Kunci enkripsi diturunkan dari KEY_VAULT_SECRET (atau SESSION_SIGNING_SECRET).
 */
function vaultKey(): Buffer {
  return crypto
    .createHash('sha256')
    .update(`larisdata-key-vault:${getVaultSecret()}`)
    .digest();
}

export function sealSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey(), iv);
  const data = Buffer.concat([cipher.update(plain.trim(), 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString('base64')).join('.');
}

export function openSecret(sealed: string): string | null {
  try {
    const parts = sealed.split('.');
    if (parts.length !== 3) return null;
    const [iv, tag, data] = parts.map((s) => Buffer.from(s, 'base64'));
    if (iv.length !== 12 || tag.length !== 16) return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey(), iv, {
      authTagLength: 16,
    });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}
