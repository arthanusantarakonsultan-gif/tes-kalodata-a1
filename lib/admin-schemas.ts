import {
  applyColumnMapping,
  resolveColumnMapping,
} from './import-mapping';
import {
  extractProductIdStrict,
  flattenJsonPayloadToRecords,
  normalizeMappedRow,
  quoteLargeJsonIntegers,
} from './import-validator';
import { REVIEW_CATEGORY_LABEL } from './categories';
import type {
  AdminCatalogSection,
  ContentItem,
  KeywordItem,
  ProductItem,
  ProductViewCatalogEntry,
} from './types';

export interface ValidationStats {
  total: number;
  enriched: number;
  tiktokVerified: number;
  shopVerified: number;
  autoCategorized: number;
  reviewCategories: number;
  detectedCategories: Record<string, number>;
}

export interface ValidationOutcome<T> {
  ok: boolean;
  items: T[];
  errors: string[];
  stats?: ValidationStats;
  engine: 'python' | 'typescript';
}

function extractLegacyItems(
  section: AdminCatalogSection,
  rawInput: string
): { items: Record<string, unknown>[]; errors: string[] } {
  const trimmed = rawInput.trim().replace(/^\uFEFF/, '');
  if (!trimmed) {
    return { items: [], errors: ['Input kosong.'] };
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const safeJsonText = quoteLargeJsonIntegers(trimmed);

    try {
      const payload = JSON.parse(safeJsonText) as unknown;
      if (typeof payload === 'string' || typeof payload === 'number') {
        const pid = extractProductIdStrict(payload);
        if (pid.id) return { items: [{ product_id: pid.id }], errors: [] };
      }
      const flat = flattenJsonPayloadToRecords(payload, section);
      if (flat.length > 0) {
        return { items: flat, errors: [] };
      }
    } catch {
      // Fall through to NDJSON / delimited lines
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !l.startsWith('#'));

  if (lines.length > 0 && lines.every((l) => l.replace(/,$/, '').startsWith('{'))) {
    const out: Record<string, unknown>[] = [];
    const errors: string[] = [];
    for (let i = 0; i < lines.length; i += 1) {
      const clean = quoteLargeJsonIntegers(lines[i].replace(/,$/, ''));
      try {
        const obj = JSON.parse(clean);
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          out.push(...flattenJsonPayloadToRecords(obj, section));
        }
      } catch {
        errors.push(`Baris ${i + 1}: JSONL tidak valid.`);
      }
    }
    if (out.length > 0 || errors.length > 0) return { items: out, errors };
  }

  // Single-line comma-separated keywords
  if (
    section === 'keywords' &&
    lines.length === 1 &&
    lines[0].includes(',') &&
    !lines[0].includes('|') &&
    !lines[0].includes('\t')
  ) {
    return {
      items: lines[0]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((keyword) => ({ keyword })),
      errors: [],
    };
  }

  const items: Record<string, unknown>[] = [];
  for (const line of lines) {
    const delimiter = line.includes('|')
      ? '|'
      : line.includes('\t')
      ? '\t'
      : line.includes(';')
      ? ';'
      : line.includes(',')
      ? ','
      : null;

    if (!delimiter && !/^https?:\/\//i.test(line) && !/^\d{8,24}$/.test(line)) {
      return {
        items: [],
        errors: [
          `Input tidak terstruktur untuk section ${section}. Gunakan JSON, JSONL, URL, atau baris berpemisah "|"/tab/koma.`,
        ],
      };
    }

    const parts = delimiter
      ? line.split(delimiter).map((s) => s.trim())
      : [line];

    if (parts.some((p) => /^[a-zA-Z0-9_]+\s*[:=]\s*.+/.test(p) && !/^https?:/i.test(p))) {
      const row: Record<string, unknown> = {};
      parts.forEach((p, idx) => {
        const kv = p.match(/^([a-zA-Z0-9_]+)\s*[:=]\s*(.+)$/);
        if (kv && !/^https?:/i.test(p)) {
          row[kv[1].trim()] = kv[2].trim();
        } else if (/tiktok\.com/i.test(p)) {
          row.tiktokUrl = p;
        } else {
          row[`col_${idx + 1}`] = p;
        }
      });
      items.push(row);
    } else {
      const row: Record<string, unknown> = {};
      parts.forEach((p, idx) => {
        row[`col_${idx + 1}`] = p;
      });
      items.push(row);
    }
  }

  return { items, errors: [] };
}

/**
 * Unified validator used by legacy single-section forms, quick paste, and API dryRun
 * so legacy entry points enforce the exact same taxonomy/numeric/precision rules as Bulk Import.
 */
export function validateCatalogJsonFallback(
  section: AdminCatalogSection,
  rawJson: string
): ValidationOutcome<
  ContentItem | ProductItem | KeywordItem | ProductViewCatalogEntry
