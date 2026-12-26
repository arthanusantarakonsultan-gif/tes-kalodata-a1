import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequestAsync, enforceAccountRateLimit } from '@/lib/api-auth';
import {
  getProductByIdFs,
  getProductViewEntryFs,
  saveProductViewFromLiveFs,
} from '@/lib/firestore-store';
import { fetchProductViewLive } from '@/lib/product-fetcher';
import { parseProductInput } from '@/lib/product-view-service';
import { buildFallbackProductViewData } from '@/lib/server-store';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const rateErr = await enforceAccountRateLimit(auth.caller.uid, 'product-view', 30, 60_000);
  if (rateErr) return rateErr;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, code: 'INVALID_INPUT', error: 'Payload JSON tidak valid.' },
      { status: 400 }
    );
  }

  const query =
    body && typeof body === 'object' && 'query' in body
      ? (body as { query?: unknown }).query
      : '';

  if (typeof query !== 'string' || !query.trim()) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_INPUT', error: 'Masukkan Product ID atau URL produk TikTok Shop.' },
      { status: 400 }
    );
  }

  if (query.length > 1200) {
    return NextResponse.json(
      { ok: false, code: 'INVALID_INPUT', error: 'Input terlalu panjang.' },
      { status: 400 }
    );
  }

  const parsedInput = parseProductInput(query);
  const [entry, catalogProduct] = parsedInput.productId
    ? await Promise.all([
        getProductViewEntryFs(parsedInput.productId),
        getProductByIdFs(parsedInput.productId),
      ])
    : [null, null];

  if (entry && !entry.extra?.extractionSource) {
    return NextResponse.json({
      ok: true,
      source: 'admin-catalog',
      data: buildFallbackProductViewData(entry),
      campaignInsight: entry.campaign,
    });
  }

  const result = await fetchProductViewLive(query);
  if (!result.ok) {
    if (entry) {
      return NextResponse.json({
        ok: true,
        source: 'cached-firestore',
        data: buildFallbackProductViewData(entry),
        campaignInsight: entry.campaign,
      });
    }
    if (catalogProduct) {
      const synthetic = {
        product_id: catalogProduct.id,
        campaign: {
          product_id: catalogProduct.id,
          harga_idr: catalogProduct.price ?? 0,
          komisi_persen: catalogProduct.commission ?? 0,
          komisi_idr: Math.round(((catalogProduct.price ?? 0) * (catalogProduct.commission ?? 0)) / 100),
          total_sales: catalogProduct.unitsSold ?? 0,
          tren: 'katalog',
          pertumbuhan_persen: catalogProduct.salesGrowth ?? 0,
          analisis: catalogProduct.description || catalogProduct.name,
          tingkat_keyakinan: 'data-admin',
          market: 'ID',
          periode: catalogProduct.addedAt || new Date().toISOString().slice(0, 10),
          kategori: catalogProduct.category || 'Lainnya',
          catatan: 'Sumber: katalog admin Firestore (live fetch diblokir).',
          videos: [],
        },
        updatedAt: catalogProduct.updatedAt ?? new Date().toISOString(),
      };
      return NextResponse.json({
        ok: true,
        source: 'admin-catalog',
        data: buildFallbackProductViewData(synthetic),
        campaignInsight: null,
      });
    }
    return NextResponse.json(
      {
        ok: false,
        code: result.code,
        error: `${result.error} Jika akses ditolak marketplace, silakan tambahkan data produk melalui Input Manual di Admin Studio.`,
      },
      { status: result.status }
    );
  }

  await saveProductViewFromLiveFs(result.data).catch(() => {});

  return NextResponse.json({
    ok: true,
    source: result.data.extractionSource,
    data: result.data,
    campaignInsight: entry?.campaign ?? null,
  });
}
