import type {
  ContentFilterState,
  ContentItem,
  KeywordFilterTab,
  KeywordItem,
  KeywordSortField,
  ProductFilterState,
  ProductItem,
} from './types';

export {
  formatCompactIDR,
  formatCompactNumber,
  formatIDR,
  formatPercent,
  formatPriceRange,
  formatRelativeTime,
  formatPostedAgo,
  formatGmvPerThousandViews,
  formatGrowth,
  formatCommission,
  formatRating,
} from './format';

export function filterAndSortVideos(
  videos: ContentItem[],
  filters: ContentFilterState
): ContentItem[] {
  const filtered = videos.filter((item) => {
    if (filters.type === 'videos' && item.type !== 'video') return false;
    if (filters.type === 'photos' && item.type !== 'photo') return false;
    if (filters.categoryId) {
      if (item.categoryId !== filters.categoryId) return false;
      if (filters.subcategoryId && item.subcategoryId !== filters.subcategoryId) {
        return false;
      }
    } else if (filters.subcategoryId) {
      if (item.subcategoryId !== filters.subcategoryId) return false;
    } else if (filters.category !== 'All' && item.category !== filters.category) {
      return false;
    }

    if (filters.duration === 'under_15' && item.durationSeconds >= 15) return false;
    if (
      filters.duration === '15_30' &&
      (item.durationSeconds < 15 || item.durationSeconds > 30)
    )
      return false;
    if (
      filters.duration === '30_60' &&
      (item.durationSeconds <= 30 || item.durationSeconds > 60)
    )
      return false;
    if (filters.duration === 'over_60' && item.durationSeconds <= 60) return false;

    if (filters.views === '100k_plus' && (item.views ?? 0) < 100_000) return false;
    if (filters.views === '500k_plus' && (item.views ?? 0) < 500_000) return false;
    if (filters.views === '1m_plus' && (item.views ?? 0) < 1_000_000) return false;

    if (filters.promotion === 'ad' && item.label !== 'AD') return false;
    if (filters.promotion === 'ai' && item.label !== 'AI') return false;
    if (filters.promotion === 'organic' && item.label !== null) return false;

    if (filters.source !== 'All' && item.source !== filters.source) return false;

    if (filters.dateRange === '7d') {
      const days =
        (new Date('2026-12-15').getTime() - new Date(item.publishedAt).getTime()) /
        86_400_000;
      if (days > 7) return false;
    } else if (filters.dateRange === '14d') {
      const days =
        (new Date('2026-12-15').getTime() - new Date(item.publishedAt).getTime()) /
        86_400_000;
      if (days > 14) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case 'most_viewed':
        return (b.views ?? 0) - (a.views ?? 0);
      case 'highest_gmv': {
        if (a.estimatedGmv === null && b.estimatedGmv === null) return 0;
        if (a.estimatedGmv === null) return 1;
        if (b.estimatedGmv === null) return -1;
        return b.estimatedGmv - a.estimatedGmv;
      }
      case 'most_liked':
        return (b.likes ?? 0) - (a.likes ?? 0);
      case 'newest':
        return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
      case 'trending':
      default:
        return (b.sales ?? 0) - (a.sales ?? 0);
    }
  });
}

