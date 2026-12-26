import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateKeywordGapScore,
  extractTikTokVideoId,
  filterAndSortKeywords,
  filterAndSortProducts,
  filterAndSortVideos,
  formatCommission,
  formatCompactNumber,
  formatGrowth,
  formatIDR,
  resolveProductLookup,
  resolveVideoAffiliateLinks,
} from './research-logic';
import {
  COMPACT_FORMAT_TEMPLATES,
  validateCatalogJsonFallback,
} from './admin-schemas';
import type { ContentItem, KeywordItem, ProductItem } from './types';

test('formatting helpers handle missing null metrics as dashes instead of zero', () => {
  assert.equal(formatIDR(89000), 'Rp 89.000');
  assert.equal(formatIDR(null), '-');
  assert.equal(formatCompactNumber(1250000), '1,3 jt');
  assert.equal(formatCompactNumber(null), '-');
  assert.equal(formatGrowth(34.5), '+34,5%');
  assert.equal(formatGrowth(-4.2), '-4,2%');
  assert.equal(formatGrowth(null), '-');
  assert.equal(formatCommission(null), 'Tidak tersedia');
  assert.equal(formatCommission(12), '12%');
});

test('filterAndSortProducts respects category, missing data, and sort order', () => {
  const sampleProducts: ProductItem[] = [
    {
      id: '1001',
      name: 'Sunscreen SPF 50',
      category: 'Beauty & Skincare',
      subcategory: 'Sunscreen',
      shopName: 'Aura Skin',
      price: 89000,
      rating: 4.9,
      commission: 15,
      views: 1200000,
      unitsSold: 18500,
      estimatedGmv: 1646500000,
      salesGrowth: 48,
      conversionRate: 3.4,
      affiliateCreators: 420,
      trendingRank: 1,
      badge: 'Trending',
      description: 'Light sunscreen',
      tiktokShopUrl: 'https://shop-id.tiktok.com/view/product/1001',
      visualKey: 'sunscreen',
      gallery: [],
      addedAt: '2026-12-10',
      historicalData: null,
      creators: [],
    },
    {
      id: '1002',
      name: 'Basic Face Towel',
      category: 'Beauty & Skincare',
      subcategory: 'Tools',
      shopName: 'Clean Home',
      price: 29000,
      rating: null,
      commission: null,
      views: null,
      unitsSold: null,
      estimatedGmv: null,
      salesGrowth: null,
      conversionRate: null,
      affiliateCreators: null,
      trendingRank: null,
      badge: 'New',
      description: 'Soft towel',
      tiktokShopUrl: 'https://shop-id.tiktok.com/view/product/1002',
      visualKey: 'towel',
      gallery: [],
      addedAt: '2026-12-14',
      historicalData: null,
      creators: [],
    },
  ];

  const emptyCategory = filterAndSortProducts(sampleProducts, {
    country: 'Indonesia',
    category: 'Automotive',
    subcategory: 'All',
    priceRange: 'All',
    unitsSold: 'All',
    productViews: 'All',
    commission: 'All',
    salesGrowth: 'All',
    dateRange: '30d',
    sortBy: 'trending',
    searchQuery: '',
  });
  assert.equal(emptyCategory.length, 0);

  const byCommission = filterAndSortProducts(sampleProducts, {
    country: 'Indonesia',
    category: 'All Products',
    subcategory: 'All',
    priceRange: 'All',
    unitsSold: 'All',
    productViews: 'All',
    commission: 'All',
    salesGrowth: 'All',
    dateRange: '30d',
    sortBy: 'highest_commission',
    searchQuery: '',
  });
  assert.equal(byCommission[0].id, '1001');
  assert.equal(byCommission[1].id, '1002');
});

