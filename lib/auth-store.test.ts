import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  computeLookupFingerprint,
  generateClientSecretKey,
  generateSha256SecretKey,
  getAdminEmails,
  hashSecret,
  isAdminEmail,
  normalizeEmail,
  normalizePhone,
  validateSecretKeyStrength,
  verifyLicenseSecretStrictly,
} from './auth';
import { openSecret, sealSecret } from './key-vault';
import { SAMPLE_KEYWORDS, SAMPLE_PRODUCTS, SAMPLE_VIDEOS, DEFAULT_COLLECTIONS, INITIAL_SAVED_ITEMS, INITIAL_HISTORY } from './data';
import { AFFILIATE_TEST_PRODUCTS, getAffiliateTestCampaignById } from './affiliate-test-data';
import {
  deleteCatalogItem,
  getAdminOverview,
  getStoreState,
  getWorkspaceSnapshot,
  registerUser,
  resetStoreCacheForTests,
  rotateUserSecretKey,
  updateUser,
  upsertCatalogItems,
  validateActiveMemberSession,
} from './server-store';
import { authenticateUnifiedIdentifierAsync } from './store-async';

function createTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'larisdata-store-test-'));
  return {
    dir,
    storePath: path.join(dir, 'store.json'),
    keyPath: path.join(dir, '.signing-key'),
  };
}

const cleanupDirs: string[] = [];
const originalAdminEmail = process.env.ADMIN_EMAIL;
const originalVaultSecret = process.env.KEY_VAULT_SECRET;

