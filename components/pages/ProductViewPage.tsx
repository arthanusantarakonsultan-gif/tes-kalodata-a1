'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart3,
  Bookmark,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  RefreshCw,
  ScanSearch,
  Star,
} from 'lucide-react';
import {
  formatCommission,
  formatCompactIDR,
  formatCompactNumber,
  formatGrowth,
  formatIDR,
  formatRating,
} from '@/lib/research-logic';
import type {
  AffiliateCampaignProduct,
  ProductItem,
  ProductViewData,
} from '@/lib/types';
import { LiveProductViewResult } from '../LiveProductViewResult';
import { ProductCard } from '../ProductCard';
import { StudioVisual } from '../StudioVisual';
import { VideoCard } from '../VideoCard';
import { useWorkspace } from '../WorkspaceProvider';

type ProductTab =
  | 'overview'
  | 'related-videos'
  | 'product-keywords'
  | 'sales-analytics'
  | 'affiliate-creators'
  | 'similar-products';

function SimpleSvgChart({
  title,
  labels,
  values,
  color,
  formatValue,
}: {
  title: string;
  labels: string[];
  values: number[];
  color: string;
  formatValue: (v: number) => string;
}) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const width = 360;
  const height = 110;
  const padX = 12;
  const padY = 14;

  const coords = values.map((val, idx) => {
    const x =
      padX + (idx / Math.max(1, values.length - 1)) * (width - padX * 2);
    const y =
      height - padY - ((val - min) / span) * (height - padY * 2);
    return { x, y, val };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPoints = `${padX},${height - padY} ${linePoints} ${
    width - padX
  },${height - padY}`;

  const latest = values[values.length - 1] ?? 0;

  return (
    <div className="rounded-xl border border-border-subtle bg-canvas p-4 space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs font-medium text-on-surface-muted">{title}</p>
        <p className="text-sm font-semibold tabular-nums text-on-canvas">
          {formatValue(latest)}
        </p>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-28 overflow-visible"
        role="img"
        aria-label={title}
      >
        <polygon points={areaPoints} fill={color} fillOpacity="0.12" />
        <polyline
          fill="none"
          stroke={color}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          points={linePoints}
        />
        {coords.map((c, idx) => (
          <circle
            key={idx}
            cx={c.x}
            cy={c.y}
            r="3"
            fill="var(--ld-canvas)"
            stroke={color}
            strokeWidth="2"
          />
        ))}
      </svg>
      <div className="flex items-center justify-between text-[10px] font-mono text-on-surface-muted/80">
        <span>{labels[0]}</span>
        <span>{labels[Math.floor(labels.length / 2)]}</span>
        <span>{labels[labels.length - 1]}</span>
      </div>
    </div>
  );
}

export function ProductViewPage() {
  const {
    products,
    videos,
    historyEntries,
    productViewRecords,
    selectedProduct,
    setSelectedProduct,
    liveProductView,
    setLiveProductView,
    navigateTo,
    openSaveModal,
    isItemSaved,
    copyText,
    logHistory,
    authToken,
    getKeywordsByProduct,
  } = useWorkspace();

  const [lookupMode, setLookupMode] = useState<'url' | 'id'>('id');
  const [lookupInput, setLookupInput] = useState('');
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupErrorCode, setLookupErrorCode] = useState<string | null>(null);
  const [catalogFallback, setCatalogFallback] = useState<ProductItem | null>(null);
  const [isFetchingLive, setIsFetchingLive] = useState(false);
  const [activeTab, setActiveTab] = useState<ProductTab>('overview');
  const [galleryIdx, setGalleryIdx] = useState(0);
  const [chartRange, setChartRange] = useState<'7d' | '14d' | '30d'>('14d');

  const handleSelectProduct = (p: ProductItem) => {
    setLiveProductView(null);
    setSelectedProduct(p);
    setLookupError(null);
    setLookupErrorCode(null);
    setCatalogFallback(null);
    setActiveTab('overview');
    setGalleryIdx(0);
    logHistory('viewed_product', p.name, { productId: p.id });
  };

  const resetLookupState = () => {
    setLookupError(null);
    setLookupErrorCode(null);
    setCatalogFallback(null);
  };

  const findCatalogFallback = (query: string): ProductItem | null => {
    const digits = query.match(/\d{10,24}/)?.[0];
    if (digits) {
      const byId = products.find((p) => p.id === digits);
      if (byId) return byId;
    }
    const url = query.match(/https?:\/\/\S+/i)?.[0]?.toLowerCase();
    if (url) {
      const byUrl = products.find(
        (p) =>
          p.tiktokShopUrl &&
          (url.includes(p.tiktokShopUrl.toLowerCase()) ||
            p.tiktokShopUrl.toLowerCase().includes(url))
      );
      if (byUrl) return byUrl;
    }
    return null;
  };

  const fetchLiveProduct = async (rawQuery: string) => {
    // Alur input → POST /api/product-view: nilai apa adanya (hanya trim).
    // URL Tokopedia (shop-id.tokopedia.com/pdp/<id>), shortlink, share text, dan
    // Product ID diteruskan utuh — parsing/normalisasi dilakukan di server.
    const cleaned = rawQuery.trim();
    if (!cleaned) {
      setLookupError(
        lookupMode === 'url'
          ? 'Tempel URL produk, shortlink, atau share text TikTok Shop / Tokopedia Shop.'
          : 'Masukkan Product ID TikTok Shop (contoh: 1738327764336346660).'
      );
      setLookupErrorCode(null);
      setCatalogFallback(null);
      return;
    }

    setIsFetchingLive(true);
    setLookupError(null);
    setLookupErrorCode(null);
    setCatalogFallback(null);

    try {
      const response = await fetch('/api/product-view', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ query: cleaned }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        data?: ProductViewData;
        campaignInsight?: AffiliateCampaignProduct | null;
        error?: string;
        code?: string;
      };

      if (!response.ok || !payload.ok || !payload.data) {
        const code = typeof payload.code === 'string' ? payload.code : '';
        setLookupErrorCode(code || null);
        if (code === 'ACCESS_RESTRICTED') {
          setLookupError(
            'Marketplace sedang memicu pemeriksaan keamanan. Coba lagi beberapa saat atau gunakan ID langsung.'
          );
        } else if (code === 'NOT_FOUND' || code === 'PRODUCT_INACTIVE') {
          setLookupError(
            'Produk tidak ditemukan di marketplace. Pastikan tautan/ID benar dan produk masih aktif, atau gunakan ID langsung.'
          );
        } else if (code === 'DISALLOWED_DOMAIN') {
          setLookupError(
            'Domain URL tidak didukung. Gunakan tautan TikTok Shop atau Tokopedia Shop yang valid.'
          );
        } else if (code === 'INVALID_INPUT') {
          setLookupError(
            payload.error ??
              'Input tidak dikenali sebagai Product ID atau URL produk.'
          );
        } else {
          setLookupError(
            payload.error ??
              'Gagal mengambil data produk dari TikTok Shop / Tokopedia Shop.'
          );
        }
        setCatalogFallback(findCatalogFallback(cleaned));
        return;
      }

      setSelectedProduct(null);
      setLiveProductView({
        data: payload.data,
        campaignInsight: payload.campaignInsight ?? null,
      });
      logHistory('product_search', payload.data.title, {
        query: cleaned,
        productId: payload.data.productId,
      });
      setLookupInput('');
    } catch {
      setLookupError(
        'Terjadi gangguan jaringan saat menghubungi server Product View.'
      );
      setLookupErrorCode(null);
    } finally {
      setIsFetchingLive(false);
    }
  };

  const handleLookupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetchLiveProduct(lookupInput);
  };

  /** Analisis produk langsung dengan query (tanpa lewat form). */
  const submitLookupWithQuery = (rawQuery: string) => {
    setLookupMode('id');
    setLookupInput(rawQuery);
    void fetchLiveProduct(rawQuery);
  };

  /** Riwayat Product View live terbaru (dari katalog productView). */
  const recentlyViewedRecords = useMemo(() => {
    const entries = Object.values(productViewRecords ?? {});
    return entries
      .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
      .slice(0, 4);
  }, [productViewRecords]);

  const recentProductSearches = useMemo(
    () =>
      historyEntries
        .filter((h) => h.activityType === 'product_search' || h.activityType === 'viewed_product')
        .slice(0, 4),
    [historyEntries]
  );

  const relatedVideos = useMemo(() => {
    if (!selectedProduct) return [];
    return videos.filter((v) => v.productId === selectedProduct.id);
  }, [videos, selectedProduct]);

  const productKeywords = useMemo(() => {
    if (!selectedProduct) return [];
    return getKeywordsByProduct(selectedProduct);
  }, [selectedProduct, getKeywordsByProduct]);

  const similarProducts = useMemo(() => {
    if (!selectedProduct) return [];
    return products
      .filter(
        (p) =>
          p.id !== selectedProduct.id &&
          p.category === selectedProduct.category
      )
      .slice(0, 4);
  }, [products, selectedProduct]);

  const slicedHistory = useMemo(() => {
    if (!selectedProduct?.historicalData) return null;
    const h = selectedProduct.historicalData;
    const sliceLen = chartRange === '7d' ? 5 : chartRange === '14d' ? 7 : h.labels.length;
    const start = Math.max(0, h.labels.length - sliceLen);
    return {
      labels: h.labels.slice(start),
      views: h.views.slice(start),
      sales: h.sales.slice(start),
      gmv: h.gmv.slice(start),
      price: h.price.slice(start),
    };
  }, [selectedProduct, chartRange]);

  const saved = selectedProduct
    ? isItemSaved('product', selectedProduct.id)
    : false;

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-on-canvas">
            Analitik Produk TikTok Shop
          </h1>
          <p className="text-sm text-on-surface-muted">
            Cari dan analisis produk TikTok Shop / Tokopedia Shop menggunakan URL atau Product ID.
          </p>
        </div>

        {(selectedProduct || liveProductView) && (
          <button
            type="button"
            onClick={() => {
              setSelectedProduct(null);
              setLiveProductView(null);
              resetLookupState();
            }}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Analisis Produk Lain</span>
          </button>
        )}
      </header>

      {/* Product Lookup Form — Initial Empty State */}
      {!selectedProduct && !liveProductView ? (
        <div className="space-y-6">
          <section className="rounded-xl border border-border-subtle bg-surface p-6 space-y-4">
            {/* Mode Switcher */}
            <div className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-canvas p-1">
              <button
                type="button"
                onClick={() => {
                  setLookupMode('url');
                  resetLookupState();
                }}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  lookupMode === 'url'
                    ? 'bg-surface-elevated text-on-canvas'
                    : 'text-on-surface-muted hover:text-on-canvas'
                }`}
              >
                Product URL
              </button>
              <button
                type="button"
                onClick={() => {
                  setLookupMode('id');
                  resetLookupState();
                }}
                className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
                  lookupMode === 'id'
                    ? 'bg-surface-elevated text-on-canvas'
                    : 'text-on-surface-muted hover:text-on-canvas'
                }`}
              >
                Product ID
              </button>
            </div>

            <form onSubmit={handleLookupSubmit} className="space-y-2.5">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={lookupInput}
                  onChange={(e) => {
                    setLookupInput(e.target.value);
                    resetLookupState();
                  }}
                  aria-label={
                    lookupMode === 'url' ? 'URL produk TikTok Shop' : 'Product ID TikTok Shop'
                  }
                  placeholder={
                    lookupMode === 'url'
                      ? 'Tempel URL produk, shortlink, atau teks share TikTok Shop / Tokopedia Shop...'
                      : 'Masukkan Product ID TikTok Shop (contoh: 1738327764336346660)...'
                  }
                  disabled={isFetchingLive}
                  className="flex-1 rounded-lg border border-border-subtle bg-canvas px-3.5 py-2.5 text-sm text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none font-mono disabled:opacity-60"
                />
                <button
                  type="submit"
                  disabled={isFetchingLive}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary hover:opacity-90 transition-colors whitespace-nowrap disabled:opacity-60"
                >
                  {isFetchingLive ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ScanSearch className="h-4 w-4" />
                  )}
                  <span>{isFetchingLive ? 'Mengambil Data Live...' : 'Analisis Produk'}</span>
                </button>
              </div>
              {isFetchingLive && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-lg border border-promo/30 bg-promo-container px-3 py-2 text-xs text-promo"
                >
                  <Loader2 className="h-4 w-4 shrink-0 mt-0.5 animate-spin" />
                  <span>
                    Mengambil data langsung dari marketplace. Bila marketplace memicu verifikasi
                    keamanan (Security Check), proses bisa memakan waktu hingga 90 detik — halaman
                    akan tampil otomatis setelah selesai. Hasil yang berhasil diambil otomatis
                    tersimpan ke katalog agar tampilan berikutnya lebih cepat.
                  </span>
                </div>
              )}
              {lookupError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span>{lookupError}</span>
                    {(lookupErrorCode === 'ACCESS_RESTRICTED' ||
                      lookupError.includes('Security Check')) && (
                      <span className="block text-error">
                        Tips: tunggu 1–2 menit lalu coba lagi. Bila produk pernah dianalisis atau
                        diimpor sebelumnya, data katalog tersimpan akan ditampilkan otomatis.
                        Untuk data pasti, gunakan link produk langsung dari aplikasi
                        Tokopedia/TikTok Shop.
                      </span>
                    )}
                    {catalogFallback && (
                      <button
                        type="button"
                        onClick={() => handleSelectProduct(catalogFallback)}
                        className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-[11px] font-medium text-on-canvas hover:border-promo/50 hover:bg-surface-elevated transition-colors"
                      >
                        Lihat data katalog tersimpan: {catalogFallback.name} ({
                          catalogFallback.id
                        })
                      </button>
                    )}
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-on-surface-muted/80">
                <span>Contoh nyata:</span>
                <button
                  type="button"
                  disabled={isFetchingLive}
                  onClick={() => {
                    setLookupMode('url');
                    setLookupInput('https://shop-id.tokopedia.com/pdp/1738843871477400700');
                    void fetchLiveProduct('https://shop-id.tokopedia.com/pdp/1738843871477400700');
                  }}
                  className="text-promo hover:underline font-mono disabled:opacity-50"
                >
                  shop-id.tokopedia.com/pdp/1738843871477400700
                </button>
                {products[0] && (
                  <>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => handleSelectProduct(products[0])}
                      className="text-on-surface-muted hover:text-on-canvas hover:underline font-mono"
                    >
                      Contoh dari katalog ({products[0].id})
                    </button>
                  </>
                )}
              </div>
            </form>
          </section>

          {/* Below Form: Recently Viewed, Recent Searches, Suggested Trending */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Produk yang Baru Dilihat */}
            <section className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
              <h2 className="text-sm font-semibold text-on-canvas">
                Produk Baru Dilihat
              </h2>
              <div className="space-y-2">
                {recentlyViewedRecords.map((rec) => {
                  const prod = products.find((p) => p.id === rec.product_id);
                  return (
                    <button
                      key={rec.product_id}
                      type="button"
                      onClick={() =>
                        prod
                          ? handleSelectProduct(prod)
                          : submitLookupWithQuery(rec.product_id)
                      }
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-subtle bg-canvas px-2.5 py-2 text-left hover:border-promo/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] text-on-surface truncate">
                          {rec.campaign?.analisis?.slice(0, 60) ?? rec.product_id}
                        </p>
                        <p className="text-[11px] text-on-surface-muted font-mono">
                          {rec.product_id}
                        </p>
                      </div>
                      <span className="text-[12px] font-medium text-promo shrink-0">Buka</span>
                    </button>
                  );
                })}
                {recentlyViewedRecords.length === 0 &&
                  products.slice(0, 3).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectProduct(p)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-subtle bg-canvas px-2.5 py-2 text-left hover:border-promo/40 transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] text-on-surface truncate">
                          {p.name}
                        </p>
                        <p className="text-[11px] text-on-surface-muted font-mono">
                          {p.id} · {formatIDR(p.price)}
                        </p>
                      </div>
                      <span className="text-[12px] font-medium text-promo shrink-0">Buka</span>
                    </button>
                  ))}
              </div>
            </section>

            {/* Riwayat Pencarian Produk */}
            <section className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
              <h2 className="text-sm font-semibold text-on-canvas">
                Pencarian Produk Terbaru
              </h2>
              <div className="space-y-2">
                {recentProductSearches.length === 0 ? (
                  <p className="text-xs text-on-surface-muted/80 py-4">
                    Belum ada riwayat pencarian produk.
                  </p>
                ) : (
                  recentProductSearches.map((entry) => {
                    const prod = products.find((p) => p.id === entry.productId);
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => prod && handleSelectProduct(prod)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-border-subtle bg-canvas px-3 py-2.5 text-left hover:bg-surface-elevated transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-on-canvas truncate">
                            {entry.title}
                          </p>
                          <p className="text-[11px] font-mono text-on-surface-muted/80">
                            {entry.productId ?? 'Kueri'} · {entry.timestamp.slice(0, 10)}
                          </p>
                        </div>
                        <span className="text-[11px] font-medium text-promo shrink-0">
                          Buka
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Rekomendasi Produk Trending */}
            <section className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
              <h2 className="text-sm font-semibold text-on-canvas">
                Rekomendasi Produk Trending
              </h2>
              <div className="space-y-2">
                {products.slice(2, 5).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleSelectProduct(p)}
                    className="flex w-full items-center gap-3 rounded-lg border border-border-subtle bg-canvas p-2.5 text-left hover:bg-surface-elevated transition-colors"
                  >
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-surface">
                      <StudioVisual
                        image={p.image}
                        visualKey={p.visualKey}
                        alt={p.name}
                        aspect="square"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-on-canvas truncate">
                        {p.name}
                      </p>
                      <p className="text-[11px] text-success tabular-nums">
                        {formatGrowth(p.salesGrowth)} growth · {formatIDR(p.price)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      ) : liveProductView ? (
        <LiveProductViewResult
          key={liveProductView.data.productId}
          data={liveProductView.data}
          campaignInsight={liveProductView.campaignInsight}
        />
      ) : selectedProduct ? (
        /* Curated Catalog Product Results Screen */
        <div className="space-y-6">
          {/* Hero Product Header */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 rounded-xl border border-border-subtle bg-surface p-5">
            {/* Gallery Left */}
            <div className="lg:col-span-4 space-y-3">
              <div className="aspect-square w-full overflow-hidden rounded-xl border border-border-subtle bg-canvas">
                <StudioVisual
                  image={
                    selectedProduct.gallery[galleryIdx]?.image ??
                    selectedProduct.image
                  }
                  visualKey={
                    selectedProduct.gallery[galleryIdx]?.visualKey ??
                    selectedProduct.visualKey
                  }
                  alt={selectedProduct.name}
                  aspect="square"
                />
              </div>
              {selectedProduct.gallery.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto">
                  {selectedProduct.gallery.map((g, idx) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setGalleryIdx(idx)}
                      className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border ${
                        idx === galleryIdx
                          ? 'border-promo'
                          : 'border-border-subtle opacity-75 hover:opacity-100'
                      }`}
                    >
                      <StudioVisual
                        image={g.image}
                        visualKey={g.visualKey}
                        alt={g.label}
                        aspect="square"
                      />
                    </button>
                  ))}
                </div>
              )}
              {(selectedProduct.gallery[galleryIdx]?.image ??
                selectedProduct.image) && (
                <a
                  href={`/api/product-view/download-image?url=${encodeURIComponent(
                    (selectedProduct.gallery[galleryIdx]?.image ??
                      selectedProduct.image)!
                  )}&filename=${encodeURIComponent(
                    `product-${selectedProduct.id}-img-${galleryIdx + 1}`
                  )}`}
                  download
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-on-canvas hover:border-promo/50 hover:bg-surface-elevated transition-colors"
                >
                  <Download className="h-3.5 w-3.5 text-promo" />
                  <span>Unduh Gambar Asli</span>
                </a>
              )}
            </div>

            {/* Product Details Right */}
            <div className="lg:col-span-8 flex flex-col justify-between space-y-4">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-muted">
                  <span>{selectedProduct.category}</span>
                  <span>/</span>
                  <span>{selectedProduct.subcategory}</span>
                  <span>·</span>
                  <span className="font-mono text-on-surface-muted/80">
                    ID: {selectedProduct.id}
                  </span>
                </div>

                <h2 className="text-xl font-semibold text-on-canvas leading-snug">
                  {selectedProduct.name}
                </h2>

                <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-muted">
                  <span>Shop: {selectedProduct.shopName}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 text-on-canvas tabular-nums">
                    <Star className="h-3.5 w-3.5 text-warning fill-amber-400" />
                    {selectedProduct.rating !== null
                      ? formatRating(selectedProduct.rating)
                      : 'Not available'}
                  </span>
                  <span>·</span>
                  <span className="font-mono text-[11px] text-on-surface-muted/80 truncate max-w-xs">
                    {selectedProduct.tiktokShopUrl}
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-on-surface-muted pt-1">
                  {selectedProduct.description}
                </p>

                <div className="flex flex-wrap items-center gap-6 pt-2">
                  <div>
                    <p className="text-[11px] text-on-surface-muted/80">Harga Saat Ini</p>
                    <p className="text-2xl font-bold tabular-nums text-on-canvas">
                      {formatIDR(selectedProduct.price)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-on-surface-muted/80">
                      Komisi Affiliate
                    </p>
                    <p
                      className={`text-lg font-semibold tabular-nums ${
                        selectedProduct.commission !== null
                          ? 'text-success'
                          : 'text-on-surface-muted/80'
                      }`}
                    >
                      {formatCommission(selectedProduct.commission)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-border-subtle">
                <a
                  href={selectedProduct.tiktokShopUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors whitespace-nowrap"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Buka TikTok Shop</span>
                </a>

                <button
                  type="button"
                  onClick={() =>
                    navigateTo('keyword-volume', { product: selectedProduct })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
                >
                  <BarChart3 className="h-3.5 w-3.5 text-promo" />
                  <span>Analisis Keyword</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      selectedProduct.id,
                      `Copied Product ID ${selectedProduct.id}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Salin Product ID</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      selectedProduct.tiktokShopUrl,
                      'Product URL copied'
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  <span>Salin Link Produk</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    openSaveModal({
                      type: 'product',
                      refId: selectedProduct.id,
                      label: selectedProduct.name,
                      productId: selectedProduct.id,
                    })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    saved
                      ? 'border-promo/50 bg-promo-container text-promo'
                      : 'border-border-subtle bg-canvas text-on-canvas hover:bg-surface-elevated'
                  }`}
                >
                  <Bookmark
                    className={`h-3.5 w-3.5 ${saved ? 'fill-promo' : ''}`}
                  />
                  <span>{saved ? 'Tersimpan' : 'Simpan Produk'}</span>
                </button>
              </div>
            </div>
          </section>

          {/* Product Performance Ringkasan Cards (7 compact metrics) */}
          <section
            aria-label="Product performance overview"
            className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3"
          >
            {[
              {
                label: 'Tayangan Produk',
                value: formatCompactNumber(selectedProduct.views),
              },
              {
                label: 'Unit Terjual',
                value: formatCompactNumber(selectedProduct.unitsSold),
              },
              {
                label: 'Estimasi GMV',
                value: formatCompactIDR(selectedProduct.estimatedGmv),
                color: 'text-promo',
              },
              {
                label: 'Pertumbuhan Penjualan',
                value: formatGrowth(selectedProduct.salesGrowth),
                color:
                  selectedProduct.salesGrowth === null
                    ? 'text-on-surface-muted/80'
                    : selectedProduct.salesGrowth >= 0
                    ? 'text-success'
                    : 'text-error',
              },
              {
                label: 'Rasio Konversi',
                value:
                  selectedProduct.conversionRate !== null
                    ? `${selectedProduct.conversionRate.toFixed(1)}%`
                    : '—',
              },
              {
                label: 'Kreator Affiliate',
                value: formatCompactNumber(selectedProduct.affiliateCreators),
              },
              {
                label: 'Video Terkait',
                value:
                  relatedVideos.length > 0
                    ? relatedVideos.length.toString()
                    : '—',
              },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl border border-border-subtle bg-surface px-3.5 py-3"
              >
                <p className="text-[11px] text-on-surface-muted/80">{stat.label}</p>
                <p
                  className={`mt-1 text-base font-semibold tabular-nums ${
                    stat.color ?? 'text-on-canvas'
                  }`}
                >
                  {stat.value}
                </p>
              </div>
            ))}
          </section>

          {/* Product Detail Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-border-subtle pb-3">
            {(
              [
                { id: 'overview', label: 'Ringkasan' },
                {
                  id: 'related-videos',
                  label: `Video Terkait (${relatedVideos.length})`,
                },
                { id: 'product-keywords', label: 'Keyword Produk' },
                { id: 'sales-analytics', label: 'Analitik Penjualan' },
                { id: 'affiliate-creators', label: 'Kreator Affiliate' },
                { id: 'similar-products', label: 'Produk Serupa' },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface text-on-surface-muted border border-border-subtle hover:text-on-canvas'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Tab Content */}
          {activeTab === 'overview' && (
            <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-on-canvas">
                    Ringkasan Performa Historis
                  </h3>
                  <p className="text-xs text-on-surface-muted">
                    Snapshot tren katalog untuk tayangan, unit terjual, GMV, dan harga.
                  </p>
                </div>

                {slicedHistory && (
                  <div className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-canvas p-1">
                    {(['7d', '14d', '30d'] as const).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setChartRange(r)}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium uppercase ${
                          chartRange === r
                            ? 'bg-surface-elevated text-on-canvas'
                            : 'text-on-surface-muted hover:text-on-canvas'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {!slicedHistory ? (
                <div className="flex flex-col items-center justify-center rounded-xl border border-border-subtle bg-canvas px-6 py-12 text-center">
                  <AlertCircle className="h-8 w-8 text-on-surface-muted/80 mb-2.5" />
                  <h4 className="text-sm font-semibold text-on-canvas">
                    Data grafik historis belum tersedia
                  </h4>
                  <p className="mt-1 max-w-md text-xs text-on-surface-muted">
                    Produk ini ditambahkan secara manual dengan metrik terbatas. Riwayat tayangan, penjualan, dan harga belum tercatat.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <SimpleSvgChart
                    title="Tayangan Produk"
                    labels={slicedHistory.labels}
                    values={slicedHistory.views}
                    color="#60A5FA"
                    formatValue={(v) => formatCompactNumber(v)}
                  />
                  <SimpleSvgChart
                    title="Performa Penjualan (Unit)"
                    labels={slicedHistory.labels}
                    values={slicedHistory.sales}
                    color="#F4A261"
                    formatValue={(v) => formatCompactNumber(v)}
                  />
                  <SimpleSvgChart
                    title="Performa GMV (IDR)"
                    labels={slicedHistory.labels}
                    values={slicedHistory.gmv}
                    color="#4ADE80"
                    formatValue={(v) => formatCompactIDR(v)}
                  />
                  <SimpleSvgChart
                    title="Riwayat Harga (IDR)"
                    labels={slicedHistory.labels}
                    values={slicedHistory.price}
                    color="#A3A09A"
                    formatValue={(v) => formatIDR(v)}
                  />
                </div>
              )}
            </section>
          )}

          {activeTab === 'related-videos' && (
            <section className="space-y-4">
              {relatedVideos.length === 0 ? (
                <div className="rounded-xl border border-border-subtle bg-surface p-12 text-center">
                  <p className="text-sm font-semibold text-on-canvas">
                    Belum ada video terkait
                  </p>
                  <p className="mt-1 text-xs text-on-surface-muted">
                    Belum ada video yang tertaut ke Product ID{' '}
                    {selectedProduct.id}.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-4">
                  {relatedVideos.map((vid) => (
                    <VideoCard key={vid.id} video={vid} />
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'product-keywords' && (
            <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-on-canvas">
                    Pratinjau Keyword Produk Teratas
                  </h3>
                  <p className="text-xs text-on-surface-muted">
                    Estimasi volume pencarian dan peluang gap keyword untuk{' '}
                    {selectedProduct.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    navigateTo('keyword-volume', { product: selectedProduct })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors"
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  <span>Lihat Analisis Keyword Lengkap</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-[11px] text-on-surface-muted/80">
                      <th className="py-2.5 pr-3">Keyword</th>
                      <th className="py-2.5 px-3 text-right">Est. Volume Pencarian</th>
                      <th className="py-2.5 px-3">Kompetisi</th>
                      <th className="py-2.5 pl-3 text-right">Gap Keyword</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle tabular-nums">
                    {productKeywords.slice(0, 6).map((kw) => (
                      <tr key={kw.id} className="hover:bg-surface-elevated">
                        <td className="py-2.5 pr-3 font-medium text-on-canvas">
                          {kw.keyword}
                        </td>
                        <td className="py-2.5 px-3 text-right text-on-canvas">
                          {kw.estimatedVolume !== null
                            ? kw.estimatedVolume.toLocaleString('id-ID')
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-on-surface-muted">
                          {kw.competition ?? '—'}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-semibold text-promo">
                          {kw.keywordGapScore !== null ? kw.keywordGapScore : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {activeTab === 'sales-analytics' && (
            <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
              <h3 className="text-sm font-semibold text-on-canvas">
                Rincian Penjualan &amp; Pendapatan
              </h3>
              {!slicedHistory ? (
                <div className="rounded-xl border border-border-subtle bg-canvas p-10 text-center">
                  <p className="text-sm font-semibold text-on-canvas">
                    Analitik penjualan belum tersedia
                  </p>
                  <p className="mt-1 text-xs text-on-surface-muted">
                    Rincian penjualan harian belum tersedia untuk entri katalog ini.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border-subtle text-[11px] text-on-surface-muted/80">
                        <th className="py-2.5 pr-3">Tanggal</th>
                        <th className="py-2.5 px-3 text-right">Tayangan</th>
                        <th className="py-2.5 px-3 text-right">Unit Terjual</th>
                        <th className="py-2.5 px-3 text-right">Est. GMV</th>
                        <th className="py-2.5 pl-3 text-right">Harga</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle tabular-nums">
                      {slicedHistory.labels.map((label, idx) => (
                        <tr key={label} className="hover:bg-surface-elevated">
                          <td className="py-2.5 pr-3 font-mono text-on-surface-muted">
                            {label}
                          </td>
                          <td className="py-2.5 px-3 text-right text-on-canvas">
                            {slicedHistory.views[idx].toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-3 text-right text-on-canvas">
                            {slicedHistory.sales[idx].toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-3 text-right text-promo">
                            {formatIDR(slicedHistory.gmv[idx])}
                          </td>
                          <td className="py-2.5 pl-3 text-right text-on-canvas">
                            {formatIDR(slicedHistory.price[idx])}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === 'affiliate-creators' && (
            <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
              <h3 className="text-sm font-semibold text-on-canvas">
                Kreator Affiliate Teratas
              </h3>
              {selectedProduct.creators.length === 0 ? (
                <div className="rounded-xl border border-border-subtle bg-canvas p-10 text-center">
                  <p className="text-sm font-semibold text-on-canvas">
                    Belum ada catatan kreator affiliate
                  </p>
                  <p className="mt-1 text-xs text-on-surface-muted">
                    Data performa kreator belum tersedia untuk produk ini.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border-subtle text-[11px] text-on-surface-muted/80">
                        <th className="py-2.5 pr-3">Kreator</th>
                        <th className="py-2.5 px-3 text-right">Pengikut</th>
                        <th className="py-2.5 px-3 text-right">Video</th>
                        <th className="py-2.5 px-3 text-right">Unit Terjual</th>
                        <th className="py-2.5 pl-3 text-right">Estimasi GMV</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle tabular-nums">
                      {selectedProduct.creators.map((c) => (
                        <tr key={c.handle} className="hover:bg-surface-elevated">
                          <td className="py-2.5 pr-3">
                            <p className="font-semibold text-on-canvas">
                              {c.displayName}
                            </p>
                            <p className="text-[11px] text-on-surface-muted/80">{c.handle}</p>
                          </td>
                          <td className="py-2.5 px-3 text-right text-on-surface-muted">
                            {c.followers}
                          </td>
                          <td className="py-2.5 px-3 text-right text-on-canvas">
                            {c.videosCount}
                          </td>
                          <td className="py-2.5 px-3 text-right text-on-canvas">
                            {c.unitsSold.toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-semibold text-promo">
                            {formatIDR(c.estimatedGmv)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {activeTab === 'similar-products' && (
            <section className="space-y-4">
              {similarProducts.length === 0 ? (
                <div className="rounded-xl border border-border-subtle bg-surface p-10 text-center">
                  <p className="text-sm font-semibold text-on-canvas">
                    Belum ada produk serupa di {selectedProduct.category}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                  {similarProducts.map((p) => (
                    <ProductCard key={p.id} product={p} />
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}
