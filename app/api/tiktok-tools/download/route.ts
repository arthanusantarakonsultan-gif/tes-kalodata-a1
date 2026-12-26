import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequestAsync } from '@/lib/api-auth';
import { isAllowedTikTokCdnUrl } from '@/lib/tiktok-video-service';

/**
 * Autentikasi khusus media: terima Firebase ID token via header Authorization
 * atau query param `token` (untuk tag <video src> / <a href>).
 */
async function authenticateMediaRequest(req: NextRequest) {
  const headerAuth = await authenticateRequestAsync(req);
  if (headerAuth.ok) return headerAuth;
  const token = req.nextUrl.searchParams.get('token');
  if (!token) return headerAuth;
  return authenticateRequestAsync(
    new NextRequest(req.nextUrl, {
      headers: new Headers({ Authorization: `Bearer ${token}` }),
    })
  );
}

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

const MAX_STREAM_BYTES = 300 * 1024 * 1024; // 300 MB

function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .replace(/[\r\n]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/_{2,}/g, '_')
    .slice(0, 120);
  return cleaned || 'larisdata-video';
}

/**
 * Proxy unduhan stream video/musik TikTok dengan allowlist host CDN.
 * GET /api/tiktok-tools/download?url=<cdn-url>&filename=<nama>
 */
export async function GET(req: NextRequest) {
  const auth = await authenticateMediaRequest(req);
  if (!auth.ok) return auth.response;

  const url = req.nextUrl.searchParams.get('url') ?? '';
  const filename = sanitizeFilename(
    req.nextUrl.searchParams.get('filename') ?? 'larisdata-media'
  );
  const downloadParam = req.nextUrl.searchParams.get('download');

  if (!url) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_INPUT', error: 'Parameter url wajib.' },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }
  if (!isAllowedTikTokCdnUrl(url)) {
    return NextResponse.json(
      {
        ok: false,
        code: 'DISALLOWED_DOMAIN',
        error: 'URL media tidak diizinkan.',
      },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const range = req.headers.get('range');
  const upstream = await fetch(url, {
    redirect: 'follow',
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Referer: 'https://www.tiktok.com/',
      ...(range ? { Range: range } : {}),
    },
  });

  if (!upstream.ok && upstream.status !== 206) {
    return NextResponse.json(
      {
        ok: false,
        code: 'FETCH_FAILED',
        error: `Media tidak dapat diambil (HTTP ${upstream.status}). Coba ambil ulang.`,
      },
      { status: 502, headers: NO_STORE_HEADERS }
    );
  }

  const contentLengthHeader = upstream.headers.get('content-length');
  const contentLength = contentLengthHeader
    ? Number.parseInt(contentLengthHeader, 10)
    : null;
  if (contentLength !== null && contentLength > MAX_STREAM_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'Berkas media melebihi batas unduhan 300 MB.',
      },
      { status: 413, headers: NO_STORE_HEADERS }
    );
  }

  const contentType =
    upstream.headers.get('content-type') ?? 'application/octet-stream';

  const headers = new Headers();
  headers.set('Content-Type', contentType);
  if (contentLength !== null) {
    headers.set('Content-Length', String(contentLength));
  }
  const contentRange = upstream.headers.get('content-range');
  if (contentRange) headers.set('Content-Range', contentRange);
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'no-store');
  if (downloadParam !== '0') {
    headers.set('Content-Disposition', `attachment; filename="${filename}"`);
  } else {
    headers.set('Content-Disposition', `inline; filename="${filename}"`);
  }

  return new NextResponse(upstream.body, {
    status: upstream.status === 206 ? 206 : 200,
    headers,
  });
}
