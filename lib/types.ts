export type PageId =
  | 'home'
  | 'trending-content'
  | 'trending-products'
  | 'keyword-volume'
  | 'product-keyword-volume'
  | 'product-view'
  | 'tiktok-tools'
  | 'request-product'
  | 'saved-collection'
  | 'history';

export interface ProductGalleryImage {
  id: string;
  label: string;
  image?: string;
  visualKey: string;
}

export interface ProductHistoricalSeries {
  labels: string[];
  views: number[];
  sales: number[];
  gmv: number[];
  price: number[];
}

export interface AffiliateCreatorEntry {
  handle: string;
  displayName: string;
  followers: string;
  videosCount: number;
  unitsSold: number;
  estimatedGmv: number;
}

export type CategoryStatus = 'active' | 'hidden' | 'pending_review';
export type CategorySource = 'seed' | 'admin' | 'auto';

export interface CategoryNode {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
  status: CategoryStatus;
  source: CategorySource;
  isAutoCreated?: boolean;
  visualKey?: string;
  aliases?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export type ThumbnailStatus = 'pending' | 'ready' | 'failed' | 'missing';
export type ThumbnailSource = 'cdn' | 'upload' | 'url' | 'oembed' | 'manual';
export type SaleStatus = 'aktif' | 'nonaktif' | 'tidak_diketahui';

export interface ProductItem {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  subCategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  shopName: string;
  price: number | null;
  priceMin?: number | null;
  priceMax?: number | null;
  rating: number | null;
  commission: number | null;
  views: number | null;
  unitsSold: number | null;
  estimatedGmv: number | null;
  salesGrowth: number | null;
  conversionRate: number | null;
  affiliateCreators: number | null;
  trendingRank: number | null;
  badge: 'Trending' | 'New' | null;
  description: string;
  tiktokShopUrl: string;
  image?: string;
  thumbnailKey?: string;
  thumbnailStatus?: ThumbnailStatus;
  thumbnailSource?: ThumbnailSource;
  thumbnailUpdatedAt?: string;
  visualKey: string;
  gallery: ProductGalleryImage[];
  addedAt: string;
  historicalData: ProductHistoricalSeries | null;
  creators: AffiliateCreatorEntry[];
  autoCategorized?: boolean;
  categoryReason?: string;
  categorySource?: 'source' | 'alias' | 'rule' | 'manual' | 'review';
  shopVerified?: boolean;
  validationStatus?: 'verified' | 'partial' | 'manual';
  extra?: Record<string, unknown>;
  updatedAt?: string;
}

export interface ContentItem {
  id: string;
  type: 'video' | 'photo';
  caption: string;
  creatorHandle: string;
  publishedAt: string;
  postedAt?: string;
  duration: string;
  durationSeconds: number;
  label: 'AD' | 'AI' | null;
  isAd?: boolean;
  saleStatus?: SaleStatus;
  source: 'Creator Affiliate' | 'Official Brand' | 'TikTok Shop Live';
  category: string;
  subCategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  engagementRate: number | null;
  sales: number | null;
  estimatedGmv: number | null;
  productId: string;
  commission?: number | null;
  image?: string;
  thumbnailKey?: string;
  thumbnailStatus?: ThumbnailStatus;
  thumbnailSource?: ThumbnailSource;
  thumbnailUpdatedAt?: string;
  visualKey: string;
  tiktokUrl: string;
  autoCategorized?: boolean;
  categoryReason?: string;
  categorySource?: 'source' | 'alias' | 'rule' | 'manual' | 'review';
  shopVerified?: boolean;
  validationStatus?: 'verified' | 'partial' | 'manual';
  extra?: Record<string, unknown>;
  updatedAt?: string;
}

export type KeywordRelevance = 'High' | 'Medium' | 'Niche';
export type KeywordCompetition = 'Low' | 'Medium' | 'High';

export interface KeywordItem {
  id: string;
  productId: string | null;
  keyword: string;
  category?: string;
  subCategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  market?: string;
  periode?: string;
  relevance: KeywordRelevance | null;
  relevanceScore: number | null;
  estimatedVolume: number | null;
  growth: number | null;
  competition: KeywordCompetition | null;
  relatedContentCount: number | null;
  demandIndex: number | null;
  supplyIndex: number | null;
  keywordGapScore: number | null;
  opportunityScore: number | null;
  trend: number[] | null;
  isLongTail: boolean;
  relatedKeywords: string[];
  suggestedAngles: string[];
  autoCategorized?: boolean;
  categoryReason?: string;
  categorySource?: 'source' | 'alias' | 'rule' | 'manual' | 'review';
  extra?: Record<string, unknown>;
  updatedAt?: string;
}

export type CollectionItemType = 'video' | 'product' | 'keyword';

export interface CollectionFolder {
  id: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface SavedItem {
  id: string;
  type: CollectionItemType;
  refId: string;
  collectionId: string;
  savedAt: string;
  productId?: string;
  label: string;
}

export type HistoryActivityType =
  | 'viewed_product'
  | 'viewed_video'
  | 'product_search'
  | 'keyword_research';

export interface HistoryEntry {
  id: string;
  activityType: HistoryActivityType;
  title: string;
  query?: string;
  productId?: string;
  videoId?: string;
  timestamp: string;
}

export interface ContentFilterState {
  type: 'all' | 'videos' | 'photos';
  country: string;
  category: string;
  subcategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  duration: string;
  views: string;
  promotion: string;
  source: string;
  dateRange: string;
  sortBy: 'trending' | 'most_viewed' | 'highest_gmv' | 'most_liked' | 'newest';
  showAllCategories?: boolean;
}

export type ProductSortOption =
  | 'trending'
  | 'best_selling'
  | 'most_viewed'
  | 'fastest_growing'
  | 'highest_commission'
  | 'highest_gmv'
  | 'recently_added';

export interface ProductFilterState {
  country: string;
  category: string;
  subcategory: string;
  categoryId?: string;
  subcategoryId?: string;
  priceRange: string;
  unitsSold: string;
  productViews: string;
  commission: string;
  salesGrowth: string;
  dateRange: string;
  sortBy: ProductSortOption;
  searchQuery: string;
}

export type KeywordFilterTab =
  | 'all'
  | 'high_volume'
  | 'rising'
  | 'low_competition'
  | 'keyword_gaps'
  | 'long_tail';

export type KeywordSortField =
  | 'keyword'
  | 'relevanceScore'
  | 'estimatedVolume'
  | 'growth'
  | 'competition'
  | 'relatedContentCount'
  | 'keywordGapScore'
  | 'opportunityScore';

export interface ProductViewPrice {
  realPrice: string;
  originalPrice?: string;
  discount?: string;
  currency: string;
  minSkuPrice?: string;
  maxSkuPrice?: string;
}

export interface ProductSalePropValue {
  propValueId: string;
  propValue: string;
  image?: string;
  thumbnail?: string;
}

export interface ProductSaleProp {
  propId: string;
  propName: string;
  hasImage: boolean;
  values: ProductSalePropValue[];
}

export interface ProductSkuProp {
  propId: string;
  propName: string;
  propValueId: string;
  propValue: string;
}

export interface ProductSkuPrice {
  realPrice: string;
  originalPrice?: string;
  discount?: string;
  currency: string;
  salePriceDecimal?: string;
  originPriceDecimal?: string;
}

export interface ProductSkuItem {
  skuId: string;
  status: number | null;
  stock: number | null;
  purchaseLimit: number | null;
  salePropValueIds: string;
  skuSaleProps: ProductSkuProp[];
  price: ProductSkuPrice;
}

export interface ProductSpecification {
  name: string;
  value: string;
}

export interface ProductDescriptionBlock {
  type: 'text' | 'image';
  text?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
}

export interface ProductSellerInfo {
  sellerId?: string;
  name: string;
  avatar?: string;
  rating?: number | null;
  productCount?: number | null;
  soldCountText?: string;
  followersText?: string;
  shopLink?: string;
  description?: string;
}

export interface ProductLogisticInfo {
  deliveryName?: string;
  leadTime?: string;
  shippingFeeStr?: string;
  freeShipping?: boolean;
  shipFrom?: string;
}

export interface ProductReviewItem {
  reviewId: string;
  rating: number;
  reviewerName: string;
  reviewerAvatar?: string;
  reviewText: string;
  skuSpecification?: string;
  reviewTime?: string;
  images: string[];
  isVerifiedPurchase?: boolean;
}

export interface ProductVideoMedia {
  url?: string;
  coverUrl?: string;
  durationSeconds?: number | null;
}

export interface ProductViewData {
  productId: string;
  platform: 'tokopedia_shop' | 'tiktok_shop';
  canonicalUrl: string;
  semanticUrl?: string;
  extractionSource: 'loaderData' | 'json_ld' | 'opengraph' | 'html_meta';

