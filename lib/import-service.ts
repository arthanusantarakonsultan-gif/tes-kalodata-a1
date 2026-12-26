import crypto from 'node:crypto';
import {
  applyColumnMapping,
  createMappingProfileObject,
  resolveColumnMapping,
} from './import-mapping';
import { parseImportInput, type ParsedImportRow } from './import-parser';
import {
  autoCategorizeStrict,
  detectSectionForRow,
  escapeCsvCell,
  normalizeMappedRow,
  TAXONOMY_CATEGORY_RULES,
} from './import-validator';
import {
  commitBulkCatalogTransaction,
  enrichPendingThumbnails,
  fulfillProductRequestsForBatch,
  getCatalogStateSnapshot,
  getStagingStore,
  type CommitBulkCatalogResult,
} from './server-store';
import { isPgConfigured } from './pg-store';
import {
  MAX_AUTO_CATEGORIES_PER_BATCH,
  REVIEW_CATEGORY_LABEL,
  resolveCategoryInTree,
  slugifyCategory,
} from './categories';
import {
  gmvPerUnitWarning,
  gmvPerThousandViewsWarning,
  gmvSalesConsistencyWarning,
} from './import-validator';
import type {
  AdminCatalogSection,
  CategoryNode,
  ContentItem,
  ImportBatchStaging,
  ImportFieldDiff,
  ImportRowStatus,
  ImportSectionChoice,
  KeywordItem,
  PendingAutoCategoryProposal,
  ProductItem,
  ProductViewCatalogEntry,
  StagedImportRow,
} from './types';

interface RowOverrideState {
  cells?: Record<string, unknown>;
  sectionOverride?: AdminCatalogSection;
  categoryOverride?: string;
  subCategoryOverride?: string;
}

interface StagingInternalMeta {
  parsedRows: ParsedImportRow[];
  perRowOverrides: Record<string, RowOverrideState>;
  formulaWarningsByRow: Record<string, string[]>;
  parseWarnings: string[];
}

declare global {
  var __katalisStagingMeta: Map<string, StagingInternalMeta> | undefined;
}

function getStagingMetaStore(): Map<string, StagingInternalMeta> {
  if (!globalThis.__katalisStagingMeta) {
    globalThis.__katalisStagingMeta = new Map<string, StagingInternalMeta>();
  }
  return globalThis.__katalisStagingMeta;
}

export const ALLOWED_MANUAL_CATEGORIES = Array.from(
  new Set([
    ...TAXONOMY_CATEGORY_RULES.map((r) => r.category),
    REVIEW_CATEGORY_LABEL,
  ])
);

function isReviewCategory(categorySource: string, category: string): boolean {
  const c = category.trim();
  return (
    categorySource === 'review' ||
    c === 'REVIEW' ||
    c === REVIEW_CATEGORY_LABEL
  );
}

function collectPendingNewCategories(
  rows: StagedImportRow[],
  existingCategories: CategoryNode[]
): PendingAutoCategoryProposal[] {
  const proposals = new Map<string, PendingAutoCategoryProposal>();

  for (const r of rows) {
    if (r.status === 'INVALID' || r.status === 'DUPLICATE') continue;
    if (!r.willCreateCategory && r.categoryId && (!r.subCategory || r.subcategoryId)) {
      continue;
    }
    if (isReviewCategory(r.categorySource, r.category)) continue;

    const cleanMain = r.category.trim();
    if (!cleanMain) continue;

    const lookup = resolveCategoryInTree(cleanMain, r.subCategory, existingCategories);
    if (!lookup.matched) {
      const slug = slugifyCategory(cleanMain);
      const key = `main:${cleanMain.toLowerCase()}`;
      const prev = proposals.get(key);
      if (prev) prev.rowCount += 1;
      else {
        proposals.set(key, {
          key,
          name: cleanMain,
          slug,
          matchedBy: 'new',
          rowCount: 1,
        });
      }
    }

    const cleanSub = r.subCategory?.trim();
    if (cleanSub && (!lookup.matched || !lookup.subcategoryId)) {
      const parentName = lookup.matched ? lookup.category : cleanMain;
      const subSlug = slugifyCategory(cleanSub);
      const key = `sub:${parentName.toLowerCase()}::${cleanSub.toLowerCase()}`;
      const prev = proposals.get(key);
      if (prev) prev.rowCount += 1;
      else {
        proposals.set(key, {
          key,
          name: cleanSub,
          parentName,
          slug: subSlug,
          matchedBy: 'new',
          rowCount: 1,
        });
      }
    }
  }

  return Array.from(proposals.values());
}

