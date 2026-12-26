import {
  buildSeedCategoryNodes,
  LEGACY_CATEGORY_MIGRATION_MAP,
  resolveCategoryInTree,
  REVIEW_CATEGORY_LABEL,
  sanitizeCategoryLabel,
  TIKTOK_AUTO_CATEGORY_RULES,
} from './categories';
import { calculateKeywordGapScore } from './research-logic';
import type {
  AdminCatalogSection,
  AffiliateVideoMetric,
  CategoryNode,
  ContentItem,
  ImportSectionChoice,
  KeywordItem,
  ProductItem,
  ProductViewCatalogEntry,
} from './types';

/**
 * Tanggal kalender WIB (UTC+7) dari sebuah instant: geser +7 jam sebelum
 * mengambil bagian tanggal UTC, agar tidak terjadi off-by-one-day untuk
 * data Indonesia (mis. "2024-01-05T00:00:00+07:00" tetap 2024-01-05).
 */
function wibIsoDate(ms: number): string {
  return new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * Converts unquoted JSON integers exceeding JS safe integer precision (>15 digits)
 * into JSON string literals BEFORE JSON.parse, preventing IEEE-754 precision loss.
 */
export function quoteLargeJsonIntegers(rawJson: string): string {
  let inString = false;
  let escaped = false;
  const len = rawJson.length;
  const chunks: string[] = [];
  let lastCopied = 0;

  for (let i = 0; i < len; i += 1) {
    const ch = rawJson[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      continue;
    }

    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      const start = i;
      if (ch === '-') i += 1;
      while (i < len && rawJson[i] >= '0' && rawJson[i] <= '9') {
        i += 1;
      }
      let isFloat = false;
      if (i < len && rawJson[i] === '.') {
        isFloat = true;
        i += 1;
        while (i < len && rawJson[i] >= '0' && rawJson[i] <= '9') i += 1;
      }
      if (i < len && (rawJson[i] === 'e' || rawJson[i] === 'E')) {
        isFloat = true;
        i += 1;
        if (i < len && (rawJson[i] === '+' || rawJson[i] === '-')) i += 1;
        while (i < len && rawJson[i] >= '0' && rawJson[i] <= '9') i += 1;
      }
      const token = rawJson.slice(start, i);
      i -= 1;

      if (!isFloat && /^-?\d{16,}$/.test(token)) {
        try {
          const big = BigInt(token);
          if (
            big > BigInt(Number.MAX_SAFE_INTEGER) ||
            big < BigInt(Number.MIN_SAFE_INTEGER)
          ) {
            chunks.push(rawJson.slice(lastCopied, start));
            chunks.push(`"${token}"`);
            lastCopied = start + token.length;
          }
        } catch {
          // Leave untouched if not a valid BigInt token
        }
      }
    }
  }

  if (lastCopied === 0) return rawJson;
  chunks.push(rawJson.slice(lastCopied));
  return chunks.join('');
}

/**
 * Legacy helper kept for API compatibility; large JSON integers are now
 * converted losslessly to strings via quoteLargeJsonIntegers before parsing.
 */
export function scanUnsafeJsonIntegers(_rawJson: string): string | null {
  return null;
}

const PARENT_INHERIT_SKIP = new Set([
  'videos',
  'items',
  'data',
  'rows',
  'products',
  'keywords',
  'results',
  'records',
  'list',
  'campaign',
  'gallery',
  'creators',
  'trend',
  'relatedKeywords',
  'related_keywords',
  'suggestedAngles',
  'suggested_angles',
  'historicalData',
  'customProductView',
]);

const PV_INDICATOR_KEYS = [
  'harga_idr',
  'komisi_idr',
  'analisis',
  'analysis',
  'tingkat_keyakinan',
  'confidence',
  'relevantContentIds',
  'relevant_content_ids',
  'relevan',
  'campaign',
  'customProductView',
];

function isProductViewRecord(obj: Record<string, unknown>): boolean {
  return PV_INDICATOR_KEYS.some((k) => obj[k] !== undefined && obj[k] !== null);
}

function collectScalarParentFields(obj: Record<string, unknown>): Record<string, unknown> {
  const inherited: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (PARENT_INHERIT_SKIP.has(k)) continue;
    if (v === null || v === undefined || typeof v === 'object') continue;
    inherited[k] = v;
  }
  return inherited;
}

/**
 * Flattens arrays, wrapper objects, parent-with-videos arrays, and grouped dicts
 * (e.g. {"1737796693388133506": [...]} or {"Beauty": [...]}) into flat records
 * while keeping Product View campaign records intact.
 */
export function flattenJsonPayloadToRecords(
  payload: unknown,
  section = 'auto',
  depth = 0
): Record<string, unknown>[] {
  if (depth > 4 || payload === null || payload === undefined) return [];

  if (Array.isArray(payload)) {
    const out: Record<string, unknown>[] = [];
    for (const item of payload) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;

      if (
        Array.isArray(rec.videos) &&
        section !== 'product-view' &&
        !isProductViewRecord(rec)
      ) {
        const inherited = collectScalarParentFields(rec);
        for (const child of rec.videos) {
          if (child && typeof child === 'object' && !Array.isArray(child)) {
            out.push({ ...inherited, ...(child as Record<string, unknown>) });
          } else if (typeof child === 'string' || typeof child === 'number') {
            out.push({ ...inherited, video_id: String(child) });
          }
        }
        continue;
      }

      let unwrapped = false;
      for (const wk of ['items', 'data', 'rows', 'products', 'keywords', 'results', 'records', 'list']) {
        if (Array.isArray(rec[wk])) {
          const inherited = collectScalarParentFields(rec);
          const children = flattenJsonPayloadToRecords(rec[wk], section, depth + 1);
          for (const c of children) {
            out.push({ ...inherited, ...c });
          }
          unwrapped = true;
          break;
        }
      }
      if (!unwrapped) out.push(rec);
    }
    return out;
  }

  if (typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    const isPvObj = section === 'product-view' && isProductViewRecord(obj);

    const nonNullEntries = Object.entries(obj).filter(([, v]) => v !== undefined && v !== null);
    const groupEntries = nonNullEntries.filter(
      ([k, v]) =>
        typeof v === 'object' &&
        k !== 'campaign' &&
        k !== 'customProductView' &&
        k !== 'historicalData'
    );
    if (groupEntries.length > 0 && groupEntries.length === nonNullEntries.length) {
      const groupedOut: Record<string, unknown>[] = [];
      for (const [groupKey, groupVal] of groupEntries) {
        const trimKey = groupKey.trim();
        const groupMeta: Record<string, unknown> = /^\d{8,24}$/.test(trimKey)
          ? { product_id: trimKey }
          : trimKey
          ? { category: trimKey }
          : {};
        // Dukung {"Kategori": {"Subkategori": [...]}} tanpa menjadikan sub sebagai record.
        if (groupVal && typeof groupVal === 'object' && !Array.isArray(groupVal)) {
          const nested = groupVal as Record<string, unknown>;
          const nestedEntries = Object.entries(nested).filter(
            ([, v]) => v !== null && v !== undefined
          );
          if (
            nestedEntries.length > 0 &&
            nestedEntries.every(([, v]) => Array.isArray(v))
          ) {
            for (const [subKey, subVal] of nestedEntries) {
              const children = flattenJsonPayloadToRecords(subVal, section, depth + 1);
              for (const child of children) {
                groupedOut.push({
                  ...groupMeta,
                  ...(subKey.trim() ? { sub_category: subKey.trim() } : {}),
                  ...child,
                });
              }
            }
            continue;
          }
        }

        const children = flattenJsonPayloadToRecords(groupVal, section, depth + 1);
        for (const child of children) {
          groupedOut.push({ ...groupMeta, ...child });
        }
      }
      if (groupedOut.length > 0) return groupedOut;
    }


    if (!isPvObj) {
      for (const wk of ['items', 'data', 'rows', 'videos', 'products', 'keywords', 'results', 'records', 'list']) {
        const child = obj[wk];
        if (wk === 'videos' && isProductViewRecord(obj)) {
          return [obj];
        }
        if (Array.isArray(child)) {
          const inherited = collectScalarParentFields(obj);
          const children = flattenJsonPayloadToRecords(child, section, depth + 1);
          return Object.keys(inherited).length > 0
            ? children.map((c) => ({ ...inherited, ...c }))
            : children;
        }
        if (child && typeof child === 'object' && !Array.isArray(child)) {
          const nested = flattenJsonPayloadToRecords(child, section, depth + 1);
          if (nested.length > 0) {
            const inherited = collectScalarParentFields(obj);
            return Object.keys(inherited).length > 0
              ? nested.map((c) => ({ ...inherited, ...c }))
              : nested;
          }
        }
      }
    }

    // Grouped dict: {"<product_id or category>": [...]} or {"<pid>": {"videos": [...]}}
    return [obj];
  }

  return [];
}

