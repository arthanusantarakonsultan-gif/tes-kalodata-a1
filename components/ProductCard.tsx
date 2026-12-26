'use client';

import React, { useState } from 'react';
import {
  BarChart3,
  Bookmark,
  MoreHorizontal,
  Star,
} from 'lucide-react';
import { StudioVisual } from './StudioVisual';
import { useWorkspace } from './WorkspaceProvider';
import {
  formatCompactIDR,
  formatCompactNumber,
  formatIDR,
  formatRating,
} from '@/lib/research-logic';
import type { ProductItem } from '@/lib/types';

interface ProductCardProps {
  product: ProductItem;
}

/** Kartu produk sesuai design ProductCard TrenJual: thumbnail 2:3, badge komisi,
 *  pill harga + judul 2 baris, metrik 3 kolom (Terjual/Komisi/GMV), aksi Lihat. */
export function ProductCard({ product }: ProductCardProps) {
  const {
    openProductModal,
    isItemSaved,
    toggleQuickSave,
    openSaveModal,
    navigateTo,
    copyText,
  } = useWorkspace();

  const [menuOpen, setMenuOpen] = useState(false);
  const saved = isItemSaved('product', product.id);

  return (
    <article className="bg-surface border border-border-subtle rounded-[10px] p-2 flex flex-col gap-2 relative transition-colors duration-150 hover:border-promo/40">
      {/* Thumbnail 2:3 */}
      <div className="relative aspect-[2/3] w-full rounded-[10px] overflow-hidden bg-surface-elevated group cursor-pointer">
        <button
          type="button"
          onClick={() => openProductModal(product)}
          aria-label={`Lihat produk ${product.name}`}
          className="block w-full h-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-promo"
        >
          <StudioVisual
            image={product.image}
            visualKey={product.visualKey}
            alt={product.name}
            aspect="vertical"
            className="w-full h-full transition-transform duration-150 group-hover:scale-[1.03]"
          />

          {/* Gradient bawah + pill harga + judul 2 baris */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 pt-10 pb-2 pl-2 pr-2 bg-gradient-to-t from-black/95 via-black/80 to-transparent flex flex-col gap-1">
            <span className="self-start px-1.5 py-0.5 rounded-md bg-surface/90 border border-border-subtle text-[11px] font-semibold text-on-surface tabular-nums">
              {formatIDR(product.price)}
            </span>
            <h3 className="text-[12px] font-medium leading-snug text-on-canvas line-clamp-2">
              {product.name}
            </h3>
          </div>
        </button>

        {/* Badge kiri-atas: komisi + trending/badge */}
        <div className="absolute top-2 left-2 right-12 flex items-center gap-1 flex-wrap pointer-events-none">
          {product.commission !== null && (
            <span className="px-1.5 py-0.5 rounded-md bg-black/90 text-promo border border-promo/30 text-[10px] font-semibold tabular-nums">
              Komisi {product.commission}%
            </span>
          )}
          {product.trendingRank !== null && product.trendingRank <= 10 && (
            <span className="px-1.5 py-0.5 rounded-md bg-black/85 text-on-canvas text-[10px] font-semibold tabular-nums">
              #{product.trendingRank}
            </span>
          )}
          {product.badge && (
            <span className="px-1.5 py-0.5 rounded-md bg-black/85 text-on-canvas text-[10px] font-medium">
              {product.badge === 'Trending' ? 'Tren' : 'Baru'}
            </span>
          )}
        </div>

        {/* Bookmark kanan-atas */}
        <button
          type="button"
          onClick={() =>
            toggleQuickSave({
              type: 'product',
              refId: product.id,
              label: product.name,
              productId: product.id,
            })
          }
          aria-label={saved ? `Hapus ${product.name} dari koleksi` : `Simpan ${product.name}`}
          aria-pressed={saved}
          title={saved ? 'Tersimpan di Koleksi' : 'Simpan Produk'}
          className={`absolute top-2 right-2 flex w-9 h-9 items-center justify-center rounded-full border transition-colors duration-150 ${
            saved
              ? 'border-promo/40 bg-promo-container text-promo'
              : 'border-transparent bg-black/60 text-white hover:bg-black/80'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${saved ? 'fill-promo' : ''}`} />
        </button>
      </div>

      {/* MetricRow 3 kolom */}
      <div className="grid grid-cols-3 gap-1 text-center py-1 border-b border-border-subtle">
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-on-surface tabular-nums truncate">
            {formatCompactNumber(product.unitsSold)}
          </span>
          <span className="text-[10px] text-on-surface-muted">Terjual</span>
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-promo tabular-nums truncate">
            {product.commission !== null ? `${product.commission}%` : '—'}
          </span>
          <span className="text-[10px] text-on-surface-muted">Komisi</span>
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-on-surface tabular-nums truncate">
            {formatCompactIDR(product.estimatedGmv)}
          </span>
          <span className="text-[10px] text-on-surface-muted">GMV</span>
        </div>
      </div>

      {/* Info toko + rating */}
      <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-on-surface-muted min-w-0">
        <span className="truncate">{product.shopName}</span>
        {product.rating !== null && (
          <span className="inline-flex items-center gap-1 shrink-0 tabular-nums">
            <Star className="h-3 w-3 text-warning fill-warning" />
            {formatRating(product.rating)}
          </span>
        )}
      </div>

      {/* Action Row */}
      <div className="flex items-center gap-1.5 relative">
        <button
          type="button"
          onClick={() => openProductModal(product)}
          className="flex-1 min-h-10 rounded-lg bg-surface-elevated text-on-surface text-[12px] font-medium hover:bg-surface-hover transition-colors duration-150"
        >
          Lihat
        </button>
        <button
          type="button"
          onClick={() => navigateTo('product-keyword-volume', { product })}
          aria-label={`Analisis keyword untuk ${product.name}`}
          title="Cek Keyword Produk"
          className="w-10 h-10 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface-muted hover:text-on-surface hover:bg-surface-hover flex items-center justify-center transition-colors duration-150"
        >
          <BarChart3 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label={`Opsi lainnya untuk ${product.name}`}
          aria-expanded={menuOpen}
          className="w-10 h-10 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface-muted flex items-center justify-center hover:text-on-surface hover:bg-surface-hover transition-colors duration-150"
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>

        {menuOpen && (
          <>
            <div
              className="fixed inset-0 z-20"
              onClick={() => setMenuOpen(false)}
              aria-hidden="true"
            />
            <div className="absolute bottom-11 right-0 z-30 w-52 rounded-lg border border-border-subtle bg-surface p-1 shadow-xl">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  navigateTo('product-view', { product });
                }}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-on-canvas hover:bg-surface-elevated"
              >
                Analisis di Produk View
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  navigateTo('product-keyword-volume', { product });
                }}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-on-canvas hover:bg-surface-elevated"
              >
                Cek Keyword Produk
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  copyText(product.id, `Product ID ${product.id} disalin`);
                }}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-on-canvas hover:bg-surface-elevated"
              >
                Salin Product ID
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openSaveModal({
                    type: 'product',
                    refId: product.id,
                    label: product.name,
                    productId: product.id,
                  });
                }}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-on-canvas hover:bg-surface-elevated"
              >
                Simpan ke Koleksi
              </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