const IGNORED_DIFF_FIELDS = new Set([
  'updatedAt',
  'categoryReason',
  'categorySource',
  'autoCategorized',
  'validationStatus',
  'gallery',
  'creators',
  'historicalData',
  'relatedKeywords',
  'suggestedAngles',
]);

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    (a === null || a === undefined || a === '') &&
    (b === null || b === undefined || b === '')
  ) {
    return true;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

const CONTENT_SYNTHETIC_DEFAULTS = new Set([
  'caption',
  'creatorHandle',
  'views',
  'likes',
  'comments',
  'shares',
  'duration',
  'durationSeconds',
  'publishedAt',
  'tiktokUrl',
  'source',
  'label',
  'sales',
]);

function preserveExistingNonNullAndDiff(
  section: AdminCatalogSection,
  existing: Record<string, unknown>,
  incoming: Record<string, unknown>,
  incomingShopProvided: boolean,
  incomingCategorySource: string,
  providedFields: Set<string>,
  hasBatchSubCategory: boolean
): {
  merged: Record<string, unknown>;
  diffs: ImportFieldDiff[];
  hasMeaningfulChange: boolean;
} {
  const merged = structuredClone(incoming);
  const diffs: ImportFieldDiff[] = [];

  if (section === 'product-view') {
    const exCamp = (existing.campaign ?? {}) as Record<string, unknown>;
    const inCamp = (merged.campaign ?? {}) as Record<string, unknown>;

    // Preserve manual category unless incoming is explicit non-rule/non-review
    if (
      existing.categorySource === 'manual' &&
      incomingCategorySource !== 'manual' &&
      incomingCategorySource !== 'source' &&
      incomingCategorySource !== 'alias'
    ) {
      inCamp.kategori = exCamp.kategori;
    }

    const pvFields = [
      'harga_idr',
      'komisi_persen',
      'komisi_idr',
      'total_sales',
      'tren',
      'pertumbuhan_persen',
      'analisis',
      'tingkat_keyakinan',
      'kategori',
      'subCategory',
      'catatan',
    ];

    for (const f of pvFields) {
      const oldVal = exCamp[f];
      const newVal = inCamp[f];
      if (
        oldVal !== null &&
        oldVal !== undefined &&
        oldVal !== '' &&
        (newVal === null || newVal === undefined || newVal === '')
      ) {
        inCamp[f] = oldVal;
        diffs.push({
          field: f,
          oldValue: oldVal,
          newValue: oldVal,
          protectedEmpty: true,
        });
      } else if (!valuesEqual(oldVal, newVal)) {
        diffs.push({ field: f, oldValue: oldVal, newValue: newVal });
      }
    }

    // Preserve relevantContentIds & videos if incoming is empty
    if (
      Array.isArray(exCamp.videos) &&
      exCamp.videos.length > 0 &&
      (!Array.isArray(inCamp.videos) || inCamp.videos.length === 0)
    ) {
      inCamp.videos = exCamp.videos;
    } else if (!valuesEqual(exCamp.videos, inCamp.videos)) {
      diffs.push({
        field: 'videos',
        oldValue: exCamp.videos,
        newValue: inCamp.videos,
      });
    }

    if (
      Array.isArray(exCamp.relevantContentIds) &&
      exCamp.relevantContentIds.length > 0 &&
      (!Array.isArray(inCamp.relevantContentIds) ||
        inCamp.relevantContentIds.length === 0)
    ) {
      inCamp.relevantContentIds = exCamp.relevantContentIds;
    }

    merged.campaign = inCamp;
    return {
      merged,
      diffs,
      hasMeaningfulChange: diffs.some((d) => !d.protectedEmpty),
    };
  }

  // Preserve manual category on content / products / keywords unless explicit/manual/batch supplied
  if (
    existing.categorySource === 'manual' &&
    incomingCategorySource !== 'manual' &&
    incomingCategorySource !== 'source' &&
    incomingCategorySource !== 'alias'
  ) {
    merged.category = existing.category;
    merged.categorySource = 'manual';
    merged.autoCategorized = false;
    merged.categoryReason =
      existing.categoryReason ?? `Kategori manual dipertahankan: ${existing.category}`;
  }

  // Preserve verified/manual validationStatus on partial re-import
  if (
    (existing.validationStatus === 'verified' || existing.validationStatus === 'manual') &&
    merged.validationStatus === 'partial'
  ) {
    merged.validationStatus = existing.validationStatus;
  }

  // Merge extra dictionaries non-destructively
  if (
    existing.extra &&
    typeof existing.extra === 'object' &&
    !Array.isArray(existing.extra)
  ) {
    merged.extra = {
      ...(existing.extra as Record<string, unknown>),
      ...((merged.extra && typeof merged.extra === 'object' && !Array.isArray(merged.extra)
        ? merged.extra
        : {}) as Record<string, unknown>),
    };
  }

  // Protect shopName '—' placeholder from overwriting real shopName
  if (
    section === 'products' &&
    !incomingShopProvided &&
    typeof existing.shopName === 'string' &&
    existing.shopName &&
    existing.shopName !== '—'
  ) {
    merged.shopName = existing.shopName;
    diffs.push({
      field: 'shopName',
      oldValue: existing.shopName,
      newValue: existing.shopName,
      protectedEmpty: true,
    });
  }

  // Protect non-null existing fields when incoming is null / empty / synthesized default
  for (const key of Object.keys(existing)) {
    if (IGNORED_DIFF_FIELDS.has(key) || key === 'id') continue;
    const oldVal = existing[key];
    const newVal = merged[key];

    if (key === 'shopName' && !incomingShopProvided && oldVal && oldVal !== '—') {
      continue;
    }

    const oldHasValue =
      oldVal !== null &&
      oldVal !== undefined &&
      oldVal !== '' &&
      !(Array.isArray(oldVal) && oldVal.length === 0);

    // Check if incoming field is merely a synthesized fallback for an omitted column
    let isUnprovidedSynthetic = false;
    if (section === 'content' && CONTENT_SYNTHETIC_DEFAULTS.has(key)) {
      if (key === 'caption') {
        isUnprovidedSynthetic = !providedFields.has('caption') && !providedFields.has('name');
      } else if (key === 'duration' || key === 'durationSeconds') {
        isUnprovidedSynthetic = !providedFields.has('duration') && !providedFields.has('durationSeconds');
      } else if (key === 'sales') {
        isUnprovidedSynthetic = !providedFields.has('sales') && !providedFields.has('unitsSold');
      } else {
        isUnprovidedSynthetic = !providedFields.has(key);
      }
    } else if (section === 'products') {
      if (key === 'subcategory') {
        isUnprovidedSynthetic =
          !providedFields.has('subcategory') &&
          !providedFields.has('subCategory') &&
          !hasBatchSubCategory;
      } else if (key === 'description') {
        isUnprovidedSynthetic = !providedFields.has('description');
      } else if (key === 'tiktokShopUrl') {
        isUnprovidedSynthetic = !providedFields.has('tiktokShopUrl');
      }
    }

    const newIsEmpty =
      newVal === null ||
      newVal === undefined ||
      newVal === '' ||
      (Array.isArray(newVal) && newVal.length === 0);

    if (oldHasValue && (newIsEmpty || isUnprovidedSynthetic)) {
      merged[key] = oldVal;
      diffs.push({
        field: key,
        oldValue: oldVal,
        newValue: oldVal,
        protectedEmpty: true,
      });
    } else if (!valuesEqual(oldVal, newVal)) {
      diffs.push({
        field: key,
        oldValue: oldVal,
        newValue: newVal,
      });
    }
  }

  // Also capture new keys present only on merged
  for (const key of Object.keys(merged)) {
    if (IGNORED_DIFF_FIELDS.has(key) || key === 'id') continue;
    if (
      existing[key] === undefined &&
      merged[key] !== undefined &&
      merged[key] !== null &&
      merged[key] !== ''
    ) {
      if (!diffs.some((d) => d.field === key)) {
        diffs.push({
          field: key,
          oldValue: null,
          newValue: merged[key],
        });
      }
    }
  }

  return {
    merged,
    diffs,
    hasMeaningfulChange: diffs.some((d) => !d.protectedEmpty),
  };
}

function findExistingRecord(
  section: AdminCatalogSection,
  normalized: ContentItem | ProductItem | KeywordItem | ProductViewCatalogEntry,
  snapshot: ReturnType<typeof getCatalogStateSnapshot>
): Record<string, unknown> | null {
  if (section === 'content') {
    const item = normalized as ContentItem;
    const found = snapshot.videos.find((v) => v.id === item.id);
    return found ? (found as unknown as Record<string, unknown>) : null;
  }
  if (section === 'products') {
    const item = normalized as ProductItem;
    const found = snapshot.products.find((p) => p.id === item.id);
    return found ? (found as unknown as Record<string, unknown>) : null;
  }
  if (section === 'keywords') {
    const item = normalized as KeywordItem;
    const kwLower = item.keyword.trim().toLowerCase();
    const pid = item.productId ?? null;
    const found = snapshot.keywords.find(
      (k) =>
        k.id === item.id ||
        ((k.productId ?? null) === pid && k.keyword.trim().toLowerCase() === kwLower)
    );
    return found ? (found as unknown as Record<string, unknown>) : null;
  }
  const entry = normalized as ProductViewCatalogEntry;
  const found = snapshot.productViewRecords[entry.product_id];
  return found ? (found as unknown as Record<string, unknown>) : null;
}

function evaluateStagingRows(params: {
  parsedRows: ParsedImportRow[];
  columnMap: Record<string, string>;
  mappingConfirmed: boolean;
  ambiguousColumns: { sourceColumn: string; candidates: string[] }[];
  sectionOverride: ImportSectionChoice;
  batchCategory?: string;
  batchSubCategory?: string;
  perRowOverrides: Record<string, RowOverrideState>;
  previousSelections?: Record<string, boolean>;
  snapshot: ReturnType<typeof getCatalogStateSnapshot>;
}): StagedImportRow[] {
  const seenIdentityKeys = new Set<string>();
  const stagedRows: StagedImportRow[] = [];

  params.parsedRows.forEach((pRow, idx) => {
    const rowId = `row_${pRow.sourceRowNumber}_${idx + 1}`;
    const override = params.perRowOverrides[rowId];

    // Base row with column mapping applied
    const mappedBase = applyColumnMapping(pRow.data, params.columnMap);
    const providedFields = new Set<string>(
      Array.isArray(mappedBase._providedFields)
        ? (mappedBase._providedFields as string[])
        : []
    );
    if (override?.cells) {
      for (const [k, v] of Object.entries(override.cells)) {
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          providedFields.add(k);
        }
      }
    }
    if (override?.categoryOverride || params.batchCategory) {
      providedFields.add('category');
    }
    if (override?.subCategoryOverride || params.batchSubCategory) {
      providedFields.add('subCategory');
      providedFields.add('subcategory');
    }

    const mergedMapped: Record<string, unknown> = {
      ...mappedBase,
      ...(override?.cells ?? {}),
      ...(override?.subCategoryOverride
        ? { subcategory: override.subCategoryOverride }
        : {}),
    };

    const rawSectionRes = detectSectionForRow(
      mergedMapped,
      params.sectionOverride,
      override?.sectionOverride
    );
    const effectiveSection = rawSectionRes.section;

    const reasons: string[] = [];

    if (pRow.formulaWarnings.length > 0) {
      const catGuess = autoCategorizeStrict(
        String(mergedMapped.caption ?? mergedMapped.name ?? mergedMapped.keyword ?? ''),
        mergedMapped.category,
        params.batchCategory,
        {
          explicitSubCategory: override?.subCategoryOverride ?? mergedMapped.subcategory ?? params.batchSubCategory,
          categories: params.snapshot.categories,
        }
      );
      const subCat =
        override?.subCategoryOverride ||
        (String(mergedMapped.subcategory ?? '').trim() ||
          params.batchSubCategory?.trim() ||
          undefined);
      stagedRows.push({
        rowId,
        sourceRowNumber: pRow.sourceRowNumber,
        detectedSection: rawSectionRes.section,
        effectiveSection,
        sectionReason: rawSectionRes.reason,
        category: override?.categoryOverride ?? catGuess.category,
        ...(subCat ? { subCategory: subCat } : {}),
        ...(catGuess.categoryId ? { categoryId: catGuess.categoryId } : {}),
        ...(catGuess.subcategoryId ? { subcategoryId: catGuess.subcategoryId } : {}),
        categorySource: override?.categoryOverride ? 'manual' : catGuess.categorySource,
        categoryReason: catGuess.categoryReason,
        matchedTerms: catGuess.matchedTerms,
        autoCategorized: catGuess.autoCategorized,
        status: 'INVALID',
        selected: false,
        reasons: pRow.formulaWarnings,
        warnings: [],
        rawRow: pRow.data,
        normalized: null,
        existingSnapshot: null,
        diffs: [],
        identityKey: `invalid:${rowId}`,
      });
      return;
    }

    if (effectiveSection === 'REVIEW') {
      const hintText = String(
        mergedMapped.caption ??
          mergedMapped.name ??
          mergedMapped.keyword ??
          mergedMapped.analisis ??
          ''
      );
      const catGuess = override?.categoryOverride
        ? {
            category: override.categoryOverride,
            categorySource: 'manual' as const,
            categoryReason: `Ditetapkan manual admin: ${override.categoryOverride}`,
            matchedTerms: [] as string[],
            autoCategorized: false,
          }
        : autoCategorizeStrict(hintText, mergedMapped.category, params.batchCategory, {
            explicitSubCategory: override?.subCategoryOverride ?? mergedMapped.subcategory ?? params.batchSubCategory,
            categories: params.snapshot.categories,
          });

      const subCat =
        override?.subCategoryOverride ||
        (String(mergedMapped.subcategory ?? '').trim() ||
          params.batchSubCategory?.trim() ||
          undefined);

      reasons.push(rawSectionRes.reason);
      if (!params.mappingConfirmed && params.ambiguousColumns.length > 0) {
        reasons.push(
          `Kolom ambigu perlu konfirmasi: ${params.ambiguousColumns
            .map((c) => c.sourceColumn)
            .join(', ')}`
        );
      }

      stagedRows.push({
        rowId,
        sourceRowNumber: pRow.sourceRowNumber,
        detectedSection: rawSectionRes.section,
        effectiveSection: 'REVIEW',
        sectionReason: rawSectionRes.reason,
        category: catGuess.category,
        ...(subCat ? { subCategory: subCat } : {}),
        categorySource: catGuess.categorySource,
        categoryReason: catGuess.categoryReason,
        matchedTerms: catGuess.matchedTerms,
        autoCategorized: catGuess.autoCategorized,
        status: 'REVIEW',
        selected: false,
        reasons,
        warnings: [],
        rawRow: pRow.data,
        normalized: null,
        existingSnapshot: null,
        diffs: [],
        identityKey: `review:${rowId}`,
      });
      return;
    }

    const normRes = normalizeMappedRow(effectiveSection, mergedMapped, {
      manualCategoryOverride: override?.categoryOverride,
      batchCategory: params.batchCategory,
      batchSubCategory: params.batchSubCategory,
      rowIndex: pRow.sourceRowNumber,
      categories: params.snapshot.categories,
    });

    if (!normRes.ok) {
      const subCat =
        override?.subCategoryOverride ||
        (String(mergedMapped.subcategory ?? '').trim() ||
          params.batchSubCategory?.trim() ||
          undefined);
      stagedRows.push({
        rowId,
        sourceRowNumber: pRow.sourceRowNumber,
        detectedSection: rawSectionRes.section,
        effectiveSection,
        sectionReason: rawSectionRes.reason,
        category: override?.categoryOverride ?? normRes.categoryDecision.category,
        ...(subCat ? { subCategory: subCat } : {}),
        ...(normRes.categoryDecision.categoryId ? { categoryId: normRes.categoryDecision.categoryId } : {}),
        ...(normRes.categoryDecision.subcategoryId ? { subcategoryId: normRes.categoryDecision.subcategoryId } : {}),
        categorySource: override?.categoryOverride
          ? 'manual'
          : normRes.categoryDecision.categorySource,
        categoryReason: normRes.categoryDecision.categoryReason,
        matchedTerms: normRes.categoryDecision.matchedTerms,
        autoCategorized: normRes.categoryDecision.autoCategorized,
        status: 'INVALID',
        selected: false,
        reasons: normRes.errors,
        warnings: [],
        rawRow: pRow.data,
        normalized: null,
        existingSnapshot: null,
        diffs: [],
        identityKey: `invalid:${rowId}`,
      });
      return;
    }

    const normSubCat =
      effectiveSection === 'product-view'
        ? ((normRes.normalized as ProductViewCatalogEntry).campaign.subCategory)
        : ((normRes.normalized as ContentItem | ProductItem | KeywordItem).subCategory);

    // Intra-batch duplicate check
    if (seenIdentityKeys.has(normRes.identityKey)) {
      stagedRows.push({
        rowId,
        sourceRowNumber: pRow.sourceRowNumber,
        detectedSection: rawSectionRes.section,
        effectiveSection,
        sectionReason: rawSectionRes.reason,
        category: normRes.categoryDecision.category,
        ...(normSubCat ? { subCategory: normSubCat } : {}),
        categorySource: normRes.categoryDecision.categorySource,
        categoryReason: normRes.categoryDecision.categoryReason,
        matchedTerms: normRes.categoryDecision.matchedTerms,
        autoCategorized: normRes.categoryDecision.autoCategorized,
        status: 'DUPLICATE',
        selected: false,
        reasons: [
          `Duplikat dalam file/paste untuk identitas ${normRes.identityKey}; baris pertama yang dipertahankan.`,
        ],
        warnings: [],
        rawRow: pRow.data,
        normalized: normRes.normalized as unknown as Record<string, unknown>,
        existingSnapshot: null,
        diffs: [],
        identityKey: normRes.identityKey,
      });
      return;
    }
    seenIdentityKeys.add(normRes.identityKey);

    const existing = findExistingRecord(
      effectiveSection,
      normRes.normalized,
      params.snapshot
    );

    let finalNormalized = normRes.normalized as unknown as Record<string, unknown>;
    let diffs: ImportFieldDiff[] = [];
    let status: ImportRowStatus;

    if (existing) {
      // For keywords matched by (productId, keyword), keep stable existing ID
      if (effectiveSection === 'keywords' && typeof existing.id === 'string') {
        finalNormalized = { ...finalNormalized, id: existing.id };
      }

      const incomingShopProvided = Boolean(
        String(mergedMapped.shopName ?? '').trim()
      );
      const mergeOutcome = preserveExistingNonNullAndDiff(
        effectiveSection,
        existing,
        finalNormalized,
        incomingShopProvided,
        normRes.categoryDecision.categorySource,
        providedFields,
        Boolean(params.batchSubCategory?.trim() || override?.subCategoryOverride?.trim())
      );
      finalNormalized = mergeOutcome.merged;
      diffs = mergeOutcome.diffs;

      const resolvedCategory =
        effectiveSection === 'product-view'
          ? String(
              (finalNormalized.campaign as Record<string, unknown>)?.kategori ??
                normRes.categoryDecision.category
            )
          : String(finalNormalized.category ?? normRes.categoryDecision.category);

      if (!mergeOutcome.hasMeaningfulChange) {
        status = 'DUPLICATE';
        reasons.push('Identik dengan data yang sudah tersimpan di katalog.');
      } else if (isReviewCategory(normRes.categoryDecision.categorySource, resolvedCategory)) {
        status = 'REVIEW';
        reasons.push(normRes.categoryDecision.categoryReason);
      } else if (!params.mappingConfirmed && params.ambiguousColumns.length > 0) {
        status = 'REVIEW';
        reasons.push(
          `Konfirmasi pemetaan kolom ambigu (${params.ambiguousColumns
            .map((c) => c.sourceColumn)
            .join(', ')}) sebelum menyimpan.`
        );
      } else {
        status = 'UPDATE';
        reasons.push(
          `Pembaruan untuk data existing (${diffs.filter((d) => !d.protectedEmpty).length} perubahan kolom).`
        );
      }
    } else {
      if (isReviewCategory(normRes.categoryDecision.categorySource, normRes.categoryDecision.category)) {
        status = 'REVIEW';
        reasons.push(normRes.categoryDecision.categoryReason);
      } else if (!params.mappingConfirmed && params.ambiguousColumns.length > 0) {
        status = 'REVIEW';
        reasons.push(
          `Konfirmasi pemetaan kolom ambigu (${params.ambiguousColumns
            .map((c) => c.sourceColumn)
            .join(', ')}) sebelum menyimpan.`
        );
      } else {
        status = 'NEW';
        reasons.push('Baris valid dan siap ditambahkan ke katalog.');
      }
    }

    const resolvedCat =
      effectiveSection === 'product-view'
        ? String(
            (finalNormalized.campaign as Record<string, unknown>)?.kategori ??
              normRes.categoryDecision.category
          )
        : String(finalNormalized.category ?? normRes.categoryDecision.category);
    const resolvedSubCat =
      effectiveSection === 'product-view'
        ? ((finalNormalized.campaign as Record<string, unknown>)?.subCategory as
            | string
            | undefined)
        : ((finalNormalized.subCategory as string | undefined) ?? normSubCat);
    const resolvedCatSource =
      ((finalNormalized.categorySource as StagedImportRow['categorySource']) ??
        normRes.categoryDecision.categorySource);

    // Selection rules:
    // - INVALID / REVIEW / DUPLICATE cannot be selected.
    // - NEW defaults to selected (unless previously unchecked by user).
    // - UPDATE defaults to unselected (requires explicit admin approval unless checked).
    let selected = false;
    if (status === 'NEW') {
      selected =
        params.previousSelections && params.previousSelections[rowId] !== undefined
          ? params.previousSelections[rowId]
          : true;
    } else if (status === 'UPDATE') {
      selected = Boolean(params.previousSelections?.[rowId]);
    }

    stagedRows.push({
      rowId,
      sourceRowNumber: pRow.sourceRowNumber,
      detectedSection: rawSectionRes.section,
      effectiveSection,
      sectionReason: rawSectionRes.reason,
      category: resolvedCat,
      ...(resolvedSubCat ? { subCategory: resolvedSubCat } : {}),
      ...(normRes.categoryDecision.categoryId ? { categoryId: normRes.categoryDecision.categoryId } : {}),
      ...(normRes.categoryDecision.subcategoryId ? { subcategoryId: normRes.categoryDecision.subcategoryId } : {}),
      ...(normRes.categoryDecision.willCreateCategory ? { willCreateCategory: true } : {}),
      categorySource: resolvedCatSource,
      categoryReason:
        typeof finalNormalized.categoryReason === 'string'
          ? finalNormalized.categoryReason
          : normRes.categoryDecision.categoryReason,
      matchedTerms: normRes.categoryDecision.matchedTerms,
      autoCategorized:
        typeof finalNormalized.autoCategorized === 'boolean'
          ? finalNormalized.autoCategorized
          : normRes.categoryDecision.autoCategorized,
      status,
      selected,
      reasons: [...reasons, ...normRes.warnings],
      warnings: [],
      ...(effectiveSection === 'content'
        ? {
            thumbnailStatus:
              (finalNormalized.thumbnailStatus as StagedImportRow['thumbnailStatus']) ??
              (finalNormalized.image ? 'pending' : 'missing'),
            thumbnailSource: finalNormalized.thumbnailSource as string | undefined,
          }
        : {}),
      rawRow: pRow.data,
      normalized: finalNormalized,
      existingSnapshot: existing,
      diffs,
      identityKey: normRes.identityKey,
    });
  });

  return stagedRows;
}