test('resolveProductLookup resolves by Product ID, TikTok Shop URL, and partial name', () => {
  const products = [
    {
      id: '1729401829301',
      name: 'Aura Skin Ultra Defense Sunscreen SPF 50+ PA++++',
      tiktokShopUrl: 'https://shop-id.tiktok.com/view/product/1729401829301',
    },
  ] as ProductItem[];

  assert.equal(resolveProductLookup('1729401829301', products)?.id, '1729401829301');
  assert.equal(
    resolveProductLookup('https://shop-id.tiktok.com/view/product/1729401829301?ref=aff', products)?.id,
    '1729401829301'
  );
  assert.equal(resolveProductLookup('sunscreen spf 50', products)?.id, '1729401829301');
  assert.equal(resolveProductLookup('unknown item', products), null);
});

test('filterAndSortVideos and filterAndSortKeywords work deterministically', () => {
  const videos: ContentItem[] = [
    {
      id: 'v1',
      type: 'video',
      caption: 'Review sunscreen',
      creatorHandle: '@nadia',
      publishedAt: '2026-12-12',
      duration: '00:28',
      durationSeconds: 28,
      label: 'AD',
      source: 'Creator Affiliate',
      category: 'Beauty & Skincare',
      views: 850000,
      likes: 45000,
      comments: 1200,
      shares: 3400,
      engagementRate: 5.8,
      sales: 2300,
      estimatedGmv: 204700000,
      productId: '1729401829301',
      visualKey: 'skincare',
      tiktokUrl: 'https://tiktok.com/@nadia/video/1',
    },
  ];

  const resVideos = filterAndSortVideos(videos, {
    type: 'videos',
    country: 'Indonesia',
    category: 'Beauty & Skincare',
    duration: '15_30',
    views: '500k_plus',
    promotion: 'ad',
    source: 'Creator Affiliate',
    dateRange: '7d',
    sortBy: 'trending',
  });
  assert.equal(resVideos.length, 1);

  const kws: KeywordItem[] = [
    {
      id: 'k1',
      productId: 'p1',
      keyword: 'sunscreen tanpa whitecast',
      relevance: 'High',
      relevanceScore: 95,
      estimatedVolume: 48200,
      growth: 64,
      competition: 'Low',
      relatedContentCount: 310,
      demandIndex: 88,
      supplyIndex: 32,
      keywordGapScore: 84,
      opportunityScore: 91,
      trend: [40, 52, 68, 88],
      isLongTail: true,
      relatedKeywords: [],
      suggestedAngles: [],
    },
  ];

  const gapKws = filterAndSortKeywords(kws, 'keyword_gaps', 'opportunityScore', 'desc');
  assert.equal(gapKws.length, 1);
  assert.ok((calculateKeywordGapScore(88, 32) ?? 0) > 70);
});

test('resolveVideoAffiliateLinks returns video URL, TikTok Shop URL, and Product ID with fallback', () => {
  const withLinked = resolveVideoAffiliateLinks(
    {
      id: 'vid_901',
      tiktokUrl: 'https://www.tiktok.com/@nadia.glowup/video/7448102938471',
      productId: '1729401829301',
    },
    {
      id: '1729401829301',
      tiktokShopUrl: 'https://shop-id.tiktok.com/view/product/1729401829301',
    }
  );
  assert.equal(withLinked.videoId, '7448102938471');
  assert.equal(withLinked.videoUrl, 'https://www.tiktok.com/@nadia.glowup/video/7448102938471');
  assert.equal(withLinked.productId, '1729401829301');
  assert.equal(withLinked.productUrl, 'https://shop-id.tiktok.com/view/product/1729401829301');

  const withoutLinked = resolveVideoAffiliateLinks({
    id: 'vid_custom',
    tiktokUrl: 'https://www.tiktok.com/@creator/video/9988776655',
    productId: '1738327764336346660',
  });
  assert.equal(withoutLinked.productId, '1738327764336346660');
  assert.equal(
    withoutLinked.productUrl,
    'https://shop-id.tiktok.com/view/product/1738327764336346660'
  );
});

