'use client';

import React, { useMemo, useState } from 'react';
import Image from 'next/image';
import {
  Bookmark,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  Maximize2,
  Package,
  PlayCircle,
  Star,
  Store,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import {
  findMatchingSku,
  getSelectedVariantImage,
  isAllowedImageUrl,
} from '@/lib/product-view-service';
import { formatIDR } from '@/lib/research-logic';
import type {
  AffiliateCampaignProduct,
  ProductViewData,
} from '@/lib/types';
import { useWorkspace } from './WorkspaceProvider';

type LiveTab = 'overview' | 'skus' | 'affiliate-videos' | 'reviews';

interface LiveProductViewResultProps {
  data: ProductViewData;
  campaignInsight: AffiliateCampaignProduct | null;
}

function SafeProductImage({
  src,
  alt,
  sizes,
  objectFit = 'cover',
  className = '',
}: {
  src?: string | null;
  alt: string;
  sizes: string;
  objectFit?: 'cover' | 'contain';
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || !isAllowedImageUrl(src) || failed) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-canvas text-on-surface-muted/80">
        <Package className="h-8 w-8" aria-hidden="true" />
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${objectFit === 'contain' ? 'object-contain' : 'object-cover'} ${className}`}
    />
  );
}

export function LiveProductViewResult({
  data,
  campaignInsight,
}: LiveProductViewResultProps) {
  const {
    openSaveModal,
    isItemSaved,
    copyText,
    showToast,
    videos,
    openVideoModal,
  } = useWorkspace();

  const relevantContentItems = useMemo(() => {
    const ids = campaignInsight?.relevantContentIds ?? [];
    if (ids.length === 0) return [];
    const byId = new Map(videos.map((v) => [v.id, v]));
    return ids
      .map((id) => byId.get(id))
      .filter((v): v is NonNullable<typeof v> => Boolean(v));
  }, [campaignInsight?.relevantContentIds, videos]);

  // Initialize selected variant props from the first SKU (or first value of each prop)
  const [selectedPropValues, setSelectedPropValues] = useState<
    Record<string, string>
  >(() => {
    const initial: Record<string, string> = {};
    const firstActiveSku =
      data.skus.find((s) => (s.stock ?? 0) > 0 && s.status !== 0) ??
      data.skus[0];
    if (firstActiveSku && firstActiveSku.skuSaleProps.length > 0) {
      for (const sp of firstActiveSku.skuSaleProps) {
        initial[sp.propId] = sp.propValueId;
      }
      return initial;
    }
    for (const prop of data.saleProps) {
      if (prop.values[0]) {
        initial[prop.propId] = prop.values[0].propValueId;
      }
    }
    return initial;
  });

  const [galleryIdx, setGalleryIdx] = useState(0);
  const [manualImageOverride, setManualImageOverride] = useState(false);
  const [activeTab, setActiveTab] = useState<LiveTab>(
    campaignInsight ? 'affiliate-videos' : 'overview'
  );
  const [isDownloadingSingle, setIsDownloadingSingle] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const matchedSku = useMemo(
    () => findMatchingSku(data.skus, selectedPropValues),
    [data.skus, selectedPropValues]
  );

  const variantImage = useMemo(
    () => getSelectedVariantImage(data.saleProps, selectedPropValues),
    [data.saleProps, selectedPropValues]
  );

  const displayedImage = manualImageOverride
    ? data.images[galleryIdx] ?? variantImage ?? data.images[0]
    : variantImage ?? data.images[galleryIdx] ?? data.images[0];

  const activeRealPrice = matchedSku?.price.realPrice ?? data.price.realPrice;
  const activeOriginalPrice =
    matchedSku?.price.originalPrice ?? data.price.originalPrice;
  const activeDiscount = matchedSku?.price.discount ?? data.price.discount;
  const activeStock =
    matchedSku !== null ? matchedSku.stock : data.totalStock;

  const saved = isItemSaved('product', data.productId);

  const handleSelectVariant = (propId: string, propValueId: string) => {
    setSelectedPropValues((prev) => ({ ...prev, [propId]: propValueId }));
    setManualImageOverride(false);
  };

  const triggerDownload = async (
    imageUrl: string,
    filenameBase: string,
    format: 'jpeg' | 'png' = 'jpeg',
    silentToast = false
  ): Promise<boolean> => {
    try {
      const apiUrl = `/api/product-view/download-image?url=${encodeURIComponent(
        imageUrl
      )}&filename=${encodeURIComponent(filenameBase)}&format=${format}`;
      const res = await fetch(apiUrl);
      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        if (!silentToast) {
          showToast(errPayload?.error ?? 'Gagal mengunduh gambar original.');
        }
        return false;
      }

      const blob = await res.blob();
      const contentDisposition = res.headers.get('content-disposition') ?? '';
      const fileMatch = contentDisposition.match(/filename="([^"]+)"/i);
      const ext = format === 'png' ? 'png' : 'jpg';
      const downloadName = fileMatch?.[1] ?? `${filenameBase}.${ext}`;

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = downloadName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

      if (!silentToast) {
        showToast(`Gambar original diunduh (${downloadName})`);
      }
      return true;
    } catch {
      if (!silentToast) {
        showToast('Gagal mengunduh gambar original.');
      }
      return false;
    }
  };

  const handleDownloadCurrent = async (format: 'jpeg' | 'png' = 'jpeg') => {
    if (!displayedImage || isDownloadingSingle) return;
    setIsDownloadingSingle(true);
    try {
      await triggerDownload(
        displayedImage,
        `product-${data.productId}-img-${galleryIdx + 1}`,
        format
      );
    } finally {
      setIsDownloadingSingle(false);
    }
  };

  const uniqueGalleryImages = useMemo(
    () => Array.from(new Set(data.images.filter((u) => isAllowedImageUrl(u)))),
    [data.images]
  );

  const handleDownloadAll = async () => {
    if (uniqueGalleryImages.length === 0 || batchProgress) return;
    setBatchProgress({ current: 0, total: uniqueGalleryImages.length });
    let successCount = 0;
    try {
      for (let i = 0; i < uniqueGalleryImages.length; i++) {
        setBatchProgress({ current: i + 1, total: uniqueGalleryImages.length });
        const ok = await triggerDownload(
          uniqueGalleryImages[i],
          `product-${data.productId}-img-${i + 1}`,
          'jpeg',
          true
        );
        if (ok) successCount++;
        if (i < uniqueGalleryImages.length - 1) {
          await new Promise((r) => setTimeout(r, 250));
        }
      }
      showToast(
        `${successCount}/${uniqueGalleryImages.length} gambar original berhasil diunduh`
      );
    } finally {
      setBatchProgress(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Hero Product Header */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 rounded-xl border border-border-subtle bg-surface p-5">
        {/* Left Gallery */}
        <div className="lg:col-span-4 space-y-3">
          <div className="group relative aspect-square w-full overflow-hidden rounded-xl border border-border-subtle bg-canvas">
            <SafeProductImage
              key={displayedImage ?? 'fallback'}
              src={displayedImage}
              alt={data.title}
              sizes="(max-width: 1024px) 100vw, 33vw"
            />
            {displayedImage && isAllowedImageUrl(displayedImage) && (
              <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  aria-label="Preview original resolution image"
                  title="Preview Original Quality"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-black/70 text-white hover:bg-black/90 transition-colors"
                >
                  <Maximize2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>

          {data.images.length > 1 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {data.images.map((imgUrl, idx) => {
                const thumbUrl = data.thumbnails[idx] ?? imgUrl;
                const isActive =
                  (manualImageOverride || !variantImage) && idx === galleryIdx;
                return (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    onClick={() => {
                      setGalleryIdx(idx);
                      setManualImageOverride(true);
                    }}
                    aria-label={`View product image ${idx + 1}`}
                    className={`relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border ${
                      isActive
                        ? 'border-promo'
                        : 'border-border-subtle opacity-75 hover:opacity-100'
                    }`}
                  >
                    <SafeProductImage
                      src={thumbUrl}
                      alt={`${data.title} thumbnail ${idx + 1}`}
                      sizes="56px"
                    />
                  </button>
                );
              })}
            </div>
          )}

          {/* Original Image Download Toolbar */}
          {displayedImage && isAllowedImageUrl(displayedImage) && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isDownloadingSingle}
                onClick={() => void handleDownloadCurrent('jpeg')}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-[11px] font-medium text-on-canvas hover:border-promo hover:bg-surface-elevated transition-colors whitespace-nowrap disabled:opacity-50"
              >
                {isDownloadingSingle ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-promo" />
                ) : (
                  <Download className="h-3.5 w-3.5 text-promo" />
                )}
                <span>Download Original</span>
              </button>

              <button
                type="button"
                disabled={isDownloadingSingle}
                onClick={() => void handleDownloadCurrent('png')}
                title="Download lossless original PNG"
                className="inline-flex items-center justify-center gap-1 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-mono text-on-surface-muted hover:text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap disabled:opacity-50"
              >
                <span>PNG</span>
              </button>

              {uniqueGalleryImages.length > 1 && (
                <button
                  type="button"
                  disabled={Boolean(batchProgress)}
                  onClick={() => void handleDownloadAll()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-on-canvas hover:border-info hover:bg-surface-elevated transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  {batchProgress ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-info" />
                      <span className="tabular-nums">
                        {batchProgress.current}/{batchProgress.total}
                      </span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5 text-info" />
                      <span>All ({uniqueGalleryImages.length})</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {data.video?.url && (
            <a
              href={data.video.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas hover:bg-surface-elevated transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <PlayCircle className="h-4 w-4 text-promo" />
                <span>Product Video Available</span>
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-on-surface-muted/80" />
            </a>
          )}
        </div>

        {/* Right Details + Variant Selector */}
        <div className="lg:col-span-8 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            {/* Breadcrumb & Source Meta */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-on-surface-muted">
              <span>
                {data.categories.length > 0
                  ? data.categories.join(' / ')
                  : 'TikTok Shop Indonesia'}
              </span>
              <span>·</span>
              <span className="font-mono text-on-surface-muted/80">
                ID: {data.productId}
              </span>
              <span>·</span>
              <span className="font-mono text-[11px] text-promo">
                {data.extractionSource}
              </span>
            </div>

            <h2 className="text-xl font-semibold text-on-canvas leading-snug">
              {data.title}
            </h2>

            {/* Seller & Rating Meta */}
            <div className="flex flex-wrap items-center gap-3 text-xs text-on-surface-muted">
              {data.seller && (
                <span className="inline-flex items-center gap-1.5 text-on-canvas">
                  <Store className="h-3.5 w-3.5 text-on-surface-muted" />
                  <span>{data.seller.name}</span>
                  {data.seller.rating !== null &&
                    data.seller.rating !== undefined && (
                      <span className="text-on-surface-muted/80 tabular-nums">
                        ({data.seller.rating.toFixed(1)})
                      </span>
                    )}
                </span>
              )}
              <span>·</span>
              <span className="inline-flex items-center gap-1 text-on-canvas tabular-nums">
                <Star className="h-3.5 w-3.5 text-warning fill-amber-400" />
                {data.rating !== null ? data.rating.toFixed(1) : '—'}
                {data.reviewCount !== null && (
                  <span className="text-on-surface-muted/80">
                    ({data.reviewCount.toLocaleString('id-ID')} ulasan)
                  </span>
                )}
              </span>
            </div>

            {/* Active SKU / Product Price & Stock */}
            <div className="flex flex-wrap items-end gap-6 rounded-xl border border-border-subtle bg-canvas p-4">
              <div>
                <p className="text-[11px] text-on-surface-muted/80">
                  {matchedSku ? 'Selected SKU Price' : 'Product Price'}
                </p>
                <div className="flex items-baseline gap-2.5 mt-0.5">
                  <span className="text-2xl font-bold tabular-nums text-on-canvas">
                    {activeRealPrice}
                  </span>
                  {activeOriginalPrice && (
                    <span className="text-sm tabular-nums text-on-surface-muted/80 line-through">
                      {activeOriginalPrice}
                    </span>
                  )}
                  {activeDiscount && (
                    <span className="text-xs font-semibold text-promo">
                      {activeDiscount}
                    </span>
                  )}
                </div>
                {data.price.minSkuPrice &&
                  data.price.maxSkuPrice &&
                  data.price.minSkuPrice !== data.price.maxSkuPrice && (
                    <p className="text-[11px] text-on-surface-muted/80 tabular-nums mt-0.5">
                      Rentang SKU: {data.price.minSkuPrice} –{' '}
                      {data.price.maxSkuPrice}
                    </p>
                  )}
              </div>

              <div>
                <p className="text-[11px] text-on-surface-muted/80">
                  {matchedSku ? 'SKU Stock' : 'Total Stock'}
                </p>
                <p
                  data-testid="active-sku-stock"
                  className={`text-lg font-semibold tabular-nums mt-0.5 ${
                    activeStock === 0
                      ? 'text-error'
                      : activeStock !== null
                      ? 'text-success'
                      : 'text-on-surface-muted/80'
                  }`}
                >
                  {activeStock !== null
                    ? activeStock.toLocaleString('id-ID')
                    : '—'}
                </p>
              </div>

              {matchedSku && (
                <div>
                  <p className="text-[11px] text-on-surface-muted/80">Active SKU ID</p>
                  <p
                    data-testid="active-sku-id"
                    className="text-xs font-mono text-on-surface-muted mt-1"
                  >
                    {matchedSku.skuId}
                  </p>
                </div>
              )}
            </div>

            {/* Interactive Variant Selectors (Client-Side SKU Lookup — No Re-fetch) */}
            {data.saleProps.length > 0 && (
              <div className="space-y-3 pt-1">
                {data.saleProps.map((prop) => {
                  const currentSelected = selectedPropValues[prop.propId];
                  return (
                    <div key={prop.propId} className="space-y-1.5">
                      <p className="text-xs font-medium text-on-surface-muted">
                        {prop.propName}:{' '}
                        <span className="text-on-canvas">
                          {prop.values.find(
                            (v) => v.propValueId === currentSelected
                          )?.propValue ?? '—'}
                        </span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {prop.values.map((val) => {
                          const isSelected = currentSelected === val.propValueId;
                          return (
                            <button
                              key={val.propValueId}
                              type="button"
                              onClick={() =>
                                handleSelectVariant(
                                  prop.propId,
                                  val.propValueId
                                )
                              }
                              aria-pressed={isSelected}
                              className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                                isSelected
                                  ? 'border-promo bg-promo-container text-on-canvas'
                                  : 'border-border-subtle bg-canvas text-on-surface-muted hover:border-border-subtle hover:text-on-canvas'
                              }`}
                            >
                              {prop.hasImage && val.thumbnail && (
                                <span className="relative h-5 w-5 overflow-hidden rounded bg-surface-elevated">
                                  <SafeProductImage
                                    src={val.thumbnail}
                                    alt={val.propValue}
                                    sizes="20px"
                                  />
                                </span>
                              )}
                              <span>{val.propValue}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Action Bar */}
          <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-border-subtle">
            <a
              href={data.canonicalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-on-primary hover:opacity-90 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Buka TikTok Shop</span>
            </a>

            {data.semanticUrl && (
              <a
                href={data.semanticUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
              >
                <Store className="h-3.5 w-3.5 text-promo" />
                <span>Tokopedia PDP</span>
              </a>
            )}

            <button
              type="button"
              onClick={() =>
                copyText(
                  data.productId,
                  `Copied Product ID ${data.productId}`
                )
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Salin ID</span>
            </button>

            <button
              type="button"
              onClick={() =>
                copyText(data.semanticUrl ?? data.canonicalUrl, 'Product URL copied')
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>Salin Link</span>
            </button>

            <button
              type="button"
              onClick={() =>
                openSaveModal({
                  type: 'product',
                  refId: data.productId,
                  label: data.title,
                  productId: data.productId,
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                saved
                  ? 'border-promo/50 bg-promo-container text-promo'
                  : 'border-border-subtle bg-canvas text-on-canvas hover:bg-surface-elevated'
              }`}
            >
              <Bookmark
                className={`h-3.5 w-3.5 ${saved ? 'fill-promo' : ''}`}
              />
              <span>{saved ? 'Saved' : 'Simpan Produk'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* Metrics Summary Strip */}
      <section
        aria-label="Live product metrics"
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3"
      >
        {[
          {
            label: 'Total Sold',
            value:
              data.soldCount !== null
                ? data.soldCount.toLocaleString('id-ID')
                : '—',
          },
          {
            label: 'Total Stock (All SKUs)',
            value:
              data.totalStock !== null
                ? data.totalStock.toLocaleString('id-ID')
                : '—',
          },
          {
            label: 'Product Rating',
            value: data.rating !== null ? `${data.rating.toFixed(1)} / 5` : '—',
          },
          {
            label: 'Review Count',
            value:
              data.reviewCount !== null
                ? data.reviewCount.toLocaleString('id-ID')
                : '—',
          },
          {
            label: 'Extracted SKUs',
            value: data.skus.length > 0 ? String(data.skus.length) : '—',
          },
          {
            label: 'Shipping',
            value:
              data.logistic?.freeShipping
                ? 'Free Shipping'
                : data.logistic?.shippingFeeStr ?? '—',
            sub: data.logistic?.leadTime,
          },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-border-subtle bg-surface px-3.5 py-3"
          >
            <p className="text-[11px] text-on-surface-muted/80">{item.label}</p>
            <p className="mt-1 text-base font-semibold tabular-nums text-on-canvas truncate">
              {item.value}
            </p>
            {item.sub && (
              <p className="text-[10px] text-on-surface-muted mt-0.5 truncate">
                {item.sub}
              </p>
            )}
          </div>
        ))}
      </section>

      {/* Verified Affiliate Campaign Test Dataset Banner (when matched) */}
      {campaignInsight && (
        <section
          aria-label="Affiliate performance insight"
          className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-success" />
              <h3 className="text-sm font-semibold text-on-canvas">
                Affiliate Performance Snapshot ({campaignInsight.market})
              </h3>
            </div>
            <span className="text-xs font-mono text-on-surface-muted">
              Periode: {campaignInsight.periode} · {campaignInsight.kategori}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
              <p className="text-[11px] text-on-surface-muted/80">Harga Referensi</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-on-canvas">
                {formatIDR(campaignInsight.harga_idr)}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
              <p className="text-[11px] text-on-surface-muted/80">Komisi Affiliate</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-success">
                {campaignInsight.komisi_persen}% ({formatIDR(campaignInsight.komisi_idr)})
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
              <p className="text-[11px] text-on-surface-muted/80">Total Penjualan (Periode)</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-on-canvas">
                {campaignInsight.total_sales.toLocaleString('id-ID')}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
              <p className="text-[11px] text-on-surface-muted/80">Pertumbuhan</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-success">
                +{campaignInsight.pertumbuhan_persen}% ({campaignInsight.tren})
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
              <p className="text-[11px] text-on-surface-muted/80">Tingkat Keyakinan</p>
              <p className="mt-0.5 text-sm font-semibold capitalize text-promo">
                {campaignInsight.tingkat_keyakinan}
              </p>
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas px-3 py-2.5">
              <p className="text-[11px] text-on-surface-muted/80">Top Videos</p>
              <p className="mt-0.5 text-sm font-semibold tabular-nums text-on-canvas">
                {campaignInsight.videos.length}
              </p>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-on-surface-muted border-t border-border-subtle pt-3">
            {campaignInsight.analisis}
          </p>
        </section>
      )}

      {/* Detail Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-b border-border-subtle pb-3">
        {(
          [
            { id: 'overview', label: 'Deskripsi & Specs' },
            { id: 'skus', label: `Varian & SKUs (${data.skus.length})` },
            ...(campaignInsight
              ? [
                  {
                    id: 'affiliate-videos' as const,
                    label: `Top Sales Videos (${campaignInsight.videos.length})`,
                  },
                ]
              : []),
            { id: 'reviews', label: `Buyer Ulasan (${data.reviews.length})` },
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <section className="lg:col-span-7 rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
            <h3 className="text-sm font-semibold text-on-canvas">
              Product Deskripsi
            </h3>
            {data.descriptionBlocks.length === 0 ? (
              <p className="text-xs text-on-surface-muted/80">
                Deskripsi produk tidak tersedia pada structured data halaman ini.
              </p>
            ) : (
              <div className="space-y-3">
                {data.descriptionBlocks.map((block, idx) =>
                  block.type === 'text' && block.text ? (
                    <p
                      key={idx}
                      className="text-xs leading-relaxed text-on-surface-muted whitespace-pre-line"
                    >
                      {block.text}
                    </p>
                  ) : block.type === 'image' && block.imageUrl ? (
                    <div
                      key={idx}
                      className="relative h-64 w-full overflow-hidden rounded-lg border border-border-subtle bg-canvas"
                    >
                      <SafeProductImage
                        src={block.imageUrl}
                        alt={`Product detail visual ${idx + 1}`}
                        sizes="(max-width: 1024px) 100vw, 50vw"
                        className="object-contain"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          void triggerDownload(
                            block.imageUrl!,
                            `product-${data.productId}-desc-${idx + 1}`,
                            'jpeg'
                          )
                        }
                        aria-label={`Download description image ${idx + 1}`}
                        className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-black/90 transition-colors"
                      >
                        <Download className="h-3 w-3 text-promo" />
                        <span>Download Original</span>
                      </button>
                    </div>
                  ) : null
                )}
              </div>
            )}
          </section>

          <div className="lg:col-span-5 space-y-5">
            <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-3">
              <h3 className="text-sm font-semibold text-on-canvas">
                Specifications
              </h3>
              {data.specifications.length === 0 ? (
                <p className="text-xs text-on-surface-muted/80">
                  Spesifikasi detail tidak tersedia.
                </p>
              ) : (
                <dl className="divide-y divide-border-subtle text-xs">
                  {data.specifications.map((spec, idx) => (
                    <div
                      key={`${spec.name}-${idx}`}
                      className="flex items-start justify-between gap-4 py-2"
                    >
                      <dt className="text-on-surface-muted/80">{spec.name}</dt>
                      <dd className="text-right font-medium text-on-canvas">
                        {spec.value}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </section>

            {data.logistic && (
              <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-promo" />
                  <h3 className="text-sm font-semibold text-on-canvas">
                    Logistics & Shipping
                  </h3>
                </div>
                <dl className="divide-y divide-border-subtle text-xs">
                  <div className="flex justify-between py-2">
                    <dt className="text-on-surface-muted/80">Method</dt>
                    <dd className="text-on-canvas">
                      {data.logistic.deliveryName ?? '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-on-surface-muted/80">Estimated Delivery</dt>
                    <dd className="text-on-canvas">
                      {data.logistic.leadTime ?? '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-on-surface-muted/80">Shipping Fee</dt>
                    <dd className="text-on-canvas">
                      {data.logistic.shippingFeeStr ?? '—'}
                    </dd>
                  </div>
                </dl>
              </section>
            )}
          </div>
        </div>
      )}

      {activeTab === 'skus' && (
        <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-on-canvas">
              Extracted SKU Matrix
            </h3>
            <span className="text-xs text-on-surface-muted/80">
              Klik baris untuk memilih varian tanpa fetch ulang
            </span>
          </div>
          {data.skus.length === 0 ? (
            <p className="text-xs text-on-surface-muted/80">
              Tidak ada kombinasi SKU terpisah pada respons marketplace.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-[11px] text-on-surface-muted/80">
                    <th className="py-2.5 pr-3">SKU ID</th>
                    <th className="py-2.5 px-3">Variant</th>
                    <th className="py-2.5 px-3 text-right">Price</th>
                    <th className="py-2.5 px-3 text-right">Original</th>
                    <th className="py-2.5 px-3 text-right">Discount</th>
                    <th className="py-2.5 pl-3 text-right">Stock</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle tabular-nums">
                  {data.skus.map((sku) => {
                    const isSelected = matchedSku?.skuId === sku.skuId;
                    const variantLabel =
                      sku.skuSaleProps.map((sp) => sp.propValue).join(' / ') ||
                      'Default';
                    return (
                      <tr
                        key={sku.skuId}
                        onClick={() => {
                          const next: Record<string, string> = {};
                          for (const sp of sku.skuSaleProps) {
                            next[sp.propId] = sp.propValueId;
                          }
                          setSelectedPropValues(next);
                          setManualImageOverride(false);
                        }}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-promo-container'
                            : 'hover:bg-surface-elevated'
                        }`}
                      >
                        <td className="py-2.5 pr-3 font-mono text-on-surface-muted">
                          {sku.skuId}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-on-canvas">
                          {variantLabel}
                        </td>
                        <td className="py-2.5 px-3 text-right font-semibold text-on-canvas">
                          {sku.price.realPrice}
                        </td>
                        <td className="py-2.5 px-3 text-right text-on-surface-muted/80">
                          {sku.price.originalPrice ?? '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right text-promo">
                          {sku.price.discount ?? '—'}
                        </td>
                        <td className="py-2.5 pl-3 text-right text-on-canvas">
                          {sku.stock !== null
                            ? sku.stock.toLocaleString('id-ID')
                            : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {activeTab === 'affiliate-videos' && campaignInsight && (
        <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-5">
          {relevantContentItems.length > 0 && (
            <div className="space-y-3 border-b border-border-subtle pb-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-on-canvas">
                    Konten Relevan Terkurasi ({relevantContentItems.length})
                  </h3>
                  <p className="text-xs text-on-surface-muted">
                    Referensi konten affiliate yang ditautkan Admin untuk produk ini.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {relevantContentItems.map((vid) => (
                  <div
                    key={vid.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-border-subtle bg-canvas p-3.5"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-on-surface-muted/80">
                        <span className="font-mono text-promo">
                          {vid.creatorHandle}
                        </span>
                        <span className="font-mono">{vid.id}</span>
                      </div>
                      <p className="text-xs font-medium text-on-canvas line-clamp-2">
                        {vid.caption}
                      </p>
                      <p className="text-[11px] text-on-surface-muted tabular-nums">
                        {(vid.views ?? 0).toLocaleString('id-ID')} views ·{' '}
                        {(vid.sales ?? 0).toLocaleString('id-ID')} sales
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openVideoModal(vid)}
                        className="flex-1 rounded-lg bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-on-primary hover:opacity-90 transition-colors whitespace-nowrap"
                      >
                        Lihat Detail
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(vid.tiktokUrl, 'URL Video TikTok disalin')
                        }
                        className="rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-[11px] font-medium text-on-canvas hover:bg-surface-elevated whitespace-nowrap"
                      >
                        Copy URL
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-on-canvas">
              Top {campaignInsight.videos.length} Videos by Sales (
              {campaignInsight.periode})
            </h3>
            <p className="text-xs text-on-surface-muted">{campaignInsight.catatan}</p>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-[11px] text-on-surface-muted/80">
                  <th className="py-2.5 pr-3">#</th>
                  <th className="py-2.5 px-3">Video ID</th>
                  <th className="py-2.5 px-3 text-right">Sales</th>
                  <th className="py-2.5 px-3 text-right">Engagement Rate</th>
                  <th className="py-2.5 pl-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle tabular-nums">
                {campaignInsight.videos.map((vid, idx) => (
                  <tr key={vid.video_id} className="hover:bg-surface-elevated">
                    <td className="py-2.5 pr-3 font-mono text-on-surface-muted/80">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-on-canvas">
                      {vid.video_id}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-promo">
                      {(vid.sales ?? 0).toLocaleString('id-ID')}
                    </td>
                    <td className="py-2.5 px-3 text-right text-on-surface-muted/80">
                      {vid.engagement_rate !== null
                        ? `${vid.engagement_rate.toFixed(1)}%`
                        : '—'}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            copyText(vid.video_id, `Copied Video ID ${vid.video_id}`)
                          }
                          className="rounded border border-border-subtle bg-canvas px-2 py-1 text-[11px] text-on-surface-muted hover:text-on-canvas"
                        >
                          Salin ID
                        </button>
                        <a
                          href={`https://www.tiktok.com/@tiktok/video/${vid.video_id}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-border-subtle bg-canvas px-2 py-1 text-[11px] text-on-canvas hover:border-promo"
                        >
                          <span>TikTok</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {activeTab === 'reviews' && (
        <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
          <h3 className="text-sm font-semibold text-on-canvas">
            Buyer Ulasan Sample
          </h3>
          {data.reviews.length === 0 ? (
            <p className="text-xs text-on-surface-muted/80">
              Belum ada ulasan pembeli yang diekstrak dari halaman produk.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {data.reviews.map((rev) => (
                <article
                  key={rev.reviewId}
                  className="rounded-xl border border-border-subtle bg-canvas p-4 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-on-canvas">
                        {rev.reviewerName}
                      </span>
                      {rev.isVerifiedPurchase && (
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-success"
                          aria-label="Verified purchase"
                        />
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-on-canvas">
                      <Star className="h-3 w-3 text-warning fill-amber-400" />
                      {rev.rating}
                    </span>
                  </div>

                  {rev.skuSpecification && (
                    <p className="text-[11px] text-on-surface-muted/80">
                      Varian: {rev.skuSpecification}
                    </p>
                  )}

                  {rev.reviewText && (
                    <p className="text-xs leading-relaxed text-on-surface-muted whitespace-pre-line">
                      {rev.reviewText}
                    </p>
                  )}

                  {rev.images.length > 0 && (
                    <div className="flex items-center gap-2 pt-1 overflow-x-auto">
                      {rev.images.slice(0, 4).map((imgUrl, idx) => (
                        <div
                          key={`${rev.reviewId}-img-${idx}`}
                          className="relative h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-border-subtle"
                        >
                          <SafeProductImage
                            src={imgUrl}
                            alt={`Review photo ${idx + 1}`}
                            sizes="56px"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Original Resolution Lightbox Preview Modal */}
      {lightboxOpen && displayedImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Original Product Image Preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative flex w-full max-w-3xl flex-col rounded-xl border border-border-subtle bg-surface overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border-subtle bg-sidebar px-4 py-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-on-canvas truncate">
                  {data.title}
                </p>
                <p className="text-[11px] font-mono text-on-surface-muted/80">
                  Original Quality · ID: {data.productId}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isDownloadingSingle}
                  onClick={() => void handleDownloadCurrent('jpeg')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download JPG</span>
                </button>
                <button
                  type="button"
                  disabled={isDownloadingSingle}
                  onClick={() => void handleDownloadCurrent('png')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors"
                >
                  <Download className="h-3.5 w-3.5 text-promo" />
                  <span>Lossless PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxOpen(false)}
                  aria-label="Close preview"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle text-on-surface-muted hover:text-on-canvas"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="h-[72vh] w-full bg-canvas p-4">
              <div className="relative h-full w-full">
                <SafeProductImage
                  src={displayedImage}
                  alt={data.title}
                  sizes="90vw"
                  objectFit="contain"
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