function computeStagingBatchWarnings(
  rows: StagedImportRow[],
  snapshot: ReturnType<typeof getCatalogStateSnapshot>,
  parseWarnings: string[] = []
): string[] {
  const warnings = [...parseWarnings];
  let zeroSalesWithGmvCount = 0;
  let outlierCount = 0;
  let intraBatchDupCount = 0;

  const unitGmvByPid = new Map<string, { row: StagedImportRow; unitGmv: number }[]>();
  const commissionsByPid = new Map<string, Set<number>>();
  const explicitProductIdsInBatch = new Set<string>();
  const referencedVideoPids = new Set<string>();

  for (const r of rows) {
    r.warnings = [];
    if (
      r.status === 'DUPLICATE' &&
      r.reasons.some((msg) => msg.includes('Duplikat dalam file/paste'))
    ) {
      intraBatchDupCount += 1;
      continue;
    }
    if (!r.normalized || r.status === 'INVALID') continue;

    if (r.effectiveSection === 'products') {
      const pid = String(r.normalized.id ?? '').trim();
      if (pid) explicitProductIdsInBatch.add(pid);
    }

    if (r.effectiveSection === 'content') {
      const sales = typeof r.normalized.sales === 'number' ? r.normalized.sales : null;
      const gmv =
        typeof r.normalized.estimatedGmv === 'number' ? r.normalized.estimatedGmv : null;
      const pid = String(r.normalized.productId ?? '').trim();
      const comm =
        typeof r.normalized.commission === 'number' ? r.normalized.commission : null;
      const views =
        typeof r.normalized.views === 'number' ? r.normalized.views : null;

      const consistency = gmvSalesConsistencyWarning(gmv, sales);
      if (consistency) r.warnings.push(consistency);
      const gmvViews = gmvPerThousandViewsWarning(gmv, views);
      if (gmvViews) r.warnings.push(gmvViews);
      if (pid) {
        const linked = snapshot.products.find((p) => p.id === pid);
        const unitWarn = gmvPerUnitWarning(
          gmv,
          sales,
          linked?.priceMin ?? linked?.price ?? null,
          linked?.priceMax ?? linked?.price ?? null
        );
        if (unitWarn) r.warnings.push(unitWarn);
      }

      if (sales === 0 && gmv !== null && gmv > 0) {
        zeroSalesWithGmvCount += 1;
        r.warnings.push('Sales = 0 namun GMV > 0 — periksa kembali angka penjualan/GMV.');
      }
      if (sales !== null && sales > 0 && gmv !== null && gmv > 0 && pid) {
        const list = unitGmvByPid.get(pid) ?? [];
        list.push({ row: r, unitGmv: gmv / sales });
        unitGmvByPid.set(pid, list);
      }
      if (pid && comm !== null) {
        const set = commissionsByPid.get(pid) ?? new Set<number>();
        set.add(comm);
        commissionsByPid.set(pid, set);
      }
      if (pid) referencedVideoPids.add(pid);
    }
  }

  for (const [pid, entries] of unitGmvByPid.entries()) {
    if (entries.length < 3) continue;
    const sorted = [...entries].map((e) => e.unitGmv).sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median =
      sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    if (median <= 0) continue;
    for (const entry of entries) {
      if (entry.unitGmv > median * 2.5 || entry.unitGmv < median * 0.4) {
        outlierCount += 1;
        entry.row.warnings = entry.row.warnings ?? [];
        entry.row.warnings.push(
          `GMV per unit (Rp${Math.round(entry.unitGmv).toLocaleString('id-ID')}) menyimpang dari median produk #${pid.slice(-6)} (Rp${Math.round(median).toLocaleString('id-ID')}).`
        );
      }
    }
  }

  const conflictingCommPids: string[] = [];
  for (const [pid, comms] of commissionsByPid.entries()) {
    if (comms.size > 1) {
      const vals = Array.from(comms).sort((a, b) => a - b);
      conflictingCommPids.push(`#${pid.slice(-6)} (${vals.join('%, ')}%)`);
      for (const r of rows) {
        if (r.effectiveSection === 'content' && r.normalized?.productId === pid) {
          r.warnings = r.warnings ?? [];
          r.warnings.push(
            `Komisi berbeda dalam 1 produk #${pid.slice(-6)}: ${vals.join('%, ')}%.`
          );
        }
      }
    }
  }

  if (zeroSalesWithGmvCount > 0) {
    warnings.push(
      `Anomali data: ${zeroSalesWithGmvCount} baris memiliki Sales = 0 namun GMV > 0.`
    );
  }
  if (outlierCount > 0) {
    warnings.push(
      `Anomali harga satuan: ${outlierCount} baris video memiliki GMV/unit menyimpang jauh (>2.5x atau <0.4x median produk).`
    );
  }
  if (intraBatchDupCount > 0) {
    warnings.push(
      `${intraBatchDupCount} baris duplikat di dalam batch otomatis ditandai DUPLICATE (baris pertama dipertahankan).`
    );
  }
  if (conflictingCommPids.length > 0) {
    warnings.push(
      `Konflik komisi dalam produk yang sama: ${conflictingCommPids.slice(0, 5).join('; ')}.`
    );
  }

  const existingProdIds = new Set(snapshot.products.map((p) => p.id));
  const missingPids = Array.from(referencedVideoPids).filter(
    (pid) => !existingProdIds.has(pid) && !explicitProductIdsInBatch.has(pid)
  );
  if (missingPids.length > 0) {
    warnings.push(
      `Info katalog: ${missingPids.length} Product ID dari video (${missingPids
        .slice(0, 3)
        .map((id) => `#${id.slice(-6)}`)
        .join(', ')}${missingPids.length > 3 ? ', ...' : ''}) belum ada di katalog Produk — stub produk parsial beserta komisi akan dibuat otomatis saat publikasi.`
    );
  }

  return Array.from(new Set(warnings));
}

export interface StagingSummaryCounts {
  totalRows: number;
  newCount: number;
  updatedCount: number;
  duplicateCount: number;
  reviewCount: number;
  invalidCount: number;
  selectedCount: number;
  selectedNewCount: number;
  selectedUpdateCount: number;
}

export function computeStagingSummary(
  rows: StagedImportRow[]
): StagingSummaryCounts {
  let newCount = 0;
  let updatedCount = 0;
  let duplicateCount = 0;
  let reviewCount = 0;
  let invalidCount = 0;
  let selectedCount = 0;
  let selectedNewCount = 0;
  let selectedUpdateCount = 0;

  for (const r of rows) {
    if (r.status === 'NEW') newCount += 1;
    else if (r.status === 'UPDATE') updatedCount += 1;
    else if (r.status === 'DUPLICATE') duplicateCount += 1;
    else if (r.status === 'REVIEW') reviewCount += 1;
    else invalidCount += 1;

    if (r.selected && (r.status === 'NEW' || r.status === 'UPDATE')) {
      selectedCount += 1;
      if (r.status === 'NEW') selectedNewCount += 1;
      if (r.status === 'UPDATE') selectedUpdateCount += 1;
    }
  }

  return {
    totalRows: rows.length,
    newCount,
    updatedCount,
    duplicateCount,
    reviewCount,
    invalidCount,
    selectedCount,
    selectedNewCount,
    selectedUpdateCount,
  };
}

export interface StagingViewResponse {
  importId: string;
  sourceName: string;
  format: string;
  sheetName?: string;
  availableSheets?: string[];
  headerSignature: string;
  detectedColumns: string[];
  columnMap: Record<string, string>;
  columnMappings: ImportBatchStaging['columnMappings'];
  ambiguousColumns: { sourceColumn: string; candidates: string[] }[];
  mappingConfirmed: boolean;
  sectionOverride: ImportSectionChoice;
  batchCategory?: string;
  batchSubCategory?: string;
  status: ImportBatchStaging['status'];
  revision: number;
  targetSyncVersion: number;
  createdAt: string;
  expiresAt: string;
  warnings: string[];
  pendingNewCategories: PendingAutoCategoryProposal[];
  summary: StagingSummaryCounts;
  rows: StagedImportRow[];
  totalFilteredRows: number;
  page: number;
  pageSize: number;
}

export function buildStagingView(
  batch: ImportBatchStaging,
  options?: {
    filterStatus?: ImportRowStatus | 'ALL';
    search?: string;
    page?: number;
    pageSize?: number;
    warnings?: string[];
  }
): StagingViewResponse {
  const summary = computeStagingSummary(batch.rows);
  const filterStatus = options?.filterStatus ?? 'ALL';
  const search = (options?.search ?? '').trim().toLowerCase();

  let filtered = batch.rows;
  if (filterStatus !== 'ALL') {
    filtered = filtered.filter((r) => r.status === filterStatus);
  }
  if (search) {
    filtered = filtered.filter((r) => {
      const hay = [
        r.effectiveSection,
        r.category,
        r.subCategory ?? '',
        r.identityKey,
        r.reasons.join(' '),
        (r.warnings ?? []).join(' '),
        JSON.stringify(r.rawRow),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(search);
    });
  }

  const pageSize = Math.max(1, Math.min(200, options?.pageSize ?? 50));
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const page = Math.max(1, Math.min(totalPages, options?.page ?? 1));
  const start = (page - 1) * pageSize;

  return {
    importId: batch.importId,
    sourceName: batch.sourceName,
    format: batch.format,
    sheetName: batch.sheetName,
    availableSheets: batch.availableSheets,
    headerSignature: batch.headerSignature,
    detectedColumns: batch.detectedColumns,
    columnMap: batch.columnMap,
    columnMappings: batch.columnMappings ?? [],
    ambiguousColumns: batch.ambiguousColumns,
    mappingConfirmed: batch.mappingConfirmed,
    sectionOverride: batch.sectionOverride,
    batchCategory: batch.batchCategory,
    batchSubCategory: batch.batchSubCategory,
    status: batch.status,
    revision: batch.revision,
    targetSyncVersion: batch.targetSyncVersion,
    createdAt: batch.createdAt,
    expiresAt: batch.expiresAt,
    warnings: options?.warnings ?? batch.warnings ?? [],
    pendingNewCategories: batch.pendingNewCategories ?? [],
    summary,
    rows: filtered.slice(start, start + pageSize),
    totalFilteredRows: filtered.length,
    page,
    pageSize,
  };
}

export interface CreateImportPreviewInput {
  rawInput: string | Buffer | Uint8Array;
  fileName?: string;
  mimeType?: string;
  sheetName?: string;
  sectionOverride?: ImportSectionChoice;
  batchCategory?: string;
  batchSubCategory?: string;
  sourceName?: string;
  columnMap?: Record<string, string>;
  confirmMapping?: boolean;
  adminActor: string;
  storePath?: string;
}

export async function createImportPreviewStaging(
  input: CreateImportPreviewInput
): Promise<
  | { ok: true; staging: StagingViewResponse }
  | { ok: false; error: string; code: string; status: number }
> {
  const parsed = await parseImportInput(input.rawInput, {
    fileName: input.fileName,
    mimeType: input.mimeType,
    sheetName: input.sheetName,
  });

  if (!parsed.ok) {
    const status =
      parsed.code === 'PAYLOAD_TOO_LARGE'
        ? 413
        : parsed.code === 'EMPTY_INPUT' ||
          parsed.code === 'INVALID_FORMAT' ||
          parsed.code === 'PRECISION_LOSS' ||
          parsed.code === 'ZIP_BOMB_OR_CORRUPT' ||
          parsed.code === 'TOO_MANY_ROWS' ||
          parsed.code === 'TOO_MANY_CELLS'
        ? 400
        : 400;
    return {
      ok: false,
      error: parsed.error,
      code: parsed.code,
      status,
    };
  }

  const snapshot = getCatalogStateSnapshot(input.storePath);
  const sourceName =
    input.sourceName?.trim() ||
    (input.fileName ? input.fileName.replace(/\.[^.]+$/, '') : 'Tempel Tabel');
  const sectionOverride: ImportSectionChoice = input.sectionOverride ?? 'auto';
  const batchCategory = input.batchCategory?.trim() || undefined;
  const batchSubCategory = input.batchSubCategory?.trim() || undefined;

  const resolution = resolveColumnMapping(
    parsed.headers,
    Object.values(snapshot.mappingProfiles),
    sourceName,
    input.columnMap,
    Boolean(input.confirmMapping),
    parsed.rows.slice(0, 20).map((r) => r.data)
  );

  const importId = `stg_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
  const perRowOverrides: Record<string, RowOverrideState> = {};

  const rows = evaluateStagingRows({
    parsedRows: parsed.rows,
    columnMap: resolution.columnMap,
    mappingConfirmed: resolution.mappingConfirmed,
    ambiguousColumns: resolution.ambiguousColumns,
    sectionOverride,
    batchCategory,
    batchSubCategory,
    perRowOverrides,
    snapshot,
  });

  const batchWarnings = computeStagingBatchWarnings(rows, snapshot, parsed.warnings);
  const pendingNewCategories = collectPendingNewCategories(rows, snapshot.categories);
  if (pendingNewCategories.length > MAX_AUTO_CATEGORIES_PER_BATCH) {
    batchWarnings.push(
      `Terdeteksi ${pendingNewCategories.length} kategori baru otomatis (batas maksimal ${MAX_AUTO_CATEGORIES_PER_BATCH} per batch). Petakan ke kategori resmi sebelum publikasi.`
    );
  } else if (pendingNewCategories.length > 0) {
    batchWarnings.push(
      `Akan membuat ${pendingNewCategories.length} kategori baru otomatis berstatus "Baru (auto)" setelah konfirmasi.`
    );
  }

  const now = Date.now();
  const batch: ImportBatchStaging = {
    importId,
    adminActor: input.adminActor,
    sourceName,
    format: parsed.format,
    sheetName: parsed.sheetName,
    availableSheets: parsed.availableSheets,
    headerSignature: resolution.headerSignature,
    detectedColumns: parsed.headers,
    columnMap: resolution.columnMap,
    columnMappings: resolution.columnMappings,
    ambiguousColumns: resolution.ambiguousColumns,
    mappingConfirmed: resolution.mappingConfirmed,
    sectionOverride,
    batchCategory,
    batchSubCategory,
    warnings: batchWarnings,
    pendingNewCategories,
    status: 'staged',
    revision: 1,
    targetSyncVersion: snapshot.syncVersion,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + 2 * 60 * 60 * 1000).toISOString(),
    rows,
  };

  getStagingStore().set(importId, batch);
  const formulaWarningsByRow: Record<string, string[]> = {};
  parsed.rows.forEach((pr, idx) => {
    formulaWarningsByRow[`row_${pr.sourceRowNumber}_${idx + 1}`] =
      pr.formulaWarnings;
  });
  getStagingMetaStore().set(importId, {
    parsedRows: parsed.rows,
    perRowOverrides,
    formulaWarningsByRow,
    parseWarnings: parsed.warnings,
  });

  return {
    ok: true,
    staging: buildStagingView(batch, { warnings: batchWarnings }),
  };
}