afterEach(() => {
  resetStoreCacheForTests();
  if (originalAdminEmail === undefined) delete process.env.ADMIN_EMAIL;
  else process.env.ADMIN_EMAIL = originalAdminEmail;
  if (originalVaultSecret === undefined) delete process.env.KEY_VAULT_SECRET;
  else process.env.KEY_VAULT_SECRET = originalVaultSecret;
  while (cleanupDirs.length > 0) {
    const d = cleanupDirs.pop();
    if (d && fs.existsSync(d)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  }
});

describe('Auth Hardening, Secret Key Lifecycle & Vulnerability Closure', () => {
  it('normalizes Indonesian phones and emails consistently', () => {
    assert.equal(normalizeEmail('  Creator.ID@Gmail.com '), 'creator.id@gmail.com');
    assert.equal(normalizePhone('0812-3456-7890'), '6281234567890');
    assert.equal(normalizePhone('+62 813 9988 7766'), '6281399887766');
  });

  it('never falls back to hardcoded DEFAULT_ADMIN_EMAIL when ADMIN_EMAIL env is missing', () => {
    delete process.env.ADMIN_EMAIL;
    assert.deepEqual(getAdminEmails(), []);
    assert.equal(isAdminEmail('arthanusantarakonsultan@gmail.com'), false);

    process.env.ADMIN_EMAIL = 'admin@example.com, owner@example.com';
    assert.deepEqual(getAdminEmails(), ['admin@example.com', 'owner@example.com']);
    assert.equal(isAdminEmail('  ADMIN@EXAMPLE.COM  '), true);
    assert.equal(isAdminEmail('stranger@example.com'), false);
  });

  it('generates valid CAT-XXXXXXXX-... keys and enforces strict scrypt verification', () => {
    const kA = generateClientSecretKey();
    const kB = generateClientSecretKey();
    assert.notEqual(kA, kB);
    assert.match(kA, /^CAT-[A-Z0-9]{8}-[A-Z0-9]{8}-[A-Z0-9]{8}-[A-Z0-9]{8}$/);
    assert.equal(validateSecretKeyStrength(kA).valid, true);

    const hash = hashSecret(kA);
    assert.equal(verifyLicenseSecretStrictly(kA, hash), true);
    assert.equal(verifyLicenseSecretStrictly(kB, hash), false);
    // Wajib gagal bila hash kosong/null (menutup bypass secretKeyHash null)
    assert.equal(verifyLicenseSecretStrictly(kA, ''), false);
    assert.equal(verifyLicenseSecretStrictly(kA, null), false);
    assert.equal(verifyLicenseSecretStrictly(kA, undefined), false);
    assert.equal(verifyLicenseSecretStrictly('', hash), false);

    const sha = generateSha256SecretKey();
    assert.ok(sha.sha256Digest.length >= 64);
    assert.notEqual(computeLookupFingerprint(kA), computeLookupFingerprint(kB));
  });

  it('seals and opens AES-256-GCM secrets and rejects tampered ciphertext', () => {
    process.env.KEY_VAULT_SECRET = 'a'.repeat(40);
    const key = generateClientSecretKey();
    const sealed = sealSecret(key);
    assert.ok(sealed.length > 20);
    assert.equal(openSecret(sealed), key);

    // Tamper last char
    const tampered = sealed.slice(0, -2) + (sealed.endsWith('AA') ? 'BB' : 'AA');
    assert.equal(openSecret(tampered), null);
  });

  it('closes authenticateUnifiedIdentifierAsync bypass for email/phone-only and null secretKeyHash', async () => {
    const { dir, storePath, keyPath } = createTempPaths();
    cleanupDirs.push(dir);
    delete process.env.DATABASE_URL;

    // Seed an account directly in JSON store with empty/null secretKeyHash
    const badUser = {
      id: 'usr_bypass_test',
      name: 'No Hash User',
      email: 'nohash@example.com',
      phone: '6281234567890',
      secretKeyHash: '',
      secretKeyFingerprint: '',
      secretKeyMasked: '',
      tokenVersion: 1,
      version: 1,
      durationDays: 30,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      status: 'active' as const,
      lastLoginAt: null,
      note: '',
    };
    const state = getStoreState(storePath);
    state.users.push(badUser);
    fs.writeFileSync(storePath, JSON.stringify(state, null, 2), 'utf8');
    resetStoreCacheForTests();

    const prevStorePath = process.env.KATALIS_STORE_PATH;
    process.env.KATALIS_STORE_PATH = storePath;
    try {
      const emailOnly = await authenticateUnifiedIdentifierAsync('nohash@example.com');
      assert.equal(emailOnly.ok, false);

      const phoneOnly = await authenticateUnifiedIdentifierAsync('081234567890');
      assert.equal(phoneOnly.ok, false);

      const emailWithArbitrarySecret = await authenticateUnifiedIdentifierAsync(
        'nohash@example.com',
        { secretKey: 'ANY-SECRET-KEY-123456' }
      );
      assert.equal(emailWithArbitrarySecret.ok, false);

      const phoneWithArbitrarySecret = await authenticateUnifiedIdentifierAsync(
        '+6281234567890',
        { secretKey: 'ANY-SECRET-KEY-123456' }
      );
      assert.equal(phoneWithArbitrarySecret.ok, false);
    } finally {
      if (prevStorePath === undefined) delete process.env.KATALIS_STORE_PATH;
      else process.env.KATALIS_STORE_PATH = prevStorePath;
    }

    // Admin email must never authenticate via legacy unified identifier
    process.env.ADMIN_EMAIL = 'admin@example.com';
    const adminAttempt = await authenticateUnifiedIdentifierAsync('admin@example.com', {
      secretKey: 'anything-long-enough-12345',
    });
    assert.equal(adminAttempt.ok, false);
  });

  it('keeps zero mock/sample data in runtime exports', () => {
    assert.equal(SAMPLE_PRODUCTS.length, 0);
    assert.equal(SAMPLE_VIDEOS.length, 0);
    assert.equal(SAMPLE_KEYWORDS.length, 0);
    assert.equal(DEFAULT_COLLECTIONS.length, 0);
    assert.equal(INITIAL_SAVED_ITEMS.length, 0);
    assert.equal(INITIAL_HISTORY.length, 0);
    assert.equal(Object.keys(AFFILIATE_TEST_PRODUCTS).length, 0);
    assert.equal(getAffiliateTestCampaignById('any-id'), null);
  });

  it('supports license key rotation, expiry, and revocation invalidation in store', () => {
    const { dir, storePath, keyPath } = createTempPaths();
    cleanupDirs.push(dir);

    const reg = registerUser(
      {
        name: 'Auto Client',
        email: 'autoclient@gmail.com',
        keyMode: 'auto',
        generateKey: true,
        durationDays: 7,
        idempotencyKey: 'idem-create-1',
      },
      storePath,
      keyPath
    );
    assert.equal(reg.ok, true);
    if (!reg.ok || !reg.issuedKey) return;

    const firstKey = reg.issuedKey;
    const rotated = rotateUserSecretKey(
      reg.user.id,
      { mode: 'auto', expectedVersion: reg.user.version, idempotencyKey: 'rot-1' },
      storePath,
      keyPath
    );
    assert.equal(rotated.ok, true);
    if (!rotated.ok || !rotated.issuedKey) return;
    assert.notEqual(rotated.issuedKey, firstKey);
    assert.equal(validateActiveMemberSession(reg.user.id, 1, storePath).valid, false);
    assert.equal(validateActiveMemberSession(reg.user.id, 2, storePath).valid, true);

    // Revoke access immediately invalidates active session
    const revoked = updateUser(reg.user.id, { status: 'revoked' }, storePath, keyPath);
    assert.equal(revoked.ok, true);
    assert.equal(validateActiveMemberSession(reg.user.id, 2, storePath).valid, false);

    // Verify no plaintext key leaked in admin overview
    const overview = getAdminOverview(true, storePath);
    const serialized = JSON.stringify(overview);
    assert.equal(serialized.includes(firstKey), false);
    assert.equal(serialized.includes(rotated.issuedKey), false);
    assert.equal(serialized.includes('secretKeyHash'), false);
  });

  it('syncs catalog upserts/deletes across snapshot without duplicate IDs', () => {
    const { dir, storePath } = createTempPaths();
    cleanupDirs.push(dir);

    const beforeVersion = getWorkspaceSnapshot(storePath).syncVersion;
    const sampleEntry = {
      product_id: '1799000111222',
      campaign: {
        product_id: '1799000111222',
        harga_idr: 99000,
        komisi_persen: 12,
        komisi_idr: 11880,
        total_sales: 5400,
        tren: 'naik',
        pertumbuhan_persen: 84.5,
        analisis: 'Test entry',
        tingkat_keyakinan: 'tinggi',
        market: 'Indonesia',
        periode: '2026-12-01',
        kategori: 'Beauty & Skincare',
        catatan: 'Unit test',
        videos: [],
      },
      updatedAt: new Date().toISOString(),
    };
    upsertCatalogItems('product-view', [sampleEntry], 'typescript', 'json-import', storePath);
    assert.equal(getWorkspaceSnapshot(storePath).syncVersion, beforeVersion + 1);
    assert.equal(deleteCatalogItem('product-view', '1799000111222', storePath), true);
    assert.equal(getWorkspaceSnapshot(storePath).productViewRecords['1799000111222'], undefined);
  });
});
