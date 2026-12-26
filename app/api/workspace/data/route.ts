import { NextRequest, NextResponse } from 'next/server';
import { authenticateRequestAsync } from '@/lib/api-auth';
import {
  getSystemMeta,
  listCatalogPaginated,
  listCategoriesFs,
} from '@/lib/firestore-store';
import type {
  ContentItem,
  KeywordItem,
  ProductItem,
  ProductViewCatalogEntry,
} from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const sp = new URL(req.url).searchParams;
  const scope = sp.get('scope') ?? 'all';
  const cursor = sp.get('cursor') || null;
  const rawPageSize = Number(sp.get('pageSize') ?? '50');
  const pageSize = Number.isFinite(rawPageSize) ? Math.max(1, Math.min(100, rawPageSize)) : 50;
  const search = sp.get('search') ?? undefined;
  const category = sp.get('category') ?? undefined;
  const categoryId = sp.get('categoryId') ?? undefined;

  const meta = await getSystemMeta();

  if (scope === 'content') {
    const res = await listCatalogPaginated<ContentItem>('content', {
      pageSize,
      cursor,
      category,
      categoryId,
      search,
    });
    return NextResponse.json(
      {
        ok: true,
        user: auth.session,
        videos: res.items,
        pagination: { nextCursor: res.nextCursor, hasMore: res.hasMore, pageSize: res.pageSize },
        syncVersion: meta.syncVersion,
        updatedAt: meta.updatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (scope === 'products') {
    const res = await listCatalogPaginated<ProductItem>('products', {
      pageSize,
      cursor,
      category,
      categoryId,
      search,
    });
    return NextResponse.json(
      {
        ok: true,
        user: auth.session,
        products: res.items,
        pagination: { nextCursor: res.nextCursor, hasMore: res.hasMore, pageSize: res.pageSize },
        syncVersion: meta.syncVersion,
        updatedAt: meta.updatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (scope === 'keywords') {
    const res = await listCatalogPaginated<KeywordItem>('keywords', {
      pageSize,
      cursor,
      category,
      categoryId,
      search,
    });
    return NextResponse.json(
      {
        ok: true,
        user: auth.session,
        keywords: res.items,
        pagination: { nextCursor: res.nextCursor, hasMore: res.hasMore, pageSize: res.pageSize },
        syncVersion: meta.syncVersion,
        updatedAt: meta.updatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (scope === 'categories') {
    const categories = await listCategoriesFs();
    return NextResponse.json(
      {
        ok: true,
        user: auth.session,
        categories,
        syncVersion: meta.syncVersion,
        updatedAt: meta.updatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (scope === 'product_view') {
    const res = await listCatalogPaginated<ProductViewCatalogEntry>('product-view', {
      pageSize,
      cursor,
    });
    const productViewRecords: Record<string, ProductViewCatalogEntry> = {};
    for (const item of res.items) {
      productViewRecords[item.product_id] = item;
    }
    return NextResponse.json(
      {
        ok: true,
        user: auth.session,
        productViewRecords,
        pagination: { nextCursor: res.nextCursor, hasMore: res.hasMore, pageSize: res.pageSize },
        syncVersion: meta.syncVersion,
        updatedAt: meta.updatedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  // Initial bounded workspace load (strictly capped — never loads unbounded collections!)
  const [videosRes, productsRes, keywordsRes, pvRes, categories] = await Promise.all([
    listCatalogPaginated<ContentItem>('content', { pageSize: 40 }),
    listCatalogPaginated<ProductItem>('products', { pageSize: 40 }),
    listCatalogPaginated<KeywordItem>('keywords', { pageSize: 60 }),
    listCatalogPaginated<ProductViewCatalogEntry>('product-view', { pageSize: 40 }),
    listCategoriesFs(),
  ]);

  const productViewRecords: Record<string, ProductViewCatalogEntry> = {};
  for (const item of pvRes.items) {
    productViewRecords[item.product_id] = item;
  }

  return NextResponse.json(
    {
      ok: true,
      user: auth.session,
      videos: videosRes.items,
      products: productsRes.items,
      keywords: keywordsRes.items,
      categories,
      productViewRecords,
      pagination: {
        videosNextCursor: videosRes.nextCursor,
        productsNextCursor: productsRes.nextCursor,
        keywordsNextCursor: keywordsRes.nextCursor,
      },
      syncVersion: meta.syncVersion,
      updatedAt: meta.updatedAt,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
