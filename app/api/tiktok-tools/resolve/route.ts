import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequestAsync, enforceAccountRateLimit } from '@/lib/api-auth';
import { fetchTikTokVideoLive } from '@/lib/tiktok-video-service';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

export async function POST(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const rateErr = await enforceAccountRateLimit(auth.caller.uid, 'tiktok-resolve', 30, 60_000);
  if (rateErr) return rateErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INVALID_INPUT', error: 'Payload JSON tidak valid.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const query =
    body && typeof body === 'object' && 'query' in body
      ? String((body as { query?: unknown }).query ?? '')
      : '';

  if (!query.trim()) {
    return NextResponse.json(
      {
        ok: false,
        code: 'INVALID_INPUT',
        error: 'Masukkan tautan atau Video ID TikTok terlebih dahulu.',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  if (query.length > 1200) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_INPUT', error: 'Input terlalu panjang.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const result = await fetchTikTokVideoLive(query);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: result.code, error: result.error },
      { status: result.status, headers: NO_STORE_HEADERS }
    );
  }

  return NextResponse.json(
    { ok: true, data: result.data },
    { headers: NO_STORE_HEADERS }
  );
}
