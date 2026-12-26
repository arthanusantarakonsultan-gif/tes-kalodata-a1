import { NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { generateSha256SecretKey } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const generated = generateSha256SecretKey();
  return NextResponse.json(
    {
      ok: true,
      key: generated.key,
      secretKey: generated.key,
      sha256Digest: generated.sha256Digest,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
