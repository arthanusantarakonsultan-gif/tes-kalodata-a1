'use client';

import React, { useEffect, useState } from 'react';
import {
  BarChart3,
  Bookmark,
  Copy,
  ExternalLink,
  Film,
  ScanSearch,
  ShoppingBag,
  Star,
  X,
} from 'lucide-react';
import { StudioVisual } from './StudioVisual';
import { useWorkspace } from './WorkspaceProvider';
import {
  formatCommission,
  formatPriceRange,
  formatCompactIDR,
  formatCompactNumber,
  formatGrowth,
  formatIDR,
  formatRating,
} from '@/lib/research-logic';

export function ProductDetailModal() {
  const { activeProductModal } = useWorkspace();
  if (!activeProductModal) return null;
  return <ProductDetailModalInner key={activeProductModal.id} />;
}

function ProductDetailModalInner() {
  const {
    activeProductModal,
    closeProductModal,
    videos,
    navigateTo,
    openVideoModal,
    openSaveModal,
    isItemSaved,
    copyText,
  } = useWorkspace();

  const [selectedGalleryIdx, setSelectedGalleryIdx] = useState(0);
  const [showRelatedVideos, setShowRelatedVideos] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeProductModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeProductModal]);

  if (!activeProductModal) return null;

  const product = activeProductModal;
  const gallery =
    product.gallery.length > 0
      ? product.gallery
      : [
          {
            id: 'default',
            label: 'Primary',
            image: product.image,
            visualKey: product.visualKey,
          },
        ];
  const currentMedia = gallery[selectedGalleryIdx] ?? gallery[0];
  const relatedVideos = videos.filter((v) => v.productId === product.id);
  const saved = isItemSaved('product', product.id);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
      className="fixed inset-0 z-[80] bg-scrim/80 flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={closeProductModal}
    >
      <div
        className="w-full h-full sm:h-[85vh] sm:max-h-[640px] sm:max-w-[720px] bg-canvas border-0 sm:border sm:border-border-subtle rounded-none sm:rounded-[12px] overflow-y-auto sm:overflow-hidden flex flex-col sm:flex-row my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Kiri: gambar produk (305px desktop) */}
        <div className="w-full aspect-square sm:aspect-auto sm:w-[305px] sm:h-full shrink-0 bg-canvas relative overflow-hidden border-b sm:border-b-0 sm:border-r border-border-subtle">
          <StudioVisual
            image={currentMedia.image}
            visualKey={currentMedia.visualKey}
            alt={`${product.name} — ${currentMedia.label}`}
            aspect="square"
            className="w-full h-full"
          />
          {gallery.length > 1 && (
            <div className="absolute inset-x-2 bottom-2 flex gap-1.5 overflow-x-auto no-scrollbar">
              {gallery.map((g, idx) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGalleryIdx(idx)}
                  aria-label={`Lihat ${g.label}`}
                  className={`w-9 h-9 shrink-0 rounded-md overflow-hidden border-2 transition-colors ${
                    idx === selectedGalleryIdx
                      ? 'border-promo'
                      : 'border-border-subtle opacity-75 hover:opacity-100'
                  }`}
                >
                  <StudioVisual
                    image={g.image}
                    visualKey={g.visualKey}
                    alt={g.label}
                    aspect="square"
                    className="w-full h-full"
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Kanan: detail (padding 16px) */}
        <div className="flex-1 min-w-0 p-4 flex flex-col gap-3 sm:overflow-y-auto">
          {/* Judul + tombol tutup */}
          <div className="flex items-center justify-between gap-2 min-w-0">
            <h2
              id="product-modal-title"
              className="text-[15px] font-bold text-on-surface truncate flex-1 min-w-0"
            >
              {product.name}
            </h2>
            <button
              type="button"
              onClick={closeProductModal}
              aria-label="Tutup modal detail"
              className="w-8 h-8 rounded-lg bg-surface text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated flex items-center justify-center shrink-0 transition-colors duration-150"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Info toko + aksi salin */}
          <div className="flex items-center justify-between gap-2 text-[11px] text-on-surface-muted min-w-0">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="px-1.5 py-0.5 rounded-md bg-surface border border-border-subtle text-on-surface-muted">
                {product.category}
              </span>
              <span className="truncate text-on-surface font-medium">{product.shopName}</span>
              {product.rating !== null && (
                <span className="inline-flex items-center gap-1 tabular-nums shrink-0">
                  <Star className="h-3 w-3 text-warning fill-warning" />
                  {formatRating(product.rating)}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => copyText(product.id, `Product ID ${product.id} disalin`)}
                aria-label="Salin Product ID"
                title="Salin Product ID"
                className="w-7 h-7 rounded-lg bg-surface border border-border-subtle text-on-surface-muted hover:text-on-surface flex items-center justify-center transition-colors duration-150"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Chip status */}
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-promo-container text-promo text-[11px] font-semibold">
              <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Produk Trending TikTok Shop</span>
            </span>
          </div>

          {/* Grid metrik 2x2 */}
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-surface rounded-[10px] p-3 flex flex-col gap-1 border border-border-subtle">
              <span className="text-[11px] text-on-surface-muted">Harga Jual</span>
              <p className="text-[18px] font-bold text-on-surface tabular-nums">
                {product.priceMin || product.priceMax
                  ? formatPriceRange(product.priceMin ?? product.price, product.priceMax ?? product.price)
                  : formatIDR(product.price)}
              </p>
            </div>
            <div className="bg-surface rounded-[10px] p-3 flex flex-col gap-1 border border-border-subtle">
              <span className="text-[11px] text-on-surface-muted">Komisi Affiliate</span>
              <p className="text-[18px] font-bold text-promo tabular-nums">
                {formatCommission(product.commission)}
              </p>
            </div>
            <div className="bg-surface rounded-[10px] p-3 flex flex-col gap-1 border border-border-subtle">
              <span className="text-[11px] text-on-surface-muted">Terjual 7 Hari</span>
              <p className="text-[18px] font-bold text-success tabular-nums">
                {formatCompactNumber(product.unitsSold)}
              </p>
            </div>
            <div className="bg-surface rounded-[10px] p-3 flex flex-col gap-1 border border-border-subtle">
              <span className="text-[11px] text-on-surface-muted">Estimasi GMV 7H</span>
              <p className="text-[18px] font-bold text-on-surface tabular-nums">
                {formatCompactIDR(product.estimatedGmv)}
              </p>
            </div>
          </div>

          {/* Pertumbuhan + tayangan */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-surface border border-border-subtle text-[11px]">
            <span className="text-on-surface-muted">Pertumbuhan penjualan</span>
            <span
              className={`font-semibold tabular-nums ${
                product.salesGrowth === null
                  ? 'text-on-surface-muted'
                  : product.salesGrowth >= 0
                    ? 'text-success'
                    : 'text-error'
              }`}
            >
              {formatGrowth(product.salesGrowth)}
            </span>
          </div>

          {/* Deskripsi singkat */}
          {product.description && (
            <p className="text-[13px] leading-relaxed text-on-surface-muted line-clamp-3">
              {product.description}
            </p>
          )}

          {/* Aksi utama */}
          <div className="pt-1 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => navigateTo('product-view', { product })}
              className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-primary text-on-primary text-[12px] font-semibold hover:opacity-90 transition-opacity duration-150"
            >
              <ScanSearch className="w-3.5 h-3.5" />
              <span>Analisis di Produk View</span>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('product-keyword-volume', { product })}
              className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface hover:bg-surface-hover text-[12px] font-medium transition-colors duration-150"
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Cek Keyword Produk</span>
            </button>
          </div>

          {/* Aksi integrasi */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() =>
                copyText(product.tiktokShopUrl, 'Tautan produk disalin')
              }
              className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface hover:bg-surface-hover text-[12px] font-medium transition-colors duration-150"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Salin Link Produk</span>
            </button>
            <a
              href={product.tiktokShopUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface hover:bg-surface-hover text-[12px] font-medium transition-colors duration-150"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Buka di TikTok</span>
            </a>
          </div>

          {/* Simpan + video terkait */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                openSaveModal({
                  type: 'product',
                  refId: product.id,
                  label: product.name,
                  productId: product.id,
                })
              }
              className={`flex-1 inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg border text-[12px] font-medium transition-colors duration-150 ${
                saved
                  ? 'border-promo/50 bg-promo-container text-promo'
                  : 'border-border-subtle bg-surface-elevated text-on-surface hover:bg-surface-hover'
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-promo' : ''}`} />
              <span>{saved ? 'Tersimpan' : 'Simpan Produk'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowRelatedVideos((prev) => !prev)}
              className={`inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg border text-[12px] font-medium transition-colors duration-150 ${
                showRelatedVideos
                  ? 'border-promo/40 bg-promo-container text-promo'
                  : 'border-border-subtle bg-surface-elevated text-on-surface hover:bg-surface-hover'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>Video ({relatedVideos.length})</span>
            </button>
          </div>

          {/* Video terkait (bisa dibuka) */}
          {showRelatedVideos && (
            <div className="rounded-[10px] border border-border-subtle bg-surface p-3 space-y-2">
              <p className="text-[12px] font-medium text-on-surface-muted">
                Konten trending terkait produk ini
              </p>
              {relatedVideos.length === 0 ? (
                <p className="text-[12px] text-on-surface-muted py-2">
                  Belum ada video terkait yang terkatalog untuk produk ini.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  {relatedVideos.map((vid) => (
                    <button
                      key={vid.id}
                      type="button"
                      onClick={() => openVideoModal(vid)}
                      className="flex items-center gap-3 rounded-lg border border-border-subtle bg-canvas p-2 text-left hover:bg-surface-elevated transition-colors"
                    >
                      <div className="h-14 w-10 shrink-0 overflow-hidden rounded bg-canvas">
                        <StudioVisual
                          image={vid.image}
                          visualKey={vid.visualKey}
                          alt={vid.caption}
                          aspect="vertical"
                          className="w-full h-full"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[12px] font-medium text-on-canvas line-clamp-2">
                          {vid.caption}
                        </p>
                        <p className="mt-1 text-[11px] text-on-surface-muted tabular-nums">
                          {vid.creatorHandle} · {formatCompactNumber(vid.views)} tayangan
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
