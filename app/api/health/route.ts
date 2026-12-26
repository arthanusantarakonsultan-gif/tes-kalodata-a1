import { NextResponse } from 'next/server';
import { getAdminEmails } from '@/lib/auth';
import { getAdminDb, getFirestoreDatabaseId, isFirebaseAdminConfigured } from '@/lib/firebase-admin';
import { getThumbnailDriver, getThumbnailStorageWarning } from '@/lib/thumbnails';

export const dynamic = 'force-dynamic';

export async function GET() {
  const configured = isFirebaseAdminConfigured();
  const databaseId = getFirestoreDatabaseId();
  const thumbDriver = getThumbnailDriver();
  const thumbWarning = getThumbnailStorageWarning();
  const adminEmailConfigured = getAdminEmails().length > 0;
  const keyVaultConfigured = Boolean(
    (process.env.KEY_VAULT_SECRET?.trim() || process.env.SESSION_SIGNING_SECRET?.trim() || '').length >= 32
  );

  let firestoreOk = false;
  let firestoreError: string | null = null;
  if (configured) {
    try {
      await getAdminDb().collection('system').doc('meta').get();
      firestoreOk = true;
    } catch (err) {
      firestoreError = err instanceof Error ? err.message : 'Koneksi Firestore gagal.';
    }
  }

  const ok = configured && firestoreOk;
  return NextResponse.json(
    {
      ok,
      service: 'larisdata',
      timestamp: new Date().toISOString(),
      checks: {
        firebaseConfigured: configured,
        databaseIdConfigured: Boolean(databaseId),
        firestoreConnected: firestoreOk,
        firestoreError,
        adminEmailConfigured,
        keyVaultConfigured,
        thumbnailDriver: thumbDriver,
        thumbnailWarning: thumbWarning,
        browserRenderDisabled: process.env.KATALIS_DISABLE_BROWSER_RENDER === 'true',
      },
    },
    { status: ok ? 200 : 503 }
  );
}
