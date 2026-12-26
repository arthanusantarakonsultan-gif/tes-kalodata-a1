import { strFromU8 } from 'fflate';
import Papa from 'papaparse';
import readXlsxFile, { readSheet } from 'read-excel-file/node';

export const IMPORT_LIMITS = {
  MAX_ROWS: 1_000,
  MAX_BYTES: 2_000_000,
  MAX_ZIP_UNCOMPRESSED_BYTES: 10_000_000,
  MAX_ZIP_RATIO: 20,
  MAX_ZIP_ENTRIES: 500,
  MAX_CELLS: 50_000,
  MAX_STRING_LEN: 20_000,
} as const;

export type DetectedImportFormat =
  | 'xlsx'
  | 'csv'
  | 'tsv'
  | 'json'
  | 'jsonl'
  | 'markdown'
  | 'pipe'
  | 'url-list';

export interface ParsedImportRow {
  sourceRowNumber: number;
  data: Record<string, unknown>;
  formulaWarnings: string[];
}

export type ParseImportResult =
  | {
      ok: true;
      format: DetectedImportFormat;
      headers: string[];
      rows: ParsedImportRow[];
      sheetName?: string;
      availableSheets?: string[];
      warnings: string[];
    }
  | {
      ok: false;
      error: string;
      code:
        | 'EMPTY_INPUT'
        | 'PAYLOAD_TOO_LARGE'
        | 'PRECISION_LOSS'
        | 'ZIP_BOMB_OR_CORRUPT'
        | 'TOO_MANY_ROWS'
        | 'TOO_MANY_CELLS'
        | 'INVALID_FORMAT';
    };

/**
 * Inspect ZIP Central Directory (PK\x01\x02) BEFORE decompressing to block ZIP bombs.
 */
export function inspectZipSafety(bytes: Uint8Array): {
  ok: boolean;
  error?: string;
} {
  if (bytes.byteLength < 22) {
    return { ok: false, error: 'File XLSX terlalu kecil atau bukan arsip ZIP valid.' };
  }
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    return { ok: false, error: 'Header file XLSX tidak valid (bukan format ZIP Office).' };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Find End of Central Directory (0x06054b50) scanning backwards from tail (max 64KB comment)
  const minOffset = Math.max(0, bytes.byteLength - 65_557);
  let eocdOffset = -1;
  for (let i = bytes.byteLength - 22; i >= minOffset; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    return { ok: false, error: 'Struktur End-of-Central-Directory XLSX tidak valid.' };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (totalEntries === 0xffff || cdOffset === 0xffffffff || cdSize === 0xffffffff) {
    return { ok: false, error: 'Arsip XLSX ZIP64 berukuran ekstrem ditolak demi keamanan.' };
  }
  if (totalEntries > IMPORT_LIMITS.MAX_ZIP_ENTRIES) {
    return {
      ok: false,
      error: `Jumlah entri arsip XLSX (${totalEntries}) melebihi batas keamanan ${IMPORT_LIMITS.MAX_ZIP_ENTRIES}.`,
    };
  }
  if (cdOffset + cdSize > bytes.byteLength) {
    return { ok: false, error: 'Direktori arsip XLSX rusak atau terpotong.' };
  }

  let cursor = cdOffset;
  let totalUncompressed = 0;
  let totalCompressed = 0;
  let seen = 0;

  while (cursor + 46 <= cdOffset + cdSize && seen < totalEntries) {
    const sig = view.getUint32(cursor, true);
    if (sig !== 0x02014b50) {
      return { ok: false, error: 'Entri direktori arsip XLSX tidak valid.' };
    }
    const flags = view.getUint16(cursor + 8, true);
    if ((flags & 0x0001) !== 0) {
      return { ok: false, error: 'File XLSX terenkripsi kata sandi tidak didukung.' };
    }
    const compressed = view.getUint32(cursor + 20, true);
    const uncompressed = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);

    if (compressed === 0xffffffff || uncompressed === 0xffffffff) {
      return { ok: false, error: 'Entri ZIP64 dalam XLSX ditolak.' };
    }

    totalCompressed += compressed;
    totalUncompressed += uncompressed;

    if (totalUncompressed > IMPORT_LIMITS.MAX_ZIP_UNCOMPRESSED_BYTES) {
      return {
        ok: false,
        error: `Ukuran file XLSX setelah dekompresi melebihi batas aman ${Math.round(
          IMPORT_LIMITS.MAX_ZIP_UNCOMPRESSED_BYTES / 1_000_000
        )}MB.`,
      };
    }

    if (compressed > 0 && uncompressed / compressed > IMPORT_LIMITS.MAX_ZIP_RATIO) {
      return {
        ok: false,
        error: 'Rasio kompresi XLSX mencurigakan (melebihi batas 20x) — file ditolak.',
      };
    }

    const nameStart = cursor + 46;
    const nameBytes = bytes.subarray(nameStart, Math.min(bytes.byteLength, nameStart + nameLen));
    const entryName = strFromU8(nameBytes);
    if (entryName.includes('..') || entryName.startsWith('/')) {
      return { ok: false, error: 'Path arsip XLSX tidak valid.' };
    }

    cursor += 46 + nameLen + extraLen + commentLen;
    seen += 1;
  }

  if (
    totalCompressed > 0 &&
    totalUncompressed / totalCompressed > IMPORT_LIMITS.MAX_ZIP_RATIO
  ) {
    return {
      ok: false,
      error: 'Rasio kompresi total arsip XLSX melebihi batas 20x.',
    };
  }

  return { ok: true };
}

