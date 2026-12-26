import { NextResponse } from 'next/server';
import { isFirebaseClientConfigured } from '@/lib/firebase-client';
import { getAdminEmails } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      authMode: 'firebase-auth',
      firebaseConfigured: isFirebaseClientConfigured(),
      providers: ['google', 'password'],
      requireEmailVerification: true,
      adminEmailConfigured: getAdminEmails().length > 0,
      needsAdminSetup: false,
      legacyAuthEnabled: false,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
