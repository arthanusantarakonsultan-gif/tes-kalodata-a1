import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { deleteLicenseFs, updateLicenseFs } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const PatchUserSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  email: z.string().max(160).optional(),
  phone: z.string().max(32).optional(),
  note: z.string().max(500).optional(),
  status: z.enum(['active', 'revoked']).optional(),
  durationDays: z.coerce.number().int().min(1).max(3650).optional(),
  extendDays: z.coerce.number().int().min(1).max(3650).optional(),
  expectedVersion: z.coerce.number().int().min(1).optional(),
});

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = PatchUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
      { status: 400 }
    );
  }

  const res = await updateLicenseFs(id, { ...parsed.data, actor: auth.caller.email });
  if (!res.ok) {
    return NextResponse.json({ ok: false, code: res.code, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, user: res.user });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const res = await deleteLicenseFs(id, auth.caller.email);
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true });
}
