import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequestAsync } from '@/lib/api-auth';
import {
  addUserHistory,
  clearUserHistory,
  deleteUserHistoryEntry,
  listUserHistory,
} from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const HistorySchema = z.object({
  id: z.string().max(120).optional(),
  activityType: z.enum(['viewed_product', 'viewed_video', 'product_search', 'keyword_research']),
  title: z.string().trim().min(1).max(240),
  query: z.string().max(240).optional(),
  productId: z.string().max(120).optional(),
  videoId: z.string().max(120).optional(),
  timestamp: z.string().optional(),
});

export async function GET(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const entries = await listUserHistory(auth.caller.uid, 100);
  return NextResponse.json(
    { ok: true, entries },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = HistorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Riwayat tidak valid.' },
      { status: 400 }
    );
  }

  const entry = await addUserHistory(auth.caller.uid, {
    id: parsed.data.id ?? '',
    activityType: parsed.data.activityType,
    title: parsed.data.title,
    query: parsed.data.query,
    productId: parsed.data.productId,
    videoId: parsed.data.videoId,
    timestamp: parsed.data.timestamp ?? new Date().toISOString(),
  });
  return NextResponse.json({ ok: true, entry });
}

export async function DELETE(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const all = req.nextUrl.searchParams.get('all') === 'true';
  if (all) {
    await clearUserHistory(auth.caller.uid);
    return NextResponse.json({ ok: true });
  }

  const id = req.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: 'Parameter id wajib diisi.' }, { status: 400 });
  }
  await deleteUserHistoryEntry(auth.caller.uid, id);
  return NextResponse.json({ ok: true });
}
