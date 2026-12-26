import dns from 'node:dns/promises';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequestAsync } from '@/lib/api-auth';
import {
  isAllowedImageUrl,
  upgradeToOriginalImageUrl,
} from '@/lib/product-view-service';

export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const IMAGE_FETCH_TIMEOUT_MS = 15_000;
const PUBLIC_IMAGES_DIR = path.resolve(process.cwd(), 'public', 'images');

function isPrivateOrBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    return (
      normalized === '::' ||
      normalized === '::1' ||
      normalized.startsWith('fe80:') ||
      normalized.startsWith('fc') ||
      normalized.startsWith('fd') ||
      normalized.startsWith('::ffff:127.') ||
      normalized.startsWith('::ffff:10.') ||
      normalized.startsWith('::ffff:169.254.') ||
      normalized.startsWith('::ffff:192.168.')
    );
  }
  return true;
}

async function assertSafeImageHost(rawUrl: string): Promise<void> {
  if (!isAllowedImageUrl(rawUrl) || rawUrl.startsWith('/')) {
    throw new Error('DISALLOWED_IMAGE_URL');
  }
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('DISALLOWED_IMAGE_URL');
  }
  if (net.isIP(parsed.hostname)) {
    throw new Error('DISALLOWED_IMAGE_URL');
  }
  const records = await dns.lookup(parsed.hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('IMAGE_FETCH_FAILED');
  }
  for (const r of records) {
    if (isPrivateOrBlockedIp(r.address)) {
      throw new Error('DISALLOWED_IMAGE_URL');
    }
  }
}

function sanitizeBaseFilename(raw: string | null): string {
  const cleaned = (raw ?? 'product-image')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return cleaned || 'product-image';
}

function extFromContentType(contentType: string): string {
  const lower = contentType.toLowerCase();
  if (lower.includes('image/png')) return 'png';
  if (lower.includes('image/webp')) return 'webp';
  if (lower.includes('image/gif')) return 'gif';
  return 'jpg';
}

export async function GET(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const rawUrl = req.nextUrl.searchParams.get('url')?.trim() ?? '';
  const baseName = sanitizeBaseFilename(
    req.nextUrl.searchParams.get('filename')
  );
  const formatParam =
    req.nextUrl.searchParams.get('format') === 'png' ? 'png' : 'jpeg';

  if (!rawUrl) {
    return NextResponse.json(
      { ok: false, error: 'Parameter URL gambar wajib diisi.' },
      { status: 400 }
    );
  }

  // Handle curated local /images/* files safely with path confinement
  if (rawUrl.startsWith('/images/')) {
    const relativeName = rawUrl.slice('/images/'.length);
    const resolvedPath = path.resolve(PUBLIC_IMAGES_DIR, relativeName);
    if (!resolvedPath.startsWith(PUBLIC_IMAGES_DIR + path.sep)) {
      return NextResponse.json(
        { ok: false, error: 'Path gambar tidak valid.' },
        { status: 400 }
      );
    }

    try {
      const fileBuf = await fs.readFile(resolvedPath);
      const ext = path.extname(resolvedPath).toLowerCase() === '.png' ? 'png' : 'jpg';
      const contentType = ext === 'png' ? 'image/png' : 'image/jpeg';
      return new NextResponse(fileBuf, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Disposition': `attachment; filename="${baseName}.${ext}"`,
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch {
      return NextResponse.json(
        { ok: false, error: 'File gambar tidak ditemukan.' },
        { status: 404 }
      );
    }
  }

  if (!isAllowedImageUrl(rawUrl)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Domain gambar tidak diizinkan untuk diunduh.',
      },
      { status: 400 }
    );
  }

  const upgradedUrl = upgradeToOriginalImageUrl(rawUrl, formatParam);
  const candidateUrls =
    upgradedUrl !== rawUrl ? [upgradedUrl, rawUrl] : [rawUrl];

  for (const targetUrl of candidateUrls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), IMAGE_FETCH_TIMEOUT_MS);

    try {
      await assertSafeImageHost(targetUrl);

      const upstream = await fetch(targetUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/png,image/jpeg,*/*;q=0.8',
        },
      });

      if (!upstream.ok) {
        continue;
      }

      const contentType = upstream.headers.get('content-type') ?? '';
      if (!contentType.toLowerCase().startsWith('image/')) {
        continue;
      }

      const contentLengthHeader = upstream.headers.get('content-length');
      if (contentLengthHeader && Number(contentLengthHeader) > MAX_IMAGE_BYTES) {
        return NextResponse.json(
          { ok: false, error: 'Ukuran gambar melebihi batas maksimum.' },
          { status: 413 }
        );
      }

      const buffer = await upstream.arrayBuffer();
      if (buffer.byteLength === 0 || buffer.byteLength > MAX_IMAGE_BYTES) {
        continue;
      }

      const ext = extFromContentType(contentType);
      return new NextResponse(buffer, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'Content-Disposition': `attachment; filename="${baseName}.${ext}"`,
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'DISALLOWED_IMAGE_URL') {
        return NextResponse.json(
          { ok: false, error: 'URL gambar tidak diizinkan.' },
          { status: 400 }
        );
      }
      // try next candidate URL
    } finally {
      clearTimeout(timer);
    }
  }

  return NextResponse.json(
    {
      ok: false,
      error: 'Gagal mengunduh gambar original dari CDN marketplace.',
    },
    { status: 502 }
  );
}