export function filterAndSortProducts(
  products: ProductItem[],
  filters: ProductFilterState
): ProductItem[] {
  const query = filters.searchQuery.trim().toLowerCase();

  const filtered = products.filter((p) => {
    if (filters.categoryId) {
      if (p.categoryId !== filters.categoryId) return false;
      if (filters.subcategoryId && p.subcategoryId !== filters.subcategoryId) return false;
    } else if (filters.subcategoryId) {
      if (p.subcategoryId !== filters.subcategoryId) return false;
    } else if (filters.category !== 'All Products' && p.category !== filters.category) {
      return false;
    }
    if (
      !filters.subcategoryId &&
      filters.subcategory !== 'All' &&
      (p.subCategory || p.subcategory) !== filters.subcategory
    ) {
      return false;
    }
    if (query) {
      const matchesName = p.name.toLowerCase().includes(query);
      const matchesId = p.id.toLowerCase().includes(query);
      const matchesShop = p.shopName.toLowerCase().includes(query);
      if (!matchesName && !matchesId && !matchesShop) return false;
    }

    if (filters.priceRange !== 'All') {
      if (p.price === null) return false;
      if (filters.priceRange === 'under_50k' && p.price >= 50_000) return false;
      if (filters.priceRange === '50k_150k' && (p.price < 50_000 || p.price > 150_000))
        return false;
      if (
        filters.priceRange === '150k_300k' &&
        (p.price <= 150_000 || p.price > 300_000)
      )
        return false;
      if (filters.priceRange === 'over_300k' && p.price <= 300_000) return false;
    }

    if (filters.unitsSold !== 'All') {
      if (p.unitsSold === null) return false;
      if (filters.unitsSold === '1k_plus' && p.unitsSold < 1_000) return false;
      if (filters.unitsSold === '5k_plus' && p.unitsSold < 5_000) return false;
      if (filters.unitsSold === '10k_plus' && p.unitsSold < 10_000) return false;
    }

    if (filters.productViews !== 'All') {
      if (p.views === null) return false;
      if (filters.productViews === '100k_plus' && p.views < 100_000) return false;
      if (filters.productViews === '500k_plus' && p.views < 500_000) return false;
      if (filters.productViews === '1m_plus' && p.views < 1_000_000) return false;
    }

    if (filters.commission !== 'All') {
      if (p.commission === null) return false;
      if (filters.commission === '5_plus' && p.commission < 5) return false;
      if (filters.commission === '10_plus' && p.commission < 10) return false;
      if (filters.commission === '15_plus' && p.commission < 15) return false;
    }

    if (filters.salesGrowth !== 'All') {
      if (p.salesGrowth === null) return false;
      if (filters.salesGrowth === 'positive' && p.salesGrowth <= 0) return false;
      if (filters.salesGrowth === '20_plus' && p.salesGrowth < 20) return false;
      if (filters.salesGrowth === '50_plus' && p.salesGrowth < 50) return false;
    }

    if (filters.dateRange === '7d') {
      const days =
        (new Date('2026-12-15').getTime() - new Date(p.addedAt).getTime()) /
        86_400_000;
      if (days > 7) return false;
    } else if (filters.dateRange === '14d') {
      const days =
        (new Date('2026-12-15').getTime() - new Date(p.addedAt).getTime()) /
        86_400_000;
      if (days > 14) return false;
    }

    return true;
  });

  const numOrNegInf = (val: number | null) => (val === null ? -Infinity : val);
  const rankOrInf = (val: number | null) => (val === null ? Infinity : val);

  return [...filtered].sort((a, b) => {
    switch (filters.sortBy) {
      case 'best_selling':
        return numOrNegInf(b.unitsSold) - numOrNegInf(a.unitsSold);
      case 'most_viewed':
        return numOrNegInf(b.views) - numOrNegInf(a.views);
      case 'fastest_growing':
        return numOrNegInf(b.salesGrowth) - numOrNegInf(a.salesGrowth);
      case 'highest_commission':
        return numOrNegInf(b.commission) - numOrNegInf(a.commission);
      case 'highest_gmv':
        return numOrNegInf(b.estimatedGmv) - numOrNegInf(a.estimatedGmv);
      case 'recently_added':
        return new Date(b.addedAt).getTime() - new Date(a.addedAt).getTime();
      case 'trending':
      default: {
        const rankDiff = rankOrInf(a.trendingRank) - rankOrInf(b.trendingRank);
        if (rankDiff !== 0) return rankDiff;
        return numOrNegInf(b.unitsSold) - numOrNegInf(a.unitsSold);
      }
    }
  });
}

export function resolveProductLookup(
  rawQuery: string,
  products: ProductItem[]
): ProductItem | null {
  const query = rawQuery.trim();
  if (!query) return null;

  // Match exact Product ID or URL containing Product ID
  const idMatch = query.match(/(\d{10,24})/);
  if (idMatch) {
    const extractedId = idMatch[1];
    const byExtractedId = products.find((p) => p.id === extractedId);
    if (byExtractedId) return byExtractedId;
  }

  const exactId = products.find((p) => p.id === query);
  if (exactId) return exactId;

  const exactUrl = products.find(
    (p) => p.tiktokShopUrl.toLowerCase() === query.toLowerCase()
  );
  if (exactUrl) return exactUrl;

  const lower = query.toLowerCase();
  const byName = products.find((p) => p.name.toLowerCase().includes(lower));
  if (byName) return byName;

  return null;
}

