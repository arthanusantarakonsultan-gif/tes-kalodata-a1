import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { authenticateRequestAsync } from '@/lib/api-auth';
import {
  deleteUserSavedItem,
  listUserCollections,
  listUserSavedItems,
  upsertUserCollection,
  upsertUserSavedItem,
} from '@/lib/firestore-store';

export const dynamic = 'force-dynamic';

const CollectionSchema = z.object({
  kind: z.literal('collection'),
  id: z.string().max(120).optional(),
  name: z.string().trim().min(1).max(80),
  description: z.string().max(240).optional(),
  createdAt: z.string().optional(),
});

const SavedItemSchema = z.object({
  kind: z.literal('savedItem'),
  id: z.string().max(120).optional(),
  type: z.enum(['video', 'product', 'keyword']),
  refId: z.string().trim().min(1).max(160),
  collectionId: z.string().trim().min(1).max(120),
  label: z.string().max(240),
  productId: z.string().max(120).optional(),
  savedAt: z.string().optional(),
});

const PayloadSchema = z.discriminatedUnion('kind', [CollectionSchema, SavedItemSchema]);

export async function GET(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const [collections, savedItems] = await Promise.all([
    listUserCollections(auth.caller.uid),
    listUserSavedItems(auth.caller.uid),
  ]);

  return NextResponse.json(
    { ok: true, collections, savedItems },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400 });
  }

  const parsed = PayloadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message ?? 'Data tidak valid.' },
      { status: 400 }
    );
  }

  if (parsed.data.kind === 'collection') {
    const folder = await upsertUserCollection(auth.caller.uid, {
      id: parsed.data.id ?? '',
      name: parsed.data.name,
      description: parsed.data.description ?? '',
      createdAt: parsed.data.createdAt ?? new Date().toISOString(),
    });
    return NextResponse.json({ ok: true, collection: folder });
  }

  const item = await upsertUserSavedItem(auth.caller.uid, {
    id: parsed.data.id ?? '',
    type: parsed.data.type,
    refId: parsed.data.refId,
    collectionId: parsed.data.collectionId,
    label: parsed.data.label,
    productId: parsed.data.productId,
    savedAt: parsed.data.savedAt ?? new Date().toISOString(),
  });
  return NextResponse.json({ ok: true, savedItem: item });
}

export async function DELETE(req: NextRequest) {
  const auth = await authenticateRequestAsync(req);
  if (!auth.ok) return auth.response;

  const id = req.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json({ ok: false, error: 'Parameter id wajib diisi.' }, { status: 400 });
  }
  await deleteUserSavedItem(auth.caller.uid, id);
  return NextResponse.json({ ok: true });
}
