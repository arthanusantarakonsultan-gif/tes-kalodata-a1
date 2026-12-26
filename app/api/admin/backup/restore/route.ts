import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { restoreFirestoreBackup } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'File backup JSON tidak valid.' }, { status: 400 });
  }

  try {
    const res = await restoreFirestoreBackup(body);
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : 'Gagal memulihkan backup.' },
      { status: 400 }
    );
  }
}
