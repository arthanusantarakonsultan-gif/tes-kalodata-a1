import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { mergeCategoriesFs } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const MergeSchema = z.object({
  sourceId: z.string().trim().min(1).max(120),
  targetId: z.string().trim().min(1).max(120),
});

export async function POST(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = MergeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Input merge tidak valid.' },
      { status: 400 }
    );
  }

  const res = await mergeCategoriesFs(parsed.data.sourceId, parsed.data.targetId);
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json(res);
}