test('extractTikTokVideoId parses standard, photo, query, and numeric TikTok URLs', () => {
  assert.equal(
    extractTikTokVideoId('https://www.tiktok.com/@nadia.glowup/video/7713946925740854549'),
    '7713946925740854549'
  );
  assert.equal(
    extractTikTokVideoId('https://www.tiktok.com/@user/photo/7713577132978556168'),
    '7713577132978556168'
  );
  assert.equal(
    extractTikTokVideoId('https://m.tiktok.com/v/share?item_id=7448102938471'),
    '7448102938471'
  );
  assert.equal(extractTikTokVideoId('7713946925740854549'), '7713946925740854549');
  assert.equal(extractTikTokVideoId('https://vt.tiktok.com/ZSabc123/'), '');
});

test('validateCatalogJsonFallback handles compact pipe formats, comma keywords, and auto-categorization', () => {
  const contentRes = validateCatalogJsonFallback('content', COMPACT_FORMAT_TEMPLATES.content);
  assert.equal(contentRes.ok, true);
  assert.equal(contentRes.items.length, 2);
  assert.equal((contentRes.items[0] as ContentItem).category, 'Beauty & Personal Care');
  assert.equal((contentRes.items[0] as ContentItem).autoCategorized, true);
  assert.equal((contentRes.items[0] as ContentItem).sales, 4657);
  assert.equal((contentRes.items[1] as ContentItem).category, 'Phones & Electronics');

  const kwRes = validateCatalogJsonFallback(
    'keywords',
    'sunscreen spf 50, hijab voal motif, tws anc bluetooth'
  );
  assert.equal(kwRes.ok, true);
  assert.equal(kwRes.items.length, 3);
  assert.equal((kwRes.items[2] as KeywordItem).keyword, 'tws anc bluetooth');
  assert.ok((kwRes.stats?.autoCategorized ?? 0) === 3);
});

test('nullable keyword metrics return null gap score and sort null values last in both asc and desc', () => {
  assert.equal(calculateKeywordGapScore(null, 20), null);
  assert.equal(calculateKeywordGapScore(80, null), null);
  assert.equal(calculateKeywordGapScore(0, 0), 18);

  const items: KeywordItem[] = [
    {
      id: 'k_null',
      productId: null,
      keyword: 'sunscreen ringan',
      relevance: null,
      relevanceScore: null,
      estimatedVolume: null,
      growth: null,
      competition: null,
      relatedContentCount: null,
      demandIndex: null,
      supplyIndex: null,
      keywordGapScore: null,
      opportunityScore: null,
      trend: null,
      isLongTail: true,
      relatedKeywords: [],
      suggestedAngles: [],
    },
    {
      id: 'k_low',
      productId: null,
      keyword: 'serum vitamin c',
      relevance: 'Medium',
      relevanceScore: 70,
      estimatedVolume: 12000,
      growth: 10,
      competition: 'Medium',
      relatedContentCount: 80,
      demandIndex: 60,
      supplyIndex: 40,
      keywordGapScore: 60,
      opportunityScore: 55,
      trend: null,
      isLongTail: true,
      relatedKeywords: [],
      suggestedAngles: [],
    },
    {
      id: 'k_high',
      productId: null,
      keyword: 'sunscreen spf 50 pa++++',
      relevance: 'High',
      relevanceScore: 90,
      estimatedVolume: 48000,
      growth: 52,
      competition: 'Low',
      relatedContentCount: 150,
      demandIndex: 92,
      supplyIndex: 24,
      keywordGapScore: 84,
      opportunityScore: 88,
      trend: null,
      isLongTail: true,
      relatedKeywords: [],
      suggestedAngles: [],
    },
  ];

  const ascSorted = filterAndSortKeywords(items, 'all', 'estimatedVolume', 'asc');
  assert.deepEqual(
    ascSorted.map((x) => x.id),
    ['k_low', 'k_high', 'k_null']
  );

  const descSorted = filterAndSortKeywords(items, 'all', 'estimatedVolume', 'desc');
  assert.deepEqual(
    descSorted.map((x) => x.id),
    ['k_high', 'k_low', 'k_null']
  );
});