export interface CategoryRule {
  category: string;
  subCategory?: string;
  visualKey: string;
  terms: string[];
}

export const TAXONOMY_CATEGORY_RULES: CategoryRule[] = TIKTOK_AUTO_CATEGORY_RULES;

export interface CategoryDecision {
  category: string;
  subCategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  visualKey: string;
  autoCategorized: boolean;
  categorySource: 'source' | 'alias' | 'rule' | 'manual' | 'review';
  categoryReason: string;
  matchedTerms: string[];
  willCreateCategory?: boolean;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesTerm(lowerText: string, term: string): boolean {
  if (term.includes(' ') || term.length >= 5) {
    return lowerText.includes(term);
  }
  const re = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(term)}(?:$|[^a-z0-9])`, 'i');
  return re.test(lowerText);
}

const SKIP_CAT_TOKENS = new Set(['auto', 'otomatis', 'general', 'all', '-', 'review', 'n/a', 'perlu tinjau']);

export function normalizeManualCategoryLabel(
  rawCat: string,
  rawSubCat?: string,
  categories?: CategoryNode[]
): {
  category: string;
  subCategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  visualKey: string;
  matched: boolean;
  willCreateCategory: boolean;
} {
  const tree = categories && categories.length > 0 ? categories : buildSeedCategoryNodes();
  const cleanMain = sanitizeCategoryLabel(rawCat ?? '');
  const cleanSub = sanitizeCategoryLabel(rawSubCat ?? '');
  const low = cleanMain.toLowerCase();

  const legacy = LEGACY_CATEGORY_MIGRATION_MAP[low];
  if (legacy?.isReview) {
    return {
      category: REVIEW_CATEGORY_LABEL,
      visualKey: 'video_skincare',
      matched: false,
      willCreateCategory: false,
    };
  }

  const lookup = resolveCategoryInTree(cleanMain, cleanSub || undefined, tree);
  if (lookup.matched) {
    const needsSubCreate = Boolean(cleanSub && !lookup.subcategoryId);
    return {
      category: lookup.category,
      subCategory: lookup.subCategory,
      categoryId: lookup.categoryId,
      subcategoryId: lookup.subcategoryId,
      visualKey: lookup.visualKey,
      matched: true,
      willCreateCategory: needsSubCreate,
    };
  }

  return {
    category: cleanMain || REVIEW_CATEGORY_LABEL,
    subCategory: cleanSub || undefined,
    visualKey: 'video_skincare',
    matched: false,
    willCreateCategory: Boolean(cleanMain && !SKIP_CAT_TOKENS.has(low)),
  };
}

/**
 * Deterministic taxonomy & free-text categorizer aligned with 28 TikTok Shop ID categories.
 * Priority: explicit category in row > batchCategory > keyword rule > 'Perlu Tinjau'.
 */
export function autoCategorizeStrict(
  text: string,
  explicitCategory?: unknown,
  batchCategory?: unknown,
  options?: {
    explicitSubCategory?: unknown;
    categories?: CategoryNode[];
  }
): CategoryDecision {
  const tree =
    options?.categories && options.categories.length > 0
      ? options.categories
      : buildSeedCategoryNodes();

  const exp = sanitizeCategoryLabel(String(explicitCategory ?? ''));
  const expLower = exp.toLowerCase();
  const rawSub = sanitizeCategoryLabel(String(options?.explicitSubCategory ?? ''));

  if (exp && !SKIP_CAT_TOKENS.has(expLower)) {
    const legacy = LEGACY_CATEGORY_MIGRATION_MAP[expLower];
    if (legacy?.isReview) {
      return {
        category: REVIEW_CATEGORY_LABEL,
        visualKey: 'video_skincare',
        autoCategorized: true,
        categorySource: 'review',
        categoryReason: `Kategori lama "${exp}" terlalu umum — wajib ditinjau ke sub/kategori spesifik.`,
        matchedTerms: [],
        willCreateCategory: false,
      };
    }

    const hit = resolveCategoryInTree(exp, rawSub || undefined, tree);
    if (hit.matched) {
      const needsSubCreate = Boolean(rawSub && !hit.subcategoryId);
      const isExact = hit.matchedBy === 'exact';
      return {
        category: hit.category,
        ...(hit.subCategory ? { subCategory: hit.subCategory } : {}),
        ...(hit.categoryId ? { categoryId: hit.categoryId } : {}),
        ...(hit.subcategoryId ? { subcategoryId: hit.subcategoryId } : {}),
        visualKey: hit.visualKey,
        autoCategorized: false,
        categorySource: isExact ? 'source' : 'alias',
        categoryReason: isExact
          ? `Kategori resmi: ${hit.category}${hit.subCategory ? ` / ${hit.subCategory}` : ''}`
          : `Normalisasi (${hit.matchedBy}) "${exp}" -> ${hit.category}${hit.subCategory ? ` / ${hit.subCategory}` : ''}`,
        matchedTerms: [],
        willCreateCategory: needsSubCreate,
      };
    }

    return {
      category: exp,
      ...(rawSub ? { subCategory: rawSub } : {}),
      visualKey: 'video_skincare',
      autoCategorized: false,
      categorySource: 'source',
      categoryReason: `Kategori baru dari sumber: ${exp} (akan dibuat dengan status pending_review).`,
      matchedTerms: [],
      willCreateCategory: true,
    };
  }

  const batchCat = sanitizeCategoryLabel(String(batchCategory ?? ''));
  const batchLower = batchCat.toLowerCase();
  if (batchCat && !SKIP_CAT_TOKENS.has(batchLower)) {
    const resolved = normalizeManualCategoryLabel(batchCat, rawSub || undefined, tree);
    if (resolved.category === REVIEW_CATEGORY_LABEL) {
      return {
        category: REVIEW_CATEGORY_LABEL,
        visualKey: 'video_skincare',
        autoCategorized: true,
        categorySource: 'review',
        categoryReason: 'Kategori batch memerlukan tinjauan spesifik.',
        matchedTerms: [],
        willCreateCategory: false,
      };
    }
    return {
      category: resolved.category,
      ...(resolved.subCategory ? { subCategory: resolved.subCategory } : {}),
      ...(resolved.categoryId ? { categoryId: resolved.categoryId } : {}),
      ...(resolved.subcategoryId ? { subcategoryId: resolved.subcategoryId } : {}),
      visualKey: resolved.visualKey,
      autoCategorized: false,
      categorySource: 'manual',
      categoryReason: `Kategori batch admin: ${resolved.category}${resolved.subCategory ? ` / ${resolved.subCategory}` : ''}`,
      matchedTerms: [],
      willCreateCategory: resolved.willCreateCategory,
    };
  }

  const lower = text.trim().toLowerCase();
  if (!lower) {
    return {
      category: REVIEW_CATEGORY_LABEL,
      ...(rawSub ? { subCategory: rawSub } : {}),
      visualKey: 'video_skincare',
      autoCategorized: true,
      categorySource: 'review',
      categoryReason: 'Teks terlalu minim untuk menentukan kategori otomatis.',
      matchedTerms: [],
      willCreateCategory: false,
    };
  }

  const byMain = new Map<
    string,
    { category: string; subCategory?: string; visualKey: string; score: number; matchedTerms: string[] }
  >();

  for (const rule of TIKTOK_AUTO_CATEGORY_RULES) {
    let score = 0;
    const matchedTerms: string[] = [];
    for (const term of rule.terms) {
      if (matchesTerm(lower, term)) {
        score += term.includes(' ') || term.length >= 6 ? 2 : 1;
        matchedTerms.push(term);
      }
    }
    if (score > 0) {
      const prev = byMain.get(rule.category);
      if (!prev || score > prev.score) {
        byMain.set(rule.category, {
          category: rule.category,
          subCategory: rule.subCategory,
          visualKey: rule.visualKey,
          score,
          matchedTerms,
        });
      }
    }
  }

  const scored = Array.from(byMain.values()).sort((a, b) => b.score - a.score);
  if (scored.length === 0) {
    return {
      category: REVIEW_CATEGORY_LABEL,
      ...(rawSub ? { subCategory: rawSub } : {}),
      visualKey: 'video_skincare',
      autoCategorized: true,
      categorySource: 'review',
      categoryReason: 'Tidak ada kata kunci kategori yang cocok — wajib ditinjau manual.',
      matchedTerms: [],
      willCreateCategory: false,
    };
  }

  const top = scored[0];
  const second = scored[1];

  if (second && top.score === second.score) {
    return {
      category: REVIEW_CATEGORY_LABEL,
      ...(rawSub ? { subCategory: rawSub } : {}),
      visualKey: top.visualKey,
      autoCategorized: true,
      categorySource: 'review',
      categoryReason: `Skor kategori seri antara "${top.category}" (${top.score}) dan "${second.category}" (${second.score}).`,
      matchedTerms: [...top.matchedTerms, ...second.matchedTerms],
      willCreateCategory: false,
    };
  }

  if (second && top.score - second.score === 1 && top.score <= 2) {
    return {
      category: REVIEW_CATEGORY_LABEL,
      ...(rawSub ? { subCategory: rawSub } : {}),
      visualKey: top.visualKey,
      autoCategorized: true,
      categorySource: 'review',
      categoryReason: `Kecocokan lemah/ambigu antara "${top.category}" (${top.score}) dan "${second.category}" (${second.score}).`,
      matchedTerms: [...top.matchedTerms, ...second.matchedTerms],
      willCreateCategory: false,
    };
  }

  const hit = resolveCategoryInTree(top.category, rawSub || top.subCategory, tree);
  return {
    category: hit.category,
    ...(hit.subCategory ? { subCategory: hit.subCategory } : {}),
    ...(hit.categoryId ? { categoryId: hit.categoryId } : {}),
    ...(hit.subcategoryId ? { subcategoryId: hit.subcategoryId } : {}),
    visualKey: hit.visualKey || top.visualKey,
    autoCategorized: true,
    categorySource: 'rule',
    categoryReason: `Skor ${top.score} dari kata kunci: ${top.matchedTerms.slice(0, 4).join(', ')}`,
    matchedTerms: top.matchedTerms,
    willCreateCategory: Boolean(rawSub && !hit.subcategoryId),
  };
}

export type NumberParseResult =
  | { ok: true; value: number | null }
  | { ok: false; error: string };

const FOREIGN_CURRENCY_RE =
  /(?:\$|USD|MYR|\bRM\b|SGD|EUR|€|£|GBP|¥|JPY|CNY|฿|THB|PHP|VND)/i;

export function parseIndonesianNumber(
  raw: unknown,
  options?: {
    allowPercent?: boolean;
    allowNegative?: boolean;
    integer?: boolean;
    fieldLabel?: string;
  }
): NumberParseResult {
  const label = options?.fieldLabel ?? 'nilai';
  if (raw === null || raw === undefined) return { ok: true, value: null };
  if (typeof raw === 'boolean') {
    return { ok: false, error: `${label}: nilai boolean bukan angka valid.` };
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      return { ok: false, error: `${label}: angka tidak terhingga / NaN.` };
    }
    if (!options?.allowNegative && raw < 0) {
      return { ok: false, error: `${label}: nilai tidak boleh negatif (${raw}).` };
    }
    return { ok: true, value: options?.integer ? Math.round(raw) : raw };
  }

  const trimmed = String(raw).trim();
  if (!trimmed || ['-', '—', 'n/a', 'na', 'null', 'none'].includes(trimmed.toLowerCase())) {
    return { ok: true, value: null };
  }

  if (FOREIGN_CURRENCY_RE.test(trimmed)) {
    return {
      ok: false,
      error: `${label}: mata uang asing tidak didukung ("${trimmed}"); gunakan IDR / Rp.`,
    };
  }

  let cleaned = trimmed.replace(/^Rp\.?\s*/i, '').replace(/\s*IDR$/i, '').trim();
  if (options?.allowPercent) {
    cleaned = cleaned.replace(/%$/, '').trim();
  } else if (cleaned.endsWith('%')) {
    cleaned = cleaned.slice(0, -1).trim();
  }

  const compactMatch = cleaned.match(
    /^([+-]?\d+(?:[.,]\d+)?)\s*(jt|juta|m|rb|ribu|k|b|miliar|milyar)$/i
  );
  if (compactMatch) {
    // "1.500 jt" berarti 1.500 juta: kelompok titik 3 digit = pemisah ribuan, bukan desimal.
    const compactBase = /^[+-]?\d{1,3}(\.\d{3})+$/.test(compactMatch[1])
      ? compactMatch[1].replace(/\./g, '')
      : compactMatch[1];
    const base = Number(compactBase.replace(',', '.'));
    if (!Number.isFinite(base)) {
      return { ok: false, error: `${label}: format angka ringkas tidak valid ("${trimmed}").` };
    }
    const unit = compactMatch[2].toLowerCase();
    let mult = 1;
    if (unit === 'k' || unit === 'rb' || unit === 'ribu') mult = 1_000;
    else if (unit === 'm' || unit === 'jt' || unit === 'juta') mult = 1_000_000;
    else if (unit === 'b' || unit === 'miliar' || unit === 'milyar') mult = 1_000_000_000;
    const out = base * mult;
    if (!options?.allowNegative && out < 0) {
      return { ok: false, error: `${label}: nilai tidak boleh negatif ("${trimmed}").` };
    }
    return { ok: true, value: options?.integer ? Math.round(out) : out };
  }

  // Strip inner whitespace
  let numStr = cleaned.replace(/\s+/g, '');
  // Indonesian thousands separator: 129.000 or 1.250.000
  if (/^[+-]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(numStr)) {
    numStr = numStr.replace(/\./g, '').replace(',', '.');
  } else if (/^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(numStr)) {
    // US thousands separator: 129,000.50
    numStr = numStr.replace(/,/g, '');
  } else if (/^[+-]?\d+,\d+$/.test(numStr)) {
    // Indonesian decimal comma: 12,5
    numStr = numStr.replace(',', '.');
  } else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(numStr)) {
    numStr = numStr.replace(/\./g, '');
  }

  if (!/^[+-]?\d+(?:\.\d+)?$/.test(numStr)) {
    return {
      ok: false,
      error: `${label}: format angka tidak valid ("${trimmed}").`,
    };
  }

  const parsed = Number(numStr);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: `${label}: angka tidak valid ("${trimmed}").` };
  }
  if (!options?.allowNegative && parsed < 0) {
    return { ok: false, error: `${label}: nilai tidak boleh negatif ("${trimmed}").` };
  }
  return { ok: true, value: options?.integer ? Math.round(parsed) : parsed };
}

/**
 * Parser rentang harga Indonesia: "Rp 22.500 - Rp 73.100" -> {min,max}.
 * Titik = ribuan, koma = desimal. Simbol mata uang asing = error.
 */
export function parseIndonesianPriceRange(
  raw: unknown
):
  | { ok: true; min: number | null; max: number | null; error?: string }
  | { ok: false; error: string } {
  if (raw === null || raw === undefined) return { ok: true, min: null, max: null };
  const text = String(raw).trim();
  if (!text) return { ok: true, min: null, max: null };
  if (FOREIGN_CURRENCY_RE.test(text)) {
    return { ok: false, error: `Mata uang asing tidak didukung ("${text}"); gunakan Rupiah.` };
  }

  const parts = text.split(/\s*(?:-|–|—|s\.?d\.?|sampai|to)\s*/i).filter((p) => p.trim());
  if (parts.length === 2) {
    const a = parseIndonesianNumber(parts[0], { integer: true, fieldLabel: 'Harga minimum' });
    const b = parseIndonesianNumber(parts[1], { integer: true, fieldLabel: 'Harga maksimum' });
    if (!a.ok) return { ok: false, error: a.error };
    if (!b.ok) return { ok: false, error: b.error };
    return { ok: true, min: a.value ?? null, max: b.value ?? null };
  }

  const single = parseIndonesianNumber(text, { integer: true, fieldLabel: 'Harga' });
  if (!single.ok) return { ok: false, error: single.error };
  return { ok: true, min: single.value ?? null, max: single.value ?? null };
}

export function validatePriceFloor(price: number | null): string | null {
  if (price === null) return null;
  if (price < 100) return `Harga terlalu kecil (Rp ${price}); minimum Rp 100.`;
  if (price > 500_000_000) return null;
  return null;
}

export function priceWarning(price: number | null): string | null {
  if (price !== null && price > 500_000_000) {
    return `Harga di atas Rp 500 juta (Rp ${price}) — periksa kembali satuan.`;
  }
  return null;
}

export function gmvPerUnitWarning(
  estimatedGmv: number | null,
  sales: number | null,
  priceMin: number | null,
  priceMax: number | null
): string | null {
  if (!estimatedGmv || !sales || sales <= 0 || priceMin === null || priceMax === null) {
    return null;
  }
  const perUnit = estimatedGmv / sales;
  const lower = priceMin * 0.5;
  const upper = priceMax * 1.5;
  if (perUnit < lower || perUnit > upper) {
    return `GMV per unit (Rp ${Math.round(perUnit)}) tidak sesuai kisaran harga produk (Rp ${priceMin} - Rp ${priceMax}).`;
  }
  return null;
}

export function gmvSalesConsistencyWarning(
  estimatedGmv: number | null,
  sales: number | null
): string | null {
  if ((sales === null || sales === 0) && estimatedGmv !== null && estimatedGmv > 0) {
    return 'Sales = 0 tetapi GMV > 0 — periksa kembali data penjualan.';
  }
  return null;
}

export function gmvPerThousandViewsWarning(
  estimatedGmv: number | null,
  views: number | null
): string | null {
  if (!estimatedGmv || !views || views <= 0) return null;
  const perThousand = (estimatedGmv / views) * 1000;
  if (perThousand > 5_000_000) {
    return `GMV per 1.000 tayangan sangat tinggi (Rp ${Math.round(perThousand)}) — kemungkinan outlier.`;
  }
  return null;
}

export function extractProductIdStrict(raw: unknown): {
  id: string;
  error?: string;
} {
  if (raw === null || raw === undefined || raw === '') return { id: '' };
  const s = String(raw).trim();
  if (!s) return { id: '' };
  if (/e\+/i.test(s) || /^\d+\.\d+$/.test(s)) {
    return {
      id: '',
      error: `ID produk kehilangan presisi atau memakai notasi ilmiah ("${s}"); kirim sebagai teks/string utuh.`,
    };
  }
  if (/^\d{8,24}$/.test(s)) return { id: s };
  const match = s.match(
    /(?:product_id|item_id|pdp_id)=(\d{8,24})|\/(?:pdp|view)\/product\/(\d{8,24})|\/pdp\/(\d{8,24})/i
  );
  if (match) return { id: match[1] || match[2] || match[3] || '' };
  const fallback = s.match(/\b(\d{12,24})\b/);
  return { id: fallback?.[1] ?? '' };
}

export function extractVideoIdStrict(raw: unknown): {
  id: string;
  error?: string;
} {
  if (raw === null || raw === undefined || raw === '') return { id: '' };
  const s = String(raw).trim();
  if (!s) return { id: '' };
  if (/e\+/i.test(s)) {
    return {
      id: '',
      error: `ID video memakai notasi ilmiah ("${s}"); kirim sebagai teks utuh.`,
    };
  }
  const urlMatch =
    s.match(/\/(?:video|photo)\/(\d{8,24})/i) ??
    s.match(/[?&](?:item_id|video_id|aweme_id)=(\d{8,24})/i);
  if (urlMatch) return { id: urlMatch[1] };
  if (/^\d{8,24}$/.test(s)) return { id: s };
  if (/^vid_[a-zA-Z0-9_-]+$/.test(s)) return { id: s };
  return { id: '' };
}

export function isValidHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function normalizeDateString(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: true, value: wibIsoDate(Date.now()) };
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const dt = Date.parse(s.slice(0, 10));
    if (Number.isNaN(dt)) {
      return { ok: false, error: `Tanggal tidak valid ("${s}").` };
    }
    return { ok: true, value: s.slice(0, 10) };
  }
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return {
        ok: true,
        value: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      };
    }
  }
  const parsed = Date.parse(s);
  if (Number.isNaN(parsed)) {
    return { ok: false, error: `Format tanggal tidak valid ("${s}").` };
  }
  return { ok: true, value: wibIsoDate(parsed) };
}

function parseDurationSeconds(durationStr: string): number | null {
  const m = durationStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Math.max(1, Number(m[1]) * 60 + Number(m[2]));
}

function formatDuration(sec: number): string {
  const s = Math.max(1, Math.round(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function isNonEmpty(val: unknown): boolean {
  return val !== undefined && val !== null && String(val).trim() !== '';
}

/**
 * Unpack quick-paste positional columns (col_1, col_2...) when user explicitly
 * picked or detected a section on headerless pipe/TSV lines.
 */
export function expandPositionalRow(
  mapped: Record<string, unknown>,
  targetSection: AdminCatalogSection | 'REVIEW'
): Record<string, unknown> {
  const hasPositional = Object.keys(mapped).some((k) => /^col_\d+$/.test(k));
  if (!hasPositional) return mapped;

  const out = { ...mapped };
  const parts = Object.entries(mapped)
    .filter(([k]) => /^col_\d+$/.test(k))
    .sort((a, b) => Number(a[0].slice(4)) - Number(b[0].slice(4)))
    .map(([, v]) => String(v ?? '').trim())
    .filter(Boolean);

  if (targetSection === 'content') {
    for (const p of parts) {
      if (p.toLowerCase().includes('tiktok.com') && !out.tiktokUrl) {
        out.tiktokUrl = p;
      } else if (/^@/.test(p) && !out.creatorHandle) {
        out.creatorHandle = p;
      } else if (/^\d{8,24}$/.test(p) && !out.productId) {
        out.productId = p;
      } else if (!out.caption && !/^[\d.,kmbKMBjtRB%]+$/.test(p)) {
        out.caption = p;
      } else if (out.sales === undefined && /^[\d.,kmbKMBjtRB]+$/.test(p)) {
        out.sales = p;
      }
    }
  } else if (targetSection === 'products') {
    for (const p of parts) {
      const pid = extractProductIdStrict(p);
      if (pid.id && !out.productId && !out.id) {
        out.productId = pid.id;
      } else if (/tokopedia\.com|tiktok\.com/i.test(p) && !out.tiktokShopUrl) {
        out.tiktokShopUrl = p;
      } else if (!out.name && !/^[Rp$\d.,%+\s-]+$/i.test(p)) {
        out.name = p;
      } else if (out.price === undefined && /\d/.test(p) && !p.includes('%')) {
        out.price = p;
      } else if (out.commission === undefined && p.includes('%')) {
        out.commission = p;
      } else if (out.unitsSold === undefined && /\d/.test(p)) {
        out.unitsSold = p;
      }
    }
  } else if (targetSection === 'keywords') {
    if (parts[0] && !out.keyword) out.keyword = parts[0];
    if (parts[1]) {
      if (/^\d{8,24}$/.test(parts[1]) && !out.productId) out.productId = parts[1];
      else if (out.estimatedVolume === undefined) out.estimatedVolume = parts[1];
    }
    if (parts[2] && out.estimatedVolume === undefined) out.estimatedVolume = parts[2];
  } else if (targetSection === 'product-view') {
    if (parts[0] && !out.productId) out.productId = parts[0];
    if (parts[1] && out.price === undefined) out.price = parts[1];
    if (parts[2] && out.commission === undefined) out.commission = parts[2];
    if (parts[3] && out.sales === undefined) out.sales = parts[3];
  }

  return out;
}

export interface SectionDetectionResult {
  section: AdminCatalogSection | 'REVIEW';
  reason: string;
}

export function detectSectionForRow(
  mapped: Record<string, unknown>,
  batchSectionChoice: ImportSectionChoice,
  perRowOverride?: AdminCatalogSection
): SectionDetectionResult {
  if (perRowOverride) {
    return {
      section: perRowOverride,
      reason: `Dipilih manual admin per baris: ${perRowOverride}`,
    };
  }

  const rowSectionHint = String(mapped.sectionHint ?? '').trim().toLowerCase();
  if (
    rowSectionHint === 'content' ||
    rowSectionHint === 'products' ||
    rowSectionHint === 'keywords' ||
    rowSectionHint === 'product-view'
  ) {
    return {
      section: rowSectionHint,
      reason: `Dari kolom section baris: ${rowSectionHint}`,
    };
  }

  if (batchSectionChoice !== 'auto') {
    return {
      section: batchSectionChoice,
      reason: `Dipilih pada level batch: ${batchSectionChoice}`,
    };
  }

  const tiktokUrl = String(mapped.tiktokUrl ?? '').trim().toLowerCase();
  const shopUrl = String(mapped.tiktokShopUrl ?? '').trim().toLowerCase();
  const hasVideoUrl = /tiktok\.com\/.*\/(?:video|photo)\/\d+/i.test(tiktokUrl) ||
    tiktokUrl.includes('vt.tiktok.com') ||
    tiktokUrl.includes('vm.tiktok.com');
  const hasShopUrl = shopUrl.includes('shop') || shopUrl.includes('tokopedia') || shopUrl.includes('/pdp/');
  const hasCreator = isNonEmpty(mapped.creatorHandle);
  const hasCaption = isNonEmpty(mapped.caption);
  const hasName = isNonEmpty(mapped.name);
  const hasShop = isNonEmpty(mapped.shopName);
  const hasKeyword = isNonEmpty(mapped.keyword);
  const hasProductId = isNonEmpty(mapped.productId) || isNonEmpty(mapped.id);

  const hasPvSignals =
    Boolean(mapped.campaign && typeof mapped.campaign === 'object') ||
    Array.isArray(mapped.videos) ||
    isNonEmpty(mapped.relevantContentIds) ||
    isNonEmpty(mapped.analisis) ||
    isNonEmpty(mapped.tingkat_keyakinan) ||
    isNonEmpty(mapped.komisi_idr) ||
    isNonEmpty(mapped.tren);

  const hasPartialVideoSignals =
    (Boolean(mapped._hasVideoIdSource) ||
      (isNonEmpty(mapped.id) &&
        isNonEmpty(mapped.productId) &&
        (isNonEmpty(mapped.sales) || isNonEmpty(mapped.estimatedGmv)) &&
        !isNonEmpty(mapped.price))) &&
    !hasName &&
    !hasKeyword &&
    !hasPvSignals;

  const hasContentSignals =
    hasVideoUrl ||
    hasCreator ||
    hasPartialVideoSignals ||
    (hasCaption &&
      (isNonEmpty(mapped.views) ||
        isNonEmpty(mapped.likes) ||
        isNonEmpty(mapped.comments) ||
        isNonEmpty(mapped.shares) ||
        isNonEmpty(mapped.duration) ||
        isNonEmpty(mapped.engagementRate)));

  const hasProductSignals =
    (hasName || hasShop || hasShopUrl) &&
    (isNonEmpty(mapped.price) ||
      isNonEmpty(mapped.commission) ||
      isNonEmpty(mapped.unitsSold) ||
      hasName);

  const hasKeywordSignals =
    hasKeyword &&
    (isNonEmpty(mapped.estimatedVolume) ||
      isNonEmpty(mapped.demandIndex) ||
      isNonEmpty(mapped.supplyIndex) ||
      isNonEmpty(mapped.competition) ||
      isNonEmpty(mapped.keywordGapScore) ||
      isNonEmpty(mapped.isLongTail) ||
      (!hasCaption && !hasName));

  // Ambiguous simultaneous primary markers (e.g., keyword + video URL in same row)
  if (hasKeywordSignals && hasContentSignals) {
    return {
      section: 'REVIEW',
      reason: 'Baris memiliki sinyal ganda (Kata Kunci sekaligus Video Konten) — perlu konfirmasi section.',
    };
  }

  if (hasPvSignals && hasProductId && !hasName && !hasCaption) {
    return {
      section: 'product-view',
      reason: 'Terdeteksi Product View (product_id + analitik/video campaign).',
    };
  }

  if (hasContentSignals) {
    return {
      section: 'content',
      reason: hasVideoUrl
        ? 'Terdeteksi URL video/foto TikTok atau metadata kreator.'
        : hasPartialVideoSignals
        ? 'Terdeteksi data performa video affiliate (video_id + produk/sales/GMV).'
        : 'Terdeteksi caption dan metrik tayangan/interaksi konten.',
    };
  }

  if (hasKeywordSignals) {
    return {
      section: 'keywords',
      reason: 'Terdeteksi kolom kata kunci / metrik riset pencarian.',
    };
  }

  if (hasProductSignals && !hasPvSignals) {
    return {
      section: 'products',
      reason: 'Terdeteksi nama/toko/harga produk TikTok Shop.',
    };
  }

  if (hasPvSignals && hasProductId) {
    return {
      section: 'product-view',
      reason: 'Terdeteksi sinyal campaign Product View.',
    };
  }

  // Bare productId or bare shop URL without context -> REVIEW
  if (hasProductId || hasShopUrl || tiktokUrl) {
    return {
      section: 'REVIEW',
      reason:
        'Baris hanya berisi ID/URL tanpa konteks lengkap (Produk vs Product View vs Konten) — silakan pilih section.',
    };
  }

  return {
    section: 'REVIEW',
    reason: 'Tujuan baris (section) tidak dapat dikenali secara otomatis.',
  };
}

export type NormalizedRowResult =
  | {
      ok: true;
      section: AdminCatalogSection;
      identityKey: string;
      normalized: ContentItem | ProductItem | KeywordItem | ProductViewCatalogEntry;
      categoryDecision: CategoryDecision;
      warnings: string[];
    }
  | {
      ok: false;
      errors: string[];
      categoryDecision: CategoryDecision;
    };

export function normalizeMappedRow(
  section: AdminCatalogSection,
  rawMapped: Record<string, unknown>,
  options?: {
    manualCategoryOverride?: string;
    batchCategory?: string;
    batchSubCategory?: string;
    rowIndex?: number;
    categories?: CategoryNode[];
  }
): NormalizedRowResult {
  const row = expandPositionalRow(rawMapped, section);
  const extraData =
    rawMapped._extra && typeof rawMapped._extra === 'object' && !Array.isArray(rawMapped._extra)
      ? (rawMapped._extra as Record<string, unknown>)
      : undefined;
  const subCatValue = String(row.subcategory ?? options?.batchSubCategory ?? '').trim() || undefined;
  const errors: string[] = [];
  const warnings: string[] = [];
  const today = wibIsoDate(Date.now());

  const buildManualCategoryDecision = (cat: string): CategoryDecision => {
    const resolved = normalizeManualCategoryLabel(cat, subCatValue, options?.categories);
    return {
      category: resolved.category,
      ...(resolved.subCategory ? { subCategory: resolved.subCategory } : {}),
      ...(resolved.categoryId ? { categoryId: resolved.categoryId } : {}),
      ...(resolved.subcategoryId ? { subcategoryId: resolved.subcategoryId } : {}),
      visualKey: resolved.visualKey,
      autoCategorized: false,
      categorySource: 'manual',
      categoryReason: `Ditetapkan manual admin: ${resolved.category}`,
      matchedTerms: [],
      willCreateCategory: resolved.willCreateCategory,
    };
  };

  if (section === 'content') {
    const rawUrl = String(row.tiktokUrl ?? row.tiktokShopUrl ?? '').trim();
    if (rawUrl && !isValidHttpsUrl(rawUrl)) {
      errors.push('URL TikTok wajib menggunakan format https:// yang valid.');
    }

    const vidRes = extractVideoIdStrict(row.id ?? rawUrl);
    if (vidRes.error) errors.push(vidRes.error);

    const pidRes = extractProductIdStrict(row.productId ?? row.tiktokShopUrl);
    if (pidRes.error) errors.push(pidRes.error);

    const rawCaption = String(row.caption ?? row.name ?? '').trim();
    if (!rawCaption && !rawUrl && !vidRes.id) {
      errors.push('Konten wajib memiliki minimal video_id, URL TikTok, atau caption.');
    }
    if (!vidRes.id && !rawUrl) {
      errors.push('Konten wajib memiliki video_id atau URL TikTok untuk identitas unik.');
    }

    let creator = String(row.creatorHandle ?? '').trim();
    if (creator.toLowerCase() === '@creator.id') creator = '';
    if (creator && !creator.startsWith('@')) creator = `@${creator}`;

    const viewsRes = parseIndonesianNumber(row.views, { integer: true, fieldLabel: 'Views' });
    const likesRes = parseIndonesianNumber(row.likes, { integer: true, fieldLabel: 'Likes' });
    const commentsRes = parseIndonesianNumber(row.comments, { integer: true, fieldLabel: 'Comments' });
    const sharesRes = parseIndonesianNumber(row.shares, { integer: true, fieldLabel: 'Shares' });
    const salesRes = parseIndonesianNumber(row.sales ?? row.unitsSold, { integer: true, fieldLabel: 'Sales' });
    const gmvRes = parseIndonesianNumber(row.estimatedGmv, { integer: true, fieldLabel: 'Estimated GMV' });
    const erRes = parseIndonesianNumber(row.engagementRate, { allowPercent: true, fieldLabel: 'Engagement Rate' });
    const durSecRes = parseIndonesianNumber(row.durationSeconds, { integer: true, fieldLabel: 'Duration Seconds' });
    const unitPriceRes = parseIndonesianNumber(row.price, { integer: true, fieldLabel: 'Price' });
    const commRes = parseIndonesianNumber(row.commission, { allowPercent: true, fieldLabel: 'Komisi (%)' });

    for (const r of [viewsRes, likesRes, commentsRes, sharesRes, salesRes, gmvRes, erRes, durSecRes, unitPriceRes, commRes]) {
      if (!r.ok) errors.push(r.error);
    }
    if (commRes.ok && commRes.value !== null && (commRes.value < 0 || commRes.value > 100)) {
      errors.push(`Komisi (%) harus 0–100 (ditemukan ${commRes.value}).`);
    }

    const pubRes = normalizeDateString(row.publishedAt);
    if (!pubRes.ok) errors.push(pubRes.error);

    const textForCat = `${rawCaption} ${String(row.description ?? '')}`.trim();
    const categoryDecision = options?.manualCategoryOverride
      ? buildManualCategoryDecision(options.manualCategoryOverride)
      : autoCategorizeStrict(textForCat, row.category, options?.batchCategory, {
          explicitSubCategory: subCatValue,
          categories: options?.categories,
        });

    if (errors.length > 0) {
      return { ok: false, errors, categoryDecision };
    }

    const views = viewsRes.ok && viewsRes.value !== null ? viewsRes.value : null;
    const likes = likesRes.ok && likesRes.value !== null ? likesRes.value : null;
    const comments = commentsRes.ok && commentsRes.value !== null ? commentsRes.value : null;
    const shares = sharesRes.ok && sharesRes.value !== null ? sharesRes.value : null;
    const sales = salesRes.ok && salesRes.value !== null ? salesRes.value : null;
    const unitPrice = unitPriceRes.ok ? unitPriceRes.value : null;

    let estimatedGmv: number | null = gmvRes.ok ? gmvRes.value : null;
    if (
      estimatedGmv === null &&
      sales !== null &&
      sales > 0 &&
      unitPrice !== null &&
      unitPrice > 0
    ) {
      estimatedGmv = sales * unitPrice;
    }

    let engagementRate: number | null = erRes.ok ? erRes.value : null;
    if (
      engagementRate === null &&
      views !== null &&
      views > 0 &&
      ((likes ?? 0) > 0 || (comments ?? 0) > 0 || (shares ?? 0) > 0)
    ) {
      engagementRate = Number(
        ((((likes ?? 0) + (comments ?? 0) + (shares ?? 0)) / views) * 100).toFixed(2)
      );
    }

    const durRaw = String(row.duration ?? '').trim();
    const parsedDurFromText = durRaw ? parseDurationSeconds(durRaw) : null;
    const durationSeconds =
      durSecRes.ok && durSecRes.value !== null && durSecRes.value > 0
        ? durSecRes.value
        : parsedDurFromText ?? 30;
    const duration = durRaw || formatDuration(durationSeconds);

    const id = vidRes.id;
    const numId = id.replace(/[^0-9]/g, '') || id;
    const tiktokUrl =
      rawUrl ||
      (creator
        ? `https://www.tiktok.com/@${creator.replace(/^@/, '')}/video/${numId}`
        : `https://www.tiktok.com/video/${numId}`);

    const rawType = String(row.type ?? '').trim().toLowerCase();
    const type: 'video' | 'photo' =
      rawType === 'photo' || tiktokUrl.toLowerCase().includes('/photo/') ? 'photo' : 'video';

    const rawLabel = String(row.label ?? '').trim().toUpperCase();
    const label = rawLabel === 'AD' || rawLabel === 'AI' ? rawLabel : null;

    const rawIsAd = row.isAd;
    const isAd =
      rawIsAd === true ||
      String(rawIsAd ?? '').trim().toLowerCase() === 'true' ||
      String(rawIsAd ?? '').trim().toLowerCase() === 'ya' ||
      label === 'AD';

    const rawSaleStatus = String(row.saleStatus ?? '').trim().toLowerCase();
    const saleStatus: ContentItem['saleStatus'] =
      rawSaleStatus === 'aktif' || rawSaleStatus === 'active'
        ? 'aktif'
        : rawSaleStatus === 'nonaktif' || rawSaleStatus === 'inactive'
          ? 'nonaktif'
          : 'tidak_diketahui';

    const postedRes = row.postedAt ? normalizeDateString(row.postedAt) : null;
    if (postedRes && !postedRes.ok) warnings.push(postedRes.error);

    const rawSource = String(row.source ?? '').trim();
    const source: ContentItem['source'] =
      rawSource === 'Official Brand' || rawSource === 'TikTok Shop Live'
        ? rawSource
        : 'Creator Affiliate';

    const img = String(row.image ?? '').trim() || undefined;
    if (img && !isValidHttpsUrl(img) && !img.startsWith('/images/')) {
      warnings.push('URL thumbnail diabaikan karena bukan https://.');
    }

    const isPartial = !rawCaption || !creator || views === null;
    const caption = rawCaption || `Video TikTok Affiliate #${id}`;
    const commission = commRes.ok && commRes.value !== null ? commRes.value : undefined;

    const resolvedSub = categoryDecision.subCategory || subCatValue;
    const item: ContentItem = {
      id,
      type,
      caption,
      creatorHandle: creator,
      publishedAt: pubRes.ok ? pubRes.value : today,
      duration,
      durationSeconds,
      label,
      isAd,
      saleStatus,
      ...(postedRes && postedRes.ok ? { postedAt: postedRes.value } : {}),
      source,
      category: categoryDecision.category,
      ...(categoryDecision.categoryId ? { categoryId: categoryDecision.categoryId } : {}),
      ...(resolvedSub ? { subCategory: resolvedSub } : {}),
      ...(categoryDecision.subcategoryId ? { subcategoryId: categoryDecision.subcategoryId } : {}),
      views,
      likes,
      comments,
      shares,
      engagementRate,
      sales,
      estimatedGmv,
      productId: pidRes.id,
      ...(commission !== undefined ? { commission } : {}),
      ...(img && (isValidHttpsUrl(img) || img.startsWith('/images/'))
        ? {
            image: img,
            thumbnailStatus: 'pending' as const,
            thumbnailSource: 'url' as const,
          }
        : { thumbnailStatus: 'missing' as const }),
      visualKey: categoryDecision.visualKey,
      tiktokUrl,
      autoCategorized: categoryDecision.autoCategorized,
      categoryReason: categoryDecision.categoryReason,
      categorySource: categoryDecision.categorySource,
      shopVerified: false,
      validationStatus: isPartial ? 'partial' : 'manual',
      ...(extraData ? { extra: extraData } : {}),
      updatedAt: new Date().toISOString(),
    };

    return {
      ok: true,
      section: 'content',
      identityKey: `content:${id}`,
      normalized: item,
      categoryDecision,
      warnings,
    };
  }

  if (section === 'products') {
    const pidRes = extractProductIdStrict(row.productId ?? row.id ?? row.tiktokShopUrl);
    if (pidRes.error) errors.push(pidRes.error);
    if (!pidRes.id) {
      errors.push('Produk wajib memiliki Product ID numerik valid (8–24 digit).');
    }

    const name = String(row.name ?? row.caption ?? '').trim();
    if (!name) {
      errors.push('Nama produk wajib diisi.');
    }

    const shopUrl = String(row.tiktokShopUrl ?? '').trim();
    if (shopUrl && !isValidHttpsUrl(shopUrl)) {
      errors.push('URL TikTok Shop wajib berupa tautan https:// valid.');
    }

    const priceRangeRes =
      row.priceMin !== undefined || row.priceMax !== undefined || /(?:-|–|—|sampai|\bsd\b)/i.test(String(row.price ?? ''))
        ? parseIndonesianPriceRange(
            row.priceMin !== undefined || row.priceMax !== undefined
              ? `${String(row.priceMin ?? '')} - ${String(row.priceMax ?? '')}`
              : row.price
          )
        : null;
    // Saat kolom harga memuat rentang ("Rp 22.500 - Rp 73.100") dan rentang valid,
    // harga skalar tidak diwajibkan — baris rentang tidak lagi ditolak
    // sebagai "format angka tidak valid".
    const priceHasRangeSyntax = /(?:-|–|—|sampai|\bsd\b)/i.test(String(row.price ?? ''));
    const priceRes = priceHasRangeSyntax
      ? ({ ok: true as const, value: null as number | null })
      : parseIndonesianNumber(row.price, { integer: true, fieldLabel: 'Harga' });
    const priceMinRes = parseIndonesianNumber(row.priceMin, { integer: true, fieldLabel: 'Harga minimum' });
    const priceMaxRes = parseIndonesianNumber(row.priceMax, { integer: true, fieldLabel: 'Harga maksimum' });
    const commRes = parseIndonesianNumber(row.commission, { allowPercent: true, fieldLabel: 'Komisi' });
    const viewsRes = parseIndonesianNumber(row.views, { integer: true, fieldLabel: 'Views' });
    const soldRes = parseIndonesianNumber(row.unitsSold ?? row.sales, { integer: true, fieldLabel: 'Terjual' });
    const gmvRes = parseIndonesianNumber(row.estimatedGmv, { integer: true, fieldLabel: 'Estimated GMV' });
    const growthRes = parseIndonesianNumber(row.salesGrowth ?? row.growth, {
      allowPercent: true,
      allowNegative: true,
      fieldLabel: 'Pertumbuhan',
    });
    const ratingRes = parseIndonesianNumber(row.rating, { fieldLabel: 'Rating' });
    const cvrRes = parseIndonesianNumber(row.conversionRate, { allowPercent: true, fieldLabel: 'Conversion Rate' });
    const creatorsRes = parseIndonesianNumber(row.affiliateCreators, { integer: true, fieldLabel: 'Affiliate Creators' });
    const rankRes = parseIndonesianNumber(row.trendingRank, { integer: true, fieldLabel: 'Trending Rank' });

    for (const r of [priceRes, priceMinRes, priceMaxRes, commRes, viewsRes, soldRes, gmvRes, growthRes, ratingRes, cvrRes, creatorsRes, rankRes]) {
      if (!r.ok) errors.push(r.error);
    }
    if (priceRangeRes && !priceRangeRes.ok) errors.push(priceRangeRes.error);

    if (ratingRes.ok && ratingRes.value !== null && (ratingRes.value < 0 || ratingRes.value > 5)) {
      errors.push(`Rating harus 0–5 (ditemukan ${ratingRes.value}).`);
    }
    if (commRes.ok && commRes.value !== null && (commRes.value < 0 || commRes.value > 100)) {
      errors.push(`Komisi (%) harus 0–100 (ditemukan ${commRes.value}).`);
    }

    const addedRes = normalizeDateString(row.addedAt ?? row.publishedAt);
    if (!addedRes.ok) errors.push(addedRes.error);

    const textForCat = `${name} ${String(row.subcategory ?? '')} ${String(row.description ?? '')}`;
    const categoryDecision = options?.manualCategoryOverride
      ? buildManualCategoryDecision(options.manualCategoryOverride)
      : autoCategorizeStrict(textForCat, row.category, options?.batchCategory, {
          explicitSubCategory: subCatValue,
          categories: options?.categories,
        });

    if (errors.length > 0) {
      return { ok: false, errors, categoryDecision };
    }

    let price = priceRes.ok ? priceRes.value : null;
    let priceMin = priceMinRes.ok ? priceMinRes.value : null;
    let priceMax = priceMaxRes.ok ? priceMaxRes.value : null;
    if (priceRangeRes?.ok) {
      if (priceMin === null) priceMin = priceRangeRes.min;
      if (priceMax === null) priceMax = priceRangeRes.max;
      if (price === null && priceMin !== null && priceMax !== null && priceMin === priceMax) {
        price = priceMin;
      }
    }
    if (price !== null) {
      const floorError = validatePriceFloor(price);
      if (floorError) errors.push(floorError);
      const warnPrice = priceWarning(price);
      if (warnPrice) warnings.push(warnPrice);
    }
    if (priceMin !== null && priceMax !== null && priceMin > priceMax) {
      errors.push('Harga minimum tidak boleh lebih besar dari harga maksimum.');
    }
    const unitsSold = soldRes.ok ? soldRes.value : null;
    let estimatedGmv = gmvRes.ok ? gmvRes.value : null;
    if (estimatedGmv === null && price !== null && unitsSold !== null) {
      estimatedGmv = price * unitsSold;
    }

    const img = String(row.image ?? '').trim() || undefined;
    const safeImg = img && (isValidHttpsUrl(img) || img.startsWith('/images/')) ? img : undefined;
    const rawBadge = String(row.badge ?? '').trim();
    const badge = rawBadge === 'Trending' || rawBadge === 'New' ? rawBadge : null;
    const resolvedSub = categoryDecision.subCategory || subCatValue;

    const item: ProductItem = {
      id: pidRes.id,
      name,
      category: categoryDecision.category,
      ...(categoryDecision.categoryId ? { categoryId: categoryDecision.categoryId } : {}),
      subcategory: resolvedSub || 'General',
      ...(resolvedSub ? { subCategory: resolvedSub } : {}),
      ...(categoryDecision.subcategoryId ? { subcategoryId: categoryDecision.subcategoryId } : {}),
      shopName: String(row.shopName ?? '').trim() || '—',
      price,
      ...(priceMin !== null || priceMax !== null
        ? { priceMin: priceMin ?? price, priceMax: priceMax ?? price }
        : {}),
      rating: ratingRes.ok ? ratingRes.value : null,
      commission: commRes.ok ? commRes.value : null,
      views: viewsRes.ok ? viewsRes.value : null,
      unitsSold,
      estimatedGmv,
      salesGrowth: growthRes.ok ? growthRes.value : null,
      conversionRate: cvrRes.ok ? cvrRes.value : null,
      affiliateCreators: creatorsRes.ok ? creatorsRes.value : null,
      trendingRank: rankRes.ok ? rankRes.value : null,
      badge,
      description: String(row.description ?? '').trim() || `Produk affiliate ${name}`,
      tiktokShopUrl: shopUrl || `https://shop-id.tiktok.com/view/product/${pidRes.id}`,
      ...(safeImg
        ? {
            image: safeImg,
            thumbnailStatus: safeImg.startsWith('https://')
              ? ('pending' as const)
              : ('missing' as const),
            thumbnailSource: safeImg.startsWith('https://')
              ? ('url' as const)
              : undefined,
          }
        : { thumbnailStatus: 'missing' as const }),
      visualKey: categoryDecision.visualKey,
      gallery: [
        {
          id: 'g1',
          label: 'Primary',
          ...(safeImg ? { image: safeImg } : {}),
          visualKey: categoryDecision.visualKey,
        },
      ],
      addedAt: addedRes.ok ? addedRes.value : today,
      historicalData: null,
      creators: [],
      autoCategorized: categoryDecision.autoCategorized,
      categoryReason: categoryDecision.categoryReason,
      categorySource: categoryDecision.categorySource,
      shopVerified: false,
      validationStatus: 'manual',
      ...(extraData ? { extra: extraData } : {}),
      updatedAt: new Date().toISOString(),
    };

    return {
      ok: true,
      section: 'products',
      identityKey: `products:${pidRes.id}`,
      normalized: item,
      categoryDecision,
      warnings,
    };
  }

  if (section === 'keywords') {
    const keyword = String(row.keyword ?? '').trim();
    if (!keyword) {
      errors.push('Kata kunci wajib diisi.');
    }

    const pidRes = extractProductIdStrict(row.productId);
    if (pidRes.error) errors.push(pidRes.error);

    const volRes = parseIndonesianNumber(row.estimatedVolume, { integer: true, fieldLabel: 'Volume' });
    const growthRes = parseIndonesianNumber(row.growth ?? row.salesGrowth, {
      allowPercent: true,
      allowNegative: true,
      fieldLabel: 'Growth',
    });
    const relScoreRes = parseIndonesianNumber(row.relevanceScore, { integer: true, fieldLabel: 'Relevance Score' });
    const relCountRes = parseIndonesianNumber(row.relatedContentCount, { integer: true, fieldLabel: 'Content Count' });
    const demandRes = parseIndonesianNumber(row.demandIndex, { integer: true, fieldLabel: 'Demand Index' });
    const supplyRes = parseIndonesianNumber(row.supplyIndex, { integer: true, fieldLabel: 'Supply Index' });
    const gapRes = parseIndonesianNumber(row.keywordGapScore, { integer: true, fieldLabel: 'Gap Score' });
    const oppRes = parseIndonesianNumber(row.opportunityScore, { integer: true, fieldLabel: 'Opportunity Score' });

    for (const r of [volRes, growthRes, relScoreRes, relCountRes, demandRes, supplyRes, gapRes, oppRes]) {
      if (!r.ok) errors.push(r.error);
    }

    const relNorm = String(row.relevance ?? '').trim().toLowerCase();
    const relevance: KeywordItem['relevance'] =
      relNorm === 'high' || relNorm === 'tinggi'
        ? 'High'
        : relNorm === 'medium' || relNorm === 'sedang'
        ? 'Medium'
        : relNorm === 'niche'
        ? 'Niche'
        : null;

    const compNorm = String(row.competition ?? '').trim().toLowerCase();
    const competition: KeywordItem['competition'] =
      compNorm === 'low' || compNorm === 'rendah'
        ? 'Low'
        : compNorm === 'medium' || compNorm === 'sedang'
        ? 'Medium'
        : compNorm === 'high' || compNorm === 'tinggi'
        ? 'High'
        : null;

    const categoryDecision = options?.manualCategoryOverride
      ? buildManualCategoryDecision(options.manualCategoryOverride)
      : autoCategorizeStrict(keyword, row.category, options?.batchCategory, {
          explicitSubCategory: subCatValue,
          categories: options?.categories,
        });

    if (errors.length > 0) {
      return { ok: false, errors, categoryDecision };
    }

    const demandIndex =
      demandRes.ok && demandRes.value !== null
        ? Math.max(0, Math.min(100, demandRes.value))
        : null;
    const supplyIndex =
      supplyRes.ok && supplyRes.value !== null
        ? Math.max(0, Math.min(100, supplyRes.value))
        : null;

    const computedGap = calculateKeywordGapScore(demandIndex, supplyIndex);
    const keywordGapScore =
      gapRes.ok && gapRes.value !== null
        ? Math.max(0, Math.min(100, gapRes.value))
        : computedGap;

    const opportunityScore =
      oppRes.ok && oppRes.value !== null
        ? Math.max(0, Math.min(100, oppRes.value))
        : demandIndex !== null && keywordGapScore !== null
        ? Math.round((demandIndex + keywordGapScore) / 2)
        : null;

    const normKwSlug = keyword.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48);
    const productScope = pidRes.id || 'global';
    const stableId =
      String(row.id ?? '').trim() || `kw_${productScope}_${normKwSlug || (options?.rowIndex ?? 1)}`;

    const trend = Array.isArray(row.trend)
      ? row.trend.map((n) => Number(n)).filter((n) => Number.isFinite(n))
      : null;

    const relatedKeywords = Array.isArray(row.relatedKeywords)
      ? row.relatedKeywords.map((x) => String(x).trim()).filter(Boolean)
      : typeof row.relatedKeywords === 'string'
      ? row.relatedKeywords.split(',').map((x) => x.trim()).filter(Boolean)
      : [];

    const suggestedAngles = Array.isArray(row.suggestedAngles)
      ? row.suggestedAngles.map((x) => String(x).trim()).filter(Boolean)
      : typeof row.suggestedAngles === 'string'
      ? row.suggestedAngles.split('|').map((x) => x.trim()).filter(Boolean)
      : [];

    const resolvedSub = categoryDecision.subCategory || subCatValue;
    const item: KeywordItem = {
      id: stableId,
      productId: pidRes.id || null,
      keyword,
      category: categoryDecision.category,
      ...(categoryDecision.categoryId ? { categoryId: categoryDecision.categoryId } : {}),
      ...(resolvedSub ? { subCategory: resolvedSub } : {}),
      ...(categoryDecision.subcategoryId ? { subcategoryId: categoryDecision.subcategoryId } : {}),
      market: String(row.market ?? '').trim() || 'Indonesia',
      periode: String(row.periode ?? '').trim() || undefined,
      relevance,
      relevanceScore:
        relScoreRes.ok && relScoreRes.value !== null
          ? Math.max(0, Math.min(100, relScoreRes.value))
          : null,
      estimatedVolume: volRes.ok ? volRes.value : null,
      growth:
        growthRes.ok && growthRes.value !== null
          ? Number(growthRes.value.toFixed(1))
          : null,
      competition,
      relatedContentCount: relCountRes.ok ? relCountRes.value : null,
      demandIndex,
      supplyIndex,
      keywordGapScore,
      opportunityScore,
      trend: trend && trend.length > 0 ? trend : null,
      isLongTail:
        typeof row.isLongTail === 'boolean'
          ? row.isLongTail
          : keyword.split(/\s+/).length >= 3,
      relatedKeywords,
      suggestedAngles,
      autoCategorized: categoryDecision.autoCategorized,
      categoryReason: categoryDecision.categoryReason,
      categorySource: categoryDecision.categorySource,
      ...(extraData ? { extra: extraData } : {}),
      updatedAt: new Date().toISOString(),
    };

    return {
      ok: true,
      section: 'keywords',
      identityKey: `keywords:${productScope}::${keyword.toLowerCase()}`,
      normalized: item,
      categoryDecision,
      warnings,
    };
  }

  // product-view
  const campaignRaw =
    row.campaign && typeof row.campaign === 'object'
      ? (row.campaign as Record<string, unknown>)
      : row;

  const pidRes = extractProductIdStrict(
    row.productId ?? row.id ?? row.tiktokShopUrl ?? campaignRaw.product_id ?? campaignRaw.productId
  );
  if (pidRes.error) errors.push(pidRes.error);
  if (!pidRes.id) {
    errors.push('Product View wajib memiliki product_id numerik (8–24 digit).');
  }

  const priceRes = parseIndonesianNumber(campaignRaw.harga_idr ?? row.price, {
    integer: true,
    fieldLabel: 'Harga IDR',
  });
  const commRes = parseIndonesianNumber(campaignRaw.komisi_persen ?? row.commission, {
    allowPercent: true,
    fieldLabel: 'Komisi (%)',
  });
  const commIdrRes = parseIndonesianNumber(campaignRaw.komisi_idr ?? row.komisi_idr, {
    integer: true,
    fieldLabel: 'Komisi IDR',
  });
  const salesRes = parseIndonesianNumber(campaignRaw.total_sales ?? row.sales ?? row.unitsSold, {
    integer: true,
    fieldLabel: 'Total Sales',
  });
  const growthRes = parseIndonesianNumber(
    campaignRaw.pertumbuhan_persen ?? row.salesGrowth ?? row.growth,
    { allowPercent: true, allowNegative: true, fieldLabel: 'Pertumbuhan (%)' }
  );

  for (const r of [priceRes, commRes, commIdrRes, salesRes, growthRes]) {
    if (!r.ok) errors.push(r.error);
  }

  const analisis = String(campaignRaw.analisis ?? row.analisis ?? '').trim();
  const titleHint = String(row.name ?? '').trim();
  const categoryDecision = options?.manualCategoryOverride
    ? buildManualCategoryDecision(options.manualCategoryOverride)
    : autoCategorizeStrict(
        `${titleHint} ${analisis} ${String(campaignRaw.catatan ?? row.catatan ?? '')}`,
        campaignRaw.kategori ?? row.category,
        options?.batchCategory,
        { explicitSubCategory: subCatValue, categories: options?.categories }
      );

  if (errors.length > 0) {
    return { ok: false, errors, categoryDecision };
  }

  const hargaIdr = priceRes.ok && priceRes.value !== null ? priceRes.value : 0;
  const komisiPersen = commRes.ok && commRes.value !== null ? commRes.value : 0;
  const komisiIdr =
    commIdrRes.ok && commIdrRes.value !== null
      ? commIdrRes.value
      : Math.round(hargaIdr * (komisiPersen / 100));

  const videosIn = Array.isArray(campaignRaw.videos)
    ? campaignRaw.videos
    : Array.isArray(row.videos)
    ? row.videos
    : [];
  const videos: AffiliateVideoMetric[] = [];
  for (const v of videosIn) {
    if (typeof v === 'string' && v.trim()) {
      const ex = extractVideoIdStrict(v);
      videos.push({ video_id: ex.id || v.trim(), sales: 0, engagement_rate: null });
    } else if (v && typeof v === 'object') {
      const vo = v as Record<string, unknown>;
      const vid = String(vo.video_id ?? vo.videoId ?? vo.id ?? '').trim();
      if (!vid) continue;
      const vs = parseIndonesianNumber(vo.sales ?? vo.terjual, { integer: true });
      const ver = parseIndonesianNumber(vo.engagement_rate ?? vo.er, { allowPercent: true });
      videos.push({
        video_id: vid,
        sales: vs.ok && vs.value !== null ? vs.value : 0,
        engagement_rate: ver.ok ? ver.value : null,
      });
    }
  }

  const relIn =
    campaignRaw.relevantContentIds ??
    campaignRaw.relevant_content_ids ??
    row.relevantContentIds;
  const relevantContentIds = Array.isArray(relIn)
    ? relIn.map((x) => String(x).trim()).filter(Boolean)
    : typeof relIn === 'string'
    ? relIn
        .split(/[,\s]+/)
        .map((x) => x.trim())
        .filter(Boolean)
    : undefined;

  const entry: ProductViewCatalogEntry = {
    product_id: pidRes.id,
    campaign: {
      product_id: pidRes.id,
      harga_idr: hargaIdr,
      komisi_persen: komisiPersen,
      komisi_idr: komisiIdr,
      total_sales: salesRes.ok && salesRes.value !== null ? salesRes.value : 0,
      tren: String(campaignRaw.tren ?? row.tren ?? '').trim() || 'naik',
      pertumbuhan_persen: Number(
        (growthRes.ok && growthRes.value !== null ? growthRes.value : 0).toFixed(2)
      ),
      analisis,
      tingkat_keyakinan:
        String(campaignRaw.tingkat_keyakinan ?? row.tingkat_keyakinan ?? '').trim() || 'sedang',
      market: String(campaignRaw.market ?? row.market ?? '').trim() || 'Indonesia',
      periode: String(campaignRaw.periode ?? row.periode ?? '').trim() || today,
      kategori: categoryDecision.category,
      ...(categoryDecision.subCategory || subCatValue ? { subCategory: categoryDecision.subCategory || subCatValue } : {}),
      catatan: String(campaignRaw.catatan ?? row.catatan ?? '').trim(),
      videos,
      ...(relevantContentIds && relevantContentIds.length > 0 ? { relevantContentIds } : {}),
    },
    ...(row.customProductView && typeof row.customProductView === 'object'
      ? { customProductView: row.customProductView as ProductViewCatalogEntry['customProductView'] }
      : {}),
    ...(extraData ? { extra: extraData } : {}),
    updatedAt: new Date().toISOString(),
  };

  return {
    ok: true,
    section: 'product-view',
    identityKey: `product-view:${pidRes.id}`,
    normalized: entry,
    categoryDecision,
    warnings,
  };
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}
