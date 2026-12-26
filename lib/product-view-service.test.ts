import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCandidateUrls,
  extractProductViewFromHtml,
  findMatchingSku,
  getSelectedVariantImage,
  parseProductInput,
  upgradeToOriginalImageUrl,
} from './product-view-service';

test('parseProductInput normalizes Product ID, URLs, share text, shortlinks, and blocks disallowed domains', () => {
  // 19-digit ID preserved as string without precision loss
  const idRes = parseProductInput('  1738327764336346660  ');
  assert.equal(idRes.kind, 'id');
  assert.equal(idRes.productId, '1738327764336346660');

  // Share text with Tokopedia Shop semantic URL
  const shareRes = parseProductInput(
    'Promo hari ini! Cek https://shop-id.tokopedia.com/pdp/product/1730809384388953990?source=share buruan!'
  );
  assert.equal(shareRes.kind, 'url');
  assert.equal(shareRes.productId, '1730809384388953990');

  // Query param extraction
  const qpRes = parseProductInput(
    'https://shop.tiktok.com/view/item?item_id=1738327764336346660&region=ID'
  );
  assert.equal(qpRes.kind, 'url');
  assert.equal(qpRes.productId, '1738327764336346660');

  // Shortlink detection
  const shortRes = parseProductInput('https://vt.tiktok.com/ZSY123abc/');
  assert.equal(shortRes.kind, 'shortlink');
  assert.equal(shortRes.extractedUrl, 'https://vt.tiktok.com/ZSY123abc/');

  // SSRF / non-marketplace URL blocked
  const blockedLocal = parseProductInput('http://127.0.0.1:8080/pdp/1738327764336346660');
  assert.equal(blockedLocal.kind, 'invalid');

  const blockedExternal = parseProductInput('https://evil.example.com/view/product/1738327764336346660');
  assert.equal(blockedExternal.kind, 'invalid');
});

test('buildCandidateUrls emits prioritized Tokopedia Semantic -> Standard -> TikTok Shop -> Original URLs', () => {
  const urls = buildCandidateUrls(
    '1738327764336346660',
    'https://www.tiktok.com/@shop/product/1738327764336346660'
  );
  assert.deepEqual(urls, [
    'https://shop-id.tokopedia.com/pdp/product/1738327764336346660',
    'https://shop-id.tokopedia.com/pdp/1738327764336346660',
    'https://shop.tiktok.com/view/product/1738327764336346660',
    'https://www.tiktok.com/@shop/product/1738327764336346660',
  ]);
});

