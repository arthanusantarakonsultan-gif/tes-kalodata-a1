import type { ColumnMappingReportEntry, ImportSectionChoice, MappingProfile } from './types';

export const CANONICAL_IMPORT_FIELDS = [
  'id',
  'productId',
  'tiktokUrl',
  'tiktokShopUrl',
  'caption',
  'name',
  'creatorHandle',
  'shopName',
  'category',
  'subcategory',
  'type',
  'duration',
  'durationSeconds',
  'publishedAt',
  'addedAt',
  'label',
  'source',
  'views',
  'likes',
  'comments',
  'shares',
  'engagementRate',
  'sales',
  'unitsSold',
  'estimatedGmv',
  'price',
  'priceMin',
  'priceMax',
  'commission',
  'komisi_idr',
  'salesGrowth',
  'rating',
  'conversionRate',
  'affiliateCreators',
  'trendingRank',
  'badge',
  'description',
  'image',
  'thumbnailUrl',
  'isAd',
  'saleStatus',
  'postedAt',
  'keyword',
  'estimatedVolume',
  'growth',
  'competition',
  'relevance',
  'relevanceScore',
  'relatedContentCount',
  'demandIndex',
  'supplyIndex',
  'keywordGapScore',
  'opportunityScore',
  'trend',
  'isLongTail',
  'relatedKeywords',
  'suggestedAngles',
  'tren',
  'analisis',
  'tingkat_keyakinan',
  'market',
  'periode',
  'catatan',
  'relevantContentIds',
  'videos',
  'campaign',
  'customProductView',
  'sectionHint',
] as const;

export type CanonicalImportField = (typeof CANONICAL_IMPORT_FIELDS)[number];

