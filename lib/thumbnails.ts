/**
 * Pipeline thumbnail Katalis.
 * Prinsip: hanya video_id + metadata + file thumbnail di storage kita.
 * Video TIDAK pernah diunduh, disimpan, atau di-proxy.
 */

import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { Readable } from 'node:stream';
import sharp from 'sharp';

export const THUMBNALLOWED_HOSTS = [
  'tiktokcdn.com',
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'tiktokcdn-as.com',
  'tiktokcdn-in.com',
  'tiktokcdn-id.com',
  'capcutcdn.com',
  'ibytedtos.com',
  'byteoversea.com',
  'byteimg.com',
  'ibyteimg.com',
  'tiktokv.com',
  'muscdn.com',
  'ttwstatic.com',
  'tokopedia.net',
  'tokopedia.com',
  'picsum.photos',
  'tiktok.com',
  'www.tiktok.com',
];

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const MAX_CONCURRENCY = 4;

export type ThumbnailDriver = 'local' | 'gcs' | 's3';

export interface ThumbnailStorage {
  driver: ThumbnailDriver;
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
}

export function isProductionRuntimeSafe(): boolean {
  return process.env.NODE_ENV === 'production' && process.env.NEXT_PHASE !== 'phase-production-build';
}

export function getThumbnailDriver(): ThumbnailDriver {
  const env = String(process.env.KATALIS_THUMB_DRIVER ?? '').trim().toLowerCase();
  if (env === 'local' || env === 'gcs' || env === 's3') return env;
  if (process.env.K_SERVICE || process.env.GOOGLE_CLOUD_PROJECT) return 'gcs';
  return 'local';
}

export function getThumbnailStorage(): ThumbnailStorage {
  const driver = getThumbnailDriver();
  if (driver === 'gcs') return createGcsStorage();
  if (driver === 's3') return createS3Storage();
  return createLocalStorage();
}

export function getThumbnailStorageWarning(): string | null {
  const driver = getThumbnailDriver();
  if (!isProductionRuntimeSafe()) return null;
  if (driver === 'local') {
    return 'Penyimpanan thumbnail masih mode lokal. Disk Cloud Run hilang saat restart — atur KATALIS_THUMB_DRIVER=gcs atau s3.';
  }
  if (driver === 'gcs' && !process.env.KATALIS_GCS_BUCKET && !process.env.GCS_BUCKET) {
    return 'Driver thumbnail GCS aktif tetapi KATALIS_GCS_BUCKET belum diatur.';
  }
  if (
    driver === 's3' &&
    (!process.env.S3_BUCKET || !process.env.S3_ENDPOINT || !process.env.S3_ACCESS_KEY_ID)
  ) {
    return 'Driver thumbnail S3 aktif tetapi konfigurasi S3_BUCKET/S3_ENDPOINT/S3_ACCESS_KEY_ID belum lengkap.';
  }
  return null;
}

class LocalThumbnailStorage implements ThumbnailStorage {
  readonly driver = 'local' as const;
  private dir: string;

  constructor(dir?: string) {
    this.dir = dir ?? path.resolve(process.cwd(), '.data', 'thumbs');
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
  }

  resolve(key: string): string {
    const safe = path.basename(key);
    return path.join(this.dir, safe);
  }