test('extractProductViewFromHtml extracts loaderData, calculates SKU stock sum, and matches selected variants', () => {
  const mockRouterJson = {
    loaderData: {
      'pdp/(product_name_slug$)/(product_id)/page': {
        page_config: {
          components_map: [
            {
              component_type: 'product_info',
              component_data: {
                product_info: {
                  product_id: '1730809384388953990',
                  title: 'Seamless Bra Push Up',
                  sold_count: '12450',
                  price: {
                    real_price: 'Rp37.975',
                    original_price: 'Rp118.674',
                    discount: 'Save up to 68%',
                    currency: 'IDR',
                    currency_symbol: 'Rp',
                  },
                  images: [
                    {
                      url_list: ['https://p16-oec-sg.ibyteimg.com/tos-alisg/main.webp'],
                      thumb_url_list: ['https://p16-oec-sg.ibyteimg.com/tos-alisg/thumb.webp'],
                    },
                  ],
                  sale_props: [
                    {
                      prop_id: '100000',
                      prop_name: 'Warna',
                      has_image: true,
                      sale_prop_values: [
                        {
                          prop_value_id: 'v_black',
                          prop_value: 'BLACK',
                          image: {
                            url_list: ['https://p16-oec-sg.ibyteimg.com/tos-alisg/black.webp'],
                            thumb_url_list: ['https://p16-oec-sg.ibyteimg.com/tos-alisg/black_t.webp'],
                          },
                        },
                        {
                          prop_value_id: 'v_pink',
                          prop_value: 'PINK',
                          image: {
                            url_list: ['https://p16-oec-sg.ibyteimg.com/tos-alisg/pink.webp'],
                            thumb_url_list: ['https://p16-oec-sg.ibyteimg.com/tos-alisg/pink_t.webp'],
                          },
                        },
                      ],
                    },
                    {
                      prop_id: '100007',
                      prop_name: 'Ukuran',
                      has_image: false,
                      sale_prop_values: [
                        { prop_value_id: 's_34', prop_value: '34/75B' },
                        { prop_value_id: 's_36', prop_value: '36/80B' },
                      ],
                    },
                  ],
                  skus: [
                    {
                      sku_id: 'sku_1',
                      status: 1,
                      stock: 100,
                      sale_prop_value_ids: 'v_black_s_34',
                      sku_sale_props: [
                        { prop_id: '100000', prop_name: 'Warna', prop_value_id: 'v_black', prop_value: 'BLACK' },
                        { prop_id: '100007', prop_name: 'Ukuran', prop_value_id: 's_34', prop_value: '34/75B' },
                      ],
                      price: { sale_price_format: '37.975', origin_price_format: '118.674', discount_format: '68%', currency_symbol: 'Rp', currency_name: 'IDR' },
                    },
                    {
                      sku_id: 'sku_2',
                      status: 1,
                      stock: 250,
                      sale_prop_value_ids: 'v_pink_s_36',
                      sku_sale_props: [
                        { prop_id: '100000', prop_name: 'Warna', prop_value_id: 'v_pink', prop_value: 'PINK' },
                        { prop_id: '100007', prop_name: 'Ukuran', prop_value_id: 's_36', prop_value: '36/80B' },
                      ],
                      price: { sale_price_format: '42.000', origin_price_format: '118.674', discount_format: '65%', currency_symbol: 'Rp', currency_name: 'IDR' },
                    },
                  ],
                  specifications: [{ name: 'Bahan', value: 'Nilon Spandeks' }],
                  desc_blocks: [{ type: 'text', text: 'Nyaman dipakai harian' }],
                },
                categories: [{ category_name: 'Pakaian Dalam' }],
                shop_info: { shop_name: 'Celyne Shop', shop_rating: '4.8' },
                review_info: { total_reviews: '32742', review_ratings: { overall_score: 4.8 } },
              },
            },
          ],
        },
      },
    },
  };

  const html = `<!doctype html><html><head><title>Seamless Bra</title></head><body><script type="application/json" id="__MODERN_ROUTER_DATA__">${JSON.stringify(
    mockRouterJson
  )}</script></body></html>`;

  const extracted = extractProductViewFromHtml(
    html,
    '1730809384388953990',
    'https://shop-id.tokopedia.com/pdp/product/1730809384388953990'
  );
  assert.ok(extracted);
  assert.equal(extracted.extractionSource, 'loaderData');
  assert.equal(extracted.productId, '1730809384388953990');
  assert.equal(extracted.totalStock, 350);
  assert.equal(extracted.soldCount, 12450);
  assert.equal(extracted.rating, 4.8);
  assert.equal(extracted.reviewCount, 32742);
  assert.equal(extracted.seller?.name, 'Celyne Shop');

  const sku2 = findMatchingSku(extracted.skus, { '100000': 'v_pink', '100007': 's_36' });
  assert.equal(sku2?.skuId, 'sku_2');
  assert.equal(sku2?.price.realPrice, 'Rp42.000');
  assert.equal(sku2?.stock, 250);

  const variantImg = getSelectedVariantImage(extracted.saleProps, { '100000': 'v_pink' });
  assert.equal(variantImg, 'https://p16-oec-sg.ibyteimg.com/tos-alisg/pink.webp');
});

