import fs from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { buildSeedCategoryNodes, mapLegacyItemCategory } from './categories';
import type {
  CategoryNode,
  ContentItem,
  ImportHistoryEntry,
  KeywordItem,
  MappingProfile,
  ProductItem,
  ProductRequest,
  ProductRequestStatus,
  ProductRequestType,
  ProductViewCatalogEntry,
  RegisteredUserInternal,
  SaleStatus,
  SyncLogEntry,
  ThumbnailSource,
  ThumbnailStatus,
} from './types';
import type { IdempotencyRecord, PersistedStoreState } from './server-store';

declare global {
  var __katalisPgPool: Pool | undefined;
  var __katalisPgSchemaReady: Promise<void> | undefined;
}

export function isPgConfigured(): boolean {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return false;
  return /^postgres(ql)?:\/\//i.test(raw);
}

export function getPgPool(): Pool {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error('DATABASE_URL belum dikonfigurasi.');
  }
  if (!globalThis.__katalisPgPool) {
    globalThis.__katalisPgPool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalThis.__katalisPgPool;
}

export async function withPgTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPgPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function ensurePgSchema(): Promise<void> {
  const pool = getPgPool();
  const schemaPath = path.resolve(process.cwd(), 'db', 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await pool.query(sql);

  const migrationsDir = path.resolve(process.cwd(), 'db', 'migrations');
  if (fs.existsSync(migrationsDir)) {
    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();
    for (const file of files) {
      const mSql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      await pool.query(mSql);
    }
  }
}

export async function ensurePgSchemaOnce(): Promise<void> {
  if (!globalThis.__katalisPgSchemaReady) {
    globalThis.__katalisPgSchemaReady = ensurePgSchema().catch((err) => {
      globalThis.__katalisPgSchemaReady = undefined;
      throw err;
    });
  }
  return globalThis.__katalisPgSchemaReady;
}

export function resetPgSchemaInitForTests(): void {
  globalThis.__katalisPgSchemaReady = undefined;
}

function normalizeThumbnailStatus(raw: unknown): ThumbnailStatus {
  const s = String(raw ?? 'missing').toLowerCase();
  if (s === 'ready' || s === 'ok') return 'ready';
  if (s === 'pending') return 'pending';
  if (s === 'failed') return 'failed';
  return 'missing';
}

function normalizeThumbnailSource(raw: unknown): ThumbnailSource | null {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'upload' || s === 'url' || s === 'oembed' || s === 'manual' || s === 'cdn') {
    return s;
  }
  return null;
}

