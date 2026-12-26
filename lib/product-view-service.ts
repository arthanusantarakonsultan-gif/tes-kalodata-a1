import type {
  ProductDescriptionBlock,
  ProductLogisticInfo,
  ProductReviewItem,
  ProductSaleProp,
  ProductSellerInfo,
  ProductSkuItem,
  ProductSkuPrice,
  ProductSpecification,
  ProductVideoMedia,
  ProductViewData,
} from './types';

export const ALLOWED_MARKETPLACE_HOSTS = new Set<string>([
  'shop-id.tokopedia.com',
  'www.tokopedia.com',
  'tokopedia.com',
  'tokopedia.link',
  'vt.tokopedia.com',
  'shop.tiktok.com',
  'shop-id.tiktok.com',
  'www.tiktok.com',
  'm.tiktok.com',
  'vt.tiktok.com',
  'vm.tiktok.com',
]);

export const SHORTLINK_HOSTS = new Set<string>([
  'vt.tiktok.com',
  'vm.tiktok.com',
  'tokopedia.link',
  'vt.tokopedia.com',
]);

const ALLOWED_IMAGE_SUFFIXES = [
  '.ibyteimg.com',
  '.tiktokcdn.com',
  '.tiktokcdn-us.com',
  '.tiktokcdn-eu.com',
  '.byteimg.com',
  '.byteoversea.com',
  '.tokopedia.net',
  '.tokopedia.com',
  '.tiktokv.com',
  '.muscdn.com',
];

export interface ParsedProductInput {
  kind: 'id' | 'url' | 'shortlink' | 'invalid';
  productId: string | null;
  extractedUrl: string | null;
  error?: string;
}

export function isAllowedMarketplaceUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return ALLOWED_MARKETPLACE_HOSTS.has(hostname);
  } catch {
    return false;
  }
}

export function isShortlinkHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return SHORTLINK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export function isAllowedImageUrl(rawUrl: string | undefined | null): rawUrl is string {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (rawUrl.startsWith('/images/')) return true;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_IMAGE_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return false;
  }
}