export function getImportStagingView(
  importId: string,
  options?: {
    filterStatus?: ImportRowStatus | 'ALL';
    search?: string;
    page?: number;
    pageSize?: number;
  }
): StagingViewResponse | null {
  const batch = getStagingStore().get(importId);
  if (!batch) return null;
  return buildStagingView(batch, options);
}

export interface PatchImportStagingInput {
  expectedRevision?: number;
  columnMap?: Record<string, string>;
  confirmMapping?: boolean;
  sectionOverride?: ImportSectionChoice;
  batchCategory?: string;
  batchSubCategory?: string;
  editCells?: {
    rowId: string;
    cells?: Record<string, unknown>;
    sectionOverride?: AdminCatalogSection;
    categoryOverride?: string;
    subCategoryOverride?: string;
  }[];
  fixReviewCategory?: {
    category: string;
    subCategory?: string;
    rowIds?: string[];
  };
  selectAllValidUpdates?: boolean;
  selectedRowIds?: Record<string, boolean>;
  storePath?: string;
}

export function patchImportStaging(
  importId: string,
  patch: PatchImportStagingInput
):
  | { ok: true; staging: StagingViewResponse }
  | { ok: false; error: string; status: number } {
  const batch = getStagingStore().get(importId);
  if (!batch) {
    return { ok: false, error: 'Sesi staging impor tidak ditemukan atau sudah kedaluwarsa.', status: 404 };
  }
  if (batch.status === 'committed') {
    return { ok: false, error: 'Batch impor ini sudah disimpan ke katalog.', status: 409 };
  }
  if (
    typeof patch.expectedRevision === 'number' &&
    patch.expectedRevision !== batch.revision
  ) {
    return {
      ok: false,
      error: 'Revisi staging telah berubah. Muat ulang pratinjau sebelum melanjutkan.',
      status: 409,
    };
  }

  const meta = getStagingMetaStore().get(importId);
  if (!meta) {
    return { ok: false, error: 'Metadata baris staging tidak tersedia.', status: 500 };
  }

  const snapshot = getCatalogStateSnapshot(patch.storePath);

  if (patch.columnMap) {
    const mergedMap = { ...batch.columnMap, ...patch.columnMap };
    batch.columnMap = mergedMap;
    const reResolved = resolveColumnMapping(
      batch.detectedColumns,
      Object.values(snapshot.mappingProfiles),
      batch.sourceName,
      mergedMap,
      Boolean(patch.confirmMapping ?? batch.mappingConfirmed),
      meta.parsedRows.slice(0, 20).map((r) => r.data)
    );
    batch.columnMappings = reResolved.columnMappings;
  }
  if (patch.confirmMapping) {
    batch.mappingConfirmed = true;
  }
  if (patch.sectionOverride) {
    batch.sectionOverride = patch.sectionOverride;
  }
  if (patch.batchCategory !== undefined) {
    batch.batchCategory = patch.batchCategory.trim() || undefined;
  }
  if (patch.batchSubCategory !== undefined) {
    batch.batchSubCategory = patch.batchSubCategory.trim() || undefined;
  }

  if (Array.isArray(patch.editCells)) {
    for (const edit of patch.editCells) {
      const existing = meta.perRowOverrides[edit.rowId] ?? {};
      meta.perRowOverrides[edit.rowId] = {
        cells: edit.cells
          ? { ...(existing.cells ?? {}), ...edit.cells }
          : existing.cells,
        sectionOverride: edit.sectionOverride ?? existing.sectionOverride,
        categoryOverride:
          edit.categoryOverride !== undefined
            ? edit.categoryOverride.trim() || undefined
            : existing.categoryOverride,
        subCategoryOverride:
          edit.subCategoryOverride !== undefined
            ? edit.subCategoryOverride.trim() || undefined
            : existing.subCategoryOverride,
      };
    }
  }

  if (patch.fixReviewCategory?.category) {
    const cat = patch.fixReviewCategory.category.trim();
    const subCat = patch.fixReviewCategory.subCategory?.trim();
    if (cat) {
      const targetIds = patch.fixReviewCategory.rowIds
        ? new Set(patch.fixReviewCategory.rowIds)
        : null;
      for (const r of batch.rows) {
        if (r.status === 'REVIEW' && (!targetIds || targetIds.has(r.rowId))) {
          const existing = meta.perRowOverrides[r.rowId] ?? {};
          meta.perRowOverrides[r.rowId] = {
            ...existing,
            categoryOverride: cat,
            ...(subCat !== undefined ? { subCategoryOverride: subCat || undefined } : {}),
          };
        }
      }
    }
  }

  const previousSelections: Record<string, boolean> = {};
  for (const r of batch.rows) {
    if (r.status === 'NEW' || r.status === 'UPDATE') {
      previousSelections[r.rowId] = r.selected;
    }
  }
  if (patch.selectedRowIds) {
    for (const [rid, sel] of Object.entries(patch.selectedRowIds)) {
      previousSelections[rid] = Boolean(sel);
    }
  }

  const evaluated = evaluateStagingRows({
    parsedRows: meta.parsedRows,
    columnMap: batch.columnMap,
    mappingConfirmed: batch.mappingConfirmed,
    ambiguousColumns: batch.ambiguousColumns,
    sectionOverride: batch.sectionOverride,
    batchCategory: batch.batchCategory,
    batchSubCategory: batch.batchSubCategory,
    perRowOverrides: meta.perRowOverrides,
    previousSelections,
    snapshot,
  });

  if (typeof patch.selectAllValidUpdates === 'boolean') {
    for (const r of evaluated) {
      if (r.status === 'UPDATE') {
        r.selected = patch.selectAllValidUpdates;
      }
    }
  }

  const batchWarnings = computeStagingBatchWarnings(
    evaluated,
    snapshot,
    meta.parseWarnings
  );
  const pendingNewCategories = collectPendingNewCategories(
    evaluated,
    snapshot.categories
  );
  if (pendingNewCategories.length > MAX_AUTO_CATEGORIES_PER_BATCH) {
    batchWarnings.push(
      `Terdeteksi ${pendingNewCategories.length} kategori baru otomatis (batas maksimal ${MAX_AUTO_CATEGORIES_PER_BATCH} per batch). Petakan ke kategori resmi sebelum publikasi.`
    );
  } else if (pendingNewCategories.length > 0) {
    batchWarnings.push(
      `Akan membuat ${pendingNewCategories.length} kategori baru otomatis berstatus "Baru (auto)" setelah konfirmasi.`
    );
  }

  batch.rows = evaluated;
  batch.warnings = batchWarnings;
  batch.pendingNewCategories = pendingNewCategories;
  batch.revision += 1;
  return { ok: true, staging: buildStagingView(batch, { warnings: batchWarnings }) };
}