  async put(key: string, data: Buffer): Promise<void> {
    const target = this.resolve(key);
    const tmp = `${target}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, target);
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return fs.readFileSync(this.resolve(key));
    } catch {
      return null;
    }
  }

  async delete(key: string): Promise<void> {
    try {
      fs.unlinkSync(this.resolve(key));
    } catch {
      // ignore
    }
  }

  publicUrl(key: string): string {
    return `/api/thumbs/${encodeURIComponent(path.basename(key))}`;
  }
}

function createLocalStorage(): ThumbnailStorage {
  return new LocalThumbnailStorage(process.env.KATALIS_THUMB_LOCAL_DIR);
}

function createGcsStorage(): ThumbnailStorage {
  const bucketName = process.env.KATALIS_GCS_BUCKET || process.env.GCS_BUCKET || '';
  type BucketLike = {
    file: (name: string) => {
      save: (data: Buffer, options?: Record<string, unknown>) => Promise<unknown>;
      delete: () => Promise<unknown>;
      download: () => Promise<[Buffer]>;
    };
  };
  let cached: BucketLike | null = null;

  async function client(): Promise<BucketLike> {
    if (cached) return cached;
    if (!bucketName) {
      throw new Error('KATALIS_GCS_BUCKET belum diatur untuk driver thumbnail GCS.');
    }
    const mod = (await import(/* webpackIgnore: true */ '@google-cloud/storage' as string)) as {
      Storage: new (opts: Record<string, unknown>) => {
        bucket: (name: string) => BucketLike;
      };
    };
    const storage = new mod.Storage({});
    cached = storage.bucket(bucketName);
    return cached;
  }

  return {
    driver: 'gcs',
    async put(key, data) {
      const bucket = await client();
      await bucket.file(path.basename(key)).save(data, {
        resumable: false,
        validation: false,
      });
    },
    async get(key) {
      try {
        const bucket = await client();
        const [data] = await bucket.file(path.basename(key)).download();
        return data;
      } catch {
        return null;
      }
    },
    async delete(key) {
      try {
        const bucket = await client();
        await bucket.file(path.basename(key)).delete();
      } catch {
        // ignore
      }
    },
    publicUrl(key) {
      return `/api/thumbs/${encodeURIComponent(path.basename(key))}`;
    },
  };
}

function createS3Storage(): ThumbnailStorage {
  const bucket = process.env.S3_BUCKET ?? '';
  type S3Like = { send: (command: unknown) => Promise<unknown> };
  let cached: S3Like | null = null;

  async function client(): Promise<S3Like> {
    if (cached) return cached;
    if (!bucket || !process.env.S3_ENDPOINT) {
      throw new Error('Konfigurasi S3 thumbnail belum lengkap (S3_BUCKET/S3_ENDPOINT).');
    }
    const mod = (await import(/* webpackIgnore: true */ '@aws-sdk/client-s3' as string)) as {
      S3Client: new (opts: Record<string, unknown>) => S3Like;
    };
    const s3 = new mod.S3Client({
      region: process.env.S3_REGION ?? 'us-east-1',
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: true,
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID ?? '',
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? '',
      },
    });
    cached = s3;
    return cached;
  }

  return {
    driver: 's3',
    async put(key, data, contentType) {
      const s3 = await client();
      await s3.send({
        Bucket: bucket,
        Key: path.basename(key),
        Body: data,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      });
    },
    async get(key) {
      try {
        const s3 = await client();
        const res = (await s3.send({ Bucket: bucket, Key: path.basename(key) })) as {
          Body?: Readable;
        };
        if (!res.Body) return null;
        const chunks: Buffer[] = [];
        for await (const chunk of res.Body) chunks.push(Buffer.from(chunk));
        return Buffer.concat(chunks);
      } catch {
        return null;
      }
    },
    async delete(key) {
      try {
        const s3 = await client();
        await s3.send({ Bucket: bucket, Key: path.basename(key) });
      } catch {
        // ignore
      }
    },
    publicUrl(key) {
      return `/api/thumbs/${encodeURIComponent(path.basename(key))}`;
    },
  };
}

function hostMatchesAllowlist(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return THUMBNALLOWED_HOSTS.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 0) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe80')) return true;
    // IPv4-mapped IPv6 (::ffff:a.b.c.d): evaluasi IPv4 yang dipetakan dengan
    // aturan blok privat lengkap — paritas dengan to_ipv4_mapped di Rust.
    const mapped = lower.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (mapped && net.isIPv4(mapped[1])) return isPrivateIp(mapped[1]);
    return false;
  }
  return true;
}

async function assertSafeUrl(rawUrl: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error('URL thumbnail tidak valid.');
  }
  if (url.protocol !== 'https:') {
    throw new Error('URL thumbnail wajib menggunakan https://.');
  }
  if (!hostMatchesAllowlist(url.hostname)) {
    throw new Error(`Host "${url.hostname}" tidak ada dalam allowlist thumbnail.`);
  }

  const addresses = await dns.lookup(url.hostname, { all: true });
  if (addresses.length === 0) {
    throw new Error('Host thumbnail tidak dapat di-resolve.');
  }
  for (const addr of addresses) {
    if (isPrivateIp(addr.address)) {
      throw new Error('Host thumbnail mengarah ke IP privat/loopback/link-local.');
    }
  }
  return url;
}

function isAllowedImage(buffer: Buffer): { ok: boolean; mime?: string; error?: string } {
  if (buffer.length < 12) return { ok: false, error: 'File gambar terlalu kecil.' };
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ok: true, mime: 'image/jpeg' };
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return { ok: true, mime: 'image/png' };
  }
  if (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ok: true, mime: 'image/webp' };
  }
  return { ok: false, error: 'Magic bytes bukan JPEG/PNG/WebP.' };
}

export async function downloadImageSafe(
  rawUrl: string,
  redirectsLeft = MAX_REDIRECTS
): Promise<{ buffer: Buffer; contentType: string }> {
  const url = await assertSafeUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        'User-Agent': 'KatalisThumbnailBot/1.0 (+https://katalis.local)',
        Accept: 'image/avif,image/webp,image/jpeg,image/png',
      },
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) throw new Error('Redirect tanpa Location.');
      if (redirectsLeft <= 0) throw new Error('Terlalu banyak redirect.');
      const nextUrl = new URL(location, url).toString();
      return downloadImageSafe(nextUrl, redirectsLeft - 1);
    }

    if (!res.ok) {
      throw new Error(`Gagal mengunduh thumbnail (HTTP ${res.status}).`);
    }

    const contentType = (res.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
      throw new Error(`Content-Type "${contentType}" bukan gambar yang diizinkan.`);
    }

    const contentLength = Number(res.headers.get('content-length') ?? '0');
    if (contentLength > MAX_IMAGE_BYTES) {
      throw new Error('Ukuran thumbnail melebihi 5 MB.');
    }

    const chunks: Buffer[] = [];
    let total = 0;
    const reader = res.body?.getReader();
    if (!reader) throw new Error('Respons thumbnail kosong.');
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel();
        throw new Error('Ukuran thumbnail melebihi 5 MB.');
      }
      chunks.push(Buffer.from(value));
    }

    const buffer = Buffer.concat(chunks);
    const magic = isAllowedImage(buffer);
    if (!magic.ok) throw new Error(magic.error);

    return { buffer, contentType: magic.mime ?? contentType };
  } finally {
    clearTimeout(timer);
  }
}

export type ThumbnailShape = 'vertical' | 'square';

export interface ProcessedImage {
  main: Buffer;
  small: Buffer;
  width: number;
  height: number;
}

export async function processThumbnail(
  input: Buffer,
  shape: ThumbnailShape = 'vertical'
): Promise<ProcessedImage> {
  if (shape === 'square') {
    // Produk: potongan persegi 1:1 agar gambar produk tidak terpotong aneh.
    const main = await sharp(input, { failOn: 'error', limitInputPixels: 50_000_000 })
      .rotate()
      .resize(720, 720, { fit: 'cover', position: 'attention' })
      .webp({ quality: 84, effort: 4 })
      .toBuffer();
    const small = await sharp(input, { failOn: 'error', limitInputPixels: 50_000_000 })
      .rotate()
      .resize(360, 360, { fit: 'cover', position: 'attention' })
      .webp({ quality: 76, effort: 4 })
      .toBuffer();
    const meta = await sharp(main).metadata();
    return { main, small, width: meta.width ?? 720, height: meta.height ?? 720 };
  }
  // Video/konten: potongan vertikal 9:16.
  const pipeline = sharp(input, { failOn: 'error', limitInputPixels: 50_000_000 })
    .rotate()
    .resize(540, 960, { fit: 'cover', position: 'attention' })
    .webp({ quality: 82, effort: 4 });
  const main = await pipeline.toBuffer();
  const small = await sharp(input, { failOn: 'error', limitInputPixels: 50_000_000 })
    .rotate()
    .resize(270, 480, { fit: 'cover', position: 'attention' })
    .webp({ quality: 75, effort: 4 })
    .toBuffer();
  const meta = await sharp(main).metadata();
  return { main, small, width: meta.width ?? 540, height: meta.height ?? 960 };
}

export function hashThumbnailContent(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 32);
}

export interface StoreThumbnailResult {
  key: string;
  smallKey: string;
  width: number;
  height: number;
  bytes: number;
}

export async function storeThumbnailBuffer(
  input: Buffer,
  opts?: { shape?: ThumbnailShape }
): Promise<StoreThumbnailResult> {
  const shape = opts?.shape ?? 'vertical';
  const processed = await processThumbnail(input, shape);
  const storage = getThumbnailStorage();
  const hash = hashThumbnailContent(processed.main);
  const key = shape === 'square' ? `${hash}.sq.webp` : `${hash}.webp`;
  const smallKey = shape === 'square' ? `${hash}-sq-sm.webp` : `${hash}-sm.webp`;
  await storage.put(key, processed.main, 'image/webp');
  await storage.put(smallKey, processed.small, 'image/webp');
  return {
    key,
    smallKey,
    width: processed.width,
    height: processed.height,
    bytes: processed.main.byteLength,
  };
}

export async function fetchAndStoreThumbnail(
  rawUrl: string,
  opts?: { shape?: ThumbnailShape }
): Promise<StoreThumbnailResult> {
  const downloaded = await downloadImageSafe(rawUrl);
  return storeThumbnailBuffer(downloaded.buffer, opts);
}

export async function fetchOEmbedThumbnail(
  tiktokUrl: string
): Promise<string | null> {
  if (process.env.KATALIS_LIVE_ENRICH !== 'true') return null;
  const target = await assertSafeUrl(tiktokUrl);
  const oembedUrl = `https://www.tiktok.com/oembed?url=${encodeURIComponent(target.toString())}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(oembedUrl, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { thumbnail_url?: string };
    return data.thumbnail_url ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function extractVideoIdFromFilename(filename: string): string {
  const base = path.basename(filename).replace(/\.[^.]+$/, '');
  const match = base.match(/(\d{8,24})/);
  return match?.[1] ?? '';
}

export async function runWithConcurrency<T>(
  tasks: Array<() => Promise<T>>,
  limit = MAX_CONCURRENCY
): Promise<Array<{ ok: boolean; value?: T; error?: string }>> {
  const results: Array<{ ok: boolean; value?: T; error?: string }> = [];
  let index = 0;
  const workers = Array.from({ length: Math.min(limit, tasks.length) }, async () => {
    for (;;) {
      const current = index;
      index += 1;
      if (current >= tasks.length) return;
      try {
        const value = await tasks[current]();
        results[current] = { ok: true, value };
      } catch (err) {
        results[current] = {
          ok: false,
          error: err instanceof Error ? err.message : 'Gagal memproses thumbnail.',
        };
      }
    }
  });
  await Promise.all(workers);
  return results;
}

export function isAllowedThumbnailHost(hostname: string): boolean {
  return hostMatchesAllowlist(hostname);
}

export function isPrivateIpAddress(ip: string): boolean {
  return isPrivateIp(ip);
}
