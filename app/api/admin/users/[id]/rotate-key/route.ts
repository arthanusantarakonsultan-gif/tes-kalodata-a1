import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { rotateLicenseKeyFs } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const RotateSchema = z
  .object({
    customSecretKey: z.string().max(128).optional(),
    secretKey: z.string().max(128).optional(),
  })
  .optional();

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const parsed = RotateSchema.safeParse(body);
  const customSecretKey = parsed.success
    ? parsed.data?.customSecretKey ?? parsed.data?.secretKey
    : undefined;

  const res = await rotateLicenseKeyFs(id, { customSecretKey, actor: auth.caller.email });
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json(
    { ok: true, user: res.user, plainSecretKey: res.plainSecretKey, secretKey: res.plainSecretKey },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