export function upgradeToOriginalImageUrl(
  rawUrl: string,
  format: 'jpeg' | 'png' = 'jpeg'
): string {
  if (!rawUrl || rawUrl.startsWith('/images/')) return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    const tplvMatch = parsed.pathname.match(/~tplv-([a-z0-9]+)-[^/?]+/i);
    if (tplvMatch?.[1]) {
      const ns = tplvMatch[1];
      const replacement =
        format === 'png'
          ? `~tplv-${ns}-origin-png.png`
          : `~tplv-${ns}-origin-jpeg.jpeg`;
      parsed.pathname = parsed.pathname.replace(
        /~tplv-[a-z0-9]+-[^/?]+/i,
        replacement
      );
      return parsed.toString();
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export function extractProductIdFromUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const paramKeys = ['product_id', 'item_id', 'pdp_id'];
    for (const key of paramKeys) {
      const val = parsed.searchParams.get(key);
      if (val && /^\d{10,24}$/.test(val.trim())) {
        return val.trim();
      }
    }

    const path = parsed.pathname;
    const patterns = [
      /\/pdp\/product\/(\d{10,24})(?:[/?#]|$)/i,
      /\/pdp\/[^/]+\/(\d{10,24})(?:[/?#]|$)/i,
      /\/pdp\/(\d{10,24})(?:[/?#]|$)/i,
      /\/view\/product\/(\d{10,24})(?:[/?#]|$)/i,
      /\/product\/(\d{10,24})(?:[/?#]|$)/i,
      /\/(\d{14,24})(?:[/?#]|$)/,
    ];
    for (const re of patterns) {
      const match = path.match(re);
      if (match?.[1]) {
        return match[1];
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function parseProductInput(rawInput: string): ParsedProductInput {
  const cleaned = rawInput.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return {
      kind: 'invalid',
      productId: null,
      extractedUrl: null,
      error: 'Masukkan Product ID atau URL produk TikTok Shop / Tokopedia Shop.',
    };
  }

  // 1. Direct numeric Product ID (strictly handled as string)
  if (/^\d{10,24}$/.test(cleaned)) {
    return {
      kind: 'id',
      productId: cleaned,
      extractedUrl: null,
    };
  }

  // 2. Extract URL from share text or direct URL input
  const urlMatch = cleaned.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    const candidateUrl = urlMatch[0].replace(/[),.;!?]+$/, '');
    if (!isAllowedMarketplaceUrl(candidateUrl)) {
      return {
        kind: 'invalid',
        productId: null,
        extractedUrl: candidateUrl,
        error:
          'Domain URL tidak didukung. Gunakan tautan TikTok Shop atau Tokopedia Shop yang valid.',
      };
    }

    const extractedId = extractProductIdFromUrl(candidateUrl);
    if (isShortlinkHost(candidateUrl) && !extractedId) {
      return {
        kind: 'shortlink',
        productId: null,
        extractedUrl: candidateUrl,
      };
    }

    if (extractedId) {
      return {
        kind: 'url',
        productId: extractedId,
        extractedUrl: candidateUrl,
      };
    }

    return {
      kind: 'url',
      productId: null,
      extractedUrl: candidateUrl,
    };
  }

  // 3. Fallback: embedded numeric ID inside non-URL text
  const idMatch = cleaned.match(/\b(\d{14,24})\b/);
  if (idMatch?.[1]) {
    return {
      kind: 'id',
      productId: idMatch[1],
      extractedUrl: null,
    };
  }

  return {
    kind: 'invalid',
    productId: null,
    extractedUrl: null,
    error:
      'Product ID atau URL produk tidak valid. Contoh ID: 1738327764336346660 atau URL shop-id.tokopedia.com.',
  };
}

export function buildCandidateUrls(
  productId: string | null,
  originalUrl?: string | null
): string[] {
  const candidates: string[] = [];
  if (productId) {
    candidates.push(`https://shop-id.tokopedia.com/pdp/product/${productId}`);
    candidates.push(`https://shop-id.tokopedia.com/pdp/${productId}`);
    candidates.push(`https://shop.tiktok.com/view/product/${productId}`);
  }
  if (originalUrl && isAllowedMarketplaceUrl(originalUrl)) {
    candidates.push(originalUrl);
  }
  return Array.from(new Set(candidates));
}

export function isMarketplaceChallengeHtml(html: string): boolean {
  if (!html) return true;
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = (titleMatch?.[1] ?? '').trim().toLowerCase();
  if (
    title === 'security check' ||
    title.includes('captcha') ||
    title.includes('access denied') ||
    title.includes('verify to continue')
  ) {
    return true;
  }
  // Stub challenge SSR Tokopedia/TikTok: halaman 200 berukuran sangat kecil
  // berisi konfigurasi proof-of-work untuk diselesaikan oleh JS browser
  // (cookie ssr_challenge / __lucifer_ssr) tanpa konten produk apa pun.
  if (
    html.includes('ssr-challenge-config') ||
    html.includes('ssr_challenge') ||
    html.includes('__PROMISE_LUCIFER') ||
    html.includes('unisec/ssr')
  ) {
    return true;
  }
  if (
    html.length < 12000 &&
    (html.includes('captcha-verify') ||
      html.includes('tt-captcha') ||
      html.includes('Security Check'))
  ) {
    return true;
  }
  return false;
}

export function isProductNotFoundHtml(html: string, status: number): boolean {
  if (status === 404 || status === 410) return true;
  const lower = html.toLowerCase();
  if (
    lower.includes('product not found') ||
    lower.includes('produk tidak ditemukan') ||
    lower.includes('produk sudah tidak tersedia') ||
    lower.includes('product is no longer available')
  ) {
    // Make sure it doesn't simultaneously contain valid product_info
    if (!html.includes('"product_info"')) return true;
  }
  return false;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function toSafeNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^\d.-]/g, '');
    if (!cleaned) return null;
    const num = Number(cleaned);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function toSafeDecimalFloat(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const normalized = val.replace(',', '.').replace(/[^\d.-]/g, '');
    if (!normalized) return null;
    const num = Number(normalized);
    return Number.isFinite(num) ? num : null;
  }
  return null;
}

function extractBalancedJsonObject(source: string, startBraceIdx: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startBraceIdx; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
    } else {
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return source.slice(startBraceIdx, i + 1);
        }
      }
    }
  }
  return null;
}

function parseLoaderDataFromHtml(html: string): Record<string, unknown> | null {
  const scriptRegex = /<script[^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    const content = match[1]?.trim();
    if (!content || !content.includes('loaderData')) continue;

    // Case 1: Pure JSON script tag (e.g. __MODERN_ROUTER_DATA__ or __NEXT_DATA__)
    if (content.startsWith('{')) {
      try {
        const parsed = JSON.parse(content) as Record<string, unknown>;
        if (parsed && typeof parsed.loaderData === 'object' && parsed.loaderData !== null) {
          return parsed.loaderData as Record<string, unknown>;
        }
        if (
          parsed &&
          typeof parsed.props === 'object' &&
          parsed.props !== null &&
          typeof (parsed.props as Record<string, unknown>).pageProps === 'object'
        ) {
          const pp = (parsed.props as Record<string, unknown>).pageProps as Record<
            string,
            unknown
          >;
          if (pp && typeof pp.loaderData === 'object' && pp.loaderData !== null) {
            return pp.loaderData as Record<string, unknown>;
          }
        }
      } catch {
        // continue to fallback balanced JSON extraction
      }
    }

    // Case 2: Assignment like window.__ROUTER_DATA__ = {...}
    const loaderIdx = content.indexOf('"loaderData"');
    const searchIdx = loaderIdx !== -1 ? loaderIdx : content.indexOf('loaderData');
    if (searchIdx !== -1) {
      const openIdx = content.lastIndexOf('{', searchIdx);
      if (openIdx !== -1) {
        const jsonCandidate = extractBalancedJsonObject(content, openIdx);
        if (jsonCandidate) {
          try {
            const parsed = JSON.parse(jsonCandidate) as Record<string, unknown>;
            if (parsed && typeof parsed.loaderData === 'object' && parsed.loaderData !== null) {
              return parsed.loaderData as Record<string, unknown>;
            }
          } catch {
            // ignore
          }
        }
      }
    }
  }
  return null;
}

function findPdpComponentBundle(loaderData: Record<string, unknown>): {
  productInfo: Record<string, unknown> | null;
  categories: unknown[];
  shopInfo: Record<string, unknown> | null;
  reviewInfo: Record<string, unknown> | null;
} {
  const pdpKey = Object.keys(loaderData).find((k) => k.toLowerCase().includes('pdp'));
  if (!pdpKey) {
    return { productInfo: null, categories: [], shopInfo: null, reviewInfo: null };
  }

  const pdpNode = loaderData[pdpKey] as Record<string, unknown> | undefined;
  const pageConfig = (pdpNode?.page_config ?? pdpNode?.pageConfig) as
    | Record<string, unknown>
    | undefined;
  if (!pageConfig) {
    return { productInfo: null, categories: [], shopInfo: null, reviewInfo: null };
  }

  const componentsMap = pageConfig.components_map;
  let componentData: Record<string, unknown> | null = null;

  if (Array.isArray(componentsMap)) {
    const found = componentsMap.find(
      (c) =>
        c &&
        typeof c === 'object' &&
        (c as Record<string, unknown>).component_type === 'product_info'
    ) as Record<string, unknown> | undefined;
    if (found?.component_data && typeof found.component_data === 'object') {
      componentData = found.component_data as Record<string, unknown>;
    }
  } else if (componentsMap && typeof componentsMap === 'object') {
    for (const val of Object.values(componentsMap)) {
      if (
        val &&
        typeof val === 'object' &&
        (val as Record<string, unknown>).component_type === 'product_info'
      ) {
        const cd = (val as Record<string, unknown>).component_data;
        if (cd && typeof cd === 'object') {
          componentData = cd as Record<string, unknown>;
          break;
        }
      }
    }
  }

  const globalData = pageConfig.global_data as Record<string, unknown> | undefined;
  const primaryProductInfo =
    (componentData?.product_info as Record<string, unknown> | undefined) ??
    (globalData?.product_info as Record<string, unknown> | undefined) ??
    null;

  return {
    productInfo: primaryProductInfo,
    categories: Array.isArray(componentData?.categories)
      ? (componentData?.categories as unknown[])
      : [],
    shopInfo:
      (componentData?.shop_info as Record<string, unknown> | undefined) ?? null,
    reviewInfo:
      (componentData?.review_info as Record<string, unknown> | undefined) ?? null,
  };
}

function formatSkuPriceString(priceObj: Record<string, unknown> | undefined): ProductSkuPrice {
  if (!priceObj) {
    return { realPrice: '—', currency: 'IDR' };
  }
  const symbol =
    typeof priceObj.currency_symbol === 'string' ? priceObj.currency_symbol : 'Rp';
  const currency =
    typeof priceObj.currency_name === 'string'
      ? priceObj.currency_name
      : typeof priceObj.currency === 'string'
      ? priceObj.currency
      : 'IDR';

  const rawReal =
    typeof priceObj.real_price === 'string'
      ? priceObj.real_price
      : typeof priceObj.sale_price_format === 'string'
      ? `${symbol}${priceObj.sale_price_format}`
      : typeof priceObj.sale_price_decimal === 'string'
      ? `${symbol}${Number(priceObj.sale_price_decimal).toLocaleString('id-ID')}`
      : '—';

  const rawOrig =
    typeof priceObj.original_price === 'string'
      ? priceObj.original_price
      : typeof priceObj.origin_price_format === 'string' && priceObj.origin_price_format
      ? `${symbol}${priceObj.origin_price_format}`
      : undefined;

  const discount =
    typeof priceObj.discount === 'string'
      ? priceObj.discount
      : typeof priceObj.discount_format === 'string' && priceObj.discount_format
      ? `-${priceObj.discount_format}`
      : undefined;

  return {
    realPrice: rawReal,
    originalPrice: rawOrig && rawOrig !== rawReal ? rawOrig : undefined,
    discount,
    currency,
    salePriceDecimal:
      typeof priceObj.sale_price_decimal === 'string'
        ? priceObj.sale_price_decimal
        : undefined,
    originPriceDecimal:
      typeof priceObj.origin_price_decimal === 'string'
        ? priceObj.origin_price_decimal
        : undefined,
  };
}

function buildFromLoaderData(
  loaderData: Record<string, unknown>,
  fallbackProductId: string,
  sourceUrl: string
): ProductViewData | null {
  const { productInfo, categories, shopInfo, reviewInfo } =
    findPdpComponentBundle(loaderData);
  if (!productInfo) return null;

  const rawId =
    typeof productInfo.product_id === 'string'
      ? productInfo.product_id
      : typeof productInfo.product_id === 'number'
      ? String(productInfo.product_id)
      : fallbackProductId;
  const title = typeof productInfo.title === 'string' ? productInfo.title.trim() : '';
  if (!rawId || !title) return null;

  const images: string[] = [];
  const thumbnails: string[] = [];
  if (Array.isArray(productInfo.images)) {
    for (const img of productInfo.images) {
      if (!img || typeof img !== 'object') continue;
      const imgObj = img as Record<string, unknown>;
      const urlList = Array.isArray(imgObj.url_list) ? imgObj.url_list : [];
      const thumbList = Array.isArray(imgObj.thumb_url_list) ? imgObj.thumb_url_list : [];
      const full = urlList.find((u): u is string => isAllowedImageUrl(u));
      const thumb = thumbList.find((u): u is string => isAllowedImageUrl(u)) ?? full;
      if (full) images.push(upgradeToOriginalImageUrl(full, 'jpeg'));
      if (thumb) thumbnails.push(thumb);
    }
  }

  const rawPrice = (productInfo.price as Record<string, unknown> | undefined) ?? {};
  const currency =
    typeof rawPrice.currency === 'string' ? rawPrice.currency : 'IDR';
  const symbol =
    typeof rawPrice.currency_symbol === 'string' ? rawPrice.currency_symbol : 'Rp';

  const price = {
    realPrice:
      typeof rawPrice.real_price === 'string' && rawPrice.real_price
        ? rawPrice.real_price
        : '—',
    originalPrice:
      typeof rawPrice.original_price === 'string' &&
      rawPrice.original_price &&
      rawPrice.original_price !== rawPrice.real_price
        ? rawPrice.original_price
        : undefined,
    discount:
      typeof rawPrice.discount === 'string' && rawPrice.discount
        ? rawPrice.discount
        : undefined,
    currency,
    minSkuPrice:
      typeof rawPrice.min_sku_price === 'string' && rawPrice.min_sku_price
        ? `${symbol}${rawPrice.min_sku_price}`
        : undefined,
    maxSkuPrice:
      typeof rawPrice.max_sku_price === 'string' && rawPrice.max_sku_price
        ? `${symbol}${rawPrice.max_sku_price}`
        : undefined,
  };

  const saleProps: ProductSaleProp[] = [];
  if (Array.isArray(productInfo.sale_props)) {
    for (const prop of productInfo.sale_props) {
      if (!prop || typeof prop !== 'object') continue;
      const p = prop as Record<string, unknown>;
      const rawValues = Array.isArray(p.sale_prop_values) ? p.sale_prop_values : [];
      const values = rawValues
        .map((v) => {
          if (!v || typeof v !== 'object') return null;
          const vo = v as Record<string, unknown>;
          const imgObj = vo.image as Record<string, unknown> | undefined;
          const urlList = Array.isArray(imgObj?.url_list) ? imgObj.url_list : [];
          const thumbList = Array.isArray(imgObj?.thumb_url_list)
            ? imgObj.thumb_url_list
            : [];
          const img = urlList.find((u): u is string => isAllowedImageUrl(u));
          const thumb = thumbList.find((u): u is string => isAllowedImageUrl(u)) ?? img;
          return {
            propValueId: String(vo.prop_value_id ?? ''),
            propValue: String(vo.prop_value ?? ''),
            image: img ? upgradeToOriginalImageUrl(img, 'jpeg') : undefined,
            thumbnail: thumb,
          };
        })
        .filter((v): v is NonNullable<typeof v> => Boolean(v && v.propValueId));

      if (p.prop_name && values.length > 0) {
        saleProps.push({
          propId: String(p.prop_id ?? ''),
          propName: String(p.prop_name),
          hasImage: Boolean(p.has_image),
          values,
        });
      }
    }
  }

  const skus: ProductSkuItem[] = [];
  let hasAnyStock = false;
  let stockSum = 0;

  if (Array.isArray(productInfo.skus)) {
    for (const rawSku of productInfo.skus) {
      if (!rawSku || typeof rawSku !== 'object') continue;
      const s = rawSku as Record<string, unknown>;
      const stockVal = toSafeNumber(s.stock);
      if (stockVal !== null && stockVal >= 0) {
        hasAnyStock = true;
        stockSum += stockVal;
      }

      const rawSkuProps = Array.isArray(s.sku_sale_props) ? s.sku_sale_props : [];
      const skuSaleProps = rawSkuProps
        .map((sp) => {
          if (!sp || typeof sp !== 'object') return null;
          const spo = sp as Record<string, unknown>;
          return {
            propId: String(spo.prop_id ?? ''),
            propName: String(spo.prop_name ?? ''),
            propValueId: String(spo.prop_value_id ?? ''),
            propValue: String(spo.prop_value ?? ''),
          };
        })
        .filter((sp): sp is NonNullable<typeof sp> => Boolean(sp && sp.propValueId));

      skus.push({
        skuId: String(s.sku_id ?? ''),
        status: toSafeNumber(s.status),
        stock: stockVal,
        purchaseLimit: toSafeNumber(s.purchase_limit),
        salePropValueIds: String(s.sale_prop_value_ids ?? ''),
        skuSaleProps,
        price: formatSkuPriceString(s.price as Record<string, unknown> | undefined),
      });
    }
  }

  const specifications: ProductSpecification[] = [];
  if (Array.isArray(productInfo.specifications)) {
    for (const spec of productInfo.specifications) {
      if (!spec || typeof spec !== 'object') continue;
      const sp = spec as Record<string, unknown>;
      if (typeof sp.name === 'string' && typeof sp.value === 'string') {
        specifications.push({ name: sp.name, value: sp.value });
      }
    }
  }

  const descriptionBlocks: ProductDescriptionBlock[] = [];
  const textParts: string[] = [];
  if (Array.isArray(productInfo.desc_blocks)) {
    for (const block of productInfo.desc_blocks) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
        const cleanedText = b.text.trim();
        descriptionBlocks.push({ type: 'text', text: cleanedText });
        textParts.push(cleanedText);
      } else if (b.type === 'image' && b.image && typeof b.image === 'object') {
        const imgObj = b.image as Record<string, unknown>;
        const urlList = Array.isArray(imgObj.url_list) ? imgObj.url_list : [];
        const imgUrl = urlList.find((u): u is string => isAllowedImageUrl(u));
        if (imgUrl) {
          descriptionBlocks.push({
            type: 'image',
            imageUrl: upgradeToOriginalImageUrl(imgUrl, 'jpeg'),
            width: toSafeNumber(imgObj.width) ?? undefined,
            height: toSafeNumber(imgObj.height) ?? undefined,
          });
        }
      }
    }
  }

  const categoryNames = categories
    .map((c) => {
      if (!c || typeof c !== 'object') return null;
      const co = c as Record<string, unknown>;
      return typeof co.category_name === 'string' ? co.category_name : null;
    })
    .filter((name): name is string => Boolean(name));

  const rawSeller =
    shopInfo ?? (productInfo.seller as Record<string, unknown> | undefined) ?? null;
  let seller: ProductSellerInfo | undefined;
  if (rawSeller) {
    const avatarObj = (rawSeller.shop_logo ?? rawSeller.avatar) as
      | Record<string, unknown>
      | undefined;
    const avatarList = Array.isArray(avatarObj?.url_list) ? avatarObj.url_list : [];
    const avatar = avatarList.find((u): u is string => isAllowedImageUrl(u));
    const sellerName =
      typeof rawSeller.shop_name === 'string'
        ? rawSeller.shop_name
        : typeof rawSeller.name === 'string'
        ? rawSeller.name
        : '';

    if (sellerName) {
      const shopLink =
        typeof rawSeller.shop_link === 'string' &&
        rawSeller.shop_link.startsWith('https://')
          ? rawSeller.shop_link
          : undefined;

      seller = {
        sellerId: rawSeller.seller_id ? String(rawSeller.seller_id) : undefined,
        name: sellerName,
        avatar,
        rating: toSafeDecimalFloat(
          rawSeller.shop_rating ?? rawSeller.rating_value ?? rawSeller.rating
        ),
        productCount: toSafeNumber(
          rawSeller.on_sell_product_count ?? rawSeller.product_count
        ),
        soldCountText:
          typeof rawSeller.format_sold_count === 'string'
            ? rawSeller.format_sold_count
            : undefined,
        followersText:
          typeof rawSeller.format_followers_count === 'string'
            ? rawSeller.format_followers_count
            : undefined,
        shopLink,
        description:
          typeof rawSeller.desc === 'string' ? rawSeller.desc : undefined,
      };
    }
  }

  const rawLogistic = productInfo.logistic as Record<string, unknown> | undefined;
  let logistic: ProductLogisticInfo | undefined;
  if (rawLogistic) {
    const feeObj = rawLogistic.shipping_fee as Record<string, unknown> | undefined;
    const tracking = rawLogistic.event_tracking as Record<string, unknown> | undefined;
    logistic = {
      deliveryName:
        typeof rawLogistic.delivery_name === 'string'
          ? rawLogistic.delivery_name
          : undefined,
      leadTime:
        typeof rawLogistic.lead_time === 'string'
          ? rawLogistic.lead_time
          : undefined,
      shippingFeeStr:
        typeof feeObj?.price_str === 'string' ? feeObj.price_str : undefined,
      freeShipping:
        typeof rawLogistic.free_shipping === 'boolean'
          ? rawLogistic.free_shipping
          : undefined,
      shipFrom:
        typeof tracking?.ship_from === 'string' ? tracking.ship_from : undefined,
    };
  }

  const piReview = productInfo.review as Record<string, unknown> | undefined;
  const ratingRatings = reviewInfo?.review_ratings as
    | Record<string, unknown>
    | undefined;
  const rating = toSafeDecimalFloat(
    piReview?.product_rating ?? ratingRatings?.overall_score
  );
  const reviewCount = toSafeNumber(
    piReview?.review_count ?? reviewInfo?.total_reviews ?? ratingRatings?.review_count
  );

  const reviews: ProductReviewItem[] = [];
  if (Array.isArray(reviewInfo?.product_reviews)) {
    for (const r of reviewInfo.product_reviews.slice(0, 8)) {
      if (!r || typeof r !== 'object') continue;
      const ro = r as Record<string, unknown>;
      const reviewImages = Array.isArray(ro.review_images)
        ? ro.review_images.filter((u): u is string => isAllowedImageUrl(u))
        : [];
      reviews.push({
        reviewId: String(ro.review_id ?? Math.random()),
        rating: toSafeNumber(ro.review_rating) ?? 5,
        reviewerName:
          typeof ro.reviewer_name === 'string' ? ro.reviewer_name : 'Pembeli',
        reviewerAvatar: isAllowedImageUrl(ro.reviewer_avatar_url as string)
          ? (ro.reviewer_avatar_url as string)
          : undefined,
        reviewText:
          typeof ro.review_text === 'string' ? ro.review_text : '',
        skuSpecification:
          typeof ro.sku_specification === 'string'
            ? ro.sku_specification
            : undefined,
        reviewTime:
          typeof ro.review_time === 'string' ? ro.review_time : undefined,
        images: reviewImages,
        isVerifiedPurchase:
          typeof ro.is_verified_purchase === 'boolean'
            ? ro.is_verified_purchase
            : undefined,
      });
    }
  }

  let video: ProductVideoMedia | undefined;
  const rawVideo = productInfo.video as Record<string, unknown> | undefined;
  if (rawVideo) {
    const videoUrl =
      typeof rawVideo.play_addr === 'string'
        ? rawVideo.play_addr
        : typeof rawVideo.url === 'string'
        ? rawVideo.url
        : undefined;
    const coverUrl =
      typeof rawVideo.cover === 'string' ? rawVideo.cover : undefined;
    if (videoUrl || coverUrl) {
      video = {
        url: videoUrl?.startsWith('https://') ? videoUrl : undefined,
        coverUrl: isAllowedImageUrl(coverUrl) ? coverUrl : undefined,
        durationSeconds: toSafeNumber(rawVideo.duration),
      };
    }
  }

  const soldCount = toSafeNumber(
    productInfo.sold_count ?? productInfo.sale_count ?? productInfo.sales
  );

  const platform = sourceUrl.includes('tiktok.com')
    ? 'tiktok_shop'
    : 'tokopedia_shop';

  return {
    productId: rawId,
    platform,
    canonicalUrl: `https://shop.tiktok.com/view/product/${rawId}`,
    semanticUrl: `https://shop-id.tokopedia.com/pdp/product/${rawId}`,
    extractionSource: 'loaderData',
    title,
    descriptionText: textParts.join('\n\n'),
    descriptionBlocks,
    images,
    thumbnails,
    video,
    price,
    soldCount,
    totalStock: hasAnyStock ? stockSum : null,
    rating,
    reviewCount,
    categories: categoryNames,
    saleProps,
    skus,
    specifications,
    seller,
    logistic,
    reviews,
    fetchedAt: new Date().toISOString(),
  };
}

function flattenJsonLdNodes(parsed: unknown): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      nodes.push(...flattenJsonLdNodes(item));
    }
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj['@graph'])) {
      nodes.push(...flattenJsonLdNodes(obj['@graph']));
    } else {
      nodes.push(obj);
    }
  }
  return nodes;
}

