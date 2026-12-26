import { NextResponse } from 'next/server';
import { verifyCallerIdentity } from '@/lib/api-auth';
import { validateActiveMemberByUid } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const idCheck = await verifyCallerIdentity(req);
  if (!idCheck.ok) return idCheck.response;
  const { caller } = idCheck;

  if (caller.email && !caller.emailVerified) {
    return NextResponse.json(
      {
        ok: false,
        code: 'EMAIL_NOT_VERIFIED',
        email: caller.email,
        error: 'Email belum diverifikasi. Silakan cek kotak masuk Anda dan klik tautan verifikasi.',
      },
      { status: 403 }
    );
  }

  if (caller.isAdmin) {
    return NextResponse.json({
      ok: true,
      status: 'active',
      user: {
        id: caller.uid,
        role: 'admin',
        name: caller.name || 'Administrator',
        identifier: caller.email,
        expiresAt: null,
        remainingDays: null,
      },
    });
  }

  const memberCheck = await validateActiveMemberByUid(caller.uid);
  if (!memberCheck.valid) {
    return NextResponse.json(
      {
        ok: false,
        code: memberCheck.code,
        email: caller.email,
        name: caller.name,
        error: memberCheck.reason,
      },
      { status: memberCheck.status }
    );
  }

  return NextResponse.json({
    ok: true,
    status: 'active',
    user: {
      id: caller.uid,
      role: 'member',
      name: memberCheck.user.name || caller.name,
      identifier: caller.email || memberCheck.user.secretKeyMasked || memberCheck.user.name,
      expiresAt: memberCheck.user.expiresAt,
      remainingDays: memberCheck.user.remainingDays,
    },
  });
}
