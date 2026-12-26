import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { zipSync, strToU8 } from 'fflate';
import { inspectZipSafety, parseImportInput } from './import-parser';
import {
  autoCategorizeStrict,
  escapeCsvCell,
  parseIndonesianNumber,
} from './import-validator';
import {
  commitImportStaging,
  createImportPreviewStaging,
  exportStagingProblemsCsv,
  getImportStagingView,
  patchImportStaging,
} from './import-service';
import {
  getCatalogStateSnapshot,
  getStagingStore,
  getWorkspaceSnapshot,
  resetStoreCacheForTests,
} from './server-store';
import { runMigrationCli } from '../scripts/migrate-json-to-pg';

function createTempStore(): { dir: string; storePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'katalis-import-test-'));
  return {
    dir,
    storePath: path.join(dir, 'store.json'),
  };
}

function buildMinimalXlsx(sheets: { name: string; rows: (string | number)[][] }[]): Uint8Array {
  const escXml = (v: unknown) =>
    String(v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const sheetFiles: Record<string, Uint8Array> = {};
  const workbookSheetsXml: string[] = [];
  const workbookRelsXml: string[] = [];
  const contentTypesOverrides: string[] = [];

  sheets.forEach((sheet, idx) => {
    const sheetNum = idx + 1;
    const rowsXml = sheet.rows
      .map((row, rIdx) => {
        const cellsXml = row
          .map((cell, cIdx) => {
            const colLetter = String.fromCharCode(65 + cIdx);
            const ref = `${colLetter}${rIdx + 1}`;
            if (typeof cell === 'number' && Number.isFinite(cell)) {
              return `<c r="${ref}"><v>${cell}</v></c>`;
            }
            return `<c r="${ref}" t="inlineStr"><is><t>${escXml(cell)}</t></is></c>`;
          })
          .join('');
        return `<row r="${rIdx + 1}">${cellsXml}</row>`;
      })
      .join('');

    sheetFiles[`xl/worksheets/sheet${sheetNum}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml}</sheetData></worksheet>`
    );
    workbookSheetsXml.push(
      `<sheet name="${escXml(sheet.name)}" sheetId="${sheetNum}" r:id="rId${sheetNum}"/>`
    );
    workbookRelsXml.push(
      `<Relationship Id="rId${sheetNum}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNum}.xml"/>`
    );
    contentTypesOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
  });

  return zipSync({
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `${contentTypesOverrides.join('')}` +
        `</Types>`
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets>${workbookSheetsXml.join('')}</sheets>` +
        `</workbook>`
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${workbookRelsXml.join('')}</Relationships>`
    ),
    ...sheetFiles,
  });
}

const cleanupDirs: string[] = [];

