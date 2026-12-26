import { NextRequest, NextResponse } from 'next/server';
import { requireAdminRequestAsync } from '@/lib/api-auth';
import { IMPORT_LIMITS } from '@/lib/import-parser';
import { createImportPreviewStaging } from '@/lib/import-service';
import { saveImportBatchStagingFs } from '@/lib/firestore-store';
import type { ImportSectionChoice } from '@/lib/types';

export const dynamic = 'force-dynamic';

const NO_STORE_HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate',
};

function normalizeSectionChoice(raw: unknown): ImportSectionChoice {
  const s = String(raw ?? 'auto').trim();
  if (s === 'content' || s === 'products' || s === 'keywords' || s === 'product-view') {
    return s;
  }
  return 'auto';
}

export async function POST(req: NextRequest) {
  const auth = await requireAdminRequestAsync(req);
  if (!auth.ok) return auth.response;

  const contentType = req.headers.get('content-type') ?? '';
  let rawInput: string | Buffer = '';
  let fileName: string | undefined;
  let mimeType: string | undefined;
  let sheetName: string | undefined;
  let sectionOverride: ImportSectionChoice = 'auto';
  let batchCategory: string | undefined;
  let batchSubCategory: string | undefined;
  let sourceName: string | undefined;
  let columnMap: Record<string, string> | undefined;
  let confirmMapping = false;

  if (contentType.includes('multipart/form-data')) {
    try {
      const form = await req.formData();
      const file = form.get('file');
      const pasted = form.get('rawInput');

      if (file instanceof File) {
        if (file.size > IMPORT_LIMITS.MAX_BYTES) {
          return NextResponse.json(
            { ok: false, error: `Ukuran file (${(file.size / 1_000_000).toFixed(2)}MB) melebihi batas maksimal 2MB.` },
            { status: 413, headers: NO_STORE_HEADERS }
          );
        }
        fileName = file.name;
        mimeType = file.type;
        rawInput = Buffer.from(await file.arrayBuffer());
      } else if (typeof pasted === 'string') {
        rawInput = pasted;
      }

      const rawSheet = form.get('sheetName');
      if (typeof rawSheet === 'string' && rawSheet.trim()) sheetName = rawSheet.trim();
      sectionOverride = normalizeSectionChoice(form.get('sectionOverride'));
      const rawBatchCat = form.get('batchCategory');
      if (typeof rawBatchCat === 'string' && rawBatchCat.trim()) batchCategory = rawBatchCat.trim();
      const rawBatchSubCat = form.get('batchSubCategory');
      if (typeof rawBatchSubCat === 'string' && rawBatchSubCat.trim()) batchSubCategory = rawBatchSubCat.trim();
      const rawSrc = form.get('sourceName');
      if (typeof rawSrc === 'string' && rawSrc.trim()) sourceName = rawSrc.trim();
      const rawMap = form.get('columnMap');
      if (typeof rawMap === 'string' && rawMap.trim()) {
        try {
          const parsedMap = JSON.parse(rawMap) as unknown;
          if (parsedMap && typeof parsedMap === 'object' && !Array.isArray(parsedMap)) {
            columnMap = parsedMap as Record<string, string>;
          }
        } catch {
          return NextResponse.json({ ok: false, error: 'Format columnMap JSON tidak valid.' }, { status: 400, headers: NO_STORE_HEADERS });
        }
      }
      confirmMapping = form.get('confirmMapping') === 'true';
    } catch {
      return NextResponse.json({ ok: false, error: 'Gagal membaca data form unggahan.' }, { status: 400, headers: NO_STORE_HEADERS });
    }
  } else {
    let body: Record<string, unknown> | null = null;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ ok: false, error: 'Payload JSON tidak valid.' }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (typeof body?.rawInput === 'string') rawInput = body.rawInput;
    else if (typeof body?.rawJson === 'string') rawInput = body.rawJson;
    else if (body?.items !== undefined) rawInput = JSON.stringify(body.items);

    if (typeof body?.fileName === 'string') fileName = body.fileName;
    if (typeof body?.mimeType === 'string') mimeType = body.mimeType;
    if (typeof body?.sheetName === 'string') sheetName = body.sheetName;
    sectionOverride = normalizeSectionChoice(body?.sectionOverride);
    if (typeof body?.batchCategory === 'string' && body.batchCategory.trim()) batchCategory = body.batchCategory.trim();
    if (typeof body?.batchSubCategory === 'string' && body.batchSubCategory.trim()) batchSubCategory = body.batchSubCategory.trim();
    if (typeof body?.sourceName === 'string') sourceName = body.sourceName;
    if (body?.columnMap && typeof body.columnMap === 'object' && !Array.isArray(body.columnMap)) {
      columnMap = body.columnMap as Record<string, string>;
    }
    confirmMapping = Boolean(body?.confirmMapping);
  }

  const result = await createImportPreviewStaging({
    rawInput,
    fileName,
    mimeType,
    sheetName,
    sectionOverride,
    batchCategory,
    batchSubCategory,
    sourceName,
    columnMap,
    confirmMapping,
    adminActor: auth.caller.email,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error, code: result.code },
      { status: result.status, headers: NO_STORE_HEADERS }
    );
  }

  // Persist staging batch + rows subcollection to Firestore so multi-instance commit works reliably
  await saveImportBatchStagingFs(result.staging as unknown as Parameters<typeof saveImportBatchStagingFs>[0]);

  return NextResponse.json(
    { ok: true, staging: result.staging },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}