const HEADER_ALIASES: Record<string, CanonicalImportField> = {
  // IDs & URLs
  id: 'id',
  videoid: 'id',
  awemeid: 'id',
  contentid: 'id',
  itemid: 'id',
  productid: 'productId',
  idproduk: 'productId',
  sku: 'productId',
  skuid: 'productId',
  pid: 'productId',
  productcode: 'productId',
  tiktokurl: 'tiktokUrl',
  videourl: 'tiktokUrl',
  linkvideo: 'tiktokUrl',
  shareurl: 'tiktokUrl',
  tiktokshopurl: 'tiktokShopUrl',
  producturl: 'tiktokShopUrl',
  shopurl: 'tiktokShopUrl',
  tokopediaurl: 'tiktokShopUrl',
  linkproduk: 'tiktokShopUrl',

  // Titles & Creators & Shops
  caption: 'caption',
  desc: 'caption',
  judul: 'caption',
  judulvideo: 'caption',
  deskripsivideo: 'caption',
  teks: 'caption',
  text: 'caption',
  name: 'name',
  nama: 'name',
  namaproduk: 'name',
  productname: 'name',
  creatorhandle: 'creatorHandle',
  creator: 'creatorHandle',
  author: 'creatorHandle',
  handle: 'creatorHandle',
  username: 'creatorHandle',
  kreator: 'creatorHandle',
  nickname: 'creatorHandle',
  shopname: 'shopName',
  shop: 'shopName',
  toko: 'shopName',
  namatoko: 'shopName',
  seller: 'shopName',
  category: 'category',
  kategori: 'category',
  cat: 'category',
  subcategory: 'subcategory',
  subkategori: 'subcategory',
  subcat: 'subcategory',

  // Content & Product Metadata
  type: 'type',
  contenttype: 'type',
  format: 'type',
  duration: 'duration',
  durasi: 'duration',
  durationseconds: 'durationSeconds',
  durasidetik: 'durationSeconds',
  publishedat: 'publishedAt',
  tanggal: 'publishedAt',
  publishdate: 'publishedAt',
  addedat: 'addedAt',
  label: 'label',
  promotype: 'label',
  isad: 'isAd',
  is_ad: 'isAd',
  iklan: 'isAd',
  salestatus: 'saleStatus',
  sale_status: 'saleStatus',
  statusjualan: 'saleStatus',
  postedat: 'postedAt',
  posted_at: 'postedAt',
  tanggalpost: 'postedAt',
  source: 'source',
  sumber: 'source',
  description: 'description',
  deskripsi: 'description',
  image: 'image',
  thumbnail: 'image',
  thumbnailurl: 'thumbnailUrl',
  thumbnail_url: 'thumbnailUrl',
  coverurl: 'image',
  cover: 'image',
  origincover: 'image',
  poster: 'image',
  badge: 'badge',

  // Metrics
  views: 'views',
  viewcount: 'views',
  playcount: 'views',
  plays: 'views',
  tayangan: 'views',
  impressions: 'views',
  likes: 'likes',
  likecount: 'likes',
  diggcount: 'likes',
  suka: 'likes',
  comments: 'comments',
  commentcount: 'comments',
  komentar: 'comments',
  komen: 'comments',
  shares: 'shares',
  sharecount: 'shares',
  bagikan: 'shares',
  share: 'shares',
  engagementrate: 'engagementRate',
  er: 'engagementRate',
  sales: 'sales',
  totalsales: 'sales',
  sold: 'sales',
  terjual: 'sales',
  penjualan: 'sales',
  penjualanunit: 'sales',
  orders: 'sales',
  unitssold: 'unitsSold',
  soldcount: 'unitsSold',
  estimatedgmv: 'estimatedGmv',
  gmv: 'estimatedGmv',
  gmvidr: 'estimatedGmv',
  gmvrp: 'estimatedGmv',
  gmvrupiah: 'estimatedGmv',
  omzet: 'estimatedGmv',
  omzetidr: 'estimatedGmv',
  omset: 'estimatedGmv',
  omsetidr: 'estimatedGmv',
  revenue: 'estimatedGmv',
  revenueidr: 'estimatedGmv',
  totalgmv: 'estimatedGmv',
  price: 'price',
  harga: 'price',
  pricemin: 'priceMin',
  pricemax: 'priceMax',
  hargamin: 'priceMin',
  hargamax: 'priceMax',
  harga_min: 'priceMin',
  harga_max: 'priceMax',
  hargaidr: 'price',
  hargarp: 'price',
  realprice: 'price',
  commission: 'commission',
  commissionpct: 'commission',
  commissionpercent: 'commission',
  komisi: 'commission',
  komisipct: 'commission',
  komisipersen: 'commission',
  komisipersentase: 'commission',
  commissionrate: 'commission',
  komisiidr: 'komisi_idr',
  salesgrowth: 'salesGrowth',
  rating: 'rating',
  skor: 'rating',
  conversionrate: 'conversionRate',
  cvr: 'conversionRate',
  affiliatecreators: 'affiliateCreators',
  creatorscount: 'affiliateCreators',
  trendingrank: 'trendingRank',
  rank: 'trendingRank',

  // Keywords
  keyword: 'keyword',
  kw: 'keyword',
  katakunci: 'keyword',
  query: 'keyword',
  term: 'keyword',
  estimatedvolume: 'estimatedVolume',
  volume: 'estimatedVolume',
  searchvolume: 'estimatedVolume',
  pencarian: 'estimatedVolume',
  volumepencarian: 'estimatedVolume',
  growth: 'growth',
  pertumbuhan: 'growth',
  competition: 'competition',
  kompetisi: 'competition',
  persaingan: 'competition',
  relevance: 'relevance',
  relevansi: 'relevance',
  relevancescore: 'relevanceScore',
  relatedcontentcount: 'relatedContentCount',
  jumlahkonten: 'relatedContentCount',
  demandindex: 'demandIndex',
  demand: 'demandIndex',
  supplyindex: 'supplyIndex',
  supply: 'supplyIndex',
  keywordgapscore: 'keywordGapScore',
  gapscore: 'keywordGapScore',
  gap: 'keywordGapScore',
  opportunityscore: 'opportunityScore',
  opportunity: 'opportunityScore',
  peluang: 'opportunityScore',
  trend: 'trend',
  islongtail: 'isLongTail',
  longtail: 'isLongTail',
  relatedkeywords: 'relatedKeywords',
  suggestedangles: 'suggestedAngles',

  // Product View Campaign
  pertumbuhanpersen: 'salesGrowth',
  tren: 'tren',
  analisis: 'analisis',
  analysis: 'analisis',
  ringkasan: 'analisis',
  tingkatkeyakinan: 'tingkat_keyakinan',
  confidence: 'tingkat_keyakinan',
  market: 'market',
  pasar: 'market',
  periode: 'periode',
  period: 'periode',
  catatan: 'catatan',
  note: 'catatan',
  relevantcontentids: 'relevantContentIds',
  relevan: 'relevantContentIds',
  relatedvideos: 'relevantContentIds',
  videos: 'videos',
  campaign: 'campaign',
  customproductview: 'customProductView',
  section: 'sectionHint',
  tipebaris: 'sectionHint',
  jenis: 'sectionHint',
};

