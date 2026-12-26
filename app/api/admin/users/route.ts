import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { createLicenseFs, listLicensesPaginated } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const CreateUserSchema = z.object({
  name: z.string().trim().min(1, 'Nama klien wajib diisi.').max(120),
  email: z.string().max(160).optional(),
  phone: z.string().max(32).optional(),
  durationDays: z.coerce.number().int().min(1).max(3650).default(30),
  secretKey: z.string().max(128).optional(),
  customSecretKey: z.string().max(128).optional(),
  keyMode: z.enum(['auto', 'custom']).optional(),
  note: z.string().max(500).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  const pageSize = Math.max(1, Math.min(100, Number(sp.get('pageSize') ?? '25') || 25));
  const cursor = sp.get('cursor') || null;
  const search = sp.get('search') ?? undefined;
  const statusParam = sp.get('status');
  const status =
    statusParam === 'active' || statusParam === 'revoked' || statusParam === 'expired'
      ? statusParam
      : 'all';

  const res = await listLicensesPaginated({ pageSize, cursor, status, search });
  return NextResponse.json(
    {
      ok: true,
      users: res.items,
      pagination: { nextCursor: res.nextCursor, hasMore: res.hasMore, pageSize: res.pageSize },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = CreateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
      { status: 400 }
    );
  }

  const res = await createLicenseFs({
    name: parsed.data.name,
    email: parsed.data.email,
    phone: parsed.data.phone,
    durationDays: parsed.data.durationDays,
    customSecretKey: parsed.data.customSecretKey ?? parsed.data.secretKey,
    keyMode: parsed.data.keyMode,
    note: parsed.data.note,
    actor: auth.caller.email,
  });

  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }

  return NextResponse.json(
    {
      ok: true,
      user: res.user,
      plainSecretKey: res.plainSecretKey,
      secretKey: res.plainSecretKey,
    },
    { status: 201 }
  );
}
