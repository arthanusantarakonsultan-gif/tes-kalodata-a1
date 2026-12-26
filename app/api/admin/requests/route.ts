import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { listAdminProductRequestsFs } from '@/lib/firestore-store';
import type { ProductRequestStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  const pageSize = Math.max(1, Math.min(100, Number(sp.get('pageSize') ?? '25') || 25));
  const cursor = sp.get('cursor') || null;
  const rawStatus = sp.get('status') ?? 'all';
  const status: ProductRequestStatus | 'all' =
    rawStatus === 'pending' ||
    rawStatus === 'processing' ||
    rawStatus === 'available' ||
    rawStatus === 'rejected'
      ? rawStatus
      : 'all';

  const res = await listAdminProductRequestsFs({ status, pageSize, cursor });
  return NextResponse.json(
    {
      ok: true,
      requests: res.items,
      pagination: { nextCursor: res.nextCursor, hasMore: res.hasMore, pageSize: res.pageSize },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
