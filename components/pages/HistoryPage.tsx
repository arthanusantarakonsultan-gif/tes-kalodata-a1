'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Clock,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { HistoryActivityType, HistoryEntry } from '@/lib/types';
import { StudioVisual } from '../StudioVisual';
import { useWorkspace } from '../WorkspaceProvider';

type HistoryTab = 'all' | HistoryActivityType;

const ACTIVITY_LABELS: Record<HistoryActivityType, string> = {
  viewed_product: 'Produk Dilihat',
  viewed_video: 'Video Dilihat',
  product_search: 'Pencarian Produk',
  keyword_research: 'Riset Keyword',
};

export function HistoryPage() {
  const {
    historyEntries,
    products,
    videos,
    navigateTo,
    openVideoModal,
    openSaveModal,
    deleteHistoryEntry,
    clearAllHistory,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<HistoryTab>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d'>('all');
  const [filterRefMs, setFilterRefMs] = useState<number>(() => Date.now());
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const today = new Date(filterRefMs).toISOString().slice(0, 10);
    return historyEntries.filter((entry) => {
      if (activeTab !== 'all' && entry.activityType !== activeTab) return false;
      if (q) {
        const matchTitle = entry.title.toLowerCase().includes(q);
        const matchId = entry.productId?.toLowerCase().includes(q) ?? false;
        const matchQuery = entry.query?.toLowerCase().includes(q) ?? false;
        if (!matchTitle && !matchId && !matchQuery) return false;
      }

      if (dateFilter === 'today') {
        const entryDate = entry.timestamp.slice(0, 10);
        if (entryDate !== today) {
          return false;
        }
      } else if (dateFilter === '7d') {
        const diff = (filterRefMs - new Date(entry.timestamp).getTime()) / 86_400_000;
        if (diff > 7) return false;
      }

      return true;
    });
  }, [historyEntries, activeTab, searchQuery, dateFilter, filterRefMs]);

  const groupedByDate = useMemo(() => {
    const map = new Map<string, HistoryEntry[]>();
    for (const entry of filteredEntries) {
      const dateKey = entry.timestamp.slice(0, 10);
      const list = map.get(dateKey) ?? [];
      list.push(entry);
      map.set(dateKey, list);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filteredEntries]);

  const handleReopen = (entry: HistoryEntry) => {
    const product = products.find((p) => p.id === entry.productId);
    const video = videos.find((v) => v.id === entry.videoId);

    if (entry.activityType === 'viewed_video' && video) {
      navigateTo('trending-content', { video });
      openVideoModal(video);
      return;
    }

    if (entry.activityType === 'keyword_research' && product) {
      navigateTo('keyword-volume', { product });
      return;
    }

    if (product) {
      navigateTo('product-view', { product });
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      {/* Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight text-on-canvas">
            Riwayat Aktivitas
          </h1>
          <p className="text-sm text-on-surface-muted">
            Buka kembali sesi riset produk, inspeksi video, dan penelusuran
            keyword yang pernah Anda jalankan.
          </p>
        </div>

        {historyEntries.length > 0 && (
          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg border border-border-subtle bg-surface px-3.5 py-2 text-xs font-medium text-error hover:bg-surface-elevated transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Bersihkan Riwayat</span>
          </button>
        )}
      </header>

      {/* Tabs + Search / Date Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface p-3">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'Semua Aktivitas' },
              { id: 'viewed_product', label: 'Produk Dilihat' },
              { id: 'viewed_video', label: 'Video Dilihat' },
              { id: 'product_search', label: 'Pencarian Produk' },
              { id: 'keyword_research', label: 'Riset Keyword' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab === tab.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-canvas text-on-surface-muted border border-border-subtle hover:text-on-canvas'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-on-surface-muted/80" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama produk, ID, atau query..."
              aria-label="Cari riwayat riset"
              className="w-full rounded-lg border border-border-subtle bg-canvas pl-8 pr-3 py-1.5 text-xs text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
            />
          </div>

          <select
            aria-label="Filter riwayat berdasarkan tanggal"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value as 'all' | 'today' | '7d');
              setFilterRefMs(Date.now());
            }}
            className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-on-canvas focus:border-promo focus:outline-none"
          >
            <option value="all">Semua Waktu</option>
            <option value="today">Hari Ini</option>
            <option value="7d">7 Hari Terakhir</option>
          </select>
        </div>
      </div>

      {/* Grouped Activity Feed or Empty State */}
      {groupedByDate.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-border-subtle bg-surface px-6 py-16 text-center">
          <Clock className="h-9 w-9 text-on-surface-muted/80 mb-3" />
          <h2 className="text-base font-semibold text-on-canvas">
            Belum ada riwayat aktivitas
          </h2>
          <p className="mt-1 max-w-md text-xs text-on-surface-muted">
            Produk, video, dan keyword yang Anda lihat akan muncul di sini
            secara kronologis agar bisa dibuka kembali kapan saja.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByDate.map(([dateKey, entries]) => (
            <section key={dateKey} className="space-y-2.5">
              <h2 className="text-xs font-semibold font-mono text-on-surface-muted">
                {dateKey}
              </h2>
              <div className="rounded-xl border border-border-subtle bg-surface divide-y divide-border-subtle overflow-hidden">
                {entries.map((entry) => {
                  const product = products.find((p) => p.id === entry.productId);
                  const video = videos.find((v) => v.id === entry.videoId);
                  const timeStr = entry.timestamp.slice(11, 16) || '09:00';

                  return (
                    <div
                      key={entry.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 hover:bg-surface-elevated transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        {product && (
                          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-border-subtle bg-canvas">
                            <StudioVisual
                              image={video ? video.image : product.image}
                              visualKey={
                                video ? video.visualKey : product.visualKey
                              }
                              alt={entry.title}
                              aspect={video ? 'vertical' : 'square'}
                            />
                          </div>
                        )}

                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-on-surface-muted/80">
                            <span className="font-medium text-promo">
                              {ACTIVITY_LABELS[entry.activityType]}
                            </span>
                            {entry.productId && (
                              <>
                                <span>·</span>
                                <span className="font-mono">
                                  ID: {entry.productId}
                                </span>
                              </>
                            )}
                            <span>·</span>
                            <span className="font-mono tabular-nums">
                              {dateKey} {timeStr}
                            </span>
                          </div>
                          <p className="text-sm font-medium text-on-canvas truncate">
                            {entry.title}
                          </p>
                          {entry.query && (
                            <p className="text-[11px] text-on-surface-muted truncate">
                              Query: {entry.query}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleReopen(entry)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-canvas border border-border-subtle px-3 py-1.5 text-xs font-medium text-on-canvas hover:bg-primary hover:text-on-primary hover:border-transparent transition-colors"
                        >
                          <RotateCcw className="h-3 w-3" />
                          <span>Buka Lagi</span>
                        </button>

                        {product && (
                          <button
                            type="button"
                            onClick={() =>
                              openSaveModal({
                                type:
                                  entry.activityType === 'viewed_video' && video
                                    ? 'video'
                                    : 'product',
                                refId:
                                  entry.activityType === 'viewed_video' && video
                                    ? video.id
                                    : product.id,
                                label:
                                  entry.activityType === 'viewed_video' && video
                                    ? video.caption
                                    : product.name,
                                productId: product.id,
                              })
                            }
                            aria-label={`Simpan ${entry.title} ke koleksi`}
                            title="Simpan ke Koleksi"
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-canvas text-on-surface-muted hover:text-on-canvas hover:bg-surface-elevated"
                          >
                            <Bookmark className="h-3.5 w-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => deleteHistoryEntry(entry.id)}
                          aria-label={`Hapus riwayat ${entry.title}`}
                          title="Hapus"
                          className="flex h-8 w-8 items-center justify-center rounded-lg border border-border-subtle bg-canvas text-on-surface-muted hover:text-error hover:bg-surface-elevated"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* Bersihkan Riwayat Confirmation Modal */}
      {confirmClearOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-history-title"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-sm rounded-xl border border-border-subtle bg-surface overflow-hidden shadow-2xl">
            <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-error" />
                <h2
                  id="clear-history-title"
                  className="text-base font-semibold text-on-canvas"
                >
                  Bersihkan seluruh riwayat riset?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                aria-label="Tutup dialog bersihkan riwayat"
                className="flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-muted hover:bg-surface-elevated hover:text-on-canvas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-xs leading-relaxed text-on-surface-muted">
                Tindakan ini akan menghapus seluruh {historyEntries.length} catatan aktivitas dari riwayat workspace Anda. Koleksi tersimpan tetap aman.
              </p>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClearOpen(false)}
                  className="rounded-lg border border-border-subtle bg-canvas px-4 py-2 text-xs font-medium text-on-canvas hover:bg-surface-elevated"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearAllHistory();
                    setConfirmClearOpen(false);
                  }}
                  className="rounded-lg bg-error px-4 py-2 text-xs font-semibold text-on-error hover:opacity-90"
                >
                  Bersihkan Riwayat
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
