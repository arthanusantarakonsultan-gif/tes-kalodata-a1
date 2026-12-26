import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import {
  createCategoryFs,
  deleteCategoryFs,
  listCategoriesFs,
  seedTaxonomyCategoriesIfEmpty,
  updateCategoryFs,
} from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const CreateCategorySchema = z.object({
  name: z.string().trim().min(1).max(80),
  parentId: z.string().max(120).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
  status: z.enum(['active', 'hidden', 'pending_review']).optional(),
  aliases: z.array(z.string().max(60)).max(20).optional(),
  visualKey: z.string().max(40).optional(),
});

const PatchCategorySchema = z.object({
  id: z.string().trim().min(1).max(120),
  name: z.string().trim().min(1).max(80).optional(),
  sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
  isActive: z.boolean().optional(),
  status: z.enum(['active', 'hidden', 'pending_review']).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const categories = await listCategoriesFs({ includeHidden: true, includePending: true });
  return NextResponse.json(
    { ok: true, categories },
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

  if (body && typeof body === 'object' && (body as { action?: string }).action === 'init-taxonomy') {
    const seeded = await seedTaxonomyCategoriesIfEmpty();
    const categories = await listCategoriesFs({ includeHidden: true, includePending: true });
    return NextResponse.json({ ok: true, seeded, categories });
  }

  const parsed = CreateCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Input kategori tidak valid.' },
      { status: 400 }
    );
  }

  const res = await createCategoryFs({ ...parsed.data, actor: auth.caller.email });
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, category: res.category }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = PatchCategorySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
      { status: 400 }
    );
  }

  const res = await updateCategoryFs(parsed.data.id, { ...parsed.data, actor: auth.caller.email });
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true, category: res.category });
}

export async function DELETE(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: 'Parameter id wajib diisi.' }, { status: 400 });
  }
  const res = await deleteCategoryFs(id);
  if (!res.ok) {
    return NextResponse.json({ ok: false, error: res.error }, { status: res.status });
  }
  return NextResponse.json({ ok: true });
}