function buildFromFallbackMetadata(
  html: string,
  fallbackProductId: string,
  sourceUrl: string
): ProductViewData | null {
  // 1. JSON-LD extraction (ProductGroup -> Product -> BreadcrumbList)
  const ldMatches = Array.from(
    html.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
    )
  );
  const ldNodes: Record<string, unknown>[] = [];
  for (const m of ldMatches) {
    try {
      const parsed = JSON.parse(m[1]);
      ldNodes.push(...flattenJsonLdNodes(parsed));
    } catch {
      // ignore invalid JSON-LD
    }
  }

  const productNode =
    ldNodes.find((n) => n['@type'] === 'ProductGroup') ??
    ldNodes.find((n) => n['@type'] === 'Product') ??
    null;

  const breadcrumbNode = ldNodes.find((n) => n['@type'] === 'BreadcrumbList');
  const categories: string[] = [];
  if (breadcrumbNode && Array.isArray(breadcrumbNode.itemListElement)) {
    for (const item of breadcrumbNode.itemListElement) {
      if (item && typeof item === 'object') {
        const name = (item as Record<string, unknown>).name;
        if (typeof name === 'string' && name.trim()) {
          categories.push(name.trim());
        }
      }
    }
  }

  if (productNode && typeof productNode.name === 'string' && productNode.name.trim()) {
    const productId = String(
      productNode.productGroupID ?? productNode.sku ?? fallbackProductId
    );
    const rawImages = Array.isArray(productNode.image)
      ? productNode.image
      : typeof productNode.image === 'string'
      ? [productNode.image]
      : [];
    const rawThumbImages = rawImages.filter((u): u is string => isAllowedImageUrl(u));
    const images = rawThumbImages.map((u) => upgradeToOriginalImageUrl(u, 'jpeg'));

    const offersRaw = productNode.offers ??
      (Array.isArray(productNode.hasVariant)
        ? (productNode.hasVariant[0] as Record<string, unknown> | undefined)?.offers
        : undefined);
    const offerObj = (Array.isArray(offersRaw) ? offersRaw[0] : offersRaw) as
      | Record<string, unknown>
      | undefined;

    const currency =
      typeof offerObj?.priceCurrency === 'string' ? offerObj.priceCurrency : 'IDR';
    const rawPriceVal = toSafeNumber(offerObj?.price ?? offerObj?.lowPrice);
    const realPrice =
      rawPriceVal !== null ? `Rp${rawPriceVal.toLocaleString('id-ID')}` : '—';

    const agg = productNode.aggregateRating as Record<string, unknown> | undefined;
    const rating = toSafeDecimalFloat(agg?.ratingValue);
    const reviewCount = toSafeNumber(agg?.reviewCount ?? agg?.ratingCount);

    const brandObj = productNode.brand as Record<string, unknown> | string | undefined;
    const brandName =
      typeof brandObj === 'string'
        ? brandObj
        : typeof brandObj?.name === 'string'
        ? brandObj.name
        : undefined;

    return {
      productId,
      platform: sourceUrl.includes('tiktok.com') ? 'tiktok_shop' : 'tokopedia_shop',
      canonicalUrl: `https://shop.tiktok.com/view/product/${productId}`,
      semanticUrl: `https://shop-id.tokopedia.com/pdp/product/${productId}`,
      extractionSource: 'json_ld',
      title: decodeHtmlEntities(productNode.name),
      descriptionText:
        typeof productNode.description === 'string'
          ? decodeHtmlEntities(productNode.description)
          : '',
      descriptionBlocks:
        typeof productNode.description === 'string' && productNode.description.trim()
          ? [{ type: 'text', text: decodeHtmlEntities(productNode.description) }]
          : [],
      images,
      thumbnails: rawThumbImages,
      price: {
        realPrice,
        currency,
      },
      soldCount: null,
      totalStock: null,
      rating,
      reviewCount,
      categories,
      saleProps: [],
      skus: [],
      specifications: [],
      seller: brandName ? { name: brandName } : undefined,
      reviews: [],
      fetchedAt: new Date().toISOString(),
    };
  }

  // 2. OpenGraph / HTML Metadata fallback
  const getMeta = (attr: string, name: string): string => {
    const re1 = new RegExp(
      `<meta[^>]*${attr}=["']${name}["'][^>]*content=["']([^"']*)["'][^>]*>`,
      'i'
    );
    const re2 = new RegExp(
      `<meta[^>]*content=["']([^"']*)["'][^>]*${attr}=["']${name}["'][^>]*>`,
      'i'
    );
    return decodeHtmlEntities(html.match(re1)?.[1] ?? html.match(re2)?.[1] ?? '');
  };

  const ogTitle = getMeta('property', 'og:title');
  const ogDesc = getMeta('property', 'og:description');
  const ogImage = getMeta('property', 'og:image');
  const htmlTitle = decodeHtmlEntities(
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ''
  );
  const metaDesc = getMeta('name', 'description');

  const resolvedTitle = ogTitle || htmlTitle;
  // Halaman non-produk (mis. halaman toko "Shop | Tokopedia", interstitial
  // keamanan, halaman verifikasi) tidak boleh dianggap sebagai data produk:
  // judul-judul shell ini di-blok berdasarkan substring/suffix, bukan hanya
  // exact match, agar PDP redirect ke halaman toko tidak menghasilkan
  // "produk" palsu bertitle toko.
  const normalizedTitle = resolvedTitle.trim().toLowerCase();
  const blockedTitleParts = [
    'security check',
    'access denied',
    'just a moment',
    'captcha',
    'verifikasi',
  ];
  const blockedTitleSuffixes = [
    '| tokopedia',
    '| tiktok',
    'di tokopedia',
    'tokopedia shop',
    'tiktok shop',
  ];
  const isShellTitle =
    !resolvedTitle ||
    ['tokopedia', 'tiktok', 'shop'].includes(normalizedTitle) ||
    blockedTitleParts.some((p) => normalizedTitle.includes(p)) ||
    blockedTitleSuffixes.some((p) => normalizedTitle.endsWith(p));
  if (isShellTitle) {
    return null;
  }

  const images = isAllowedImageUrl(ogImage)
    ? [upgradeToOriginalImageUrl(ogImage, 'jpeg')]
    : [];
  const thumbnails = isAllowedImageUrl(ogImage) ? [ogImage] : [];
  const descriptionText = ogDesc || metaDesc;

  return {
    productId: fallbackProductId,
    platform: sourceUrl.includes('tiktok.com') ? 'tiktok_shop' : 'tokopedia_shop',
    canonicalUrl: `https://shop.tiktok.com/view/product/${fallbackProductId}`,
    semanticUrl: `https://shop-id.tokopedia.com/pdp/product/${fallbackProductId}`,
    extractionSource: ogTitle ? 'opengraph' : 'html_meta',
    title: resolvedTitle,
    descriptionText,
    descriptionBlocks: descriptionText
      ? [{ type: 'text', text: descriptionText }]
      : [],
    images,
    thumbnails,
    price: {
      realPrice: '—',
      currency: 'IDR',
    },
    soldCount: null,
    totalStock: null,
    rating: null,
    reviewCount: null,
    categories,
    saleProps: [],
    skus: [],
    specifications: [],
    reviews: [],
    fetchedAt: new Date().toISOString(),
  };
}

