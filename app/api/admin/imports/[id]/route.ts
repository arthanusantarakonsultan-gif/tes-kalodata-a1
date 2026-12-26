import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import {
  loadImportBatchStagingFs,
  saveImportBatchStagingFs,
} from '@/lib/firestore-store';
import type { AdminCatalogSection, ImportRowStatus } from '@/lib/types';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

function parseFilterStatus(raw: string | null): ImportRowStatus | 'ALL' {
  if (raw === 'NEW' || raw === 'UPDATE' || raw === 'DUPLICATE' || raw === 'REVIEW' || raw === 'INVALID') {
    return raw;
  }
  return 'ALL';
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const batch = await loadImportBatchStagingFs(id);
  if (!batch) {
    return NextResponse.json(
      { ok: false, error: 'Sesi staging impor tidak ditemukan atau sudah kedaluwarsa.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  const format = req.nextUrl.searchParams.get('format');
  if (format === 'csv-problems') {
    const problemRows = batch.rows.filter((r) => r.status === 'INVALID' || r.status === 'REVIEW');
    const csvLines = [
      'sourceRowNumber,status,identityKey,reasons',
      ...problemRows.map(
        (r) =>
          `${r.sourceRowNumber},${r.status},"${(r.identityKey ?? '').replace(/"/g, '""')}","${r.reasons.join('; ').replace(/"/g, '""')}"`
      ),
    ];
    return new NextResponse(csvLines.join('\n'), {
      status: 200,
      headers: {
        ...NO_STORE_HEADERS,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="import-problems-${batch.importId}.csv"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const filterStatus = parseFilterStatus(req.nextUrl.searchParams.get('filterStatus'));
  const search = (req.nextUrl.searchParams.get('search') ?? '').trim().toLowerCase();
  const page = Math.max(1, Number(req.nextUrl.searchParams.get('page') ?? 1) || 1);
  const pageSize = Math.max(1, Math.min(200, Number(req.nextUrl.searchParams.get('pageSize') ?? 50) || 50));

  let rows = batch.rows;
  if (filterStatus !== 'ALL') rows = rows.filter((r) => r.status === filterStatus);
  if (search) rows = rows.filter((r) => JSON.stringify(r.rawRow).toLowerCase().includes(search));

  const total = rows.length;
  const start = (page - 1) * pageSize;
  const pagedRows = rows.slice(start, start + pageSize);

  return NextResponse.json(
    {
      ok: true,
      staging: {
        ...batch,
        rows: pagedRows,
        pagination: { page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
        summary: {
          total: batch.rows.length,
          new: batch.rows.filter((r) => r.status === 'NEW').length,
          update: batch.rows.filter((r) => r.status === 'UPDATE').length,
          duplicate: batch.rows.filter((r) => r.status === 'DUPLICATE').length,
          review: batch.rows.filter((r) => r.status === 'REVIEW').length,
          invalid: batch.rows.filter((r) => r.status === 'INVALID').length,
          selected: batch.rows.filter((r) => r.selected).length,
        },
      },
    },
    { headers: NO_STORE_HEADERS }
  );
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  const batch = await loadImportBatchStagingFs(id);
  if (!batch) {
    return NextResponse.json(
      { ok: false, error: 'Sesi staging impor tidak ditemukan.' },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400, headers: NO_STORE_HEADERS });
  }

  if (typeof body?.expectedRevision === 'number' && body.expectedRevision !== batch.revision) {
    return NextResponse.json(
      { ok: false, error: 'Konflik revisi staging. Muat ulang data terlebih dahulu.' },
      { status: 409, headers: NO_STORE_HEADERS }
    );
  }

  const nextRows = batch.rows.map((row) => ({ ...row }));
  const selectedMap =
    body?.selectedRowIds && typeof body.selectedRowIds === 'object' && !Array.isArray(body.selectedRowIds)
      ? (body.selectedRowIds as Record<string, boolean>)
      : null;

  if (selectedMap) {
    for (const row of nextRows) {
      if (row.rowId in selectedMap) {
        row.selected = Boolean(selectedMap[row.rowId]) && row.status !== 'INVALID';
      }
    }
  }

  if (typeof body?.selectAllValidUpdates === 'boolean') {
    for (const row of nextRows) {
      if (row.status === 'NEW' || row.status === 'UPDATE') {
        row.selected = body.selectAllValidUpdates;
      }
    }
  }

  if (Array.isArray(body?.editCells)) {
    for (const edit of body.editCells) {
      if (!edit || typeof edit !== 'object') continue;
      const e = edit as {
        rowId?: string;
        categoryOverride?: string;
        subCategoryOverride?: string;
        sectionOverride?: AdminCatalogSection;
        cells?: Record<string, unknown>;
      };
      const target = nextRows.find((r) => r.rowId === e.rowId);
      if (!target) continue;
      if (e.sectionOverride) target.effectiveSection = e.sectionOverride;
      if (e.categoryOverride) {
        target.category = e.categoryOverride;
        if (target.normalized) target.normalized.category = e.categoryOverride;
      }
      if (e.subCategoryOverride) {
        target.subCategory = e.subCategoryOverride;
        if (target.normalized) target.normalized.subCategory = e.subCategoryOverride;
      }
      if (e.cells && typeof e.cells === 'object') {
        target.rawRow = { ...target.rawRow, ...e.cells };
        target.normalized = { ...(target.normalized ?? {}), ...e.cells };
      }
    }
  }

  const updated = {
    ...batch,
    revision: batch.revision + 1,
    confirmMapping: typeof body?.confirmMapping === 'boolean' ? body.confirmMapping : batch.mappingConfirmed,
    mappingConfirmed: typeof body?.confirmMapping === 'boolean' ? body.confirmMapping : batch.mappingConfirmed,
    rows: nextRows,
  };

  await saveImportBatchStagingFs(updated);
  return NextResponse.json({ ok: true, staging: updated }, { headers: NO_STORE_HEADERS });
}
