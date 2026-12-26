import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import {
  checkOrRecordIdempotency,
  loadImportBatchStagingFs,
  recordImportHistoryFs,
  saveImportBatchStagingFs,
  upsertCatalogItemsFs,
} from '@/lib/firestore-store';
import type { AdminCatalogSection, ImportHistoryEntry } from '@/lib/types';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  let body: Record<string, unknown> | null = null;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const revision = Number(body?.revision);
  if (!Number.isFinite(revision)) {
    return NextResponse.json({ ok: false, error: 'Nomor revisi staging wajib dikirim.' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const idempotencyKey =
    req.headers.get('x-idempotency-key')?.trim() ||
    (typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : '') ||
    `import-commit:${id}:r${revision}`;

  const idem = await checkOrRecordIdempotency(idempotencyKey, 'import-commit', id, 200);
  if (idem.existing) {
    return NextResponse.json(
      { ok: true, idempotentReplay: true, batchId: id },
      { headers: NO_STORE_HEADERS }
    );
  }

  const batch = await loadImportBatchStagingFs(id);
  if (!batch) {
    return NextResponse.json(
      { ok: false, error: 'Sesi staging impor tidak ditemukan atau sudah kedaluwarsa.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }
  if (batch.status === 'committed') {
    return NextResponse.json(
      { ok: true, idempotentReplay: true, batchId: id },
      { headers: NO_STORE_HEADERS }
    );
  }
  if (batch.revision !== revision) {
    return NextResponse.json(
      { ok: false, error: 'Konflik revisi staging. Muat ulang preview sebelum commit.' },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const selectedSet = Array.isArray(body?.selectedRowIds)
    ? new Set(body.selectedRowIds.map((x) => String(x)))
    : null;

  const grouped: Record<AdminCatalogSection, Array<Record<string, unknown>>> = {
    content: [],
    products: [],
    keywords: [],
    'product-view': [],
  };

  let newCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let reviewCount = 0;
  let invalidCount = 0;

  for (const row of batch.rows) {
    if (row.status === 'INVALID') {
      invalidCount += 1;
      continue;
    }
    if (row.status === 'REVIEW' || row.effectiveSection === 'REVIEW') {
      reviewCount += 1;
      continue;
    }
    const isSelected = selectedSet ? selectedSet.has(row.rowId) : row.selected;
    if (!isSelected || !row.normalized) {
      skippedCount += 1;
      continue;
    }
    if (row.status === 'NEW') newCount += 1;
    else if (row.status === 'UPDATE') updatedCount += 1;
    else {
      skippedCount += 1;
      continue;
    }
    grouped[row.effectiveSection].push({
      ...row.normalized,
      id: (row.normalized.id as string | undefined) || row.identityKey,
    });
  }

  let savedCount = 0;
  let syncVersionAfter = batch.targetSyncVersion;
  const sectionsCommitted: Record<AdminCatalogSection, number> = {
    content: 0,
    products: 0,
    keywords: 0,
    'product-view': 0,
  };

  for (const section of ['products', 'content', 'keywords', 'product-view'] as AdminCatalogSection[]) {
    const items = grouped[section];
    if (items.length === 0) continue;
    const res = await upsertCatalogItemsFs(section, items, {
      actor: auth.caller.email,
      action: 'bulk-commit',
    });
    savedCount += res.savedCount;
    sectionsCommitted[section] = res.savedCount;
    syncVersionAfter = res.syncVersion;
  }

  const historyEntry: ImportHistoryEntry = {
    id: `hist_${Date.now().toString(36)}`,
    batchId: batch.importId,
    actor: auth.caller.email,
    sourceName: batch.sourceName,
    totalRows: batch.rows.length,
    savedCount,
    newCount,
    updatedCount,
    skippedCount,
    reviewCount,
    invalidCount,
    syncVersionAfter,
    status: 'committed',
    sectionsCommitted,
    createdAt: new Date().toISOString(),
  };

  await Promise.all([
    saveImportBatchStagingFs({ ...batch, status: 'committed' }),
    recordImportHistoryFs(historyEntry),
  ]);

  return NextResponse.json(
    { ok: true, syncVersion: syncVersionAfter, historyEntry },
    { headers: NO_STORE_HEADERS }
  );
}