  title: string;
  descriptionText: string;
  descriptionBlocks: ProductDescriptionBlock[];

  images: string[];
  thumbnails: string[];
  video?: ProductVideoMedia;

  price: ProductViewPrice;

  soldCount: number | null;
  totalStock: number | null;
  rating: number | null;
  reviewCount: number | null;

  categories: string[];
  saleProps: ProductSaleProp[];
  skus: ProductSkuItem[];
  specifications: ProductSpecification[];

  seller?: ProductSellerInfo;
  logistic?: ProductLogisticInfo;
  reviews: ProductReviewItem[];

  fetchedAt: string;
}

export interface AffiliateVideoMetric {
  video_id: string;
  sales: number;
  engagement_rate: number | null;
}

export interface AffiliateCampaignProduct {
  product_id: string;
  harga_idr: number;
  komisi_persen: number;
  komisi_idr: number;
  total_sales: number;
  tren: string;
  pertumbuhan_persen: number;
  analisis: string;
  tingkat_keyakinan: string;
  market: string;
  periode: string;
  kategori: string;
  subCategory?: string;
  catatan: string;
  videos: AffiliateVideoMetric[];
  relevantContentIds?: string[];
}

export type UserRole = 'member' | 'admin';

export type ClientKeyMode = 'auto' | 'custom' | 'none';
export type ClientAuthMethod = 'secret_key' | 'verified_contact' | 'legacy_contact';

export interface RegisteredUserInternal {
  id: string;
  name: string;
  email: string;
  phone: string;
  secretKeyHash?: string;
  secretKeyFingerprint?: string;
  secretKeyMasked?: string;
  secretKeyEnc?: string;
  keyMode?: ClientKeyMode;
  authMethod?: ClientAuthMethod;
  tokenVersion?: number;
  version?: number;
  durationDays: number;
  createdAt: string;
  updatedAt?: string;
  expiresAt: string;
  status: 'active' | 'revoked';
  lastLoginAt?: string | null;
  note?: string;
}

export interface PublicUserRecord {
  id: string;
  name: string;
  email: string;
  phone: string;
  secretKeyMasked?: string;
  hasSecretKey: boolean;
  keyMode: ClientKeyMode;
  authMethod: ClientAuthMethod;
  tokenVersion: number;
  version: number;
  durationDays: number;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  status: 'active' | 'revoked';
  lastLoginAt?: string | null;
  note?: string;
  remainingDays: number;
  isExpired: boolean;
}

export interface SessionUser {
  id: string;
  role: UserRole;
  name: string;
  identifier: string;
  expiresAt: string | null;
  remainingDays: number | null;
}

export interface ProductViewCatalogEntry {
  product_id: string;
  campaign: AffiliateCampaignProduct;
  customProductView?: Partial<ProductViewData>;
  extra?: Record<string, unknown>;
  updatedAt: string;
}

export type AdminCatalogSection =
  | 'content'
  | 'products'
  | 'keywords'
  | 'product-view';

export interface SyncLogEntry {
  id: string;
  section: AdminCatalogSection | 'users' | 'bulk-import' | 'categories' | 'thumbnails';
  action:
    | 'create'
    | 'update'
    | 'delete'
    | 'json-import'
    | 'rotate-key' | 'reveal-key'
    | 'bulk-commit'
    | 'bulk-import'
    | 'merge';
  summary: string;
  count: number;
  engine: 'python' | 'typescript';
  actor?: string;
  targetId?: string;
  result?: 'success' | 'rejected' | 'conflict';
  timestamp: string;
}

export type ImportRowStatus =
  | 'NEW'
  | 'UPDATE'
  | 'DUPLICATE'
  | 'REVIEW'
  | 'INVALID';

export type ImportSectionChoice = AdminCatalogSection | 'auto';

export interface ImportFieldDiff {
  field: string;
  oldValue: unknown;
  newValue: unknown;
  protectedEmpty?: boolean;
}

export interface ColumnMappingReportEntry {
  sourceColumn: string;
  targetField: string | null;
  method: 'profile' | 'explicit' | 'alias' | 'suffix' | 'value' | 'unmapped';
  confidence: number;
}

export interface PendingAutoCategoryProposal {
  key: string;
  name: string;
  parentName?: string;
  slug: string;
  matchedBy?: 'new' | 'fuzzy';
  rowCount: number;
}

export interface StagedImportRow {
  rowId: string;
  sourceRowNumber: number;
  detectedSection: AdminCatalogSection | 'REVIEW';
  effectiveSection: AdminCatalogSection | 'REVIEW';
  sectionReason: string;
  category: string;
  subCategory?: string;
  categoryId?: string;
  subcategoryId?: string;
  willCreateCategory?: boolean;
  categorySource: 'source' | 'alias' | 'rule' | 'manual' | 'review';
  categoryReason: string;
  matchedTerms: string[];
  autoCategorized: boolean;
  status: ImportRowStatus;
  selected: boolean;
  reasons: string[];
  warnings?: string[];
  thumbnailStatus?: 'pending' | 'ready' | 'failed' | 'missing';
  thumbnailSource?: string;
  rawRow: Record<string, unknown>;
  normalized: Record<string, unknown> | null;
  existingSnapshot: Record<string, unknown> | null;
  diffs: ImportFieldDiff[];
  identityKey: string;
}

export interface MappingProfile {
  profileKey: string;
  sourceName: string;
  headerSignature: string;
  sectionHint?: ImportSectionChoice;
  columnMap: Record<string, string>;
  updatedAt: string;
}

export interface ImportBatchStaging {
  importId: string;
  adminActor: string;
  sourceName: string;
  format: string;
  sheetName?: string;
  availableSheets?: string[];
  headerSignature: string;
  detectedColumns: string[];
  columnMap: Record<string, string>;
  columnMappings?: ColumnMappingReportEntry[];
  ambiguousColumns: { sourceColumn: string; candidates: string[] }[];
  mappingConfirmed: boolean;
  sectionOverride: ImportSectionChoice;
  batchCategory?: string;
  batchSubCategory?: string;
  warnings?: string[];
  pendingNewCategories?: PendingAutoCategoryProposal[];
  status: 'staged' | 'committed' | 'discarded';
  revision: number;
  targetSyncVersion: number;
  createdAt: string;
  expiresAt: string;
  rows: StagedImportRow[];
}

export interface ImportHistoryEntry {
  id: string;
  batchId: string;
  actor: string;
  sourceName: string;
  totalRows: number;
  savedCount: number;
  newCount: number;
  updatedCount: number;
  skippedCount: number;
  reviewCount: number;
  invalidCount: number;
  syncVersionAfter: number;
  status: 'committed' | 'rolled_back';
  sectionsCommitted?: Record<AdminCatalogSection, number>;
  createdAt: string;
}

export type ProductRequestStatus =
  | 'pending'
  | 'processing'
  | 'available'
  | 'rejected';

export type ProductRequestType = 'keyword_volume' | 'related_content' | 'product_view';

export const PRODUCT_REQUEST_TYPE_LABELS: Record<ProductRequestType, string> = {
  keyword_volume: 'Keyword volume',
  related_content: 'Konten relevan',
  product_view: 'Product view',
};

export interface ProductRequest {
  id: string;
  userId: string;
  productId: string;
  productUrlRaw: string;
  requestTypes: ProductRequestType[];
  note: string;
  status: ProductRequestStatus;
  adminNote: string;
  createdAt: string;
  resolvedAt: string | null;
  fulfilledByBatchId: string | null;
  publicNote?: string;
}

export interface ProductRequestPublic {
  id: string;
  productId: string;
  requestTypes: ProductRequestType[];
  note: string;
  status: ProductRequestStatus;
  publicNote: string;
  createdAt: string;
  resolvedAt: string | null;
  requesterCount: number;
}

export interface ProductRequestAdminView extends ProductRequest {
  requesterName: string;
  requesterEmail: string;
  requesterCount: number;
  productName?: string;
  productImage?: string;
  productPrice?: number | null;
  categoryName?: string;
}



