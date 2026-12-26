'use client';

import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Folder,
  FolderPlus,
  History as HistoryIcon,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { formatCompactIDR, formatCompactNumber, formatIDR } from '@/lib/format';
import { resolveVideoAffiliateLinks } from '@/lib/research-logic';
import type { CollectionItemType, SavedItem } from '@/lib/types';
import { StudioVisual } from '../StudioVisual';
import { useWorkspace } from '../WorkspaceProvider';
import { EmptyState, UnderlineTabs } from '../ui/WorkspaceUI';

type SavedTab = 'all' | 'video' | 'product' | 'keyword';

export function SavedCollectionPage() {
  const {
    collections,
    savedItems,
    products,
    videos,
    keywords,
    categories,
    createCollection,
    removeSavedItem,
    navigateTo,
    openVideoModal,
    openProductModal,
    copyText,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<SavedTab>('all');
  const [activeFolderId, setActiveFolderId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('Semua');
  const [sortBy, setSortBy] = useState<'recent' | 'gmv'>('recent');
  const [createOpen, setCreateOpen] = useState(false);
  const [folderName, setFolderName] = useState('');
  const [folderDesc, setFolderDesc] = useState('');

  const counts = useMemo(
    () => ({
      all: savedItems.length,
      product: savedItems.filter((i) => i.type === 'product').length,
      video: savedItems.filter((i) => i.type === 'video').length,
      keyword: savedItems.filter((i) => i.type === 'keyword').length,
    }),
    [savedItems]
  );

  /** Item kaya: gabung saved item dengan entitas aslinya untuk metrik & tautan. */
  const enriched = useMemo(() => {
    const list = savedItems.map((item) => {
      if (item.type === 'product') {
        const product = products.find((p) => p.id === item.refId) ?? null;
        return { item, product, video: null, keyword: null };
      }
      if (item.type === 'video') {
        const video = videos.find((v) => v.id === item.refId) ?? null;
        return { item, product: null, video, keyword: null };
      }
      const keyword = keywords.find((k) => k.id === item.refId) ?? null;
      return { item, product: null, video: null, keyword };
    });
    return list;
  }, [savedItems, products, videos, keywords]);

  const categoryOptions = useMemo(() => {
    const roots = categories
      .filter((c) => c.parentId === null && c.isActive && c.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder);
    return ['Semua', ...roots.map((r) => r.name)];
  }, [categories]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = enriched.filter(({ item, product, video, keyword }) => {
      if (activeTab !== 'all' && item.type !== activeTab) return false;
      if (activeFolderId !== 'all' && item.collectionId !== activeFolderId) return false;
      if (q) {
        const label = item.label.toLowerCase();
        const prodName = product?.name.toLowerCase() ?? '';
        const caption = video?.caption.toLowerCase() ?? '';
        const kw = keyword?.keyword.toLowerCase() ?? '';
        if (
          !label.includes(q) &&
          !prodName.includes(q) &&
          !caption.includes(q) &&
          !kw.includes(q)
        ) {
          return false;
        }
      }
      if (categoryFilter !== 'Semua') {
        const cat =
          product?.category ?? video?.category ?? keyword?.category ?? '';
        if (cat !== categoryFilter) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'gmv') {
        const gmvA =
          (a.product?.estimatedGmv ?? a.video?.estimatedGmv ?? a.keyword?.estimatedVolume ?? 0) ?? 0;
        const gmvB =
          (b.product?.estimatedGmv ?? b.video?.estimatedGmv ?? b.keyword?.estimatedVolume ?? 0) ?? 0;
        return gmvB - gmvA;
      }
      return b.item.savedAt.localeCompare(a.item.savedAt);
    });
  }, [enriched, activeTab, activeFolderId, searchQuery, categoryFilter, sortBy]);

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderName.trim()) return;
    const created = createCollection(folderName, folderDesc);
    setFolderName('');
    setFolderDesc('');
    setCreateOpen(false);
    setActiveFolderId(created.id);
  };

  const resetFilter = () => {
    setActiveTab('all');
    setActiveFolderId('all');
    setSearchQuery('');
    setCategoryFilter('Semua');
    setSortBy('recent');
  };

  return (
    <div className="mx-auto max-w-[1440px] w-full flex flex-col gap-8 py-1">
      {/* Heading + statistik */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-9 font-bold tracking-[-0.5px] text-on-canvas">
            Koleksi Tersimpan
          </h1>
          <p className="text-sm text-on-surface-muted mt-1 max-w-2xl">
            Semua produk, video inspirasi, dan keyword peluang tinggi yang Anda simpan
            untuk eksekusi konten.
          </p>
          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg bg-primary text-on-primary text-[12px] font-semibold hover:opacity-90"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              <span>Buat Koleksi</span>
            </button>
            <button
              type="button"
              onClick={() => navigateTo('history')}
              className="inline-flex items-center gap-1.5 min-h-9 px-3 rounded-lg bg-surface-elevated border border-border-subtle text-[12px] font-medium text-on-surface hover:bg-surface-hover"
            >
              <HistoryIcon className="w-3.5 h-3.5" />
              <span>Lihat Riwayat</span>
            </button>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 sm:gap-3 shrink-0">
          <div className="px-3 py-2 rounded-[10px] bg-surface border border-border-subtle">
            <span className="text-[11px] text-on-surface-muted block">Produk</span>
            <span className="text-[18px] font-semibold tabular-nums text-on-surface">
              {counts.product}
            </span>
          </div>
          <div className="px-3 py-2 rounded-[10px] bg-surface border border-border-subtle">
            <span className="text-[11px] text-on-surface-muted block">Video</span>
            <span className="text-[18px] font-semibold tabular-nums text-on-surface">
              {counts.video}
            </span>
          </div>
          <div className="px-3 py-2 rounded-[10px] bg-surface border border-border-subtle">
            <span className="text-[11px] text-on-surface-muted block">Keyword</span>
            <span className="text-[18px] font-semibold tabular-nums text-promo">
              {counts.keyword}
            </span>
          </div>
        </div>
      </section>

      {/* Folder koleksi */}
      {collections.length > 0 && (
        <section
          aria-label="Folder koleksi"
          className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
        >
          <button
            type="button"
            onClick={() => setActiveFolderId('all')}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeFolderId === 'all'
                ? 'border-promo/40 bg-promo-container text-promo'
                : 'border-border-subtle bg-surface text-on-surface-muted hover:text-on-canvas'
            }`}
          >
            <Folder className="w-3.5 h-3.5" />
            Semua
          </button>
          {collections.map((col) => (
            <button
              key={col.id}
              type="button"
              onClick={() => setActiveFolderId(col.id)}
              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeFolderId === col.id
                  ? 'border-promo/40 bg-promo-container text-promo'
                  : 'border-border-subtle bg-surface text-on-surface-muted hover:text-on-canvas'
              }`}
            >
              <Folder className="w-3.5 h-3.5" />
              {col.name}
              <span className="text-[10px] tabular-nums text-on-surface-muted">
                {savedItems.filter((i) => i.collectionId === col.id).length}
              </span>
            </button>
          ))}
        </section>
      )}

      {/* Toolbar: tabs + pencarian & filter */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-border-subtle">
        <UnderlineTabs
          ariaLabel="Jenis koleksi"
          items={[
            { id: 'all', label: 'Semua', count: counts.all },
            { id: 'product', label: 'Produk', count: counts.product },
            { id: 'video', label: 'Konten Video', count: counts.video },
            { id: 'keyword', label: 'Keyword', count: counts.keyword },
          ]}
          active={activeTab}
          onChange={setActiveTab}
          className="lg:gap-5"
        />
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:flex-initial sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-on-surface-muted" />
            <input
              id="search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari di koleksi..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-surface border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:outline-none focus:border-promo"
            />
          </div>
          <select
            id="cat-filter"
            aria-label="Filter kategori"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-3 rounded-lg bg-surface border border-border-subtle text-[12px] text-on-surface focus:outline-none focus:border-promo"
          >
            {categoryOptions.map((cat) => (
              <option key={cat} value={cat}>
                {cat === 'Semua' ? 'Semua Kategori' : cat}
              </option>
            ))}
          </select>
          <select
            id="sort-filter"
            aria-label="Urutkan koleksi"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'recent' | 'gmv')}
            className="h-9 px-3 rounded-lg bg-surface border border-border-subtle text-[12px] text-on-surface focus:outline-none focus:border-promo"
          >
            <option value="recent">Terbaru Disimpan</option>
            <option value="gmv">GMV / Volume Tertinggi</option>
          </select>
        </div>
      </section>

      {/* Ringkasan */}
      <div className="flex items-center justify-between text-[13px] text-on-surface-muted">
        <span>Menampilkan {filteredItems.length} item tersimpan</span>
        <span className="hidden sm:inline">
          Klik salin link untuk langsung tempel ke TikTok Shop atau skrip konten
        </span>
      </div>

      {/* Grid koleksi */}
      {filteredItems.length === 0 ? (
        <EmptyState
          title="Belum ada item yang cocok"
          description="Ubah filter pencarian atau jelajahi produk dan konten trending untuk disimpan."
          actionLabel="Jelajahi Produk"
          onAction={() => navigateTo('trending-products')}
        />
      ) : (
        <section className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-x-4 gap-y-5">
          {filteredItems.map((entry) => (
            <SavedCard
              key={entry.item.id}
              entry={entry}
              onRemove={() => removeSavedItem(entry.item.id)}
              onOpenVideo={() => entry.video && openVideoModal(entry.video)}
              onOpenProduct={() => entry.product && openProductModal(entry.product)}
              onCopy={(text) => copyText(text, 'Tautan disalin')}
            />
          ))}
        </section>
      )}

      {/* Modal buat koleksi */}
      {createOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-collection-title"
          className="fixed inset-0 z-50 bg-scrim/80 flex items-center justify-center p-4"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-md bg-surface border border-border-subtle rounded-[10px] p-5 flex flex-col gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="create-collection-title" className="text-[18px] font-semibold text-on-surface">
                Buat Koleksi Baru
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Tutup modal buat koleksi"
                className="w-8 h-8 rounded-lg bg-surface-elevated text-on-surface-muted hover:text-on-surface flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateFolder} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="collection-folder-name" className="text-[12px] text-on-surface-muted">
                  Nama koleksi
                </label>
                <input
                  id="collection-folder-name"
                  type="text"
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  required
                  placeholder="Misal: Kecantikan Komisi Tinggi"
                  className="h-10 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="collection-folder-desc" className="text-[12px] text-on-surface-muted">
                  Catatan singkat
                </label>
                <input
                  id="collection-folder-desc"
                  type="text"
                  value={folderDesc}
                  onChange={(e) => setFolderDesc(e.target.value)}
                  placeholder="Catatan riset singkat..."
                  className="h-10 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="h-10 px-4 rounded-lg bg-promo text-on-promo text-[13px] font-semibold hover:opacity-90"
              >
                Buat Koleksi
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------- Kartu item tersimpan ---------- */
interface SavedEntry {
  item: SavedItem;
  product: import('@/lib/types').ProductItem | null;
  video: import('@/lib/types').ContentItem | null;
  keyword: import('@/lib/types').KeywordItem | null;
}

function SavedCard({
  entry,
  onRemove,
  onOpenVideo,
  onOpenProduct,
  onCopy,
}: {
  entry: SavedEntry;
  onRemove: () => void;
  onOpenVideo: () => void;
  onOpenProduct: () => void;
  onCopy: (text: string) => void;
}) {
  const { item, product, video, keyword } = entry;
  const links = video ? resolveVideoAffiliateLinks(video, product) : null;

  const typeLabel: Record<CollectionItemType, string> = {
    video: 'Video',
    product: 'Produk',
    keyword: 'Keyword',
  };

  const primaryLink =
    product?.tiktokShopUrl ?? links?.videoUrl ?? (keyword ? keyword.keyword : null);
  const copyLabel =
    product ? 'Salin Link Produk' : video ? 'Salin Link Video' : 'Salin Keyword';

  return (
    <article className="bg-surface border border-border-subtle rounded-[10px] p-2 flex flex-col gap-2">
      {/* Visual 2:3 */}
      <div className="relative aspect-[2/3] w-full rounded-[10px] overflow-hidden bg-surface-elevated">
        <button
          type="button"
          onClick={video ? onOpenVideo : product ? onOpenProduct : () => onCopy(primaryLink ?? item.label)}
          aria-label={`Buka ${typeLabel[item.type]}: ${item.label.slice(0, 45)}`}
          className="block w-full h-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-promo"
        >
          {video || product ? (
            <StudioVisual
              image={video?.image ?? product?.image ?? undefined}
              visualKey={video?.visualKey ?? product?.visualKey ?? 'default'}
              alt={item.label}
              aspect="vertical"
              className="w-full h-full"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 bg-canvas">
              <span className="w-10 h-10 rounded-full bg-promo-container text-promo flex items-center justify-center text-[14px] font-bold">
                #
              </span>
              <p className="text-[12px] font-semibold text-on-surface text-center px-2 line-clamp-3">
                {keyword?.keyword ?? item.label}
              </p>
            </div>
          )}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 pt-8 pb-2 px-2 bg-gradient-to-t from-black/90 to-transparent flex flex-col gap-1">
            <span className="px-1.5 py-0.5 self-start rounded-md bg-black/70 text-on-canvas text-[10px] font-medium">
              {typeLabel[item.type]}
            </span>
            <p className="text-[12px] font-medium leading-snug text-on-canvas line-clamp-2">
              {product?.name ?? video?.caption ?? keyword?.keyword ?? item.label}
            </p>
          </div>
        </button>
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Hapus ${typeLabel[item.type]} dari koleksi`}
          title="Hapus dari koleksi"
          className="absolute top-2 right-2 w-8 h-8 rounded-full bg-black/60 text-white flex items-center justify-center hover:bg-black/85 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Metrik ringkas */}
      <div className="grid grid-cols-2 gap-1 text-center py-1 border-b border-border-subtle">
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-on-surface tabular-nums truncate">
            {product
              ? formatIDR(product.price)
              : video
                ? formatCompactNumber(video.views)
                : formatCompactNumber(keyword?.estimatedVolume ?? null)}
          </span>
          <span className="text-[9px] text-on-surface-muted">
            {product ? 'Harga' : video ? 'Tayangan' : 'Volume/Bln'}
          </span>
        </div>
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-promo tabular-nums truncate">
            {product
              ? product.commission !== null
                ? `${product.commission}%`
                : '—'
              : video
                ? formatCompactIDR(video.estimatedGmv)
                : (keyword?.growth ?? 0) >= 0
                  ? `+${Math.round(keyword?.growth ?? 0)}%`
                  : `${Math.round(keyword?.growth ?? 0)}%`}
          </span>
          <span className="text-[9px] text-on-surface-muted">
            {product ? 'Komisi' : video ? 'GMV' : 'Tren 7H'}
          </span>
        </div>
      </div>

      {/* Aksi */}
      <div className="flex items-center gap-1.5">
        {primaryLink && (
          <button
            type="button"
            onClick={() => onCopy(primaryLink)}
            className="flex-1 min-h-9 rounded-lg bg-promo text-on-promo text-[12px] font-semibold hover:opacity-90 transition-opacity"
          >
            {copyLabel}
          </button>
        )}
        <button
          type="button"
          onClick={() => (video ? onOpenVideo() : product ? onOpenProduct() : onCopy(item.label))}
          className="w-9 h-9 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface-muted hover:text-on-surface flex items-center justify-center"
          aria-label="Buka item"
          title="Buka"
        >
          <Bookmark className="w-4 h-4" />
        </button>
      </div>
    </article>
  );
}
