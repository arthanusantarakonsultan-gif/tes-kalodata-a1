import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { revealLicenseKeyFs } from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const { id } = await params;
  const res = await revealLicenseKeyFs(id, auth.caller.email);
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json(
    { ok: true, key: res.key },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
