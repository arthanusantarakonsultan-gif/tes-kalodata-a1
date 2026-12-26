import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import {
  listCatalogPaginated,
  updateMediaThumbnailFs,
} from '@/lib/firestore-store';
import {
  extractVideoIdFromFilename,
  fetchAndStoreThumbnail,
  fetchOEmbedThumbnail,
  getThumbnailDriver,
  getThumbnailStorageWarning,
  runWithConcurrency,
  storeThumbnailBuffer,
} from '@/lib/thumbnails';
import type { ContentItem, ProductItem } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_STORE = { 'Cache-Control': 'no-store' };

function jsonError(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status, headers: NO_STORE });
}

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const filter = req.nextUrl.searchParams.get('filter') ?? 'all';
  const [videosRes, productsRes] = await Promise.all([
    listCatalogPaginated<ContentItem>('content', { pageSize: 100 }),
    listCatalogPaginated<ProductItem>('products', { pageSize: 100 }),
  ]);

  const filterFn = (item: { thumbnailStatus?: string }) => {
    if (filter === 'missing') {
      return !item.thumbnailStatus || item.thumbnailStatus === 'missing' || item.thumbnailStatus === 'failed';
    }
    if (filter === 'pending') return item.thumbnailStatus === 'pending';
    return true;
  };

  const videos = videosRes.items.filter(filterFn);
  const products = productsRes.items.filter(filterFn);

  return NextResponse.json(
    {
      ok: true,
      driver: getThumbnailDriver(),
      warning: getThumbnailStorageWarning(),
      counts: {
        all: videosRes.items.length,
        ready: videosRes.items.filter((v) => v.thumbnailStatus === 'ready').length,
        pending: videosRes.items.filter((v) => v.thumbnailStatus === 'pending').length,
        missing: videosRes.items.filter(
          (v) => !v.thumbnailStatus || v.thumbnailStatus === 'missing' || v.thumbnailStatus === 'failed'
        ).length,
      },
      productCounts: {
        all: productsRes.items.length,
        ready: productsRes.items.filter((p) => p.thumbnailStatus === 'ready').length,
        pending: productsRes.items.filter((p) => p.thumbnailStatus === 'pending').length,
        missing: productsRes.items.filter(
          (p) => !p.thumbnailStatus || p.thumbnailStatus === 'missing' || p.thumbnailStatus === 'failed'
        ).length,
      },
      videos: videos.map((v) => ({
        id: v.id,
        caption: v.caption,
        thumbnailStatus: v.thumbnailStatus,
        thumbnailSource: v.thumbnailSource,
        thumbnailKey: v.thumbnailKey,
        image: v.image,
      })),
      products: products.map((p) => ({
        id: p.id,
        caption: p.name,
        thumbnailStatus: p.thumbnailStatus,
        thumbnailSource: p.thumbnailSource,
        thumbnailKey: p.thumbnailKey,
        image: p.image,
      })),
    },
    { headers: NO_STORE }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const contentType = req.headers.get('content-type') ?? '';
  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await req.formData();
      const action = String(form.get('action') ?? 'upload');
      if (action === 'retry') {
        const [videosRes, productsRes] = await Promise.all([
          listCatalogPaginated<ContentItem>('content', { pageSize: 24 }),
          listCatalogPaginated<ProductItem>('products', { pageSize: 24 }),
        ]);
        const tasks: Array<() => Promise<string>> = [];
        for (const v of videosRes.items) {
          if (v.thumbnailStatus === 'ready' || !v.image?.startsWith('https://')) continue;
          tasks.push(async () => {
            const stored = await fetchAndStoreThumbnail(String(v.image));
            await updateMediaThumbnailFs('video', v.id, { key: stored.key, status: 'ready', source: 'url' });
            return stored.key;
          });
        }
        for (const p of productsRes.items) {
          if (p.thumbnailStatus === 'ready' || !p.image?.startsWith('https://')) continue;
          tasks.push(async () => {
            const stored = await fetchAndStoreThumbnail(String(p.image), { shape: 'square' });
            await updateMediaThumbnailFs('product', p.id, { key: stored.key, status: 'ready', source: 'url' });
            return stored.key;
          });
        }
        const results = await runWithConcurrency(tasks, 4);
        const okCount = results.filter((r) => r.ok).length;
        return NextResponse.json(
          { ok: true, processed: tasks.length, succeeded: okCount, failed: tasks.length - okCount, driver: getThumbnailDriver(), warning: getThumbnailStorageWarning() },
          { headers: NO_STORE }
        );
      }

      const files = form.getAll('files').filter((f): f is File => f instanceof File);
      const single = form.get('file');
      if (single instanceof File) files.push(single);
      const videoId = String(form.get('videoId') ?? '').trim();
      const productId = String(form.get('productId') ?? '').trim();
      const remoteUrl = String(form.get('url') ?? '').trim();

      if (remoteUrl) {
        if (productId) {
          const stored = await fetchAndStoreThumbnail(remoteUrl, { shape: 'square' });
          await updateMediaThumbnailFs('product', productId, { key: stored.key, status: 'ready', source: 'url' });
          return NextResponse.json({ ok: true, productId, key: stored.key, driver: getThumbnailDriver() }, { headers: NO_STORE });
        }
        const targetId = videoId || extractVideoIdFromFilename(remoteUrl);
        if (!targetId) return jsonError('videoId atau productId wajib diisi.');
        const stored = await fetchAndStoreThumbnail(remoteUrl);
        await updateMediaThumbnailFs('video', targetId, { key: stored.key, status: 'ready', source: 'url' });
        return NextResponse.json({ ok: true, videoId: targetId, key: stored.key, driver: getThumbnailDriver() }, { headers: NO_STORE });
      }

      if (files.length === 0) return jsonError('Tidak ada file gambar yang diunggah.');
      const results: Array<{ file: string; targetId: string; ok: boolean; key?: string; error?: string }> = [];
      for (const file of files.slice(0, 30)) {
        const targetId = productId || videoId || extractVideoIdFromFilename(file.name);
        if (!targetId) {
          results.push({ file: file.name, targetId: '', ok: false, error: 'Nama file tanpa ID.' });
          continue;
        }
        try {
          const buffer = Buffer.from(await file.arrayBuffer());
          if (buffer.byteLength > 5 * 1024 * 1024) throw new Error('Ukuran file melebihi 5 MB.');
          const stored = await storeThumbnailBuffer(buffer, { shape: productId ? 'square' : 'vertical' });
          await updateMediaThumbnailFs(productId ? 'product' : 'video', targetId, {
            key: stored.key,
            status: 'ready',
            source: 'upload',
          });
          results.push({ file: file.name, targetId, ok: true, key: stored.key });
        } catch (err) {
          results.push({
            file: file.name,
            targetId,
            ok: false,
            error: err instanceof Error ? err.message : 'Gagal mengunggah thumbnail.',
          });
        }
      }
      return NextResponse.json(
        { ok: results.every((r) => r.ok), results, driver: getThumbnailDriver(), warning: getThumbnailStorageWarning() },
        { headers: NO_STORE }
      );
    }

    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action ?? '');
    if (action === 'oembed') {
      const videoId = String(body.videoId ?? '').trim();
      const tiktokUrl = String(body.tiktokUrl ?? '').trim();
      if (!videoId || !tiktokUrl) return jsonError('videoId dan tiktokUrl wajib diisi.');
      const remote = await fetchOEmbedThumbnail(tiktokUrl);
      if (!remote) return jsonError('Cover oEmbed tidak tersedia.', 404);
      const stored = await fetchAndStoreThumbnail(remote);
      await updateMediaThumbnailFs('video', videoId, { key: stored.key, status: 'ready', source: 'oembed' });
      return NextResponse.json({ ok: true, videoId, key: stored.key }, { headers: NO_STORE });
    }
    if (action === 'replace' || action === 'url') {
      const videoId = String(body.videoId ?? '').trim();
      const productId = String(body.productId ?? '').trim();
      const url = String(body.url ?? '').trim();
      if ((!videoId && !productId) || !url) return jsonError('videoId/productId dan url wajib diisi.');
      if (productId) {
        const stored = await fetchAndStoreThumbnail(url, { shape: 'square' });
        await updateMediaThumbnailFs('product', productId, { key: stored.key, status: 'ready', source: 'url' });
        return NextResponse.json({ ok: true, productId, key: stored.key }, { headers: NO_STORE });
      }
      const stored = await fetchAndStoreThumbnail(url);
      await updateMediaThumbnailFs('video', videoId, { key: stored.key, status: 'ready', source: 'url' });
      return NextResponse.json({ ok: true, videoId, key: stored.key }, { headers: NO_STORE });
    }
    return jsonError('Aksi thumbnail tidak dikenal.');
  } catch (err) {
    return jsonError(err instanceof Error ? err.message : 'Gagal memproses thumbnail.', 400);
  }
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown> | null = null;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonError('Payload JSON tidak valid.');
  }
  const videoId = String(body?.videoId ?? '').trim();
  const productId = String(body?.productId ?? '').trim();
  if (videoId) {
    await updateMediaThumbnailFs('video', videoId, { status: 'missing' });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  if (productId) {
    await updateMediaThumbnailFs('product', productId, { status: 'missing' });
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  }
  return jsonError('videoId atau productId wajib diisi.');
}
