import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import {
  deleteCatalogItemFs,
  listCatalogPaginated,
  upsertCatalogItemsFs,
} from '@/lib/firestore-store';
import type { AdminCatalogSection } from '@/lib/types';

export const dynamic = 'force-dynamic';

const SectionSchema = z.enum(['content', 'products', 'keywords', 'product-view']);

const UpsertSchema = z.object({
  section: SectionSchema,
  items: z.array(z.record(z.string(), z.unknown())).min(1).max(400),
  action: z.enum(['create', 'update', 'json-import']).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  const parsedSection = SectionSchema.safeParse(sp.get('section') ?? 'products');
  if (!parsedSection.success) {
    return NextResponse.json({ ok: false, error: 'Section tidak valid.' }, { status: 400 });
  }
  const pageSize = Math.max(1, Math.min(100, Number(sp.get('pageSize') ?? '30') || 30));
  const cursor = sp.get('cursor') || null;
  const search = sp.get('search') ?? undefined;
  const category = sp.get('category') ?? undefined;

  const res = await listCatalogPaginated(parsedSection.data, {
    pageSize,
    cursor,
    search,
    category,
  });

  return NextResponse.json(
    {
      ok: true,
      section: parsedSection.data,
      items: res.items,
      pagination: { nextCursor: res.nextCursor, hasMore: res.hasMore, pageSize: res.pageSize },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = UpsertSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Data katalog tidak valid.' },
      { status: 400 }
    );
  }

  const res = await upsertCatalogItemsFs(parsed.data.section, parsed.data.items, {
    actor: auth.caller.email,
    action: parsed.data.action ?? 'json-import',
  });

  return NextResponse.json({ ok: true, ...res });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const sp = req.nextUrl.searchParams;
  const section = SectionSchema.safeParse(sp.get('section'));
  const id = sp.get('id')?.trim();
  if (!section.success || !id) {
    return NextResponse.json(
      { ok: false, error: 'Parameter section dan id wajib diisi.' },
      { status: 400 }
    );
  }

  const res = await deleteCatalogItemFs(section.data as AdminCatalogSection, id, auth.caller.email);
  return NextResponse.json(res);
}
