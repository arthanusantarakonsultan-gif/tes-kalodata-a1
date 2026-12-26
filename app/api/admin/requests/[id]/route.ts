import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { updateProductRequestStatusFs } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const PatchRequestSchema = z.object({
  status: z.enum(['pending', 'processing', 'available', 'rejected']),
  adminNote: z.string().max(500).optional(),
  publicNote: z.string().max(500).optional(),
  fulfilledByBatchId: z.string().max(120).nullable().optional(),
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

  const parsed = PatchRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Status request tidak valid.' },
      { status: 400 }
    );
  }

  const res = await updateProductRequestStatusFs(id, {
    ...parsed.data,
    actor: auth.caller.email,
  });
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, request: res.request });
}
