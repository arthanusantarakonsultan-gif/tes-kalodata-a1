import { NextResponse } from 'next/server';
import { z } from 'zod';
import { enforceAccountRateLimit, verifyCallerIdentity } from '@/lib/api-auth';
import { activateLicenseForUid } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const ActivateSchema = z.object({
  secretKey: z.string().trim().min(16, 'Secret Key minimal 16 karakter.').max(128, 'Secret Key terlalu panjang.'),
});

export async function POST(req: Request) {
  const idCheck = await verifyCallerIdentity(req);
  if (!idCheck.ok) return idCheck.response;
  const { caller } = idCheck;

  if (caller.email && !caller.emailVerified) {
    return NextResponse.json(
      {
        ok: false,
        code: 'EMAIL_NOT_VERIFIED',
        error: 'Verifikasi email Anda terlebih dahulu sebelum mengaktifkan lisensi.',
      },
      { status: 403 }
    );
  }

  const rateErr = await enforceAccountRateLimit(caller.uid, 'license-activate', 10, 60_000);
  if (rateErr) return rateErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = ActivateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Format Secret Key tidak valid.' },
      { status: 400 }
    );
  }

  const res = await activateLicenseForUid({
    uid: caller.uid,
    email: caller.email,
    displayName: caller.name,
    secretKey: parsed.data.secretKey,
  });

  if (!res.ok) {
    return NextResponse.json(
      { ok: false, code: res.code, error: res.error },
      { status: res.status }
    );
  }

  return NextResponse.json({
    ok: true,
    user: {
      id: caller.uid,
      role: 'member',
      name: res.user.name || caller.name,
      identifier: caller.email || res.user.secretKeyMasked || res.user.name,
      expiresAt: res.user.expiresAt,
      remainingDays: res.user.remainingDays,
    },
  });
}
