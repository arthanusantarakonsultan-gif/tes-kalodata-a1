'use client';

import React, { useState } from 'react';
import { Bookmark, Heart, MoreHorizontal, Play } from 'lucide-react';
import { StudioVisual } from './StudioVisual';
import { useWorkspace } from './WorkspaceProvider';
import { formatCompactIDR, formatCompactNumber } from '@/lib/format';
import { creatorProfileUrl, resolveVideoAffiliateLinks } from '@/lib/research-logic';

interface VideoCardProps {
  video: import('@/lib/types').ContentItem;
}

/** Kartu video sesuai design VideoCard TrenJual: thumbnail 2:3, badge durasi,
 *  suka kanan-atas, metrik 3 kolom, aksi Lihat + bookmark. */
export function VideoCard({ video }: VideoCardProps) {
  const {
    products,
    openVideoModal,
    isItemSaved,
    toggleQuickSave,
    openSaveModal,
    navigateTo,
    copyText,
  } = useWorkspace();

  const [menuOpen, setMenuOpen] = useState(false);

  const linkedProduct = products.find((p) => p.id === video.productId);
  const links = resolveVideoAffiliateLinks(video, linkedProduct);
  const saved = isItemSaved('video', video.id);
  const profileUrl = creatorProfileUrl(video.creatorHandle);

  return (
    <article className="bg-surface border border-border-subtle rounded-[10px] p-2 flex flex-col gap-2 relative transition-colors duration-150 hover:border-promo/40">
      {/* A. Thumbnail 2:3 */}
      <div className="relative aspect-[2/3] w-full rounded-[10px] overflow-hidden bg-surface-elevated group cursor-pointer">
        <a
          href={links.videoUrl || undefined}
          target="_blank"
          rel="noopener noreferrer"
          onClick={links.videoUrl ? undefined : () => openVideoModal(video)}
          aria-label={`Buka video di TikTok: ${video.caption.slice(0, 45)}`}
          className="block w-full h-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-promo"
        >
          <StudioVisual
            image={video.image}
            visualKey={video.visualKey}
            alt={video.caption}
            aspect="vertical"
            className="w-full h-full transition-transform duration-150 group-hover:scale-[1.03]"
          />

          <div className="pointer-events-none absolute inset-x-0 bottom-0 pt-10 pb-2 pl-2 pr-2 bg-gradient-to-t from-black/95 via-black/80 to-transparent flex items-end gap-2">
            {linkedProduct && (
              <div className="w-9 h-9 shrink-0 rounded-md overflow-hidden border border-border-subtle bg-surface-elevated">
                <StudioVisual
                  image={linkedProduct.image}
                  visualKey={linkedProduct.visualKey}
                  alt={linkedProduct.name}
                  aspect="square"
                  className="w-full h-full"
                />
              </div>
            )}
            <h3 className="text-[12px] font-medium leading-snug text-on-canvas line-clamp-2 min-w-0">
              {video.caption}
            </h3>
          </div>
        </a>

        {/* Badge kiri-atas: durasi + iklan/AI */}
        <div className="absolute top-2 left-2 flex items-center gap-1 flex-wrap pointer-events-none">
          <span className="px-1.5 py-0.5 rounded-md bg-black/60 text-on-canvas text-[10px] font-medium tabular-nums">
            {video.duration}
          </span>
          {video.isAd && (
            <span className="px-1.5 py-0.5 rounded-md bg-black/60 text-on-canvas text-[10px] font-medium">
              Iklan
            </span>
          )}
          {video.label === 'AI' && (
            <span className="px-1.5 py-0.5 rounded-md bg-black/60 text-on-canvas text-[10px] font-medium">
              AI
            </span>
          )}
        </div>

        {/* Suka kanan-atas */}
        <div className="absolute top-2 right-2 flex flex-col items-center gap-1 z-10">
          <button
            type="button"
            onClick={() =>
              toggleQuickSave({
                type: 'video',
                refId: video.id,
                label: video.caption,
                productId: video.productId,
              })
            }
            aria-label={saved ? `Hapus video dari koleksi: ${video.id}` : `Simpan video ${video.id}`}
            aria-pressed={saved}
            className="w-10 h-10 rounded-full bg-black/60 text-on-canvas flex items-center justify-center hover:bg-black/80 transition-colors duration-150"
          >
            <Heart className={`w-4 h-4 ${saved ? 'fill-error text-error' : ''}`} />
          </button>
          <span className="px-1.5 py-0.5 rounded-md bg-black/60 text-[10px] font-medium tabular-nums text-on-canvas">
            {formatCompactNumber((video.likes ?? 0) + (saved ? 1 : 0))}
          </span>
        </div>

        {/* Tombol putar tengah */}
        <a
          href={links.videoUrl || undefined}
          target="_blank"
          rel="noopener noreferrer"
          onClick={links.videoUrl ? undefined : () => openVideoModal(video)}
          aria-label={`Putar ${video.caption.slice(0, 45)}`}
          className="absolute inset-0 m-auto w-11 h-11 rounded-full bg-black/60 text-on-canvas flex items-center justify-center hover:bg-black/80 transition-colors duration-150"
        >
          <Play className="w-5 h-5 fill-current" />
        </a>
      </div>

      {profileUrl && (
        <a
          href={profileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="truncate px-1 text-[11px] text-on-surface-muted hover:text-promo"
        >
          {video.creatorHandle}
        </a>
      )}

      {/* B. MetricRow 3 kolom */}
      <div className="grid grid-cols-3 gap-1 text-center py-1 border-b border-border-subtle">
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-on-surface tabular-nums truncate">
            {formatCompactNumber(video.views)}
          </span>
          <span className="text-[10px] text-on-surface-muted">Tayangan</span>
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-on-surface tabular-nums truncate">
            {formatCompactNumber(video.sales)}
          </span>
          <span className="text-[10px] text-on-surface-muted">Penjualan</span>
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-promo tabular-nums truncate">
            {formatCompactIDR(video.estimatedGmv)}
          </span>
          <span className="text-[10px] text-on-surface-muted">GMV</span>
        </div>
      </div>

      {/* C. Action Row */}
      <div className="flex items-center gap-1.5 relative">
        <button
          type="button"
          onClick={() => openVideoModal(video)}
          className="flex-1 min-h-10 rounded-lg bg-surface-elevated text-on-surface text-[12px] font-medium hover:bg-surface-hover transition-colors duration-150"
        >
          Lihat
        </button>
        <button
          type="button"
          onClick={() =>
            toggleQuickSave({
              type: 'video',
              refId: video.id,
              label: video.caption,
              productId: video.productId,
            })
          }
          aria-label={saved ? `Hapus video dari koleksi: ${video.id}` : `Simpan video ${video.id}`}
          aria-pressed={saved}
          title={saved ? 'Tersimpan di Koleksi' : 'Simpan ke Koleksi'}
          className={`w-10 h-10 rounded-lg flex items-center justify-center border transition-colors duration-150 ${
            saved
              ? 'bg-promo-container border-promo/40 text-promo'
              : 'bg-surface-elevated border-border-subtle text-on-surface-muted hover:text-on-surface hover:bg-surface-hover'
          }`}
        >
          <Bookmark className={`w-4 h-4 ${saved ? 'fill-promo' : ''}`} />
        </button>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label={`Opsi lainnya untuk video ${video.id}`}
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
                  openVideoModal(video);
                }}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-on-canvas hover:bg-surface-elevated"
              >
                Buka Detail Video
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  copyText(links.videoUrl, 'Tautan video disalin');
                }}
                className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-on-canvas hover:bg-surface-elevated"
              >
                Salin Tautan Video
              </button>
              {links.productUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    copyText(links.productUrl, 'Tautan produk disalin');
                  }}
                  className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-on-canvas hover:bg-surface-elevated"
                >
                  Salin Tautan Produk
                </button>
              )}
              {linkedProduct && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigateTo('product-view', { product: linkedProduct });
                  }}
                  className="w-full rounded-md px-2.5 py-1.5 text-left text-xs text-on-canvas hover:bg-surface-elevated"
                >
                  Lihat Produk Terkait
                </button>
              )}
              {links.productUrl && (
                <a
                  href={links.productUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setMenuOpen(false)}
                  className="block w-full rounded-md px-2.5 py-1.5 text-left text-xs text-promo hover:bg-surface-elevated"
                >
                  Buka TikTok Shop
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openSaveModal({
                    type: 'video',
                    refId: video.id,
                    label: video.caption,
                    productId: video.productId,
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