> {
  const { items: rawItems, errors: parseErrors } = extractLegacyItems(section, rawJson);
  if (rawItems.length === 0) {
    return {
      ok: false,
      items: [],
      errors:
        parseErrors.length > 0
          ? parseErrors
          : [`Input harus berupa JSON, URL, atau tabel valid untuk section ${section}.`],
      engine: 'typescript',
    };
  }

  if (rawItems.length > 1000) {
    return {
      ok: false,
      items: [],
      errors: [`Jumlah baris (${rawItems.length}) melebihi batas maksimal 1000 per impor.`],
      engine: 'typescript',
    };
  }

  const allHeaders = Array.from(
    new Set(rawItems.flatMap((obj) => Object.keys(obj)))
  );
  const { columnMap } = resolveColumnMapping(allHeaders, [], 'legacy');

  const out: (ContentItem | ProductItem | KeywordItem | ProductViewCatalogEntry)[] = [];
  const errors: string[] = [...parseErrors];
  const detectedCategories: Record<string, number> = {};
  let autoCategorizedCount = 0;
  let reviewCategories = 0;

  rawItems.forEach((rawObj, idx) => {
    const mapped = applyColumnMapping(rawObj, columnMap);
    const res = normalizeMappedRow(section, mapped, { rowIndex: idx + 1 });
    if (!res.ok) {
      res.errors.forEach((e) => errors.push(`Baris #${idx + 1}: ${e}`));
      return;
    }

    if (
      res.categoryDecision.categorySource === 'review' ||
      res.categoryDecision.category === REVIEW_CATEGORY_LABEL ||
      res.categoryDecision.category === 'REVIEW'
    ) {
      reviewCategories += 1;
      // Preserve explicit warning, still keep category='Perlu Tinjau'
      errors.push(
        `Baris #${idx + 1}: Kategori ditandai ${REVIEW_CATEGORY_LABEL} (${res.categoryDecision.categoryReason}).`
      );
    }

    if (res.categoryDecision.autoCategorized) autoCategorizedCount += 1;
    detectedCategories[res.categoryDecision.category] =
      (detectedCategories[res.categoryDecision.category] ?? 0) + 1;

    out.push(res.normalized);
  });

  return {
    ok: out.length > 0 && errors.length === 0 ? true : out.length > 0,
    items: out,
    errors,
    stats: {
      total: out.length,
      enriched: 0,
      tiktokVerified: 0,
      shopVerified: 0,
      autoCategorized: autoCategorizedCount,
      reviewCategories,
      detectedCategories,
    },
    engine: 'typescript',
  };
}

export const COMPACT_FORMAT_TEMPLATES: Record<AdminCatalogSection, string> = {
  content: [
    'https://www.tiktok.com/@nadia.glowup/video/7713946925740854549 | sales: 4657 | product: 1738327764336346660 | caption: Review jujur Niacinamide 10% bikin wajah glowing tanpa whitecast',
    'https://www.tiktok.com/@reza.techid/video/7713577132978556168 | sales: 2212 | caption: Unboxing TWS ANC Bluetooth 5.4 suara mic bening banget',
  ].join('\n'),
  products: [
    '1738327764336346660 | NIACELL+ 10% Niacinamide Radiance & Glow | 49340 | 9% | 44731',
    '1730809384388953990 | Hijab Voal Ultrafine Laser-Cut Bundling 3 Pcs | 119000 | 12% | 12450',
  ].join('\n'),
  keywords: [
    'sunscreen tanpa whitecast kulit berminyak | 1729401829301 | 54000',
    'bibit pemutih wajah niacinamide bpom | 1738327764336346660 | 48200',
    'tws anc mic jernih buat zoom | | 12500',
  ].join('\n'),
  'product-view': [
    '1738327764336346660 | 49340 | 9 | 44731',
  ].join('\n'),
};

export const JSON_SCHEMA_TEMPLATES: Record<AdminCatalogSection, string> = {
  content: JSON.stringify(
    [
      {
        tiktokUrl: 'https://www.tiktok.com/@nadia.glowup/video/7713946925740854549',
        caption: 'Review jujur serum Niacinamide 10% pencerah 14 hari untuk kulit berminyak!',
        sales: 1280,
        productId: '1738327764336346660',
      },
      {
        url: 'https://www.tiktok.com/@aulia.modest/video/7713577132978556168',
        judul: 'Styling Hijab Voal Ultrafine tegak di dahi untuk kondangan',
        terjual: 940,
      },
    ],
    null,
    2
  ),
  products: JSON.stringify(
    [
      {
        id: '1738327764336346660',
        name: 'NIACELL+ 10% Niacinamide Radiance and Glow',
        shopName: 'ITS ME SKINCARE',
        price: 49340,
        commission: 9,
        unitsSold: 44731,
        salesGrowth: 130.9,
        badge: 'Trending',
        tiktokShopUrl: 'https://shop-id.tiktok.com/view/product/1738327764336346660',
      },
    ],
    null,
    2
  ),
  keywords: JSON.stringify(
    [
      {
        id: 'kw_niacell_01',
        productId: '1738327764336346660',
        keyword: 'bibit pemutih wajah niacinamide bpom',
        relevance: 'High',
        relevanceScore: 96,
        estimatedVolume: 54200,
        growth: 78.4,
        competition: 'Low',
        relatedContentCount: 215,
        demandIndex: 91,
        supplyIndex: 28,
        isLongTail: true,
        relatedKeywords: ['niacell plus', 'niacinamide glowing cepat'],
        suggestedAngles: ['Demo kemasan A vs kemasan B dan hasil pemakaian rutin'],
      },
    ],
    null,
    2
  ),
  'product-view': JSON.stringify(
    {
      product_id: '1738327764336346660',
      harga_idr: 49340,
      komisi_persen: 9,
      komisi_idr: 4441,
      total_sales: 44731,
      tren: 'naik',
      pertumbuhan_persen: 130.9,
      analisis:
        'Pertumbuhan penjualan sangat kuat (+130.9%) dengan konversi tinggi di konten edukasi & review sebelum-sesudah.',
      tingkat_keyakinan: 'tinggi',
      market: 'Indonesia',
      periode: '2026-11-30 hingga 2026-12-13',
      catatan:
        'Engagement rate belum tersedia; evaluasi konten berdasarkan performa penjualan dan relevansi video.',
      relevant_content_ids: ['vid_901', 'vid_903'],
      videos: [
        { video_id: '7713946925740854549', sales: 4657, engagement_rate: null },
        { video_id: '7713577132978556168', sales: 2212, engagement_rate: null },
      ],
    },
    null,
    2
  ),
};
