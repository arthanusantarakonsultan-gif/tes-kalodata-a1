import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequestAsync } from '@/lib/api-auth';
import { listCategoriesFs } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const categories = await listCategoriesFs();
  return NextResponse.json(
    { ok: true, categories },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