export function filterAndSortKeywords(
  keywords: KeywordItem[],
  tab: KeywordFilterTab,
  sortField: KeywordSortField,
  sortDir: 'asc' | 'desc'
): KeywordItem[] {
  const filtered = keywords.filter((kw) => {
    switch (tab) {
      case 'high_volume':
        return kw.estimatedVolume !== null && kw.estimatedVolume >= 25_000;
      case 'rising':
        return kw.growth !== null && kw.growth >= 25;
      case 'low_competition':
        return kw.competition === 'Low';
      case 'keyword_gaps':
        return kw.keywordGapScore !== null && kw.keywordGapScore >= 65;
      case 'long_tail':
        return kw.isLongTail;
      case 'all':
      default:
        return true;
    }
  });

  const competitionWeight: Record<'Low' | 'Medium' | 'High', number> = {
    Low: 1,
    Medium: 2,
    High: 3,
  };

  return [...filtered].sort((a, b) => {
    if (sortField === 'keyword') {
      const cmp = a.keyword.localeCompare(b.keyword);
      return sortDir === 'asc' ? cmp : -cmp;
    }
    if (sortField === 'competition') {
      const wa = a.competition ? competitionWeight[a.competition] : null;
      const wb = b.competition ? competitionWeight[b.competition] : null;
      if (wa === null && wb === null) return 0;
      if (wa === null) return 1;
      if (wb === null) return -1;
      const cmp = wa - wb;
      return sortDir === 'asc' ? cmp : -cmp;
    }

    const va = a[sortField] as number | null;
    const vb = b[sortField] as number | null;
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    const cmp = va - vb;
    return sortDir === 'asc' ? cmp : -cmp;
  });
}

export function calculateKeywordGapScore(
  demandIndex: number | null,
  supplyIndex: number | null
): number | null {
  if (demandIndex === null || supplyIndex === null) return null;
  const raw = Math.max(0, demandIndex - supplyIndex * 0.65);
  return Math.min(99, Math.round((raw / 100) * 100 + 18));
}

export interface VideoAffiliateLinks {
  videoUrl: string;
  videoId: string;
  productId: string;
  productUrl: string;
}

export function extractTikTokVideoId(rawUrl: string): string {
  const cleaned = rawUrl.trim();
  if (!cleaned) return '';
  const match =
    cleaned.match(/\/(?:video|photo)\/(\d{8,24})/i) ??
    cleaned.match(/[?&](?:item_id|video_id|aweme_id)=(\d{8,24})/i) ??
    cleaned.match(/^(\d{15,24})$/);
  return match?.[1] ?? '';
}

export function resolveVideoAffiliateLinks(
  video: Pick<ContentItem, 'id' | 'tiktokUrl' | 'productId'>,
  linkedProduct?: Pick<ProductItem, 'id' | 'tiktokShopUrl'> | null
): VideoAffiliateLinks {
  const productId = (linkedProduct?.id ?? video.productId ?? '').trim();
  const productUrl =
    linkedProduct?.tiktokShopUrl?.trim() ||
    (productId ? `https://shop-id.tiktok.com/view/product/${productId}` : '');
  const videoUrl = video.tiktokUrl.trim();
  const extracted = extractTikTokVideoId(videoUrl);
  const videoId = extracted || video.id;

  return {
    videoUrl,
    videoId,
    productId,
    productUrl,
  };
}

/** URL profil TikTok dari handle; string kosong bila handle tidak valid. */
export function creatorProfileUrl(handle: string | null | undefined): string {
  const clean = (handle ?? '').trim().replace(/^@/, '');
  return /^[\w.]{2,30}$/.test(clean) ? `https://www.tiktok.com/@${clean}` : '';
}