afterEach(() => {
  getStagingStore().clear();
  resetStoreCacheForTests();
  while (cleanupDirs.length > 0) {
    const d = cleanupDirs.pop();
    if (d && fs.existsSync(d)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  }
});

describe('Unified Bulk Import Engine, Security & Transactionality', () => {
  it('parses mixed 4-section TSV with strict mutually exclusive status counts', async () => {
    const { dir, storePath } = createTempStore();
    cleanupDirs.push(dir);

    const mixedTsv = [
      'section\tid\tproduct_id\tcaption\tname\tkeyword\tcreator_handle\tshop_name\tprice\tsales\tviews\tcategory\ttiktok_url',
      'content\t7719991112223334441\t1738327764336346660\tReview Sunscreen SPF 50 tanpa whitecast\t\t\t@nadia.glow\t\t\t1240\t88500\t\thttps://www.tiktok.com/@nadia.glow/video/7719991112223334441',
      'content\t7719991112223334441\t1738327764336346660\tDuplikat ID sama\t\t\t@nadia.glow\t\t\t1240\t88500\t\thttps://www.tiktok.com/@nadia.glow/video/7719991112223334441',
      'products\t\t1739000111222333445\t\tEarbuds TWS Bluetooth ANC Pro\t\t\tAudio Official ID\t249000\t640\t\t\t',
      'keywords\t\t1738327764336346660\t\t\tsunscreen ringan kulit berminyak\t\t\t\t\t42000\t\t',
      'product-view\t\t1739555666777888999\t\t\t\t\t\t89000\t5200\t\tBeauty & Skincare\t',
      '\t\t1739000111222333999\t\tProduk Serbaguna Minimalis Unik\t\t\tToko Baru\t99000\t120\t\t\t',
      '\t\t\t\tProduk Harga Asing\t\t\tToko Luar\t$29\t10\t\tElectronics\t',
    ].join('\n');

    const previewRes = await createImportPreviewStaging({
      rawInput: mixedTsv,
      sourceName: 'Test Campuran',
      adminActor: 'admin@test',
      storePath,
    });

    assert.equal(previewRes.ok, true);
    if (!previewRes.ok) return;

    const { summary, rows } = previewRes.staging;
    assert.equal(summary.totalRows, 7);
    assert.equal(
      summary.newCount +
        summary.updatedCount +
        summary.duplicateCount +
        summary.reviewCount +
        summary.invalidCount,
      summary.totalRows
    );
    assert.equal(summary.newCount, 4);
    assert.equal(summary.duplicateCount, 1);
    assert.equal(summary.reviewCount, 1);
    assert.equal(summary.invalidCount, 1);
    assert.equal(summary.selectedCount, 4);

    // Fix the REVIEW row via patchImportStaging
    const reviewRow = rows.find((r) => r.status === 'REVIEW');
    assert.ok(reviewRow);
    const fixed = patchImportStaging(previewRes.staging.importId, {
      expectedRevision: previewRes.staging.revision,
      fixReviewCategory: { category: 'Home & Living', rowIds: [reviewRow.rowId] },
      storePath,
    });
    assert.equal(fixed.ok, true);
    if (!fixed.ok) return;
    assert.equal(fixed.staging.summary.reviewCount, 0);
    assert.equal(fixed.staging.summary.newCount, 5);

    // Commit valid rows atomically
    const commitRes = commitImportStaging(previewRes.staging.importId, {
      revision: fixed.staging.revision,
      actor: 'admin@test',
      saveMappingProfile: true,
      storePath,
    });
    assert.equal(commitRes.ok, true);
    if (!commitRes.ok) return;
    assert.equal(commitRes.historyEntry.savedCount, 5);

    // Verify 19-digit IDs intact & no fake defaults
    const snap = getWorkspaceSnapshot(storePath);
    const savedProd = snap.products.find((p) => p.id === '1739000111222333445');
    assert.ok(savedProd);
    assert.equal(savedProd.commission, null);

    // Shuffled re-import of committed items produces 0 NEW rows
    const shuffledReimport = [
      'section\tid\tproduct_id\tcaption\tname\tkeyword\tcreator_handle\tshop_name\tprice\tsales\tviews\tcategory\ttiktok_url',
      'products\t\t1739000111222333445\t\tEarbuds TWS Bluetooth ANC Pro\t\t\tAudio Official ID\t249000\t640\t\t\t',
      'content\t7719991112223334441\t1738327764336346660\tReview Sunscreen SPF 50 tanpa whitecast\t\t\t@nadia.glow\t\t\t1240\t88500\t\thttps://www.tiktok.com/@nadia.glow/video/7719991112223334441',
    ].join('\n');
    const rePreview = await createImportPreviewStaging({
      rawInput: shuffledReimport,
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(rePreview.ok, true);
    if (rePreview.ok) {
      assert.equal(rePreview.staging.summary.newCount, 0);
      assert.equal(rePreview.staging.summary.duplicateCount, 2);
    }
  });

  it('protects existing non-empty fields, manual categories, and preserves numeric 0 vs null on UPDATE', async () => {
    const { dir, storePath } = createTempStore();
    cleanupDirs.push(dir);

    // Initial insert with explicit price 89000 & manual category
    const initial = await createImportPreviewStaging({
      rawInput: JSON.stringify([
        {
          id: '1738888111222333444',
          name: 'Serum Niacinamide 10%',
          shop_name: 'Aura Official',
          category: 'Beauty & Skincare',
          price: 89000,
          units_sold: 500,
        },
      ]),
      sectionOverride: 'products',
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(initial.ok, true);
    if (!initial.ok) return;
    const c1 = commitImportStaging(initial.staging.importId, {
      revision: initial.staging.revision,
      actor: 'admin@test',
      storePath,
    });
    assert.equal(c1.ok, true);

    // Mark categorySource manual by patching a category override on a fresh batch
    const manualBatch = await createImportPreviewStaging({
      rawInput: JSON.stringify([
        {
          id: '1738888111222333444',
          name: 'Serum Niacinamide 10%',
          shop_name: '',
          price: 0,
          units_sold: 750,
          category: 'Health & Wellness',
        },
      ]),
      sectionOverride: 'products',
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(manualBatch.ok, true);
    if (!manualBatch.ok) return;

    const patchedManual = patchImportStaging(manualBatch.staging.importId, {
      expectedRevision: manualBatch.staging.revision,
      editCells: [
        {
          rowId: manualBatch.staging.rows[0].rowId,
          categoryOverride: 'Health & Wellness',
        },
      ],
      selectAllValidUpdates: true,
      storePath,
    });
    assert.equal(patchedManual.ok, true);
    if (!patchedManual.ok) return;

    const updateRow = patchedManual.staging.rows[0];
    assert.equal(updateRow.status, 'UPDATE');
    // Empty shop_name must NOT wipe 'Aura Official'
    const shopDiff = updateRow.diffs.find((d) => d.field === 'shopName');
    assert.equal(shopDiff?.protectedEmpty, true);
    // Numeric 0 must be preserved (newValue === 0)
    const priceDiff = updateRow.diffs.find((d) => d.field === 'price');
    assert.equal(priceDiff?.newValue, 0);

    const c2 = commitImportStaging(manualBatch.staging.importId, {
      revision: patchedManual.staging.revision,
      actor: 'admin@test',
      storePath,
    });
    assert.equal(c2.ok, true);

    const updatedSnap = getCatalogStateSnapshot(storePath);
    const prodAfter = updatedSnap.products.find(
      (p) => p.id === '1738888111222333444'
    );
    assert.ok(prodAfter);
    assert.equal(prodAfter.shopName, 'Aura Official');
    assert.equal(prodAfter.price, 0);
    assert.equal(prodAfter.unitsSold, 750);
    assert.equal(prodAfter.categorySource, 'manual');
    assert.equal(prodAfter.category, 'Health');

    // Re-importing with auto-detect rule keyword must preserve manual category!
    const reimportManual = await createImportPreviewStaging({
      rawInput: JSON.stringify([
        {
          id: '1738888111222333444',
          name: 'Serum Niacinamide 10% Skincare Viral',
          units_sold: 900,
        },
      ]),
      sectionOverride: 'products',
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(reimportManual.ok, true);
    if (!reimportManual.ok) return;
    assert.equal(reimportManual.staging.rows[0].category, 'Health');
    assert.equal(reimportManual.staging.rows[0].categorySource, 'manual');
  });

  it('handles semicolon CSV with BOM & duplicate headers, nested JSON, leading zeros, precision safety, xlsx & zip safety, and CSV injection', async () => {
    const { dir, storePath } = createTempStore();
    cleanupDirs.push(dir);

    // Lossless 19-digit integer string conversion on unquoted big ints
    const bigIntCheck = await parseImportInput(
      '[{"id": 1738327764336346660, "name": "Presisi Utuh"}]'
    );
    assert.equal(bigIntCheck.ok, true);
    if (bigIntCheck.ok) {
      assert.equal(bigIntCheck.rows[0].data.id, '1738327764336346660');
      assert.equal(typeof bigIntCheck.rows[0].data.id, 'string');
    }

    const safeStrCheck = await parseImportInput(
      '{"data": {"rows": [{"id": "0012345", "product_id": "1738327764336346660", "name": "Hijab Voal Motif", "price": "79.000"}]}}'
    );
    assert.equal(safeStrCheck.ok, true);
    if (safeStrCheck.ok) {
      assert.equal(safeStrCheck.rows[0].data.id, '0012345');
      assert.equal(safeStrCheck.rows[0].data.product_id, '1738327764336346660');
    }

    // CSV with UTF-8 BOM, semicolon delimiter, duplicate header
    const bomCsv = `\uFEFFkeyword;volume;volume\r\nsunscreen spf 50;45000;46000\r\n`;
    const parsedCsv = await parseImportInput(bomCsv, { fileName: 'kw.csv' });
    assert.equal(parsedCsv.ok, true);
    if (parsedCsv.ok) {
      assert.ok(parsedCsv.headers.includes('volume'));
      assert.ok(parsedCsv.headers.includes('volume (2)'));
    }

    // Real XLSX multi-sheet parsing + sheet switching
    const xlsxBytes = buildMinimalXlsx([
      {
        name: 'Ringkasan',
        rows: [
          ['keyword', 'estimated_volume'],
          ['sunscreen spf 50 ringan', 45000],
        ],
      },
      {
        name: 'Produk',
        rows: [
          ['product_id', 'name', 'price'],
          ['1790001112223334445', 'Blender Portable Mini USB', 129000],
        ],
      },
    ]);
    assert.equal(inspectZipSafety(xlsxBytes).ok, true);

    const parsedSheet2 = await parseImportInput(xlsxBytes, {
      fileName: 'laporan.xlsx',
      sheetName: 'Produk',
    });
    assert.equal(parsedSheet2.ok, true);
    if (parsedSheet2.ok) {
      assert.deepEqual(parsedSheet2.availableSheets, ['Ringkasan', 'Produk']);
      assert.equal(parsedSheet2.sheetName, 'Produk');
      assert.equal(parsedSheet2.rows[0].data.product_id, '1790001112223334445');
    }

    // Malformed / Zip bomb rejection
    const corruptZip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0xff, 0xff, 0x00]);
    const corruptCheck = inspectZipSafety(corruptZip);
    assert.equal(corruptCheck.ok, false);

    // CSV formula injection escaping
    assert.equal(escapeCsvCell('=CMD|calc!A0'), '\'=CMD|calc!A0');
    assert.equal(escapeCsvCell('+SUM(A1:A2)'), '\'+SUM(A1:A2)');
    assert.equal(escapeCsvCell('-1+1'), '\'-1+1');
    assert.equal(escapeCsvCell('@evil'), '\'@evil');
    assert.equal(escapeCsvCell('=HYPERLINK("http://x","y")'), '"\'=HYPERLINK(""http://x"",""y"")"');

    // Foreign currency rejection
    const usdCheck = parseIndonesianNumber('$49.99');
    assert.equal(usdCheck.ok, false);
    const idrCheck = parseIndonesianNumber('Rp 89.500');
    assert.equal(idrCheck.ok, true);
    if (idrCheck.ok) {
      assert.equal(idrCheck.value, 89500);
    }
  });

  it('enforces optimistic locking, transaction rollback on mid-commit failure, and CSV export', async () => {
    const { dir, storePath } = createTempStore();
    cleanupDirs.push(dir);

    const csv = [
      'section,product_id,name,keyword,price,estimated_volume,category',
      'products,1791112223334445556,Serum Vitamin C Brightening,,89000,,Beauty & Skincare',
      'keywords,1791112223334445556,,serum vitamin c brightening,,32000,Beauty & Skincare',
      'products,,Produk Invalid Harga,,$15,,Electronics',
    ].join('\n');

    const prev = await createImportPreviewStaging({
      rawInput: csv,
      sourceName: 'Multi Batch',
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(prev.ok, true);
    if (!prev.ok) return;

    // Problem CSV download
    const csvExport = exportStagingProblemsCsv(prev.staging.importId);
    assert.equal(csvExport.ok, true);
    if (csvExport.ok) {
      assert.ok(csvExport.csv.startsWith('\uFEFF'));
      assert.ok(csvExport.csv.includes('Produk Invalid Harga'));
    }

    // Staging revision conflict
    const conflictPatch = patchImportStaging(prev.staging.importId, {
      expectedRevision: 99,
      storePath,
    });
    assert.equal(conflictPatch.ok, false);
    if (!conflictPatch.ok) assert.equal(conflictPatch.status, 409);

    // Simulated mid-commit failure must leave 0 committed items & unchanged syncVersion
    const versionBefore = getWorkspaceSnapshot(storePath).syncVersion;
    const failedCommit = commitImportStaging(prev.staging.importId, {
      revision: prev.staging.revision,
      actor: 'admin@test',
      simulateFailureAfterStage: true,
      storePath,
    });
    assert.equal(failedCommit.ok, false);
    const afterFailure = getWorkspaceSnapshot(storePath);
    assert.equal(afterFailure.syncVersion, versionBefore);
    assert.equal(
      afterFailure.products.some((p) => p.id === '1791112223334445556'),
      false
    );
    assert.equal(
      afterFailure.keywords.some((k) => k.keyword === 'serum vitamin c brightening'),
      false
    );

    // Normal commit succeeds cleanly
    const stagedView = getImportStagingView(prev.staging.importId);
    assert.ok(stagedView);
    const okCommit = commitImportStaging(prev.staging.importId, {
      revision: stagedView.revision,
      actor: 'admin@test',
      storePath,
    });
    assert.equal(okCommit.ok, true);
    assert.equal(
      getWorkspaceSnapshot(storePath).syncVersion,
      versionBefore + 1
    );
  });

  it('auto-categorizes correctly, handles 1,000 rows under 2s, and runs migration CLI dry-run', async () => {
    const { dir, storePath } = createTempStore();
    cleanupDirs.push(dir);

    const samples = [
      { text: 'Serum niacinamide sunscreen spf 50', expected: 'Beauty & Personal Care' },
      { text: 'Hijab voal pashmina gamis', expected: 'Muslim Fashion' },
      { text: 'TWS bluetooth earpods smartwatch', expected: 'Phones & Electronics' },
      { text: 'Dashcam mobil sarung jok motor', expected: 'Automotive & Motorcycle' },
      { text: 'Barang unik minimalis serbaguna', expected: 'Perlu Tinjau' },
    ];

    for (const s of samples) {
      const tsCat = autoCategorizeStrict(s.text);
      assert.equal(tsCat.category, s.expected);
    }

    // 1,000-row parse + staging performance check
    const lines = ['section,product_id,name,price,category'];
    for (let i = 0; i < 1000; i += 1) {
      lines.push(
        `products,179500000000${String(i).padStart(4, '0')},Serum Glow ${i},75000,Beauty & Skincare`
      );
    }
    const startMs = Date.now();
    const perfRes = await createImportPreviewStaging({
      rawInput: lines.join('\n'),
      adminActor: 'admin@test',
      storePath,
    });
    const elapsedMs = Date.now() - startMs;
    assert.equal(perfRes.ok, true);
    assert.ok(elapsedMs < 2000, `Expected <2000ms, got ${elapsedMs}ms`);
    if (perfRes.ok) {
      assert.equal(perfRes.staging.summary.totalRows, 1000);
    }

    // Migration CLI --dry-run smoke test
    getWorkspaceSnapshot(storePath);
    const mig = await runMigrationCli(['--dry-run', '--json', storePath]);
    assert.equal(mig.ok, true);
    assert.equal(mig.dryRun, true);
  });

  it('ingests unquoted 19-digit partial video JSON with batchCategory/subCategory, creates companion product stub + commission, and preserves columnMappings/extra', async () => {
    const { dir, storePath } = createTempStore();
    cleanupDirs.push(dir);

    const rawJson = `[
      {"video_id":7698586464937954581,"total_sales":936,"gmv_idr":108440000,"product_id":1737796693388133506,"commission_pct":5,"region":"ID"},
      {"video_id":7699412184199187730,"total_sales":477,"gmv_idr":55220000,"product_id":1737796693388133506,"commission_pct":5,"region":"ID"}
    ]`;

    const prev = await createImportPreviewStaging({
      rawInput: rawJson,
      batchCategory: 'Beauty',
      batchSubCategory: 'Serum Wajah',
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(prev.ok, true);
    if (!prev.ok) return;

    assert.equal(prev.staging.summary.newCount, 2);
    assert.equal(prev.staging.summary.invalidCount, 0);
    assert.equal(prev.staging.summary.reviewCount, 0);
    assert.equal(prev.staging.batchCategory, 'Beauty');
    assert.equal(prev.staging.batchSubCategory, 'Serum Wajah');
    assert.ok(
      prev.staging.columnMappings?.some(
        (m) => m.sourceColumn === 'gmv_idr' && m.targetField === 'estimatedGmv'
      )
    );
    assert.ok(
      prev.staging.columnMappings?.some(
        (m) => m.sourceColumn === 'region' && m.method === 'unmapped'
      )
    );
    assert.ok(
      prev.staging.warnings.some((w) => w.includes('stub produk parsial'))
    );

    const row0 = prev.staging.rows[0];
    assert.equal(row0.effectiveSection, 'content');
    assert.equal(row0.category, 'Beauty & Personal Care');
    assert.equal(row0.subCategory, 'Serum Wajah');
    assert.equal(row0.willCreateCategory, true);
    assert.equal(prev.staging.pendingNewCategories.length, 1);
    assert.equal(prev.staging.pendingNewCategories[0]?.name, 'Serum Wajah');
    assert.equal(row0.normalized?.id, '7698586464937954581');
    assert.equal(row0.normalized?.productId, '1737796693388133506');
    assert.equal(row0.normalized?.creatorHandle, '');
    assert.equal(row0.normalized?.validationStatus, 'partial');
    assert.equal(row0.normalized?.commission, 5);
    assert.equal((row0.normalized?.extra as Record<string, unknown>)?.region, 'ID');

    // Requires explicit confirmation when batch auto-creates categories
    const unconfirmedCommit = commitImportStaging(prev.staging.importId, {
      revision: prev.staging.revision,
      actor: 'admin@test',
      storePath,
    });
    assert.equal(unconfirmedCommit.ok, false);

    const commitRes = commitImportStaging(prev.staging.importId, {
      revision: prev.staging.revision,
      actor: 'admin@test',
      confirmAutoCreateCategories: true,
      storePath,
    });
    assert.equal(commitRes.ok, true);

    const snap = getCatalogStateSnapshot(storePath);
    const savedVideo = snap.videos.find((v) => v.id === '7698586464937954581');
    assert.ok(savedVideo);
    assert.equal(savedVideo.category, 'Beauty & Personal Care');
    assert.equal(savedVideo.subCategory, 'Serum Wajah');
    assert.equal(savedVideo.creatorHandle, '');
    assert.equal(savedVideo.commission, 5);

    const createdSub = snap.categories.find((c) => c.name === 'Serum Wajah');
    assert.ok(createdSub);
    assert.equal(createdSub.status, 'pending_review');
    assert.equal(createdSub.isAutoCreated, true);

    const stubProduct = snap.products.find((p) => p.id === '1737796693388133506');
    assert.ok(stubProduct);
    assert.equal(stubProduct.commission, 5);
    assert.equal(stubProduct.category, 'Beauty & Personal Care');
    assert.equal(stubProduct.subCategory, 'Serum Wajah');
    assert.equal(stubProduct.unitsSold, 936 + 477);
    assert.equal(stubProduct.estimatedGmv, 108440000 + 55220000);
    assert.equal(stubProduct.validationStatus, 'partial');
  });

  it('handles grouped JSON objects, parent-with-videos arrays, Markdown tables, and free-text fixReviewCategory', async () => {
    const { dir, storePath } = createTempStore();
    cleanupDirs.push(dir);

    const groupedByPid = JSON.stringify({
      '1735769448425096601': [
        { video_id: '7691111111111111111', total_sales: 120, gmv_idr: 12000000, commission_pct: 10 },
      ],
    });
    const parsedGroup = await parseImportInput(groupedByPid);
    assert.equal(parsedGroup.ok, true);
    if (parsedGroup.ok) {
      assert.equal(parsedGroup.rows[0].data.product_id, '1735769448425096601');
      assert.equal(parsedGroup.rows[0].data.video_id, '7691111111111111111');
    }

    const parentWithVideos = JSON.stringify([
      {
        product_id: '1738372432821454018',
        commission_pct: 10,
        videos: [
          { video_id: '7692222222222222222', total_sales: 88, gmv_idr: 9500000 },
        ],
      },
    ]);
    const parsedParent = await parseImportInput(parentWithVideos);
    assert.equal(parsedParent.ok, true);
    if (parsedParent.ok) {
      assert.equal(parsedParent.rows[0].data.product_id, '1738372432821454018');
      assert.equal(parsedParent.rows[0].data.commission_pct, 10);
      assert.equal(parsedParent.rows[0].data.video_id, '7692222222222222222');
    }

    const mdTable = [
      '| video_id | product_id | total_sales | GMV (Rp) | Komisi % |',
      '| --- | --- | --- | --- | --- |',
      '| 7693333333333333333 | 1737346454665725530 | 250 | 25000000 | 9% |',
    ].join('\n');
    const prevMd = await createImportPreviewStaging({
      rawInput: mdTable,
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(prevMd.ok, true);
    if (!prevMd.ok) return;
    assert.equal(prevMd.staging.format, 'markdown');
    assert.equal(prevMd.staging.summary.reviewCount, 1);

    const fixedCustom = patchImportStaging(prevMd.staging.importId, {
      expectedRevision: prevMd.staging.revision,
      fixReviewCategory: {
        category: 'Skincare Khusus',
        subCategory: 'Acne Care',
      },
      storePath,
    });
    assert.equal(fixedCustom.ok, true);
    if (!fixedCustom.ok) return;
    assert.equal(fixedCustom.staging.summary.reviewCount, 0);
    assert.equal(fixedCustom.staging.summary.newCount, 1);
    assert.equal(fixedCustom.staging.rows[0].category, 'Skincare Khusus');
    assert.equal(fixedCustom.staging.rows[0].subCategory, 'Acne Care');
  });

  it('protects existing rich video metadata on partial re-import and flags batch anomalies', async () => {
    const { dir, storePath } = createTempStore();
    cleanupDirs.push(dir);

    const fullPrev = await createImportPreviewStaging({
      rawInput: JSON.stringify([
        {
          video_id: '7698586464937954581',
          product_id: '1737796693388133506',
          caption: 'Review Lengkap Serum Glowing Hari Ke-14',
          creator_handle: '@nadia.beauty',
          views: 55000,
          likes: 2400,
          sales: 800,
          gmv_idr: 92000000,
          category: 'Beauty & Skincare',
        },
      ]),
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(fullPrev.ok, true);
    if (!fullPrev.ok) return;
    const c1 = commitImportStaging(fullPrev.staging.importId, {
      revision: fullPrev.staging.revision,
      actor: 'admin@test',
      storePath,
    });
    assert.equal(c1.ok, true);

    // Partial re-import with anomaly cases for the same product (raw unquoted 19-digit JSON)
    const partialBatch = await createImportPreviewStaging({
      rawInput: `[
        {"video_id":7698586464937954581,"total_sales":950,"gmv_idr":109250000,"product_id":1737796693388133506,"commission_pct":5},
        {"video_id":7698586464937954582,"total_sales":100,"gmv_idr":11500000,"product_id":1737796693388133506,"commission_pct":5},
        {"video_id":7698586464937954583,"total_sales":10,"gmv_idr":10000000,"product_id":1737796693388133506,"commission_pct":8},
        {"video_id":7698586464937954584,"total_sales":0,"gmv_idr":5000000,"product_id":1737796693388133506,"commission_pct":5}
      ]`,
      batchCategory: 'Beauty',
      adminActor: 'admin@test',
      storePath,
    });
    assert.equal(partialBatch.ok, true);
    if (!partialBatch.ok) return;

    const reimported = partialBatch.staging.rows[0];
    assert.equal(reimported.status, 'UPDATE');
    assert.equal(reimported.normalized?.caption, 'Review Lengkap Serum Glowing Hari Ke-14');
    assert.equal(reimported.normalized?.creatorHandle, '@nadia.beauty');
    assert.equal(reimported.normalized?.views, 55000);
    assert.equal(reimported.normalized?.likes, 2400);
    assert.equal(reimported.normalized?.sales, 950);
    assert.equal(reimported.normalized?.estimatedGmv, 109250000);

    // Check anomaly warnings
    assert.ok(partialBatch.staging.warnings.some((w) => w.includes('Sales = 0 namun GMV > 0')));
    assert.ok(partialBatch.staging.warnings.some((w) => w.includes('Anomali harga satuan')));
    assert.ok(partialBatch.staging.warnings.some((w) => w.includes('Konflik komisi')));
    assert.ok((partialBatch.staging.rows[2].warnings ?? []).length >= 2);
    assert.ok((partialBatch.staging.rows[3].warnings ?? []).some((w) => w.includes('Sales = 0')));
  });
});