test('extractProductViewFromHtml ignores Security Check pages and supports JSON-LD fallback without inventing metrics', () => {
  const wafHtml = '<html><head><title>Security Check</title></head><body>captcha-verify</body></html>';
  assert.equal(
    extractProductViewFromHtml(wafHtml, '1738327764336346660', 'https://shop-id.tokopedia.com/pdp/product/1738327764336346660'),
    null
  );

  const jsonLdHtml = `<html><head><title>Test Product</title><script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org/',
    '@type': 'ProductGroup',
    productGroupID: '1738327764336346660',
    name: 'NIACELL+ 10% Niacinamide',
    description: 'Serum wajah',
    image: ['https://p16-oec-sg.ibyteimg.com/tos-alisg/niacell.webp'],
    offers: { '@type': 'Offer', priceCurrency: 'IDR', price: 49340 },
  })}</script></head><body></body></html>`;

  const fallback = extractProductViewFromHtml(
    jsonLdHtml,
    '1738327764336346660',
    'https://shop-id.tokopedia.com/pdp/product/1738327764336346660'
  );
  assert.ok(fallback);
  assert.equal(fallback.extractionSource, 'json_ld');
  assert.equal(fallback.title, 'NIACELL+ 10% Niacinamide');
  assert.equal(fallback.soldCount, null);
  assert.equal(fallback.totalStock, null);
  assert.equal(fallback.rating, null);
});

test('upgradeToOriginalImageUrl upgrades resized TikTok/Tokopedia CDN URLs to full original JPEG/PNG resolution', () => {
  const resized =
    'https://p16-oec-sg.ibyteimg.com/tos-alisg-i-aphluv4xwc-sg/55aeef0adcf74753a59d456dcb764382~tplv-aphluv4xwc-resize-webp:800:800.webp?dr=15582&t=555f072d';
  const origJpg = upgradeToOriginalImageUrl(resized, 'jpeg');
  assert.ok(origJpg.includes('~tplv-aphluv4xwc-origin-jpeg.jpeg'));
  assert.ok(!origJpg.includes('resize-webp:800:800'));

  const origPng = upgradeToOriginalImageUrl(resized, 'png');
  assert.ok(origPng.includes('~tplv-aphluv4xwc-origin-png.png'));

  const localImg = '/images/product_sunscreen_spf50.jpg';
  assert.equal(upgradeToOriginalImageUrl(localImg, 'jpeg'), localImg);
});

test('extractProductViewFromHtml menolak halaman toko shell (mis. "Shop | Tokopedia") sebagai data produk palsu', () => {
  const shopPageHtml = `<!doctype html>
<html>
<head>
  <title>Shop | Tokopedia</title>
  <meta property="og:title" content="Shop | Tokopedia" />
  <meta property="og:description" content="Belanja online nyaman di Tokopedia" />
  <meta property="og:image" content="https://p16-oec-sg.ibyteimg.com/tos-alisg-i-aphluv4xwc-sg/shop-avatar~tplv-aphluv4xwc-resize-webp:200:200.webp" />
</head>
<body>Shop content</body>
</html>`;
  assert.equal(
    extractProductViewFromHtml(
      shopPageHtml,
      '1730809384388953990',
      'https://shop-id.tokopedia.com/pdp/product/1730809384388953990'
    ),
    null,
    'halaman toko tidak boleh menghasilkan data produk'
  );

  const verifyPageHtml = `<!doctype html>
<html><head><title>Verifikasi Keamanan</title></head><body>verifikasi</body></html>`;
  assert.equal(
    extractProductViewFromHtml(
      verifyPageHtml,
      '1730809384388953990',
      'https://shop-id.tokopedia.com/pdp/product/1730809384388953990'
    ),
    null,
    'halaman verifikasi tidak boleh menghasilkan data produk'
  );

  // Judul produk asli (tanpa suffix shell) tetap lolos via fallback og/meta.
  const legitMetaHtml = `<!doctype html>
<html>
<head>
  <title>Clarric One Set Blouse Celana Rayon Premium</title>
  <meta property="og:title" content="Clarric One Set Blouse Celana Rayon Premium" />
</head>
<body>product</body>
</html>`;
  const legit = extractProductViewFromHtml(
    legitMetaHtml,
    '1737415863750526789',
    'https://shop-id.tokopedia.com/pdp/product/1737415863750526789'
  );
  assert.ok(legit, 'judul produk asli tetap diekstrak via og/meta fallback');
  assert.equal(legit.extractionSource, 'opengraph');
});
