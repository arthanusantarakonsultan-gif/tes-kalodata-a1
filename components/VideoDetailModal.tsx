'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Bookmark, Check, ExternalLink, Play, X } from 'lucide-react';
import { StudioVisual } from './StudioVisual';
import { useWorkspace } from './WorkspaceProvider';
import {
  formatCompactIDR,
  formatCompactNumber,
  formatGmvPerThousandViews,
  formatIDR,
  formatPercent,
  formatPostedAgo,
  formatPriceRange,
} from '@/lib/format';
import { creatorProfileUrl, resolveVideoAffiliateLinks } from '@/lib/research-logic';

export function VideoDetailModal() {
  const { activeVideoModal } = useWorkspace();
  if (!activeVideoModal) return null;
  return <VideoDetailModalInner key={activeVideoModal.id} />;
}

function VideoDetailModalInner() {
  const {
    activeVideoModal: video,
    closeVideoModal,
    products,
    openSaveModal,
    isItemSaved,
    copyText,
  } = useWorkspace();
  const [embedOpen, setEmbedOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const linkedProduct = video ? products.find((p) => p.id === video.productId) : undefined;
  const links = video ? resolveVideoAffiliateLinks(video, linkedProduct) : null;
  const saved = video ? isItemSaved('video', video.id) : false;

  const perThousand = useMemo(
    () =>
      video ? formatGmvPerThousandViews(video.estimatedGmv, video.views) : null,
    [video]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeVideoModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeVideoModal]);

  if (!video || !links) return null;

  const copy = (text: string) => {
    copyText(text, 'Disalin ke papan klip');
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const saleLabel =
    video.saleStatus === 'aktif'
      ? 'Aktif'
      : video.saleStatus === 'nonaktif'
        ? 'Nonaktif'
        : 'Tidak diketahui';

  return (
    <div
      className="fixed inset-0 z-80 bg-scrim/80 flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="video-modal-title"
      onClick={closeVideoModal}
    >
      <div
        className="w-full h-full sm:h-[85vh] sm:max-h-[640px] sm:max-w-[720px] bg-canvas border-0 sm:border sm:border-border-subtle rounded-none sm:rounded-[12px] overflow-y-auto sm:overflow-hidden flex flex-col sm:flex-row my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col items-center justify-center gap-3 border-b border-border-subtle bg-canvas p-4 sm:w-[305px] sm:h-full sm:shrink-0 sm:border-b-0 sm:border-r">
          <div className="relative aspect-[9/16] w-full max-w-[320px] overflow-hidden rounded-xl border border-border-subtle bg-canvas">
              {embedOpen && links.videoId ? (
                <iframe
                  title={`Pemutar TikTok ${links.videoId}`}
                  src={`https://www.tiktok.com/embed/v2/${links.videoId}?lang=id-ID`}
                  className="h-full w-full border-0 bg-black"
                  allow="autoplay; encrypted-media; picture-in-picture"
                  sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
                />
              ) : (
                <>
                  <StudioVisual
                    image={video.image}
                    visualKey={video.visualKey}
                    alt={video.caption}
                    aspect="vertical"
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-black/90 via-black/45 to-transparent" />
                  <div className="absolute inset-0 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={() => setEmbedOpen(true)}
                      className="group flex flex-col items-center gap-2 focus:outline-none"
                      aria-label="Putar video di TikTok"
                    >
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-on-primary shadow-lg transition-transform group-hover:scale-105 group-hover:bg-promo">
                        <Play className="h-5 w-5 translate-x-[1px] fill-current" />
                      </span>
                      <span className="rounded-md border border-border-subtle bg-black/75 px-2.5 py-1 text-[11px] font-medium text-white backdrop-blur-xs">
                        Putar di TikTok
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
            <p className="max-w-[320px] text-center text-[11px] text-on-surface-muted/80">
              Video diputar langsung dari TikTok di browser Anda. Server kami hanya menyimpan
              thumbnail.
            </p>
          </div>

          <div className="flex-1 min-w-0 p-4 flex flex-col gap-3 sm:overflow-y-auto">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <h2 id="video-modal-title" className="text-[15px] font-bold text-on-surface truncate flex-1 min-w-0">
                {video.caption}
              </h2>
              <button
                type="button"
                onClick={closeVideoModal}
                aria-label="Tutup modal detail"
                className="w-8 h-8 rounded-lg bg-surface text-on-surface-muted hover:text-on-surface hover:bg-surface-elevated flex items-center justify-center shrink-0 transition-colors duration-150"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-on-surface-muted">
                {creatorProfileUrl(video.creatorHandle) ? (
                  <a
                    href={creatorProfileUrl(video.creatorHandle)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium text-on-canvas underline hover:text-promo"
                  >
                    {video.creatorHandle}
                  </a>
                ) : (
                  <span className="font-medium text-on-canvas">
                    {video.creatorHandle || 'Kreator belum tercatat'}
                  </span>
                )}
                <span aria-hidden="true">·</span>
                <span>{formatPostedAgo(video.postedAt ?? video.publishedAt)}</span>
                <span aria-hidden="true">·</span>
                <span>Durasi {video.duration}</span>
                <span aria-hidden="true">·</span>
                <span>{video.source}</span>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {video.isAd && (
                  <span className="rounded-full border border-promo/30 bg-promo-container px-2.5 py-0.5 text-[11px] font-medium text-promo">
                    Iklan berbayar
                  </span>
                )}
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                    video.saleStatus === 'aktif'
                      ? 'border-success/30 bg-success/15 text-success'
                      : video.saleStatus === 'nonaktif'
                        ? 'border-error/30 bg-error/15 text-error'
                        : 'border-border-subtle bg-surface-hover text-on-surface-muted'
                  }`}
                >
                  Status jualan: {saleLabel}
                </span>
                {video.category && (
                  <span className="rounded-full border border-border-subtle bg-surface px-2.5 py-0.5 text-[11px] text-on-surface-muted">
                    {video.category}
                    {video.subCategory ? ` · ${video.subCategory}` : ''}
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-border-subtle bg-canvas p-3.5">
                <p className="text-[11px] text-on-surface-muted/80">Tayangan</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-on-canvas">
                  {formatCompactNumber(video.views)}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-on-surface-muted">
                  {formatCompactNumber(video.likes)} suka · {formatCompactNumber(video.comments)} komentar
                </p>
              </div>
              <div className="rounded-xl border border-border-subtle bg-canvas p-3.5">
                <p className="text-[11px] text-on-surface-muted/80">Perkiraan GMV</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-promo">
                  {formatCompactIDR(video.estimatedGmv)}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-on-surface-muted">
                  {perThousand ?? 'Per 1.000 tayangan tidak tersedia'}
                </p>
              </div>
              <div className="rounded-xl border border-border-subtle bg-canvas p-3.5">
                <p className="text-[11px] text-on-surface-muted/80">Tingkat interaksi</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-on-canvas">
                  {formatPercent(video.engagementRate)}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-on-surface-muted">
                  {formatCompactNumber(video.shares)} dibagikan
                </p>
              </div>
              <div className="rounded-xl border border-border-subtle bg-canvas p-3.5">
                <p className="text-[11px] text-on-surface-muted/80">Perkiraan penjualan</p>
                <p className="mt-0.5 text-lg font-semibold tabular-nums text-on-canvas">
                  {formatCompactNumber(video.sales)}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums text-on-surface-muted">unit terjual</p>
              </div>
            </div>

            <div className="rounded-xl border border-border-subtle bg-surface p-3.5">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wide text-on-surface-muted/80">
                Produk terkait
              </p>
              {linkedProduct ? (
                <div className="flex items-center gap-3">
                  <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg border border-border-subtle bg-surface-elevated">
                    <StudioVisual
                      image={linkedProduct.image}
                      visualKey={linkedProduct.visualKey}
                      alt={linkedProduct.name}
                      aspect="square"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-xs font-medium text-on-canvas">
                      {linkedProduct.name}
                    </p>
                    <p className="mt-1 text-[11px] tabular-nums text-on-surface-muted">
                      {linkedProduct.priceMin || linkedProduct.priceMax
                        ? formatPriceRange(linkedProduct.priceMin ?? linkedProduct.price, linkedProduct.priceMax ?? linkedProduct.price)
                        : formatIDR(linkedProduct.price)}
                      {' · '}
                      {formatCompactNumber(linkedProduct.unitsSold)} terjual
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-on-surface-muted/80">
                  Produk belum terpetakan di katalog. ID produk: {video.productId || '-'}
                </p>
              )}
            </div>

            <div className="pt-1 flex flex-col gap-2">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    openSaveModal({
                      type: 'video',
                      refId: video.id,
                      label: video.caption,
                      productId: video.productId,
                    })
                  }
                  className={`inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg border text-[12px] font-medium transition-colors duration-150 ${
                    saved
                      ? 'border-promo/50 bg-promo-container text-promo'
                      : 'border-border-subtle bg-surface-elevated text-on-surface hover:bg-surface-hover'
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${saved ? 'fill-promo' : ''}`} />
                  <span>{saved ? 'Tersimpan' : 'Simpan Video'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => copy(links.videoUrl)}
                  className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface hover:bg-surface-hover text-[12px] font-medium transition-colors duration-150"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-promo" /> : null}
                  <span>Salin Link Video TikTokShop</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {links.productUrl ? (
                  <button
                    type="button"
                    onClick={() => copy(links.productUrl)}
                    className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-promo text-on-promo text-[12px] font-semibold hover:opacity-90 transition-opacity duration-150"
                  >
                    <span>Salin Link TikTokShop</span>
                  </button>
                ) : (
                  links.productId && (
                    <button
                      type="button"
                      onClick={() => copy(links.productId)}
                      className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-promo text-on-promo text-[12px] font-semibold hover:opacity-90 transition-opacity duration-150"
                    >
                      <span>Salin ID Produk</span>
                    </button>
                  )
                )}
                <a
                  href={links.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface hover:bg-surface-hover text-[12px] font-medium transition-colors duration-150"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka di TikTok</span>
                </a>
              </div>
            </div>
          </div>
      </div>
    </div>
  );
}
