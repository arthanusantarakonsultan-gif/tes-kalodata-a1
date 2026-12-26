import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

/**
 * Verifies that all Dirty Dozen & Eight Pillars security controls remain present
 * in firestore.rules and storage.rules (and no insecure blanket rules sneak back in).
 */
const RULES_PATH = path.join(
  process.cwd(),
  fs.existsSync(path.join(process.cwd(), 'firestore.rules'))
    ? 'firestore.rules'
    : 'DRAFT_firestore.rules'
);
const STORAGE_RULES_PATH = path.join(process.cwd(), 'storage.rules');

describe('Firestore & Storage Rules Security Spec (Dirty Dozen Guards)', () => {
  const rules = fs.readFileSync(RULES_PATH, 'utf8');
  const storageRules = fs.readFileSync(STORAGE_RULES_PATH, 'utf8');

  it('uses rules_version = 2 and opens with default-deny catch-all', () => {
    assert.match(rules, /rules_version\s*=\s*'2'/);
    assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
  });

  it('never uses blanket allow read/list if isSignedIn()', () => {
    assert.equal(/allow\s+(read|list|write)\s*:\s*if\s+isSignedIn\(\)\s*;/.test(rules), false);
    assert.equal(/allow\s+(read|list|write)\s*:\s*if\s+true\s*;/.test(rules), false);
  });

  it('protects users/{userId} from self-promotion, list scraping, and cross-tenant reads', () => {
    assert.match(rules, /match \/users\/\{userId\}[\s\S]*?allow get:\s*if isOwner\(userId\) && isValidId\(userId\);/);
    assert.match(rules, /match \/users\/\{userId\}[\s\S]*?allow list:\s*if false;/);
    assert.match(rules, /match \/users\/\{userId\}[\s\S]*?allow create, update, delete:\s*if false;/);
  });

  it('enforces email_verified, Master Gate, isValidId, affectedKeys().hasOnly, and request.time on user subcollections', () => {
    assert.match(rules, /function isVerified\(\)\s*\{\s*return isSignedIn\(\) && request\.auth\.token\.email_verified == true;/);
    assert.match(rules, /function hasParentUser\(userId\)/);
    assert.match(rules, /isValidCollectionFolder\(incoming\(\), userId, collectionId\)/);
    assert.match(rules, /isValidSavedItem\(incoming\(\), userId, savedItemId\)/);
    assert.match(rules, /isValidHistoryEntry\(incoming\(\), userId, historyId\)/);
    assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
    assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
    assert.match(rules, /incoming\(\)\.savedAt == request\.time/);
    assert.match(rules, /incoming\(\)\.timestamp == request\.time/);
    assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  });

  it('enforces ownerId check in every allow list rule for user subcollections', () => {
    const listMatches = rules.match(/allow list:[^;]+;/g) ?? [];
    assert.ok(listMatches.length >= 4);
    for (const stmt of listMatches) {
      if (stmt.includes('if false;')) continue;
      assert.match(stmt, /resource\.data\.ownerId == request\.auth\.uid/);
    }
  });

  it('locks down all 16 server-only collections and subcollections to default deny', () => {
    const lockedCollections = [
      'system',
      'licenses',
      'keyFingerprints',
      'categories',
      'videos',
      'products',
      'keywords',
      'productViews',
      'mappingProfiles',
      'imports',
      'rows',
      'importHistory',
      'syncLogs',
      'idempotency',
      'productRequests',
      'rateLimits',
    ];
    for (const col of lockedCollections) {
      const re = new RegExp(`match \\/${col}\\/\\{[^}]+\\}\\s*\\{[\\s\\S]*?allow read, write:\\s*if false;`);
      assert.match(rules, re, `Collection ${col} must be locked to allow read, write: if false`);
    }
  });

  it('keeps Cloud Storage default-deny', () => {
    assert.match(storageRules, /rules_version\s*=\s*'2'/);
    assert.match(storageRules, /match \/\{allPaths=\*\*\}\s*\{\s*allow read, write:\s*if false;\s*\}/);
  });
});
