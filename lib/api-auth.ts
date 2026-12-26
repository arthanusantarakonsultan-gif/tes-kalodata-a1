import { NextResponse } from 'next/server';
import { extractBearerToken, isAdminEmail, normalizeEmail } from './auth';
import { verifyFirebaseBearerToken } from './firebase-admin';
import { validateActiveMemberByUid, checkFirestoreRateLimit } from './firestore-store';
import type { SessionUser } from './types';

export interface VerifiedFirebaseCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  isAdmin: boolean;
}

export type RequestAuthResult =
  | {
      ok: true;
      session: SessionUser;
      caller: VerifiedFirebaseCaller;
    }
  | { ok: false; response: NextResponse };

export type IdentityOnlyAuthResult =
  | { ok: true; caller: VerifiedFirebaseCaller }
  | { ok: false; response: NextResponse };

/**
 * Verifikasi Firebase ID token dengan checkRevoked=true.
 * Digunakan untuk endpoint yang boleh diakses user baru yang sudah login Firebase
 * namun belum mengaktifkan lisensi (seperti /api/auth/me dan /api/auth/activate).
 */
export async function verifyCallerIdentity(req: Request): Promise<IdentityOnlyAuthResult> {
  const token = extractBearerToken(req);
  if (!token) {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, code: 'UNAUTHENTICATED', error: 'Sesi login diperlukan. Silakan masuk terlebih dahulu.' },
        { status: 401 }
      ),
    };
  }

  try {
    const checkRevoked = process.env.FIREBASE_CHECK_REVOKED !== 'false';
    const decoded = await verifyFirebaseBearerToken(token, checkRevoked);
    const email = normalizeEmail(decoded.email ?? '');
    const emailVerified = Boolean(decoded.email_verified);
    const isAdmin = emailVerified && isAdminEmail(email);

    return {
      ok: true,
      caller: {
        uid: decoded.uid,
        email,
        emailVerified,
        name: typeof decoded.name === 'string' && decoded.name.trim() ? decoded.name.trim() : email || 'Pengguna',
        isAdmin,
      },
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Token tidak valid.';
    const revoked = message.toLowerCase().includes('revoked');
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: revoked ? 'TOKEN_REVOKED' : 'INVALID_TOKEN',
          error: revoked
            ? 'Sesi Anda telah dicabut. Silakan masuk kembali.'
            : 'Token sesi Firebase tidak valid atau sudah kedaluwarsa.',
        },
        { status: 401 }
      ),
    };
  }
}

/**
 * Autentikasi penuh untuk endpoint member/workspace/media:
 * 1) ID token Firebase valid + tidak dicabut (checkRevoked: true)
 * 2) Email wajib terverifikasi (untuk email/password; Google Sign-In selalu verified)
 * 3) Admin (ADMIN_EMAIL verified) langsung lolos
 * 4) Member wajib memiliki lisensi terikat uid yang statusnya aktif, belum kedaluwarsa, dan tokenVersion cocok
 */
export async function authenticateRequestAsync(req: Request): Promise<RequestAuthResult> {
  const idCheck = await verifyCallerIdentity(req);
  if (!idCheck.ok) return idCheck;
  const { caller } = idCheck;

  if (caller.email && !caller.emailVerified) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: 'EMAIL_NOT_VERIFIED',
          error: 'Verifikasi email Anda terlebih dahulu sebelum mengakses LarisData.',
        },
        { status: 403 }
      ),
    };
  }

  if (caller.isAdmin) {
    return {
      ok: true,
      caller,
      session: {
        id: caller.uid,
        role: 'admin',
        name: caller.name || 'Administrator',
        identifier: caller.email,
        expiresAt: null,
        remainingDays: null,
      },
    };
  }

  const memberCheck = await validateActiveMemberByUid(caller.uid);
  if (!memberCheck.valid) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: memberCheck.code,
          error: memberCheck.reason,
        },
        { status: memberCheck.status }
      ),
    };
  }

  const { user } = memberCheck;
  return {
    ok: true,
    caller,
    session: {
      id: caller.uid,
      role: 'member',
      name: user.name || caller.name,
      identifier: caller.email || user.secretKeyMasked || user.name,
      expiresAt: user.expiresAt,
      remainingDays: user.remainingDays,
    },
  };
}

/**
 * Guard khusus endpoint Admin: wajib verified email yang ada di env ADMIN_EMAIL.
 */
export async function requireAdminRequestAsync(req: Request): Promise<RequestAuthResult> {
  const idCheck = await verifyCallerIdentity(req);
  if (!idCheck.ok) return idCheck;
  const { caller } = idCheck;

  if (!caller.isAdmin) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          code: 'FORBIDDEN',
          error: 'Akses khusus Administrator diperlukan.',
        },
        { status: 403 }
      ),
    };
  }

  return {
    ok: true,
    caller,
    session: {
      id: caller.uid,
      role: 'admin',
      name: caller.name || 'Administrator',
      identifier: caller.email,
      expiresAt: null,
      remainingDays: null,
    },
  };
}

/**
 * Helper rate limit per akun/uid berbasis Firestore (aman multi-instance).
 */
export async function enforceAccountRateLimit(
  uid: string,
  action: string,
  maxRequests: number,
  windowMs: number
): Promise<NextResponse | null> {
  try {
    const decision = await checkFirestoreRateLimit(`${action}:${uid}`, maxRequests, windowMs);
    if (!decision.allowed) {
      return NextResponse.json(
        {
          ok: false,
          code: 'RATE_LIMITED',
          error: `Terlalu banyak permintaan. Coba lagi dalam ${decision.retryAfterSeconds} detik.`,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(decision.retryAfterSeconds) },
        }
      );
    }
    return null;
  } catch {
    return null;
  }
}