const AMBIGUOUS_HEADER_CANDIDATES: Record<string, CanonicalImportField[]> = {
  url: ['tiktokUrl', 'tiktokShopUrl'],
  link: ['tiktokUrl', 'tiktokShopUrl'],
  title: ['name', 'caption'],
  rate: ['commission', 'engagementRate', 'conversionRate'],
  value: ['price', 'estimatedGmv'],
  total: ['sales', 'estimatedGmv'],
};

export function normalizeHeaderToken(header: string): string {
  // Strip deduplication suffix " (2)" before normalizing
  const withoutDup = header.replace(/\s*\(\d+\)$/, '');
  return withoutDup
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function fnv1a32Hex(input: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function computeHeaderSignature(headers: string[]): string {
  const normalized = [...headers]
    .map((h) => normalizeHeaderToken(h))
    .filter(Boolean)
    .sort()
    .join('|');
  const h1 = fnv1a32Hex(normalized, 0x811c9dc5);
  const h2 = fnv1a32Hex(`v2:${normalized}`, 0x9e3779b9);
  return `sig_${h1}${h2}`;
}

export interface ColumnMappingResolution {
  headerSignature: string;
  columnMap: Record<string, string>;
  columnMappings: ColumnMappingReportEntry[];
  ambiguousColumns: { sourceColumn: string; candidates: string[] }[];
  matchedProfile?: MappingProfile;
  mappingConfirmed: boolean;
}

export function inferTargetBySuffix(rawHeader: string): CanonicalImportField | null {
  const low = rawHeader.trim().toLowerCase();
  const norm = normalizeHeaderToken(rawHeader);
  if (!norm) return null;

  if (/(gmv|omzet|omset|revenue)/.test(low) && /(idr|rp|rupiah)/.test(low)) {
    return 'estimatedGmv';
  }
  if (/(komisi|commission)/.test(low) && (low.includes('%') || /(pct|persen|percent|rate)/.test(low))) {
    return 'commission';
  }
  if (/(komisi|commission)/.test(low) && /(idr|rp|rupiah)/.test(low)) {
    return 'komisi_idr';
  }
  if (/(harga|price)/.test(low) && /(idr|rp|rupiah)/.test(low)) {
    return 'price';
  }
  if (/(terjual|sold|sales)/.test(low) && /(total|unit|count|qty)/.test(low)) {
    return 'sales';
  }
  if (norm.endsWith('idr') || norm.endsWith('rp') || norm.endsWith('rupiah')) {
    if (norm.includes('gmv') || norm.includes('revenue') || norm.includes('omzet') || norm.includes('omset')) {
      return 'estimatedGmv';
    }
    if (norm.includes('komisi') || norm.includes('commission')) return 'komisi_idr';
    if (norm.includes('harga') || norm.includes('price')) return 'price';
  }
  if (norm.endsWith('pct') || norm.endsWith('persen') || norm.endsWith('percent')) {
    if (norm.includes('komisi') || norm.includes('commission')) return 'commission';
    if (norm.includes('growth') || norm.includes('pertumbuhan')) return 'salesGrowth';
    if (norm.includes('er') || norm.includes('engagement')) return 'engagementRate';
    if (norm.includes('cvr') || norm.includes('conversion')) return 'conversionRate';
  }
  if (norm.endsWith('count')) {
    if (norm.includes('view') || norm.includes('play')) return 'views';
    if (norm.includes('like') || norm.includes('digg')) return 'likes';
    if (norm.includes('comment')) return 'comments';
    if (norm.includes('share')) return 'shares';
    if (norm.includes('creator')) return 'affiliateCreators';
  }
  return null;
}

export function inferTargetByValues(
  rawHeader: string,
  sampleValues: unknown[]
): CanonicalImportField | null {
  const nonEmpty = sampleValues
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);
  if (nonEmpty.length === 0) return null;
  const lowHdr = rawHeader.trim().toLowerCase();

  if (
    nonEmpty.every(
      (v) =>
        v.toLowerCase().includes('tiktok.com') &&
        (v.toLowerCase().includes('/video/') ||
          v.toLowerCase().includes('vt.tiktok') ||
          v.toLowerCase().includes('vm.tiktok'))
    )
  ) {
    return 'tiktokUrl';
  }
  if (
    nonEmpty.every(
      (v) =>
        v.toLowerCase().includes('tokopedia.com') ||
        v.toLowerCase().includes('shop-id.tiktok.com') ||
        v.toLowerCase().includes('/pdp/')
    )
  ) {
    return 'tiktokShopUrl';
  }
  if (nonEmpty.every((v) => /^\d{15,24}$/.test(v))) {
    if (/(vid|aweme|content|clip)/.test(lowHdr)) return 'id';
    if (/(prod|produk|item|sku|shop)/.test(lowHdr)) return 'productId';
  }
  if (nonEmpty.every((v) => /^\d{1,3}(?:[.,]\d{1,2})?\s*%$/.test(v))) {
    if (lowHdr.includes('komisi') || lowHdr.includes('comm')) return 'commission';
    if (lowHdr.includes('growth') || lowHdr.includes('tumbuh')) return 'salesGrowth';
    return 'engagementRate';
  }
  return null;
}

export function resolveColumnMapping(
  headers: string[],
  savedProfiles: MappingProfile[],
  sourceName: string,
  explicitColumnMap?: Record<string, string>,
  hasAmbiguityConfirmation = false,
  sampleRows?: Record<string, unknown>[]
): ColumnMappingResolution {
  const headerSignature = computeHeaderSignature(headers);
  const cleanSource = sourceName.trim().toLowerCase();

  const matchedProfile =
    savedProfiles.find(
      (p) =>
        p.headerSignature === headerSignature &&
        p.sourceName.trim().toLowerCase() === cleanSource
    ) ?? savedProfiles.find((p) => p.headerSignature === headerSignature);

  const columnMap: Record<string, string> = {};
  const columnMappings: ColumnMappingReportEntry[] = [];
  const ambiguousColumns: { sourceColumn: string; candidates: string[] }[] = [];

  for (const rawHeader of headers) {
    if (rawHeader === 'campaign' || rawHeader === 'customProductView') {
      columnMap[rawHeader] = rawHeader;
      continue;
    }

    if (rawHeader === 'extra' || rawHeader === '_extra') {
      continue;
    }

    if (explicitColumnMap && rawHeader in explicitColumnMap) {
      const chosen = explicitColumnMap[rawHeader];
      if (chosen && chosen !== '__unmapped__') {
        columnMap[rawHeader] = chosen;
        columnMappings.push({
          sourceColumn: rawHeader,
          targetField: chosen,
          method: 'explicit',
          confidence: 1,
        });
      } else {
        columnMappings.push({
          sourceColumn: rawHeader,
          targetField: null,
          method: 'unmapped',
          confidence: 0,
        });
      }
      continue;
    }

    if (matchedProfile && matchedProfile.columnMap[rawHeader]) {
      columnMap[rawHeader] = matchedProfile.columnMap[rawHeader];
      columnMappings.push({
        sourceColumn: rawHeader,
        targetField: matchedProfile.columnMap[rawHeader],
        method: 'profile',
        confidence: 0.98,
      });
      continue;
    }

    const token = normalizeHeaderToken(rawHeader);
    if (!token || token.startsWith('col')) {
      columnMappings.push({
        sourceColumn: rawHeader,
        targetField: null,
        method: 'unmapped',
        confidence: 0,
      });
      continue;
    }

    if (AMBIGUOUS_HEADER_CANDIDATES[token]) {
      ambiguousColumns.push({
        sourceColumn: rawHeader,
        candidates: AMBIGUOUS_HEADER_CANDIDATES[token],
      });
      const target = AMBIGUOUS_HEADER_CANDIDATES[token][0];
      columnMap[rawHeader] = target;
      columnMappings.push({
        sourceColumn: rawHeader,
        targetField: target,
        method: 'alias',
        confidence: 0.7,
      });
      continue;
    }

    const direct = HEADER_ALIASES[token];
    if (direct) {
      columnMap[rawHeader] = direct;
      const isCanonicalExact = (CANONICAL_IMPORT_FIELDS as readonly string[]).includes(rawHeader);
      columnMappings.push({
        sourceColumn: rawHeader,
        targetField: direct,
        method: isCanonicalExact ? 'explicit' : 'alias',
        confidence: isCanonicalExact ? 1 : 0.95,
      });
      continue;
    }

    const suffixGuess = inferTargetBySuffix(rawHeader);
    if (suffixGuess) {
      columnMap[rawHeader] = suffixGuess;
      columnMappings.push({
        sourceColumn: rawHeader,
        targetField: suffixGuess,
        method: 'suffix',
        confidence: 0.85,
      });
      continue;
    }

    if (sampleRows && sampleRows.length > 0) {
      const valueGuess = inferTargetByValues(
        rawHeader,
        sampleRows.slice(0, 20).map((r) => r[rawHeader])
      );
      if (valueGuess) {
        columnMap[rawHeader] = valueGuess;
        columnMappings.push({
          sourceColumn: rawHeader,
          targetField: valueGuess,
          method: 'value',
          confidence: 0.72,
        });
        continue;
      }
    }

    columnMappings.push({
      sourceColumn: rawHeader,
      targetField: null,
      method: 'unmapped',
      confidence: 0,
    });
  }

  const mappingConfirmed =
    ambiguousColumns.length === 0 ||
    hasAmbiguityConfirmation ||
    Boolean(matchedProfile) ||
    Boolean(explicitColumnMap && Object.keys(explicitColumnMap).length > 0);

  return {
    headerSignature,
    columnMap,
    columnMappings,
    ambiguousColumns,
    matchedProfile,
    mappingConfirmed,
  };
}

const INTERNAL_PASSTHROUGH_KEYS = new Set([
  'campaign',
  'customProductView',
  'historicalData',
  'gallery',
  'creators',
  'trend',
  'relatedKeywords',
  'suggestedAngles',
  'videos',
  'visualKey',
]);

export function applyColumnMapping(
  rawRow: Record<string, unknown>,
  columnMap: Record<string, string>
): Record<string, unknown> {
  const mapped: Record<string, unknown> = {};
  const extra: Record<string, unknown> = {};
  const providedFields = new Set<string>();
  let hasVideoIdSource = false;

  if (rawRow.extra && typeof rawRow.extra === 'object' && !Array.isArray(rawRow.extra)) {
    Object.assign(extra, rawRow.extra as Record<string, unknown>);
  }

  for (const [sourceKey, val] of Object.entries(rawRow)) {
    if (sourceKey === 'extra' || sourceKey === '_extra') continue;
    const targetField = columnMap[sourceKey];
    if (targetField) {
      if (targetField === 'id' && /video|aweme|content/i.test(sourceKey)) {
        hasVideoIdSource = true;
      }
      if (mapped[targetField] === undefined || mapped[targetField] === '') {
        mapped[targetField] = val;
      } else if (val !== undefined && val !== null && String(val).trim() !== '') {
        // Kolom duplikat yang sama-sama terisi: simpan nilai kedua ke extra
        // agar data asli tidak hilang tanpa jejak (first-wins tetap berlaku).
        extra[`dup_${sourceKey}`] = val;
      }
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        providedFields.add(targetField);
      }
    } else if (/^col_\d+$/.test(sourceKey) || INTERNAL_PASSTHROUGH_KEYS.has(sourceKey)) {
      mapped[sourceKey] = val;
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        providedFields.add(sourceKey);
      }
    } else if (val !== undefined && val !== null && String(val).trim() !== '') {
      extra[sourceKey] = val;
    }
  }

  // Handle ambiguous url/link/title contextually when explicit columnMap wasn't forced
  const rawUrl = rawRow.url ?? rawRow.link;
  if (typeof rawUrl === 'string' && rawUrl.trim()) {
    const u = rawUrl.trim().toLowerCase();
    if (u.includes('shop') || u.includes('tokopedia') || u.includes('/pdp/')) {
      if (!mapped.tiktokShopUrl) {
        mapped.tiktokShopUrl = rawUrl;
        providedFields.add('tiktokShopUrl');
      }
      if (mapped.tiktokUrl === rawUrl) {
        delete mapped.tiktokUrl;
        providedFields.delete('tiktokUrl');
      }
    } else if (u.includes('tiktok.com')) {
      if (!mapped.tiktokUrl) {
        mapped.tiktokUrl = rawUrl;
        providedFields.add('tiktokUrl');
      }
    }
  }

  const rawTitle = rawRow.title;
  if (typeof rawTitle === 'string' && rawTitle.trim()) {
    const looksLikeProduct = Boolean(
      mapped.price !== undefined ||
        mapped.shopName ||
        mapped.commission !== undefined ||
        mapped.tiktokShopUrl ||
        mapped.productId
    );
    const looksLikeVideo = Boolean(
      mapped.tiktokUrl || mapped.creatorHandle || mapped.views !== undefined || mapped.likes !== undefined
    );
    if (looksLikeProduct && !looksLikeVideo) {
      if (!mapped.name) {
        mapped.name = rawTitle;
        providedFields.add('name');
      }
      if (mapped.caption === rawTitle) {
        delete mapped.caption;
        providedFields.delete('caption');
      }
    } else if (looksLikeVideo && !looksLikeProduct) {
      if (!mapped.caption) {
        mapped.caption = rawTitle;
        providedFields.add('caption');
      }
      if (mapped.name === rawTitle) {
        delete mapped.name;
        providedFields.delete('name');
      }
    }
  }

  if (hasVideoIdSource) {
    mapped._hasVideoIdSource = true;
  }
  if (Object.keys(extra).length > 0) {
    mapped._extra = extra;
  }
  mapped._providedFields = Array.from(providedFields);

  return mapped;
}

export function createMappingProfileObject(
  sourceName: string,
  headerSignature: string,
  columnMap: Record<string, string>,
  sectionHint?: ImportSectionChoice
): MappingProfile {
  const cleanSource = sourceName.trim() || 'default';
  return {
    profileKey: `${cleanSource.toLowerCase()}::${headerSignature}`,
    sourceName: cleanSource,
    headerSignature,
    sectionHint,
    columnMap: { ...columnMap },
    updatedAt: new Date().toISOString(),
  };
}