import {
  flattenJsonPayloadToRecords,
  quoteLargeJsonIntegers,
  scanUnsafeJsonIntegers,
} from './import-validator';
export { quoteLargeJsonIntegers, scanUnsafeJsonIntegers };

function deduplicateHeaders(rawHeaders: unknown[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders.map((h, idx) => {
    const base = String(h ?? '').trim() || `kolom_${idx + 1}`;
    const norm = base.toLowerCase();
    const count = seen.get(norm) ?? 0;
    seen.set(norm, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}

function isRowEmpty(cells: unknown[]): boolean {
  return cells.every((c) => c === null || c === undefined || String(c).trim() === '');
}

/**
 * Deteksi formula spreadsheet yang benar-benar berbahaya:
 * - selalu diawali "=" (mis. "=SUM(A1:A2)", "=cmd|'...'!A0"),
 * - atau "+" diikuti digit/operator kalkulasi (entri formula ala Excel),
 * - atau "@" referensi intersect sel/range eksplisit (mis. "@A1", "@A1:B2",
 *   "@Sheet1!A1").
 * Handle media sosial seperti "@nadia.beauty" BUKAN formula dan harus tetap
 * lolos sebagai data valid (regresi historis: semua "@..." sempat ditolak).
 */
function looksLikeSpreadsheetFormula(clean: string): boolean {
  if (clean.startsWith('=')) return true;
  if (/^\+\s?\d/.test(clean)) return true; // +123 -> entri formula angka
  if (/^\+\s*[A-Za-z]+[0-9]+([:!][A-Za-z0-9]+)?([+\-*/][A-Za-z0-9!:.]+)*$/.test(clean)) {
    return true; // +A1, +A1+B2
  }
  if (/^@\$?[A-Za-z]+\$?\d+([:!]\$?[A-Za-z]+\$?\d+)?$/.test(clean)) {
    return true; // @A1, @A1:B2, @$A$1
  }
  if (/^@[A-Za-z0-9_]+![A-Za-z]+[0-9]+/.test(clean)) {
    return true; // @Sheet1!A1
  }
  return false;
}

function sanitizeCellValue(val: unknown): {
  value: unknown;
  formulaWarning?: string;
} {
  if (val === null || val === undefined) return { value: '' };
  if (typeof val === 'string') {
    const trimmed = val.length > IMPORT_LIMITS.MAX_STRING_LEN
      ? val.slice(0, IMPORT_LIMITS.MAX_STRING_LEN)
      : val;
    const clean = trimmed.trim();
    if (looksLikeSpreadsheetFormula(clean)) {
      return {
        value: clean,
        formulaWarning: `Sel berisi formula spreadsheet (${clean.slice(0, 32)}) ditandai untuk tinjauan.`,
      };
    }
    return { value: trimmed.trim() };
  }
  if (val instanceof Date) {
    return { value: val.toISOString().slice(0, 10) };
  }
  return { value: val };
}

function flattenNestedRecord(
  obj: Record<string, unknown>,
  preserveArraysForKeys = new Set(['videos', 'relevantContentIds', 'relevant_content_ids', 'trend', 'relatedKeywords', 'suggestedAngles', 'gallery', 'creators', 'images'])
): Record<string, unknown> {
  const flat: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (
      v !== null &&
      typeof v === 'object' &&
      !Array.isArray(v) &&
      !(v instanceof Date) &&
      !preserveArraysForKeys.has(k)
    ) {
      // Keep original object key if needed (e.g. campaign), AND lift nested keys if not colliding
      flat[k] = v;
      for (const [subK, subV] of Object.entries(v as Record<string, unknown>)) {
        if (flat[subK] === undefined) {
          flat[subK] = subV;
        }
        flat[`${k}.${subK}`] = subV;
      }
    } else {
      flat[k] = v;
    }
  }
  return flat;
}

function objectsToParsedRows(items: Record<string, unknown>[]): {
  headers: string[];
  rows: ParsedImportRow[];
} {
  const headerSet = new Set<string>();
  const rows: ParsedImportRow[] = [];

  items.forEach((rawObj, idx) => {
    const flattened = flattenNestedRecord(rawObj);
    const cleaned: Record<string, unknown> = {};
    const formulaWarnings: string[] = [];

    for (const [k, v] of Object.entries(flattened)) {
      if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
        // Keep structured objects without polluting header column list
        if (k !== 'campaign' && k !== 'customProductView' && k !== 'extra') {
          continue;
        }
        cleaned[k] = v;
        continue;
      }
      headerSet.add(k);
      if (typeof v === 'string') {
        const sc = sanitizeCellValue(v);
        if (sc.formulaWarning) formulaWarnings.push(`${k}: ${sc.formulaWarning}`);
        cleaned[k] = sc.value;
      } else {
        cleaned[k] = v;
      }
    }

    rows.push({
      sourceRowNumber: idx + 1,
      data: cleaned,
      formulaWarnings,
    });
  });

  return {
    headers: Array.from(headerSet),
    rows,
  };
}

function detectDelimiter(text: string): ',' | ';' | '\t' | '|' | null {
  const sampleLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'))
    .slice(0, 5);
  if (sampleLines.length === 0) return null;

  const first = sampleLines[0];
  const counts: Record<',' | ';' | '\t' | '|', number> = {
    '\t': 0,
    '|': 0,
    ';': 0,
    ',': 0,
  };
  let inQuotes = false;
  for (let i = 0; i < first.length; i += 1) {
    const ch = first[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\t' || ch === '|' || ch === ';' || ch === ',')) {
      counts[ch] += 1;
    }
  }
  if (counts['\t'] > 0) return '\t';
  if (counts['|'] > 0) return '|';
  if (counts[';'] > 0 && counts[';'] >= counts[',']) return ';';
  if (counts[','] > 0) return ',';
  return null;
}

function looksLikeKeyValueQuickLine(parts: string[]): boolean {
  return parts.some((p) =>
    /^(product|product_id|pid|sales|terjual|views|likes|caption|url|tiktok_url)\s*[:=]/i.test(
      p.trim()
    )
  );
}

function looksLikeHeaderRow(cells: string[]): boolean {
  const knownTokens = new Set([
    'id', 'video_id', 'videoid', 'aweme_id', 'content_id', 'product_id', 'productid', 'id_produk', 'sku', 'url', 'link',
    'tiktok_url', 'video_url', 'tiktokurl', 'tiktok_shop_url', 'shop_url',
    'caption', 'title', 'judul', 'name', 'nama', 'nama_produk', 'product_name',
    'creator', 'creator_handle', 'creatorhandle', 'handle', 'author', 'kreator',
    'shop', 'shop_name', 'shopname', 'toko', 'seller',
    'price', 'harga', 'harga_idr', 'commission', 'commission_pct', 'komisi', 'komisi_pct', 'komisi_persen',
    'views', 'tayangan', 'likes', 'suka', 'comments', 'komentar', 'shares', 'bagikan',
    'sales', 'terjual', 'units_sold', 'unitssold', 'total_sales', 'gmv', 'gmv_idr', 'gmv_rp', 'omzet', 'estimated_gmv',
    'engagement_rate', 'engagementrate', 'er', 'growth', 'pertumbuhan', 'sales_growth',
    'category', 'kategori', 'subcategory', 'subkategori', 'sub_category',
    'keyword', 'kata_kunci', 'kw', 'query', 'volume', 'estimated_volume', 'estimatedvolume',
    'demand', 'demand_index', 'demandindex', 'supply', 'supply_index', 'supplyindex',
    'competition', 'kompetisi', 'relevance', 'relevansi',
    'analisis', 'catatan', 'market', 'periode', 'tren', 'tingkat_keyakinan',
  ]);

  let hits = 0;
  for (const c of cells) {
    const low = c.trim().toLowerCase();
    const norm = low.replace(/[\s-]+/g, '_');
    const stripped = low.replace(/[^a-z0-9]/g, '');
    if (
      knownTokens.has(norm) ||
      knownTokens.has(stripped) ||
      ((low.includes('gmv') || low.includes('komisi') || low.includes('commission') || low.includes('harga')) &&
        (low.includes('idr') || low.includes('rp') || low.includes('%') || low.includes('pct')))
    ) {
      hits += 1;
    }
  }
  return hits >= 1 && cells.every((c) => !/^https?:\/\//i.test(c.trim()));
}

function isMarkdownSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '');
  const cells = inner.split('|').map((c) => c.trim());
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function splitMarkdownCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function matrixToParsedRows(
  matrix: unknown[][],
  headered: boolean
): {
  ok: true;
  headers: string[];
  rows: ParsedImportRow[];
  warnings: string[];
} | { ok: false; error: string; code: 'TOO_MANY_ROWS' | 'TOO_MANY_CELLS' | 'EMPTY_INPUT' } {
  const nonEmpty = matrix.filter((r) => Array.isArray(r) && !isRowEmpty(r));
  if (nonEmpty.length === 0) {
    return { ok: false, error: 'Data tabel kosong.', code: 'EMPTY_INPUT' };
  }

  const dataRowsRaw = headered ? nonEmpty.slice(1) : nonEmpty;
  if (dataRowsRaw.length > IMPORT_LIMITS.MAX_ROWS) {
    return {
      ok: false,
      error: `Jumlah baris (${dataRowsRaw.length}) melebihi batas maksimal ${IMPORT_LIMITS.MAX_ROWS} baris per impor.`,
      code: 'TOO_MANY_ROWS',
    };
  }

  let totalCells = 0;
  for (const r of nonEmpty) {
    totalCells += r.length;
  }
  if (totalCells > IMPORT_LIMITS.MAX_CELLS) {
    return {
      ok: false,
      error: `Jumlah sel (${totalCells}) melebihi batas maksimal ${IMPORT_LIMITS.MAX_CELLS} sel.`,
      code: 'TOO_MANY_CELLS',
    };
  }

  const headers = headered
    ? deduplicateHeaders(nonEmpty[0])
    : Array.from(
        { length: Math.max(...dataRowsRaw.map((r) => r.length), 1) },
        (_, i) => `col_${i + 1}`
      );

  const warnings: string[] = [];
  const rows: ParsedImportRow[] = dataRowsRaw.map((cells, idx) => {
    const rowObj: Record<string, unknown> = {};
    const formulaWarnings: string[] = [];

    for (let colIdx = 0; colIdx < headers.length; colIdx += 1) {
      const key = headers[colIdx];
      const sc = sanitizeCellValue(cells[colIdx]);
      if (sc.formulaWarning) {
        formulaWarnings.push(`${key}: ${sc.formulaWarning}`);
      }
      rowObj[key] = sc.value;
    }

    if (cells.length > headers.length) {
      warnings.push(
        `Baris ${headered ? idx + 2 : idx + 1} memiliki kolom ekstra (${cells.length} > ${headers.length}).`
      );
    }

    return {
      sourceRowNumber: headered ? idx + 2 : idx + 1,
      data: rowObj,
      formulaWarnings,
    };
  });

  return { ok: true, headers, rows, warnings };
}

export async function parseImportInput(
  rawInput: string | Buffer | Uint8Array,
  options?: {
    fileName?: string;
    mimeType?: string;
    sheetName?: string;
  }
): Promise<ParseImportResult> {
  const fileName = options?.fileName?.toLowerCase() ?? '';
  const mimeType = options?.mimeType?.toLowerCase() ?? '';

  const isBuffer = Buffer.isBuffer(rawInput) || rawInput instanceof Uint8Array;
  const byteLength = isBuffer
    ? rawInput.byteLength
    : Buffer.byteLength(rawInput, 'utf8');

  if (byteLength === 0) {
    return {
      ok: false,
      error: 'Input kosong. Tempel tabel/JSON atau unggah file CSV, TSV, JSON, atau XLSX.',
      code: 'EMPTY_INPUT',
    };
  }

  if (byteLength > IMPORT_LIMITS.MAX_BYTES) {
    return {
      ok: false,
      error: `Ukuran input (${(byteLength / 1_000_000).toFixed(
        2
      )}MB) melebihi batas maksimal 2MB.`,
      code: 'PAYLOAD_TOO_LARGE',
    };
  }

  // 1. XLSX binary handling
  const looksLikeXlsx =
    fileName.endsWith('.xlsx') ||
    mimeType.includes('spreadsheetml') ||
    (isBuffer && rawInput.byteLength >= 2 && rawInput[0] === 0x50 && rawInput[1] === 0x4b);

  if (looksLikeXlsx) {
    const uint8 = isBuffer
      ? rawInput instanceof Uint8Array
        ? rawInput
        : new Uint8Array(rawInput)
      : new Uint8Array(Buffer.from(rawInput, 'binary'));

    const zipCheck = inspectZipSafety(uint8);
    if (!zipCheck.ok) {
      return {
        ok: false,
        error: zipCheck.error || 'File XLSX gagal pemeriksaan keamanan arsip.',
        code: 'ZIP_BOMB_OR_CORRUPT',
      };
    }

    try {
      const buffer = Buffer.from(uint8);
      const sheets = await readXlsxFile(buffer);
      if (!sheets || sheets.length === 0) {
        return {
          ok: false,
          error: 'Workbook XLSX tidak memiliki lembar kerja (sheet).',
          code: 'EMPTY_INPUT',
        };
      }
      const availableSheets = sheets.map((s) => s.sheet);
      const targetSheet =
        options?.sheetName && availableSheets.includes(options.sheetName)
          ? options.sheetName
          : availableSheets[0];

      const sheetData = await readSheet(buffer, targetSheet, {
        parseNumber: (raw: string) => {
          const clean = raw.trim();
          if (/^\d{16,24}$/.test(clean)) {
            return clean as unknown as number;
          }
          return Number(raw);
        },
      });

      const matrix = matrixToParsedRows(sheetData, true);
      if (!matrix.ok) return matrix;

      return {
        ok: true,
        format: 'xlsx',
        sheetName: targetSheet,
        availableSheets,
        headers: matrix.headers,
        rows: matrix.rows,
        warnings: matrix.warnings,
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Gagal membaca file XLSX: ${err.message}`
            : 'File XLSX rusak atau tidak dapat dibaca.',
        code: 'ZIP_BOMB_OR_CORRUPT',
      };
    }
  }

  // Convert Buffer text files (CSV, TSV, JSON, JSONL) to UTF-8 string
  let text = isBuffer
    ? Buffer.from(rawInput).toString('utf8')
    : rawInput;

  // Strip UTF-8 BOM if present
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  const trimmed = text.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Input kosong setelah menghapus spasi/BOM.',
      code: 'EMPTY_INPUT',
    };
  }

  // 2. JSON object / array / wrapped payload / grouped object (lossless big-int conversion)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const safeJsonText = quoteLargeJsonIntegers(trimmed);

    try {
      const payload = JSON.parse(safeJsonText) as unknown;
      const items = flattenJsonPayloadToRecords(payload, 'auto');

      if (items.length > IMPORT_LIMITS.MAX_ROWS) {
        return {
          ok: false,
          error: `Jumlah item JSON (${items.length}) melebihi batas maksimal ${IMPORT_LIMITS.MAX_ROWS} baris per impor.`,
          code: 'TOO_MANY_ROWS',
        };
      }
      if (items.length === 0) {
        return {
          ok: false,
          error: 'Payload JSON tidak mengandung objek baris data.',
          code: 'EMPTY_INPUT',
        };
      }

      const converted = objectsToParsedRows(items);
      return {
        ok: true,
        format: 'json',
        headers: converted.headers,
        rows: converted.rows,
        warnings: [],
      };
    } catch {
      // Fall through to NDJSON/JSONL check
    }
  }

  // 3. JSONL / NDJSON (lossless big-int conversion)
  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length > 0 && lines.every((l) => l.replace(/,$/, '').startsWith('{'))) {
    const items: Record<string, unknown>[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const cleanLine = quoteLargeJsonIntegers(lines[i].replace(/,$/, ''));
      try {
        const parsed = JSON.parse(cleanLine) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          items.push(...flattenJsonPayloadToRecords(parsed, 'auto'));
        } else {
          return {
            ok: false,
            error: `Baris ${i + 1} bukan objek JSON valid.`,
            code: 'INVALID_FORMAT',
          };
        }
      } catch {
        return {
          ok: false,
          error: `Baris ${i + 1} gagal diparse sebagai JSONL.`,
          code: 'INVALID_FORMAT',
        };
      }
    }
    if (items.length > IMPORT_LIMITS.MAX_ROWS) {
      return {
        ok: false,
        error: `Jumlah baris JSONL (${items.length}) melebihi batas maksimal ${IMPORT_LIMITS.MAX_ROWS}.`,
        code: 'TOO_MANY_ROWS',
      };
    }
    const converted = objectsToParsedRows(items);
    return {
      ok: true,
      format: 'jsonl',
      headers: converted.headers,
      rows: converted.rows,
      warnings: [],
    };
  }

  // 4. URL List (each line is an https:// TikTok / TikTok Shop URL)
  if (
    lines.length > 0 &&
    lines.every((l) => /^https?:\/\/\S+$/i.test(l))
  ) {
    if (lines.length > IMPORT_LIMITS.MAX_ROWS) {
      return {
        ok: false,
        error: `Jumlah URL (${lines.length}) melebihi batas maksimal ${IMPORT_LIMITS.MAX_ROWS}.`,
        code: 'TOO_MANY_ROWS',
      };
    }
    const rows: ParsedImportRow[] = lines.map((url, idx) => ({
      sourceRowNumber: idx + 1,
      data: { url },
      formulaWarnings: [],
    }));
    return {
      ok: true,
      format: 'url-list',
      headers: ['url'],
      rows,
      warnings: [],
    };
  }

  // 4b. Markdown tables (with |---|---| alignment separator row)
  if (
    lines.length >= 2 &&
    lines[0].includes('|') &&
    lines.slice(1, 3).some((ln) => isMarkdownSeparatorLine(ln))
  ) {
    const mdRows = lines
      .filter((ln) => !isMarkdownSeparatorLine(ln))
      .map((ln) => splitMarkdownCells(ln));
    const matrix = matrixToParsedRows(mdRows, true);
    if (!matrix.ok) return matrix;
    return {
      ok: true,
      format: 'markdown',
      headers: matrix.headers,
      rows: matrix.rows,
      warnings: matrix.warnings,
    };
  }

  // 5. Delimited tables: TSV, CSV (comma or semicolon), or Pipe-delimited
  const delimiter =
    fileName.endsWith('.tsv')
      ? '\t'
      : fileName.endsWith('.csv')
      ? detectDelimiter(trimmed) ?? ','
      : detectDelimiter(trimmed);

  if (delimiter) {
    const parsed = Papa.parse<string[]>(trimmed, {
      delimiter,
      skipEmptyLines: 'greedy',
      quoteChar: '"',
      escapeChar: '"',
    });

    const rawMatrix = (parsed.data ?? []).filter(
      (r) => Array.isArray(r) && !isRowEmpty(r)
    );
    if (rawMatrix.length === 0) {
      return {
        ok: false,
        error: 'Tidak ada baris data yang terbaca dari tabel.',
        code: 'EMPTY_INPUT',
      };
    }

    const firstRowCells = rawMatrix[0].map((c) => String(c ?? '').trim());
    // Check if pipe-delimited quick paste without header (e.g. "url | sales: 4657 | caption: ...")
    if (
      delimiter === '|' &&
      (looksLikeKeyValueQuickLine(firstRowCells) || !looksLikeHeaderRow(firstRowCells))
    ) {
      const quickRows: ParsedImportRow[] = [];
      for (let idx = 0; idx < rawMatrix.length; idx += 1) {
        const parts = rawMatrix[idx].map((c) => String(c ?? '').trim());
        if (idx >= IMPORT_LIMITS.MAX_ROWS) {
          return {
            ok: false,
            error: `Jumlah baris melebihi batas maksimal ${IMPORT_LIMITS.MAX_ROWS}.`,
            code: 'TOO_MANY_ROWS',
          };
        }
        const rowData: Record<string, unknown> = {};
        if (looksLikeKeyValueQuickLine(parts)) {
          let unnamedIdx = 1;
          for (const part of parts) {
            const kv = part.match(/^([a-zA-Z0-9_]+)\s*[:=]\s*(.+)$/);
            if (kv && !/^https?:/i.test(part)) {
              rowData[kv[1].trim()] = kv[2].trim();
            } else if (/tiktok\.com/i.test(part)) {
              rowData.tiktokUrl = part;
            } else {
              rowData[`col_${unnamedIdx}`] = part;
              unnamedIdx += 1;
            }
          }
        } else {
          parts.forEach((part, pIdx) => {
            rowData[`col_${pIdx + 1}`] = part;
          });
        }
        quickRows.push({
          sourceRowNumber: idx + 1,
          data: rowData,
          formulaWarnings: [],
        });
      }
      const hdrs = Array.from(
        new Set(quickRows.flatMap((r) => Object.keys(r.data)))
      );
      return {
        ok: true,
        format: 'pipe',
        headers: hdrs,
        rows: quickRows,
        warnings: [],
      };
    }

    // Baris pertama yang berisi data nyata (URL atau ID numerik panjang) tidak boleh
    // dilahap sebagai header — tanpa ini, paste CSV/pipe tanpa header kehilangan baris data pertama.
    const firstRowLooksLikeData = firstRowCells.some((c) => {
      const s = String(c ?? '').trim();
      return /^https?:\/\//i.test(s) || /^\d{8,}$/.test(s);
    });
    const hasHeader = !firstRowLooksLikeData && (looksLikeHeaderRow(firstRowCells) || rawMatrix.length >= 2);
    const matrix = matrixToParsedRows(rawMatrix, hasHeader);
    if (!matrix.ok) return matrix;

    const fmt: DetectedImportFormat =
      delimiter === '\t' ? 'tsv' : delimiter === '|' ? 'pipe' : 'csv';

    const parseWarnings = [
      ...matrix.warnings,
      ...(parsed.errors ?? [])
        .slice(0, 5)
        .map((e) => `Peringatan CSV baris ${e.row ?? '?'}: ${e.message}`),
    ];

    return {
      ok: true,
      format: fmt,
      headers: matrix.headers,
      rows: matrix.rows,
      warnings: parseWarnings,
    };
  }

  // 6. Unstructured plain text -> Reject cleanly (never hallucinate valid rows from free-form prose)
  return {
    ok: false,
    error:
      'Format input tidak terstruktur. Gunakan tabel (TSV/CSV/XLSX), JSON/JSONL, baris dipisah "|", atau daftar URL TikTok/Shop.',
    code: 'INVALID_FORMAT',
  };
}
