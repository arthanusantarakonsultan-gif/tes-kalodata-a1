import { NextRequest, NextResponse } from 'next/server';
import { getAdminEmails } from '@/lib/auth';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { getThumbnailDriver, getThumbnailStorageWarning } from '@/lib/thumbnails';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const adminEmails = getAdminEmails();
  const keyVaultConfigured = Boolean(
    (process.env.KEY_VAULT_SECRET?.trim() || process.env.SESSION_SIGNING_SECRET?.trim() || '').length >= 32
  );

  return NextResponse.json(
    {
      ok: true,
      authMode: 'firebase-auth',
      checkRevokedEnabled: process.env.FIREBASE_CHECK_REVOKED !== 'false',
      adminEmailCount: adminEmails.length,
      adminEmailConfigured: adminEmails.length > 0,
      keyVaultConfigured,
      thumbnailDriver: getThumbnailDriver(),
      thumbnailWarning: getThumbnailStorageWarning(),
      browserRenderDisabled: process.env.KATALIS_DISABLE_BROWSER_RENDER === 'true',
      legacyAuthRemoved: true,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      code: 'LEGACY_ADMIN_SECRET_REMOVED',
      error:
        'Rotasi ADMIN_SECRET_KEY telah dihapus. Akses Admin kini menggunakan email terverifikasi yang terdaftar pada env ADMIN_EMAIL di Firebase Authentication.',
    },
    { status: 410 }
  );
}
