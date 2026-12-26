import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Login kustom berbasis email/HP/ADMIN_SECRET_KEY telah dinonaktifkan.
 * Autentikasi wajib melalui Firebase Auth (Google Sign-In / Email+Password terverifikasi)
 * lalu aktivasi lisensi lewat POST /api/auth/activate.
 */
export async function POST() {
  return NextResponse.json(
    {
      ok: false,
      code: 'LEGACY_AUTH_DISABLED',
      error:
        'Login langsung dengan email/HP atau ADMIN_SECRET_KEY telah dinonaktifkan. Gunakan Firebase Authentication (Google Sign-In atau Email/Password terverifikasi).',
    },
    { status: 410 }
  );
}