export function extractProductViewFromHtml(
  html: string,
  fallbackProductId: string,
  sourceUrl: string
): ProductViewData | null {
  if (!html || isMarketplaceChallengeHtml(html)) {
    return null;
  }

  const loaderData = parseLoaderDataFromHtml(html);
  if (loaderData) {
    const primary = buildFromLoaderData(loaderData, fallbackProductId, sourceUrl);
    if (primary) return primary;
  }

  return buildFromFallbackMetadata(html, fallbackProductId, sourceUrl);
}

export function findMatchingSku(
  skus: ProductSkuItem[],
  selectedPropValues: Record<string, string>
): ProductSkuItem | null {
  if (!skus.length) return null;
  const entries = Object.entries(selectedPropValues).filter(([, v]) => Boolean(v));
  if (entries.length === 0) return skus[0] ?? null;

  const exactMatch = skus.find((sku) => {
    if (sku.skuSaleProps.length > 0) {
      return entries.every(([propId, valId]) =>
        sku.skuSaleProps.some(
          (sp) => sp.propId === propId && sp.propValueId === valId
        )
      );
    }
    const idTokens = sku.salePropValueIds.split('_').filter(Boolean);
    return entries.every(([, valId]) => idTokens.includes(valId));
  });

  if (exactMatch) return exactMatch;

  // Partial best-effort match on selected values
  const partialMatch = skus.find((sku) => {
    const idTokens = sku.salePropValueIds.split('_').filter(Boolean);
    return entries.some(
      ([propId, valId]) =>
        sku.skuSaleProps.some(
          (sp) => sp.propId === propId && sp.propValueId === valId
        ) || idTokens.includes(valId)
    );
  });

  return partialMatch ?? null;
}

export function getSelectedVariantImage(
  saleProps: ProductSaleProp[],
  selectedPropValues: Record<string, string>
): string | null {
  for (const prop of saleProps) {
    const selectedValId = selectedPropValues[prop.propId];
    if (!selectedValId) continue;
    const match = prop.values.find((v) => v.propValueId === selectedValId);
    if (match?.image && isAllowedImageUrl(match.image)) {
      return match.image;
    }
  }
  return null;
}
