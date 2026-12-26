import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequestAsync } from '@/lib/api-auth';
import { getThumbnailStorage } from '@/lib/thumbnails';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const ALLOWED_EXT = new Set(['webp']);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ key: string }> }
) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const { key } = await params;
  const safe = String(key);
  const ext = safe.split('.').pop()?.toLowerCase() ?? '';
  if (
    !ALLOWED_EXT.has(ext) ||
    safe.includes('/') ||
    safe.includes('\\') ||
    safe.includes('..') ||
    !/^[a-zA-Z0-9._-]+$/.test(safe)
  ) {
    return NextResponse.json({ error: 'Kunci thumbnail tidak valid.' }, { status: 400 });
  }

  const storage = getThumbnailStorage();
  const data = await storage.get(safe);
  if (!data) {
    return NextResponse.json({ error: 'Thumbnail tidak ditemukan.' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(data), {
    status: 200,
    headers: {
      'Content-Type': 'image/webp',
      'Content-Length': String(data.byteLength),
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