export function exportStagingProblemsCsv(importId: string): {
  ok: true;
  csv: string;
  fileName: string;
} | { ok: false; error: string; status: number } {
  const batch = getStagingStore().get(importId);
  if (!batch) {
    return { ok: false, error: 'Batch staging tidak ditemukan.', status: 404 };
  }

  const problemRows = batch.rows.filter(
    (r) => r.status === 'INVALID' || r.status === 'REVIEW' || r.status === 'DUPLICATE'
  );
  const rawKeys = batch.detectedColumns;
  const headerCells = [
    'baris_sumber',
    'status',
    'section_terdeteksi',
    'kategori',
    'alasan',
    ...rawKeys,
  ].map((h) => escapeCsvCell(h));

  const lines = [headerCells.join(',')];
  for (const row of problemRows) {
    const lineCells = [
      row.sourceRowNumber,
      row.status,
      row.effectiveSection,
      row.category,
      row.reasons.join(' | '),
      ...rawKeys.map((k) => row.rawRow[k] ?? ''),
    ].map((c) => escapeCsvCell(c));
    lines.push(lineCells.join(','));
  }

  // UTF-8 BOM + CRLF for Excel Indonesian compatibility
  const csv = `\uFEFF${lines.join('\r\n')}`;
  const safeName = batch.sourceName
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .slice(0, 40) || 'impor';
  return {
    ok: true,
    csv,
    fileName: `baris_bermasalah_${safeName}.csv`,
  };
}