function toIsoStringOrNull(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val.toISOString();
  const d = new Date(String(val));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function toIsoString(val: unknown, fallback = new Date().toISOString()): string {
  return toIsoStringOrNull(val) ?? fallback;
}

function toNumberOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function safeJsonObject(val: unknown): Record<string, unknown> | undefined {
  if (val && typeof val === 'object' && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return undefined;
}

function safeJsonArray<T>(val: unknown): T[] {
  return Array.isArray(val) ? (val as T[]) : [];
}

function mapUserRow(r: Record<string, unknown>): RegisteredUserInternal {
  return {
    id: String(r.id),
    name: String(r.name),
    email: String(r.email ?? ''),
    phone: String(r.phone ?? ''),
    secretKeyHash: r.secret_key_hash ? String(r.secret_key_hash) : undefined,
    secretKeyFingerprint: r.secret_key_fingerprint ? String(r.secret_key_fingerprint) : undefined,
    secretKeyMasked: r.secret_key_masked ? String(r.secret_key_masked) : undefined,
    secretKeyEnc: r.secret_key_enc ? String(r.secret_key_enc) : undefined,
    keyMode: (r.key_mode as RegisteredUserInternal['keyMode']) ?? 'auto',
    authMethod: (r.auth_method as RegisteredUserInternal['authMethod']) ?? 'secret_key',
    tokenVersion: Number(r.token_version ?? 1),
    version: Number(r.version ?? 1),
    durationDays: Number(r.duration_days ?? 30),
    createdAt: toIsoString(r.created_at),
    updatedAt: toIsoString(r.updated_at),
    expiresAt: toIsoString(r.expires_at),
    status: r.status === 'revoked' ? 'revoked' : 'active',
    lastLoginAt: toIsoStringOrNull(r.last_login_at),
    note: r.note ? String(r.note) : undefined,
  };
}

function mapCategoryRow(r: Record<string, unknown>): CategoryNode {
  const statusRaw = String(r.status ?? 'active');
  const status: CategoryNode['status'] =
    statusRaw === 'hidden' || statusRaw === 'pending_review' ? statusRaw : 'active';
  const sourceRaw = String(r.source ?? '');
  const source: CategoryNode['source'] =
    sourceRaw === 'admin' || sourceRaw === 'auto' || sourceRaw === 'seed'
      ? sourceRaw
      : r.is_auto_created
      ? 'auto'
      : 'seed';
  return {
    id: String(r.id),
    parentId: r.parent_id ? String(r.parent_id) : null,
    name: String(r.name),
    slug: String(r.slug),
    sortOrder: Number(r.sort_order ?? 100),
    isActive: r.is_active === undefined ? statusRaw !== 'archived' && statusRaw !== 'hidden' : Boolean(r.is_active),
    status,
    source,
    isAutoCreated: Boolean(r.is_auto_created),
    visualKey: r.visual_key ? String(r.visual_key) : undefined,
    aliases: safeJsonArray<string>(r.aliases),
    createdAt: toIsoStringOrNull(r.created_at) ?? undefined,
    updatedAt: toIsoStringOrNull(r.updated_at) ?? undefined,
  };
}

function mapVideoRow(r: Record<string, unknown>): ContentItem {
  const labelRaw = r.label ? String(r.label) : null;
  const label: ContentItem['label'] = labelRaw === 'AD' || labelRaw === 'AI' ? labelRaw : null;
  const saleRaw = r.sale_status ? String(r.sale_status) : undefined;
  const saleStatus: SaleStatus | undefined =
    saleRaw === 'aktif' || saleRaw === 'nonaktif' || saleRaw === 'tidak_diketahui'
      ? saleRaw
      : undefined;
  const sourceRaw = String(r.source ?? 'Creator Affiliate');
  const source: ContentItem['source'] =
    sourceRaw === 'Official Brand' || sourceRaw === 'TikTok Shop Live'
      ? sourceRaw
      : 'Creator Affiliate';
  return {
    id: String(r.id),
    type: r.type === 'photo' ? 'photo' : 'video',
    caption: String(r.caption ?? ''),
    creatorHandle: String(r.creator_handle ?? ''),
    publishedAt: String(r.published_at ?? ''),
    postedAt: toIsoStringOrNull(r.posted_at) ?? undefined,
    duration: String(r.duration ?? '0:00'),
    durationSeconds: Number(r.duration_seconds ?? 0),
    label,
    isAd: Boolean(r.is_ad ?? label === 'AD'),
    saleStatus,
    source,
    category: String(r.category ?? 'Lainnya'),
    subCategory: r.sub_category ? String(r.sub_category) : undefined,
    categoryId: r.category_id ? String(r.category_id) : undefined,
    subcategoryId: r.subcategory_id ? String(r.subcategory_id) : undefined,
    views: toNumberOrNull(r.views),
    likes: toNumberOrNull(r.likes),
    comments: toNumberOrNull(r.comments),
    shares: toNumberOrNull(r.shares),
    engagementRate: toNumberOrNull(r.engagement_rate),
    sales: toNumberOrNull(r.sales),
    estimatedGmv: toNumberOrNull(r.estimated_gmv),
    commission: toNumberOrNull(r.commission),
    productId: String(r.product_id ?? ''),
    image: r.image ? String(r.image) : undefined,
    thumbnailKey: r.thumbnail_key ? String(r.thumbnail_key) : undefined,
    thumbnailStatus: normalizeThumbnailStatus(r.thumbnail_status),
    thumbnailSource: normalizeThumbnailSource(r.thumbnail_source) ?? undefined,
    thumbnailUpdatedAt: toIsoStringOrNull(r.thumbnail_updated_at) ?? undefined,
    visualKey: String(r.visual_key ?? 'video_skincare'),
    tiktokUrl: String(r.tiktok_url ?? ''),
    autoCategorized: Boolean(r.auto_categorized),
    categoryReason: r.category_reason ? String(r.category_reason) : undefined,
    categorySource: r.category_source ? (String(r.category_source) as ContentItem['categorySource']) : undefined,
    shopVerified: Boolean(r.shop_verified),
    validationStatus: r.validation_status
      ? (String(r.validation_status) as ContentItem['validationStatus'])
      : undefined,
    extra: safeJsonObject(r.extra),
    updatedAt: toIsoStringOrNull(r.updated_at) ?? undefined,
  };
}

function mapProductRow(r: Record<string, unknown>): ProductItem {
  const badgeRaw = r.badge ? String(r.badge) : null;
  const badge: ProductItem['badge'] =
    badgeRaw === 'Trending' || badgeRaw === 'New' ? badgeRaw : null;
  return {
    id: String(r.id),
    name: String(r.name ?? ''),
    category: String(r.category ?? 'Lainnya'),
    subcategory: String(r.subcategory ?? 'General'),
    subCategory: r.sub_category ? String(r.sub_category) : undefined,
    categoryId: r.category_id ? String(r.category_id) : undefined,
    subcategoryId: r.subcategory_id ? String(r.subcategory_id) : undefined,
    shopName: String(r.shop_name ?? '—'),
    price: toNumberOrNull(r.price),
    priceMin: toNumberOrNull(r.price_min),
    priceMax: toNumberOrNull(r.price_max),
    rating: toNumberOrNull(r.rating),
    commission: toNumberOrNull(r.commission),
    views: toNumberOrNull(r.views),
    unitsSold: toNumberOrNull(r.units_sold),
    estimatedGmv: toNumberOrNull(r.estimated_gmv),
    salesGrowth: toNumberOrNull(r.sales_growth),
    conversionRate: toNumberOrNull(r.conversion_rate),
    affiliateCreators: toNumberOrNull(r.affiliate_creators),
    trendingRank: toNumberOrNull(r.trending_rank),
    badge,
    description: String(r.description ?? ''),
    tiktokShopUrl: String(r.tiktok_shop_url ?? ''),
    image: r.image ? String(r.image) : undefined,
    thumbnailKey: r.thumbnail_key ? String(r.thumbnail_key) : undefined,
    thumbnailStatus: normalizeThumbnailStatus(r.thumbnail_status),
    thumbnailSource: normalizeThumbnailSource(r.thumbnail_source) ?? undefined,
    thumbnailUpdatedAt: toIsoStringOrNull(r.thumbnail_updated_at) ?? undefined,
    visualKey: String(r.visual_key ?? 'product_serum'),
    gallery: safeJsonArray(r.gallery),
    addedAt: String(r.added_at ?? ''),
    historicalData: (r.historical_data as ProductItem['historicalData']) ?? null,
    creators: safeJsonArray(r.creators),
    autoCategorized: Boolean(r.auto_categorized),
    categoryReason: r.category_reason ? String(r.category_reason) : undefined,
    categorySource: r.category_source ? (String(r.category_source) as ProductItem['categorySource']) : undefined,
    shopVerified: Boolean(r.shop_verified),
    validationStatus: r.validation_status
      ? (String(r.validation_status) as ProductItem['validationStatus'])
      : undefined,
    extra: safeJsonObject(r.extra),
    updatedAt: toIsoStringOrNull(r.updated_at) ?? undefined,
  };
}

function mapKeywordRow(r: Record<string, unknown>): KeywordItem {
  return {
    id: String(r.id),
    productId: r.product_id ? String(r.product_id) : null,
    keyword: String(r.keyword ?? ''),
    category: r.category ? String(r.category) : undefined,
    subCategory: r.sub_category ? String(r.sub_category) : undefined,
    categoryId: r.category_id ? String(r.category_id) : undefined,
    subcategoryId: r.subcategory_id ? String(r.subcategory_id) : undefined,
    market: r.market ? String(r.market) : undefined,
    periode: r.periode ? String(r.periode) : undefined,
    relevance: (r.relevance as KeywordItem['relevance']) ?? null,
    relevanceScore: toNumberOrNull(r.relevance_score),
    estimatedVolume: toNumberOrNull(r.estimated_volume),
    growth: toNumberOrNull(r.growth),
    competition: (r.competition as KeywordItem['competition']) ?? null,
    relatedContentCount: toNumberOrNull(r.related_content_count),
    demandIndex: toNumberOrNull(r.demand_index),
    supplyIndex: toNumberOrNull(r.supply_index),
    keywordGapScore: toNumberOrNull(r.keyword_gap_score),
    opportunityScore: toNumberOrNull(r.opportunity_score),
    trend: Array.isArray(r.trend) ? (r.trend as number[]) : null,
    isLongTail: Boolean(r.is_long_tail),
    relatedKeywords: safeJsonArray<string>(r.related_keywords),
    suggestedAngles: safeJsonArray<string>(r.suggested_angles),
    autoCategorized: Boolean(r.auto_categorized),
    categoryReason: r.category_reason ? String(r.category_reason) : undefined,
    categorySource: r.category_source ? (String(r.category_source) as KeywordItem['categorySource']) : undefined,
    extra: safeJsonObject(r.extra),
    updatedAt: toIsoStringOrNull(r.updated_at) ?? undefined,
  };
}

function mapProductViewRow(r: Record<string, unknown>): ProductViewCatalogEntry {
  return {
    product_id: String(r.product_id),
    campaign: r.campaign as ProductViewCatalogEntry['campaign'],
    customProductView: (r.custom_product_view as ProductViewCatalogEntry['customProductView']) ?? undefined,
    extra: safeJsonObject(r.extra),
    updatedAt: toIsoString(r.updated_at),
  };
}

function mapProductRequestRow(r: Record<string, unknown>): ProductRequest {
  const statusRaw = String(r.status ?? 'pending');
  const status: ProductRequestStatus =
    statusRaw === 'processing' || statusRaw === 'available' || statusRaw === 'rejected'
      ? statusRaw
      : 'pending';
  return {
    id: String(r.id),
    userId: String(r.user_id),
    productId: String(r.product_id),
    productUrlRaw: String(r.product_url_raw ?? ''),
    requestTypes: safeJsonArray<ProductRequestType>(r.request_types),
    note: String(r.note ?? ''),
    status,
    adminNote: String(r.admin_note ?? ''),
    publicNote: String(r.public_note ?? ''),
    createdAt: toIsoString(r.created_at),
    resolvedAt: toIsoStringOrNull(r.resolved_at),
    fulfilledByBatchId: r.fulfilled_by_batch_id ? String(r.fulfilled_by_batch_id) : null,
  };
}

function mapMappingProfileRow(r: Record<string, unknown>): MappingProfile {
  return {
    profileKey: String(r.profile_key),
    sourceName: String(r.source_name),
    headerSignature: String(r.header_signature),
    sectionHint: r.section_hint ? (String(r.section_hint) as MappingProfile['sectionHint']) : undefined,
    columnMap: (safeJsonObject(r.column_map) as Record<string, string>) ?? {},
    updatedAt: toIsoString(r.updated_at),
  };
}

function mapImportHistoryRow(r: Record<string, unknown>): ImportHistoryEntry {
  return {
    id: String(r.id),
    batchId: String(r.batch_id),
    actor: String(r.actor),
    sourceName: String(r.source_name),
    totalRows: Number(r.total_rows ?? 0),
    savedCount: Number(r.saved_count ?? 0),
    newCount: Number(r.new_count ?? 0),
    updatedCount: Number(r.updated_count ?? 0),
    skippedCount: Number(r.skipped_count ?? 0),
    reviewCount: Number(r.review_count ?? 0),
    invalidCount: Number(r.invalid_count ?? 0),
    syncVersionAfter: Number(r.sync_version_after ?? 1),
    status: r.status === 'rolled_back' ? 'rolled_back' : 'committed',
    sectionsCommitted: (safeJsonObject(r.sections_committed) as ImportHistoryEntry['sectionsCommitted']) ?? undefined,
    createdAt: toIsoString(r.created_at),
  };
}

function mapSyncLogRow(r: Record<string, unknown>): SyncLogEntry {
  return {
    id: String(r.id),
    section: String(r.section) as SyncLogEntry['section'],
    action: String(r.action) as SyncLogEntry['action'],
    summary: String(r.summary ?? ''),
    count: Number(r.count ?? 0),
    engine: r.engine === 'python' ? 'python' : 'typescript',
    actor: r.actor ? String(r.actor) : undefined,
    targetId: r.target_id ? String(r.target_id) : undefined,
    result: r.result ? (String(r.result) as SyncLogEntry['result']) : undefined,
    timestamp: toIsoString(r.timestamp),
  };
}

export interface PgStoreMeta {
  adminCredentialHash: string | null;
  adminTokenVersion: number;
  syncVersion: number;
  dailyProductRequestLimit: number;
  settings: Record<string, unknown>;
  updatedAt: string;
}

export async function getPgStoreMeta(): Promise<PgStoreMeta> {
  await ensurePgSchemaOnce();
  const res = await getPgPool().query(
    `SELECT admin_credential_hash, admin_token_version, sync_version,
            daily_product_request_limit, settings, updated_at
     FROM store_meta WHERE id = 1`
  );
  if (res.rows.length === 0) {
    return {
      adminCredentialHash: null,
      adminTokenVersion: 1,
      syncVersion: 1,
      dailyProductRequestLimit: 10,
      settings: {},
      updatedAt: new Date().toISOString(),
    };
  }
  const r = res.rows[0];
  return {
    adminCredentialHash: r.admin_credential_hash ? String(r.admin_credential_hash) : null,
    adminTokenVersion: Number(r.admin_token_version ?? 1),
    syncVersion: Number(r.sync_version ?? 1),
    dailyProductRequestLimit: Math.max(1, Number(r.daily_product_request_limit ?? 10)),
    settings: safeJsonObject(r.settings) ?? {},
    updatedAt: toIsoString(r.updated_at),
  };
}

export async function upsertStoreMetaTx(
  client: PoolClient,
  meta: {
    adminCredentialHash?: string | null;
    adminTokenVersion?: number;
    syncVersion?: number;
    dailyProductRequestLimit?: number;
    settings?: Record<string, unknown>;
    updatedAt?: string;
    preserveExistingHash?: boolean;
  }
): Promise<void> {
  const hashVal = meta.adminCredentialHash ?? null;
  const tv = meta.adminTokenVersion ?? 1;
  const sv = meta.syncVersion ?? 1;
  const limit = Math.max(1, Math.min(100, Number(meta.dailyProductRequestLimit ?? 10)));
  const settingsJson = JSON.stringify(meta.settings ?? {});
  const updatedAt = meta.updatedAt ?? new Date().toISOString();

  await client.query(
    `INSERT INTO store_meta (
       id, admin_credential_hash, admin_token_version, sync_version,
       daily_product_request_limit, settings, updated_at
     ) VALUES (1, $1, $2, $3, $4, $5::jsonb, $6)
     ON CONFLICT (id) DO UPDATE SET
       admin_credential_hash = ${
         meta.preserveExistingHash
           ? 'COALESCE(EXCLUDED.admin_credential_hash, store_meta.admin_credential_hash)'
           : 'EXCLUDED.admin_credential_hash'
       },
       admin_token_version = EXCLUDED.admin_token_version,
       sync_version = EXCLUDED.sync_version,
       daily_product_request_limit = EXCLUDED.daily_product_request_limit,
       settings = EXCLUDED.settings,
       updated_at = EXCLUDED.updated_at`,
    [hashVal, tv, sv, limit, settingsJson, updatedAt]
  );
}

export async function seedCategoriesTx(client: PoolClient): Promise<void> {
  const seeds = buildSeedCategoryNodes();
  for (const c of seeds) {
    await client.query(
      `INSERT INTO categories (
        id, parent_id, name, slug, sort_order, is_active, status,
        is_auto_created, source, visual_key, aliases, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)
      ON CONFLICT (id) DO NOTHING`,
      [
        c.id,
        c.parentId,
        c.name,
        c.slug,
        c.sortOrder,
        c.isActive,
        c.status,
        Boolean(c.isAutoCreated),
        c.source ?? (c.isAutoCreated ? 'auto' : 'seed'),
        c.visualKey ?? 'video_skincare',
        JSON.stringify(c.aliases ?? []),
        c.createdAt ?? new Date().toISOString(),
        c.updatedAt ?? new Date().toISOString(),
      ]
    );
  }
}

export async function upsertCategoriesTx(
  client: PoolClient,
  categories: CategoryNode[]
): Promise<void> {
  const sorted = [
    ...categories.filter((c) => c.parentId === null),
    ...categories.filter((c) => c.parentId !== null),
  ];
  for (const c of sorted) {
    await client.query(
      `INSERT INTO categories (
        id, parent_id, name, slug, sort_order, is_active, status,
        is_auto_created, source, visual_key, aliases, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13)
      ON CONFLICT (id) DO UPDATE SET
        parent_id = EXCLUDED.parent_id,
        name = EXCLUDED.name,
        slug = EXCLUDED.slug,
        sort_order = EXCLUDED.sort_order,
        is_active = EXCLUDED.is_active,
        status = EXCLUDED.status,
        is_auto_created = EXCLUDED.is_auto_created,
        source = EXCLUDED.source,
        visual_key = EXCLUDED.visual_key,
        aliases = EXCLUDED.aliases,
        updated_at = NOW()`,
      [
        c.id,
        c.parentId,
        c.name,
        c.slug,
        c.sortOrder,
        c.isActive,
        c.status,
        Boolean(c.isAutoCreated),
        c.source ?? (c.isAutoCreated ? 'auto' : 'seed'),
        c.visualKey ?? 'video_skincare',
        JSON.stringify(c.aliases ?? []),
        c.createdAt ?? new Date().toISOString(),
        c.updatedAt ?? new Date().toISOString(),
      ]
    );
  }
}

export async function migrateLegacyCategoriesTx(client: PoolClient): Promise<void> {
  await seedCategoriesTx(client);

  const videosRes = await client.query<{ id: string; category: string; sub_category: string | null; caption: string }>(
    'SELECT id, category, sub_category, caption FROM videos'
  );
  for (const row of videosRes.rows) {
    const mapped = mapLegacyItemCategory(row.category, row.sub_category ?? undefined, row.caption);
    if (mapped.migrated) {
      await client.query(
        'UPDATE videos SET category = $2, sub_category = COALESCE($3, sub_category), category_id = COALESCE($4, category_id) WHERE id = $1',
        [row.id, mapped.category, mapped.subCategory ?? null, mapped.categoryId ?? null]
      );
    }
  }

  const prodRes = await client.query<{ id: string; category: string; subcategory: string; name: string }>(
    'SELECT id, category, subcategory, name FROM products'
  );
  for (const row of prodRes.rows) {
    const mapped = mapLegacyItemCategory(row.category, row.subcategory, row.name);
    if (mapped.migrated) {
      await client.query(
        'UPDATE products SET category = $2, category_id = COALESCE($3, category_id) WHERE id = $1',
        [row.id, mapped.category, mapped.categoryId ?? null]
      );
    }
  }
}

export async function getCategoriesFromPg(): Promise<CategoryNode[]> {
  await ensurePgSchemaOnce();
  const res = await getPgPool().query(
    `SELECT id, parent_id, name, slug, sort_order, is_active, status,
            source, is_auto_created, visual_key, aliases, created_at, updated_at
     FROM categories
     ORDER BY parent_id NULLS FIRST, sort_order ASC, name ASC`
  );
  return res.rows.map((r) => mapCategoryRow(r as Record<string, unknown>));
}

export async function upsertVideosTx(
  client: PoolClient,
  videos: ContentItem[],
  validCategoryIds?: Set<string>
): Promise<void> {
  for (const v of videos) {
    const catId = v.categoryId && (!validCategoryIds || validCategoryIds.has(v.categoryId)) ? v.categoryId : null;
    const subCatId = v.subcategoryId && (!validCategoryIds || validCategoryIds.has(v.subcategoryId)) ? v.subcategoryId : null;
    await client.query(
      `INSERT INTO videos (
        id, type, caption, creator_handle, published_at, posted_at, duration, duration_seconds,
        label, is_ad, sale_status, source, category, sub_category, category_id, subcategory_id,
        views, likes, comments, shares, engagement_rate,
        sales, estimated_gmv, commission, product_id, image,
        thumbnail_key, thumbnail_status, thumbnail_source, thumbnail_updated_at,
        visual_key, tiktok_url,
        auto_categorized, category_reason, category_source, shop_verified,
        validation_status, extra, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
        $17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38::jsonb,NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        type = EXCLUDED.type,
        caption = EXCLUDED.caption,
        creator_handle = EXCLUDED.creator_handle,
        published_at = EXCLUDED.published_at,
        posted_at = COALESCE(EXCLUDED.posted_at, videos.posted_at),
        duration = EXCLUDED.duration,
        duration_seconds = EXCLUDED.duration_seconds,
        label = EXCLUDED.label,
        is_ad = EXCLUDED.is_ad,
        sale_status = COALESCE(EXCLUDED.sale_status, videos.sale_status),
        source = EXCLUDED.source,
        category = EXCLUDED.category,
        sub_category = EXCLUDED.sub_category,
        category_id = EXCLUDED.category_id,
        subcategory_id = EXCLUDED.subcategory_id,
        views = EXCLUDED.views,
        likes = EXCLUDED.likes,
        comments = EXCLUDED.comments,
        shares = EXCLUDED.shares,
        engagement_rate = EXCLUDED.engagement_rate,
        sales = EXCLUDED.sales,
        estimated_gmv = EXCLUDED.estimated_gmv,
        commission = EXCLUDED.commission,
        product_id = EXCLUDED.product_id,
        image = COALESCE(EXCLUDED.image, videos.image),
        thumbnail_key = COALESCE(EXCLUDED.thumbnail_key, videos.thumbnail_key),
        thumbnail_status = EXCLUDED.thumbnail_status,
        thumbnail_source = COALESCE(EXCLUDED.thumbnail_source, videos.thumbnail_source),
        thumbnail_updated_at = COALESCE(EXCLUDED.thumbnail_updated_at, videos.thumbnail_updated_at),
        visual_key = EXCLUDED.visual_key,
        tiktok_url = EXCLUDED.tiktok_url,
        auto_categorized = EXCLUDED.auto_categorized,
        category_reason = EXCLUDED.category_reason,
        category_source = EXCLUDED.category_source,
        shop_verified = EXCLUDED.shop_verified,
        validation_status = EXCLUDED.validation_status,
        extra = COALESCE(EXCLUDED.extra, videos.extra),
        updated_at = NOW()`,
      [
        v.id,
        v.type,
        v.caption,
        v.creatorHandle,
        v.publishedAt,
        toIsoStringOrNull(v.postedAt),
        v.duration,
        v.durationSeconds,
        v.label,
        Boolean(v.isAd ?? v.label === 'AD'),
        v.saleStatus ?? null,
        v.source,
        v.category,
        v.subCategory ?? null,
        catId,
        subCatId,
        v.views,
        v.likes,
        v.comments,
        v.shares,
        v.engagementRate,
        v.sales,
        v.estimatedGmv,
        v.commission ?? null,
        v.productId,
        v.image ?? null,
        v.thumbnailKey ?? null,
        normalizeThumbnailStatus(v.thumbnailStatus),
        normalizeThumbnailSource(v.thumbnailSource),
        toIsoStringOrNull(v.thumbnailUpdatedAt),
        v.visualKey,
        v.tiktokUrl,
        Boolean(v.autoCategorized),
        v.categoryReason ?? null,
        v.categorySource ?? null,
        Boolean(v.shopVerified),
        v.validationStatus ?? 'manual',
        v.extra ? JSON.stringify(v.extra) : null,
      ]
    );
  }
}

export async function upsertProductsTx(
  client: PoolClient,
  products: ProductItem[],
  validCategoryIds?: Set<string>
): Promise<void> {
  for (const p of products) {
    const catId = p.categoryId && (!validCategoryIds || validCategoryIds.has(p.categoryId)) ? p.categoryId : null;
    const subCatId = p.subcategoryId && (!validCategoryIds || validCategoryIds.has(p.subcategoryId)) ? p.subcategoryId : null;
    await client.query(
      `INSERT INTO products (
        id, name, category, subcategory, sub_category, category_id, subcategory_id,
        shop_name, price, price_min, price_max, rating, commission,
        views, units_sold, estimated_gmv, sales_growth, conversion_rate,
        affiliate_creators, trending_rank, badge, description, tiktok_shop_url,
        image, thumbnail_key, thumbnail_status, thumbnail_source, thumbnail_updated_at,
        visual_key, gallery, added_at, historical_data, creators,
        auto_categorized, category_reason, category_source, shop_verified,
        validation_status, extra, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,
        $24,$25,$26,$27,$28,$29,$30::jsonb,$31,$32::jsonb,$33::jsonb,$34,$35,$36,$37,$38,$39::jsonb,NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        category = EXCLUDED.category,
        subcategory = EXCLUDED.subcategory,
        sub_category = EXCLUDED.sub_category,
        category_id = EXCLUDED.category_id,
        subcategory_id = EXCLUDED.subcategory_id,
        shop_name = EXCLUDED.shop_name,
        price = EXCLUDED.price,
        price_min = EXCLUDED.price_min,
        price_max = EXCLUDED.price_max,
        rating = EXCLUDED.rating,
        commission = EXCLUDED.commission,
        views = EXCLUDED.views,
        units_sold = EXCLUDED.units_sold,
        estimated_gmv = EXCLUDED.estimated_gmv,
        sales_growth = EXCLUDED.sales_growth,
        conversion_rate = EXCLUDED.conversion_rate,
        affiliate_creators = EXCLUDED.affiliate_creators,
        trending_rank = EXCLUDED.trending_rank,
        badge = EXCLUDED.badge,
        description = EXCLUDED.description,
        tiktok_shop_url = EXCLUDED.tiktok_shop_url,
        image = COALESCE(EXCLUDED.image, products.image),
        thumbnail_key = COALESCE(EXCLUDED.thumbnail_key, products.thumbnail_key),
        thumbnail_status = EXCLUDED.thumbnail_status,
        thumbnail_source = COALESCE(EXCLUDED.thumbnail_source, products.thumbnail_source),
        thumbnail_updated_at = COALESCE(EXCLUDED.thumbnail_updated_at, products.thumbnail_updated_at),
        visual_key = EXCLUDED.visual_key,
        gallery = EXCLUDED.gallery,
        added_at = EXCLUDED.added_at,
        historical_data = EXCLUDED.historical_data,
        creators = EXCLUDED.creators,
        auto_categorized = EXCLUDED.auto_categorized,
        category_reason = EXCLUDED.category_reason,
        category_source = EXCLUDED.category_source,
        shop_verified = EXCLUDED.shop_verified,
        validation_status = EXCLUDED.validation_status,
        extra = COALESCE(EXCLUDED.extra, products.extra),
        updated_at = NOW()`,
      [
        p.id,
        p.name,
        p.category,
        p.subcategory,
        p.subCategory ?? null,
        catId,
        subCatId,
        p.shopName,
        p.price,
        p.priceMin ?? null,
        p.priceMax ?? null,
        p.rating,
        p.commission,
        p.views,
        p.unitsSold,
        p.estimatedGmv,
        p.salesGrowth,
        p.conversionRate,
        p.affiliateCreators,
        p.trendingRank,
        p.badge,
        p.description,
        p.tiktokShopUrl,
        p.image ?? null,
        p.thumbnailKey ?? null,
        normalizeThumbnailStatus(p.thumbnailStatus),
        normalizeThumbnailSource(p.thumbnailSource),
        toIsoStringOrNull(p.thumbnailUpdatedAt),
        p.visualKey,
        JSON.stringify(p.gallery ?? []),
        p.addedAt,
        p.historicalData ? JSON.stringify(p.historicalData) : null,
        JSON.stringify(p.creators ?? []),
        Boolean(p.autoCategorized),
        p.categoryReason ?? null,
        p.categorySource ?? null,
        Boolean(p.shopVerified),
        p.validationStatus ?? 'manual',
        p.extra ? JSON.stringify(p.extra) : null,
      ]
    );
  }
}

export async function upsertKeywordsTx(
  client: PoolClient,
  keywords: KeywordItem[],
  validCategoryIds?: Set<string>
): Promise<void> {
  for (const k of keywords) {
    const catId = k.categoryId && (!validCategoryIds || validCategoryIds.has(k.categoryId)) ? k.categoryId : null;
    const subCatId = k.subcategoryId && (!validCategoryIds || validCategoryIds.has(k.subcategoryId)) ? k.subcategoryId : null;
    await client.query(
      `INSERT INTO keywords (
        id, product_id, keyword, category, sub_category, category_id, subcategory_id,
        market, periode, relevance,
        relevance_score, estimated_volume, growth, competition,
        related_content_count, demand_index, supply_index, keyword_gap_score,
        opportunity_score, trend, is_long_tail, related_keywords, suggested_angles,
        auto_categorized, category_reason, category_source, extra, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
        $20::jsonb,$21,$22::jsonb,$23::jsonb,$24,$25,$26,$27::jsonb,NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        product_id = EXCLUDED.product_id,
        keyword = EXCLUDED.keyword,
        category = EXCLUDED.category,
        sub_category = EXCLUDED.sub_category,
        category_id = EXCLUDED.category_id,
        subcategory_id = EXCLUDED.subcategory_id,
        market = EXCLUDED.market,
        periode = EXCLUDED.periode,
        relevance = EXCLUDED.relevance,
        relevance_score = EXCLUDED.relevance_score,
        estimated_volume = EXCLUDED.estimated_volume,
        growth = EXCLUDED.growth,
        competition = EXCLUDED.competition,
        related_content_count = EXCLUDED.related_content_count,
        demand_index = EXCLUDED.demand_index,
        supply_index = EXCLUDED.supply_index,
        keyword_gap_score = EXCLUDED.keyword_gap_score,
        opportunity_score = EXCLUDED.opportunity_score,
        trend = EXCLUDED.trend,
        is_long_tail = EXCLUDED.is_long_tail,
        related_keywords = EXCLUDED.related_keywords,
        suggested_angles = EXCLUDED.suggested_angles,
        auto_categorized = EXCLUDED.auto_categorized,
        category_reason = EXCLUDED.category_reason,
        category_source = EXCLUDED.category_source,
        extra = COALESCE(EXCLUDED.extra, keywords.extra),
        updated_at = NOW()`,
      [
        k.id,
        k.productId,
        k.keyword,
        k.category ?? null,
        k.subCategory ?? null,
        catId,
        subCatId,
        k.market ?? null,
        k.periode ?? null,
        k.relevance,
        k.relevanceScore,
        k.estimatedVolume,
        k.growth,
        k.competition,
        k.relatedContentCount,
        k.demandIndex,
        k.supplyIndex,
        k.keywordGapScore,
        k.opportunityScore,
        k.trend ? JSON.stringify(k.trend) : null,
        k.isLongTail,
        JSON.stringify(k.relatedKeywords ?? []),
        JSON.stringify(k.suggestedAngles ?? []),
        Boolean(k.autoCategorized),
        k.categoryReason ?? null,
        k.categorySource ?? null,
        k.extra ? JSON.stringify(k.extra) : null,
      ]
    );
  }
}

export async function upsertProductViewTx(
  client: PoolClient,
  entries: ProductViewCatalogEntry[]
): Promise<void> {
  for (const pv of entries) {
    await client.query(
      `INSERT INTO product_view_records (
        product_id, campaign, custom_product_view, extra, updated_at
      ) VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5)
      ON CONFLICT (product_id) DO UPDATE SET
        campaign = EXCLUDED.campaign,
        custom_product_view = COALESCE(EXCLUDED.custom_product_view, product_view_records.custom_product_view),
        extra = COALESCE(EXCLUDED.extra, product_view_records.extra),
        updated_at = EXCLUDED.updated_at`,
      [
        pv.product_id,
        JSON.stringify(pv.campaign),
        pv.customProductView ? JSON.stringify(pv.customProductView) : null,
        pv.extra ? JSON.stringify(pv.extra) : null,
        toIsoString(pv.updatedAt),
      ]
    );
  }
}

export async function upsertUsersTx(
  client: PoolClient,
  users: RegisteredUserInternal[]
): Promise<void> {
  for (const u of users) {
    await client.query(
      `INSERT INTO users (
        id, name, email, phone, secret_key_hash, secret_key_fingerprint,
        secret_key_masked, secret_key_enc, key_mode, auth_method, token_version, version,
        duration_days, created_at, updated_at, expires_at, status,
        last_login_at, note
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19
      )
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        email = EXCLUDED.email,
        phone = EXCLUDED.phone,
        secret_key_hash = EXCLUDED.secret_key_hash,
        secret_key_fingerprint = EXCLUDED.secret_key_fingerprint,
        secret_key_masked = EXCLUDED.secret_key_masked,
        secret_key_enc = EXCLUDED.secret_key_enc,
        key_mode = EXCLUDED.key_mode,
        auth_method = EXCLUDED.auth_method,
        token_version = EXCLUDED.token_version,
        version = EXCLUDED.version,
        duration_days = EXCLUDED.duration_days,
        updated_at = EXCLUDED.updated_at,
        expires_at = EXCLUDED.expires_at,
        status = EXCLUDED.status,
        last_login_at = EXCLUDED.last_login_at,
        note = EXCLUDED.note`,
      [
        u.id,
        u.name,
        u.email,
        u.phone,
        u.secretKeyHash ?? null,
        u.secretKeyFingerprint ?? null,
        u.secretKeyMasked ?? null,
        u.secretKeyEnc ?? null,
        u.keyMode ?? 'auto',
        u.authMethod ?? 'secret_key',
        u.tokenVersion ?? 1,
        u.version ?? 1,
        u.durationDays,
        toIsoString(u.createdAt),
        toIsoString(u.updatedAt ?? u.createdAt),
        toIsoString(u.expiresAt),
        u.status,
        toIsoStringOrNull(u.lastLoginAt),
        u.note ?? null,
      ]
    );
  }
}

export async function upsertProductRequestsTx(
  client: PoolClient,
  requests: ProductRequest[]
): Promise<void> {
  for (const r of requests) {
    await client.query(
      `INSERT INTO product_requests (
        id, user_id, product_id, product_url_raw, request_types, note,
        status, admin_note, public_note, created_at, resolved_at, fulfilled_by_batch_id
      ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (id) DO UPDATE SET
        user_id = EXCLUDED.user_id,
        product_id = EXCLUDED.product_id,
        product_url_raw = EXCLUDED.product_url_raw,
        request_types = EXCLUDED.request_types,
        note = EXCLUDED.note,
        status = EXCLUDED.status,
        admin_note = EXCLUDED.admin_note,
        public_note = EXCLUDED.public_note,
        resolved_at = EXCLUDED.resolved_at,
        fulfilled_by_batch_id = EXCLUDED.fulfilled_by_batch_id`,
      [
        r.id,
        r.userId,
        r.productId,
        r.productUrlRaw ?? '',
        JSON.stringify(r.requestTypes ?? []),
        r.note ?? '',
        r.status,
        r.adminNote ?? '',
        r.publicNote ?? '',
        toIsoString(r.createdAt),
        toIsoStringOrNull(r.resolvedAt),
        r.fulfilledByBatchId ?? null,
      ]
    );
  }
}

export async function upsertMappingProfileTx(
  client: PoolClient,
  profile: MappingProfile
): Promise<void> {
  await client.query(
    `INSERT INTO mapping_profiles (
      profile_key, source_name, header_signature, section_hint, column_map, updated_at
    ) VALUES ($1,$2,$3,$4,$5::jsonb,$6)
    ON CONFLICT (profile_key) DO UPDATE SET
      source_name = EXCLUDED.source_name,
      header_signature = EXCLUDED.header_signature,
      section_hint = EXCLUDED.section_hint,
      column_map = EXCLUDED.column_map,
      updated_at = EXCLUDED.updated_at`,
    [
      profile.profileKey,
      profile.sourceName,
      profile.headerSignature,
      profile.sectionHint ?? null,
      JSON.stringify(profile.columnMap),
      toIsoString(profile.updatedAt),
    ]
  );
}

export async function insertImportHistoryTx(
  client: PoolClient,
  entry: ImportHistoryEntry
): Promise<void> {
  await client.query(
    `INSERT INTO import_history (
      id, batch_id, actor, source_name, total_rows, saved_count,
      new_count, updated_count, skipped_count, review_count, invalid_count,
      sync_version_after, status, sections_committed, created_at
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)
    ON CONFLICT (id) DO NOTHING`,
    [
      entry.id,
      entry.batchId,
      entry.actor,
      entry.sourceName,
      entry.totalRows,
      entry.savedCount,
      entry.newCount,
      entry.updatedCount,
      entry.skippedCount,
      entry.reviewCount,
      entry.invalidCount,
      entry.syncVersionAfter,
      entry.status,
      entry.sectionsCommitted ? JSON.stringify(entry.sectionsCommitted) : null,
      toIsoString(entry.createdAt),
    ]
  );
}

export async function insertSyncLogsTx(
  client: PoolClient,
  logs: SyncLogEntry[]
): Promise<void> {
  for (const l of logs) {
    await client.query(
      `INSERT INTO sync_logs (
        id, section, action, summary, count, engine, actor, target_id, result, timestamp
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (id) DO NOTHING`,
      [
        l.id,
        l.section,
        l.action,
        l.summary,
        l.count,
        l.engine,
        l.actor ?? null,
        l.targetId ?? null,
        l.result ?? null,
        toIsoString(l.timestamp),
      ]
    );
  }
}

export async function upsertIdempotencyRecordsTx(
  client: PoolClient,
  records: Record<string, IdempotencyRecord>
): Promise<void> {
  for (const [key, rec] of Object.entries(records)) {
    await client.query(
      `INSERT INTO idempotency_records (key, action, resource_id, status, created_at)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (key) DO NOTHING`,
      [key, rec.action, rec.resourceId, rec.status, toIsoString(rec.createdAt)]
    );
  }
}

export async function loadFullStoreFromPg(): Promise<PersistedStoreState> {
  await ensurePgSchemaOnce();
  const pool = getPgPool();
  const [
    metaRes,
    catRes,
    userRes,
    videoRes,
    productRes,
    keywordRes,
    pvRes,
    reqRes,
    mpRes,
    ihRes,
    logRes,
    idemRes,
  ] = await Promise.all([
    pool.query(
      `SELECT admin_credential_hash, admin_token_version, sync_version,
              daily_product_request_limit, settings, updated_at
       FROM store_meta WHERE id = 1`
    ),
    pool.query(
      `SELECT id, parent_id, name, slug, sort_order, is_active, status,
              source, is_auto_created, visual_key, aliases, created_at, updated_at
       FROM categories
       ORDER BY parent_id NULLS FIRST, sort_order ASC, name ASC`
    ),
    pool.query(
      `SELECT id, name, email, phone, secret_key_hash, secret_key_fingerprint,
              secret_key_masked, secret_key_enc, key_mode, auth_method, token_version,
              version, duration_days, created_at, updated_at, expires_at, status,
              last_login_at, note
       FROM users
       ORDER BY created_at DESC`
    ),
    pool.query(
      `SELECT * FROM videos ORDER BY updated_at DESC`
    ),
    pool.query(
      `SELECT * FROM products ORDER BY trending_rank ASC NULLS LAST, updated_at DESC`
    ),
    pool.query(
      `SELECT * FROM keywords ORDER BY opportunity_score DESC NULLS LAST, updated_at DESC`
    ),
    pool.query(
      `SELECT product_id, campaign, custom_product_view, extra, updated_at
       FROM product_view_records`
    ),
    pool.query(
      `SELECT * FROM product_requests ORDER BY created_at DESC`
    ),
    pool.query(
      `SELECT profile_key, source_name, header_signature, section_hint, column_map, updated_at
       FROM mapping_profiles ORDER BY updated_at DESC`
    ),
    pool.query(
      `SELECT * FROM import_history ORDER BY created_at DESC LIMIT 200`
    ),
    pool.query(
      `SELECT * FROM sync_logs ORDER BY timestamp DESC LIMIT 100`
    ),
    pool.query(
      `SELECT key, action, resource_id, status, created_at
       FROM idempotency_records ORDER BY created_at DESC LIMIT 500`
    ),
  ]);

  const meta = metaRes.rows[0];
  const productViewRecords: Record<string, ProductViewCatalogEntry> = {};
  for (const row of pvRes.rows) {
    const entry = mapProductViewRow(row as Record<string, unknown>);
    productViewRecords[entry.product_id] = entry;
  }

  const mappingProfiles: Record<string, MappingProfile> = {};
  for (const row of mpRes.rows) {
    const mp = mapMappingProfileRow(row as Record<string, unknown>);
    mappingProfiles[mp.profileKey] = mp;
  }

  const idempotencyRecords: Record<string, IdempotencyRecord> = {};
  for (const row of idemRes.rows) {
    idempotencyRecords[String(row.key)] = {
      action: String(row.action),
      resourceId: String(row.resource_id),
      status: Number(row.status),
      createdAt: toIsoString(row.created_at),
    };
  }

  return {
    adminCredentialHash: meta?.admin_credential_hash ? String(meta.admin_credential_hash) : null,
    adminTokenVersion: Number(meta?.admin_token_version ?? 1),
    categories: catRes.rows.map((r) => mapCategoryRow(r as Record<string, unknown>)),
    users: userRes.rows.map((r) => mapUserRow(r as Record<string, unknown>)),
    videos: videoRes.rows.map((r) => mapVideoRow(r as Record<string, unknown>)),
    products: productRes.rows.map((r) => mapProductRow(r as Record<string, unknown>)),
    keywords: keywordRes.rows.map((r) => mapKeywordRow(r as Record<string, unknown>)),
    productViewRecords,
    syncLogs: logRes.rows.map((r) => mapSyncLogRow(r as Record<string, unknown>)),
    mappingProfiles,
    importHistory: ihRes.rows.map((r) => mapImportHistoryRow(r as Record<string, unknown>)),
    idempotencyRecords,
    productRequests: reqRes.rows.map((r) => mapProductRequestRow(r as Record<string, unknown>)),
    settings: {
      dailyProductRequestLimit: Math.max(1, Number(meta?.daily_product_request_limit ?? 10)),
    },
    syncVersion: Number(meta?.sync_version ?? 1),
    updatedAt: toIsoString(meta?.updated_at),
  };
}

/** Simpan penuh state ke PostgreSQL di dalam satu transaksi (atomic), termasuk penghapusan baris yang sudah tiada. */
export async function saveFullStoreToPgTx(
  client: PoolClient,
  state: PersistedStoreState,
  options?: { pruneMissing?: boolean; preserveExistingHash?: boolean }
): Promise<void> {
  const prune = Boolean(options?.pruneMissing);

  await upsertStoreMetaTx(client, {
    adminCredentialHash: state.adminCredentialHash,
    adminTokenVersion: state.adminTokenVersion,
    syncVersion: state.syncVersion,
    dailyProductRequestLimit: state.settings.dailyProductRequestLimit,
    settings: state.settings as unknown as Record<string, unknown>,
    updatedAt: state.updatedAt,
    preserveExistingHash: options?.preserveExistingHash,
  });

  await upsertCategoriesTx(client, state.categories);
  const validCategoryIds = new Set(state.categories.map((c) => c.id));

  await upsertUsersTx(client, state.users);
  await upsertVideosTx(client, state.videos, validCategoryIds);
  await upsertProductsTx(client, state.products, validCategoryIds);
  await upsertKeywordsTx(client, state.keywords, validCategoryIds);
  await upsertProductViewTx(client, Object.values(state.productViewRecords));
  await upsertProductRequestsTx(client, state.productRequests);

  for (const profile of Object.values(state.mappingProfiles)) {
    await upsertMappingProfileTx(client, profile);
  }
  for (const h of state.importHistory) {
    await insertImportHistoryTx(client, h);
  }
  await insertSyncLogsTx(client, state.syncLogs);
  await upsertIdempotencyRecordsTx(client, state.idempotencyRecords);

  if (prune) {
    const deleteMissing = async (table: string, pkCol: string, ids: string[]) => {
      if (ids.length === 0) {
        await client.query(`DELETE FROM ${table}`);
      } else {
        await client.query(`DELETE FROM ${table} WHERE NOT (${pkCol} = ANY($1::text[]))`, [ids]);
      }
    };
    await deleteMissing('users', 'id', state.users.map((u) => u.id));
    await deleteMissing('videos', 'id', state.videos.map((v) => v.id));
    await deleteMissing('products', 'id', state.products.map((p) => p.id));
    await deleteMissing('keywords', 'id', state.keywords.map((k) => k.id));
    await deleteMissing('product_view_records', 'product_id', Object.keys(state.productViewRecords));
    await deleteMissing('product_requests', 'id', state.productRequests.map((r) => r.id));
    await deleteMissing('mapping_profiles', 'profile_key', Object.keys(state.mappingProfiles));
    await deleteMissing('categories', 'id', state.categories.map((c) => c.id));
  }
}

/* ===================== TARGETED FAST QUERIES (tanpa memuat seluruh DB) ===================== */

export async function getPgUserById(id: string): Promise<RegisteredUserInternal | null> {
  await ensurePgSchemaOnce();
  const res = await getPgPool().query(
    `SELECT id, name, email, phone, secret_key_hash, secret_key_fingerprint,
            secret_key_masked, secret_key_enc, key_mode, auth_method, token_version,
            version, duration_days, created_at, updated_at, expires_at, status,
            last_login_at, note
     FROM users WHERE id = $1 LIMIT 1`,
    [id]
  );
  return res.rows[0] ? mapUserRow(res.rows[0] as Record<string, unknown>) : null;
}

export async function getPgUserByFingerprint(
  fingerprint: string
): Promise<RegisteredUserInternal | null> {
  await ensurePgSchemaOnce();
  const res = await getPgPool().query(
    `SELECT * FROM users WHERE secret_key_fingerprint = $1 LIMIT 1`,
    [fingerprint]
  );
  return res.rows[0] ? mapUserRow(res.rows[0] as Record<string, unknown>) : null;
}

export async function getPgUserByContact(
  email?: string,
  phone?: string
): Promise<RegisteredUserInternal | null> {
  await ensurePgSchemaOnce();
  if (email) {
    const res = await getPgPool().query(
      `SELECT * FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email]
    );
    if (res.rows[0]) return mapUserRow(res.rows[0] as Record<string, unknown>);
  }
  if (phone) {
    const res = await getPgPool().query(
      `SELECT * FROM users WHERE phone = $1 LIMIT 1`,
      [phone]
    );
    if (res.rows[0]) return mapUserRow(res.rows[0] as Record<string, unknown>);
  }
  return null;
}

export async function getPgProductViewEntry(
  productId: string
): Promise<ProductViewCatalogEntry | null> {
  await ensurePgSchemaOnce();
  const res = await getPgPool().query(
    `SELECT product_id, campaign, custom_product_view, extra, updated_at
     FROM product_view_records WHERE product_id = $1 LIMIT 1`,
    [productId]
  );
  return res.rows[0] ? mapProductViewRow(res.rows[0] as Record<string, unknown>) : null;
}

export async function getPgProductById(productId: string): Promise<ProductItem | null> {
  await ensurePgSchemaOnce();
  const res = await getPgPool().query(
    `SELECT * FROM products WHERE id = $1 LIMIT 1`,
    [productId]
  );
  return res.rows[0] ? mapProductRow(res.rows[0] as Record<string, unknown>) : null;
}

export async function listPgUsersPaginated(opts?: {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: 'all' | 'active' | 'revoked' | 'expired';
}): Promise<{ items: RegisteredUserInternal[]; total: number; page: number; pageSize: number }> {
  await ensurePgSchemaOnce();
  const page = Math.max(1, Math.floor(opts?.page ?? 1));
  const pageSize = Math.max(1, Math.min(200, Math.floor(opts?.pageSize ?? 50)));
  const offset = (page - 1) * pageSize;

  const where: string[] = [];
  const params: unknown[] = [];

  if (opts?.search?.trim()) {
    params.push(`%${opts.search.trim().toLowerCase()}%`);
    const p = `$${params.length}`;
    where.push(`(LOWER(name) LIKE ${p} OR LOWER(email) LIKE ${p} OR phone LIKE ${p})`);
  }
  if (opts?.status === 'active') {
    where.push(`status = 'active' AND expires_at > NOW()`);
  } else if (opts?.status === 'revoked') {
    where.push(`status = 'revoked'`);
  } else if (opts?.status === 'expired') {
    where.push(`expires_at <= NOW()`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const countRes = await getPgPool().query(
    `SELECT COUNT(*)::int AS cnt FROM users ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.cnt ?? 0);

  params.push(pageSize, offset);
  const dataRes = await getPgPool().query(
    `SELECT * FROM users ${whereSql} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return {
    items: dataRes.rows.map((r) => mapUserRow(r as Record<string, unknown>)),
    total,
    page,
    pageSize,
  };
}

export async function listPgVideosPaginated(opts?: {
  page?: number;
  pageSize?: number;
  search?: string;
  category?: string;
}): Promise<{ items: ContentItem[]; total: number; page: number; pageSize: number }> {
  await ensurePgSchemaOnce();
  const page = Math.max(1, Math.floor(opts?.page ?? 1));
  const pageSize = Math.max(1, Math.min(200, Math.floor(opts?.pageSize ?? 50)));
  const offset = (page - 1) * pageSize;
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts?.search?.trim()) {
    params.push(`%${opts.search.trim().toLowerCase()}%`);
    const p = `$${params.length}`;
    where.push(`(LOWER(caption) LIKE ${p} OR LOWER(creator_handle) LIKE ${p} OR product_id LIKE ${p})`);
  }
  if (opts?.category?.trim() && opts.category !== 'All') {
    params.push(opts.category.trim());
    where.push(`category = $${params.length}`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const countRes = await getPgPool().query(`SELECT COUNT(*)::int AS cnt FROM videos ${whereSql}`, params);
  const total = Number(countRes.rows[0]?.cnt ?? 0);
  params.push(pageSize, offset);
  const dataRes = await getPgPool().query(
    `SELECT * FROM videos ${whereSql} ORDER BY views DESC NULLS LAST, updated_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: dataRes.rows.map((r) => mapVideoRow(r as Record<string, unknown>)), total, page, pageSize };
}

export async function listPgProductsPaginated(opts?: {
  page?: number;
  pageSize?: number;
  search?: string;
  category?: string;
}): Promise<{ items: ProductItem[]; total: number; page: number; pageSize: number }> {
  await ensurePgSchemaOnce();
  const page = Math.max(1, Math.floor(opts?.page ?? 1));
  const pageSize = Math.max(1, Math.min(200, Math.floor(opts?.pageSize ?? 50)));
  const offset = (page - 1) * pageSize;
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts?.search?.trim()) {
    params.push(`%${opts.search.trim().toLowerCase()}%`);
    const p = `$${params.length}`;
    where.push(`(LOWER(name) LIKE ${p} OR LOWER(shop_name) LIKE ${p} OR id LIKE ${p})`);
  }
  if (opts?.category?.trim() && opts.category !== 'All') {
    params.push(opts.category.trim());
    where.push(`category = $${params.length}`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const countRes = await getPgPool().query(`SELECT COUNT(*)::int AS cnt FROM products ${whereSql}`, params);
  const total = Number(countRes.rows[0]?.cnt ?? 0);
  params.push(pageSize, offset);
  const dataRes = await getPgPool().query(
    `SELECT * FROM products ${whereSql} ORDER BY trending_rank ASC NULLS LAST, updated_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: dataRes.rows.map((r) => mapProductRow(r as Record<string, unknown>)), total, page, pageSize };
}

export async function listPgKeywordsPaginated(opts?: {
  page?: number;
  pageSize?: number;
  search?: string;
  productId?: string;
}): Promise<{ items: KeywordItem[]; total: number; page: number; pageSize: number }> {
  await ensurePgSchemaOnce();
  const page = Math.max(1, Math.floor(opts?.page ?? 1));
  const pageSize = Math.max(1, Math.min(200, Math.floor(opts?.pageSize ?? 50)));
  const offset = (page - 1) * pageSize;
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts?.search?.trim()) {
    params.push(`%${opts.search.trim().toLowerCase()}%`);
    where.push(`LOWER(keyword) LIKE $${params.length}`);
  }
  if (opts?.productId !== undefined) {
    params.push(opts.productId);
    where.push(`product_id = $${params.length}`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const countRes = await getPgPool().query(`SELECT COUNT(*)::int AS cnt FROM keywords ${whereSql}`, params);
  const total = Number(countRes.rows[0]?.cnt ?? 0);
  params.push(pageSize, offset);
  const dataRes = await getPgPool().query(
    `SELECT * FROM keywords ${whereSql} ORDER BY opportunity_score DESC NULLS LAST, updated_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { items: dataRes.rows.map((r) => mapKeywordRow(r as Record<string, unknown>)), total, page, pageSize };
}

export async function listPgProductRequestsPaginated(opts?: {
  page?: number;
  pageSize?: number;
  status?: string;
  userId?: string;
}): Promise<{ items: ProductRequest[]; total: number; page: number; pageSize: number }> {
  await ensurePgSchemaOnce();
  const page = Math.max(1, Math.floor(opts?.page ?? 1));
  const pageSize = Math.max(1, Math.min(200, Math.floor(opts?.pageSize ?? 50)));
  const offset = (page - 1) * pageSize;
  const where: string[] = [];
  const params: unknown[] = [];

  if (opts?.status && opts.status !== 'all') {
    params.push(opts.status);
    where.push(`status = $${params.length}`);
  }
  if (opts?.userId) {
    params.push(opts.userId);
    where.push(`user_id = $${params.length}`);
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const countRes = await getPgPool().query(`SELECT COUNT(*)::int AS cnt FROM product_requests ${whereSql}`, params);
  const total = Number(countRes.rows[0]?.cnt ?? 0);
  params.push(pageSize, offset);
  const dataRes = await getPgPool().query(
    `SELECT * FROM product_requests ${whereSql} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return {
    items: dataRes.rows.map((r) => mapProductRequestRow(r as Record<string, unknown>)),
    total,
    page,
    pageSize,
  };
}

export async function getPgRowCounts(): Promise<{
  categories: number;
  users: number;
  usersWithSecretKeyEnc: number;
  videos: number;
  products: number;
  keywords: number;
  productViewRecords: number;
  productRequests: number;
  mappingProfiles: number;
  importHistory: number;
  syncLogs: number;
  idempotencyRecords: number;
}> {
  await ensurePgSchemaOnce();
  const pool = getPgPool();
  const [cat, u, uEnc, v, p, k, pv, pr, mp, ih, sl, ir] = await Promise.all([
    pool.query('SELECT COUNT(*)::int AS cnt FROM categories'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM users'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM users WHERE secret_key_enc IS NOT NULL'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM videos'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM products'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM keywords'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM product_view_records'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM product_requests'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM mapping_profiles'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM import_history'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM sync_logs'),
    pool.query('SELECT COUNT(*)::int AS cnt FROM idempotency_records'),
  ]);
  return {
    categories: Number(cat.rows[0]?.cnt ?? 0),
    users: Number(u.rows[0]?.cnt ?? 0),
    usersWithSecretKeyEnc: Number(uEnc.rows[0]?.cnt ?? 0),
    videos: Number(v.rows[0]?.cnt ?? 0),
    products: Number(p.rows[0]?.cnt ?? 0),
    keywords: Number(k.rows[0]?.cnt ?? 0),
    productViewRecords: Number(pv.rows[0]?.cnt ?? 0),
    productRequests: Number(pr.rows[0]?.cnt ?? 0),
    mappingProfiles: Number(mp.rows[0]?.cnt ?? 0),
    importHistory: Number(ih.rows[0]?.cnt ?? 0),
    syncLogs: Number(sl.rows[0]?.cnt ?? 0),
    idempotencyRecords: Number(ir.rows[0]?.cnt ?? 0),
  };
}

export async function notifyPgSync(payload: Record<string, unknown>): Promise<void> {
  if (!isPgConfigured()) return;
  try {
    await getPgPool().query('SELECT pg_notify($1, $2)', [
      'katalis_sync',
      JSON.stringify(payload),
    ]);
  } catch {
    // NOTIFY bersifat best-effort; SSE fallback polling tetap berjalan.
  }
}

export async function subscribePgSync(
  onEvent: (payload: Record<string, unknown>) => void
): Promise<() => void> {
  if (!isPgConfigured()) return () => {};
  const client = await getPgPool().connect();
  await client.query('LISTEN katalis_sync');
  const handler = (msg: { channel?: string; payload?: string }) => {
    if (msg.channel !== 'katalis_sync' || !msg.payload) return;
    try {
      onEvent(JSON.parse(msg.payload) as Record<string, unknown>);
    } catch {
      // ignore malformed notify
    }
  };
  client.on('notification', handler);
  return () => {
    try {
      client.query('UNLISTEN katalis_sync').catch(() => {});
    } catch {
      // ignore
    }
    client.off('notification', handler);
    client.release();
  };
}
