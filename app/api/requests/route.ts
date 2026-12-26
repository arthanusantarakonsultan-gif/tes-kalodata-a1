import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequestAsync, enforceAccountRateLimit } from '@/lib/api-auth';
import {
  countUserRequestsTodayFs,
  createProductRequestFs,
  getDailyRequestLimitFs,
  listMyProductRequestsFs,
} from '@/lib/firestore-store';
import { extractProductIdFromInput } from '@/lib/request-utils';

export const dynamic = 'force-dynamic';

const CreateRequestSchema = z.object({
  productUrl: z.string().trim().min(3, 'Masukkan URL atau Product ID.').max(600),
  requestTypes: z
    .array(z.enum(['keyword_volume', 'related_content', 'product_view']))
    .min(1, 'Pilih minimal satu jenis data.'),
  note: z.string().max(500).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const [requests, usedToday, dailyLimit] = await Promise.all([
    listMyProductRequestsFs(auth.caller.uid),
    countUserRequestsTodayFs(auth.caller.uid),
    getDailyRequestLimitFs(),
  ]);

  return NextResponse.json(
    {
      ok: true,
      requests,
      quota: {
        used: usedToday,
        limit: dailyLimit,
        remaining: Math.max(0, dailyLimit - usedToday),
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const rateErr = await enforceAccountRateLimit(auth.caller.uid, 'product-request', 20, 60_000);
  if (rateErr) return rateErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = CreateRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
      { status: 400 }
    );
  }

  const productId = extractProductIdFromInput(parsed.data.productUrl);
  if (!productId) {
    return NextResponse.json(
      { ok: false, error: 'Product ID TikTok Shop tidak ditemukan dari input Anda.' },
      { status: 400 }
    );
  }

  const res = await createProductRequestFs({
    userId: auth.caller.uid,
    productId,
    productUrlRaw: parsed.data.productUrl,
    requestTypes: parsed.data.requestTypes,
    note: parsed.data.note,
  });

  if (!res.ok) {
    return NextResponse.json({ ok: false, code: res.code, error: res.error }, { status: res.status });
  }

  return NextResponse.json({
    ok: true,
    request: {
      id: res.request.id,
      productId: res.request.productId,
      requestTypes: res.request.requestTypes,
      note: res.request.note,
      status: res.request.status,
      publicNote: res.request.publicNote ?? '',
      createdAt: res.request.createdAt,
      resolvedAt: res.request.resolvedAt,
      requesterCount: 1,
    },
    remainingQuota: res.remainingQuota,
  });
}