export interface CommitImportStagingInput {
  revision: number;
  selectedRowIds?: string[];
  idempotencyKey?: string;
  actor: string;
  saveMappingProfile?: boolean;
  confirmAutoCreateCategories?: boolean;
  simulateFailureAfterStage?: boolean;
  skipThumbnailEnrichment?: boolean;
  storePath?: string;
}

export function commitImportStaging(
  importId: string,
  input: CommitImportStagingInput
): CommitBulkCatalogResult {
  const batch = getStagingStore().get(importId);
  if (!batch) {
    return {
      ok: false,
      error: 'Sesi staging impor tidak ditemukan atau sudah kedaluwarsa.',
      status: 404,
    };
  }

  if (batch.status === 'committed') {
    const snap = getCatalogStateSnapshot(input.storePath);
    const prev = snap.importHistory.find((h) => h.batchId === importId);
    if (prev && input.idempotencyKey) {
      return {
        ok: true,
        syncVersion: snap.syncVersion,
        historyEntry: prev,
        idempotentReplay: true,
      };
    }
    return {
      ok: false,
      error: 'Batch impor ini sudah disimpan sebelumnya.',
      status: 409,
    };
  }

  if (input.revision !== batch.revision) {
    return {
      ok: false,
      error: 'Revisi staging telah berubah sebelum disimpan. Muat ulang pratinjau.',
      status: 409,
    };
  }

  if (Array.isArray(input.selectedRowIds)) {
    const selectedSet = new Set(input.selectedRowIds);
    for (const row of batch.rows) {
      if (selectedSet.has(row.rowId) && (row.status === 'INVALID' || row.status === 'REVIEW' || row.status === 'DUPLICATE')) {
        return {
          ok: false,
          error: `Baris #${row.sourceRowNumber} berstatus ${row.status} tidak dapat dipublikasikan sebelum diperbaiki.`,
          status: 400,
        };
      }
      row.selected = selectedSet.has(row.rowId);
    }
  }

  const chosen = batch.rows.filter((r) => r.selected);
  if (chosen.length === 0) {
    return {
      ok: false,
      error: 'Pilih minimal 1 baris berstatus BARU atau PEMBARUAN yang valid untuk disimpan.',
      status: 400,
    };
  }

  const blocking = chosen.filter(
    (r) => r.status !== 'NEW' && r.status !== 'UPDATE'
  );
  if (blocking.length > 0) {
    return {
      ok: false,
      error: `Terdapat ${blocking.length} baris terpilih yang masih berstatus ${blocking[0].status}. Perbaiki atau batalkan centang sebelum menyimpan.`,
      status: 400,
    };
  }

  const snapForCat = getCatalogStateSnapshot(input.storePath);
  const pendingForChosen = collectPendingNewCategories(chosen, snapForCat.categories);
  if (pendingForChosen.length > MAX_AUTO_CATEGORIES_PER_BATCH) {
    return {
      ok: false,
      error: `Maksimal ${MAX_AUTO_CATEGORIES_PER_BATCH} kategori baru otomatis per batch impor (${pendingForChosen.length} terdeteksi). Petakan kategori secara manual terlebih dahulu.`,
      status: 400,
    };
  }
  if (pendingForChosen.length > 0 && !input.confirmAutoCreateCategories) {
    const previewNames = pendingForChosen
      .slice(0, 3)
      .map((c) => (c.parentName ? `${c.parentName} / ${c.name}` : c.name))
      .join(', ');
    return {
      ok: false,
      error: `Batch ini akan membuat ${pendingForChosen.length} kategori baru (${previewNames}). Centang konfirmasi pembuatan kategori baru sebelum menyimpan.`,
      status: 400,
    };
  }

  const videos: ContentItem[] = [];
  const products: ProductItem[] = [];
  const keywords: KeywordItem[] = [];
  const productViewEntries: ProductViewCatalogEntry[] = [];

  for (const row of chosen) {
    if (!row.normalized || row.effectiveSection === 'REVIEW') continue;
    if (row.effectiveSection === 'content') {
      videos.push(row.normalized as unknown as ContentItem);
    } else if (row.effectiveSection === 'products') {
      products.push(row.normalized as unknown as ProductItem);
    } else if (row.effectiveSection === 'keywords') {
      keywords.push(row.normalized as unknown as KeywordItem);
    } else if (row.effectiveSection === 'product-view') {
      productViewEntries.push(row.normalized as unknown as ProductViewCatalogEntry);
    }
  }

  const summary = computeStagingSummary(batch.rows);
  const mappingProfile = input.saveMappingProfile
    ? createMappingProfileObject(
        batch.sourceName,
        batch.headerSignature,
        batch.columnMap,
        batch.sectionOverride
      )
    : undefined;

  const commitRes = commitBulkCatalogTransaction(
    {
      batchId: batch.importId,
      targetSyncVersion: batch.targetSyncVersion,
      idempotencyKey: input.idempotencyKey,
      actor: input.actor,
      sourceName: batch.sourceName,
      videos,
      products,
      keywords,
      productViewEntries,
      autoCreateCategories: pendingForChosen,
      mappingProfile,
      summary: {
        totalRows: summary.totalRows,
        newCount: videos.length + products.length + keywords.length + productViewEntries.length > 0 ? chosen.filter((r) => r.status === 'NEW').length : 0,
        updatedCount: chosen.filter((r) => r.status === 'UPDATE').length,
        skippedCount: summary.totalRows - chosen.length,
        reviewCount: summary.reviewCount,
        invalidCount: summary.invalidCount,
      },
      simulateFailureAfterStage: input.simulateFailureAfterStage,
    },
    input.storePath
  );

  if (commitRes.ok) {
    batch.status = 'committed';
    const productIds = Array.from(
      new Set(
        [
          ...keywords
            .map((k) => k.productId)
            .filter((id): id is string => Boolean(id)),
          ...productViewEntries
            .map((entry) => entry.product_id)
            .filter((id): id is string => Boolean(id)),
        ]
      )
    );
    if (productIds.length > 0) {
      fulfillProductRequestsForBatch(productIds, batch.importId, input.storePath);
    }
    // Pipeline thumbnail berjalan di latar belakang; satu gagal tidak menggagalkan batch.
    if (!input.skipThumbnailEnrichment && !isPgConfigured()) {
      setTimeout(() => {
        void enrichPendingThumbnails({ limit: 24, storePath: input.storePath }).catch(() => {});
      }, 0);
    }
  }

  return commitRes;
}
