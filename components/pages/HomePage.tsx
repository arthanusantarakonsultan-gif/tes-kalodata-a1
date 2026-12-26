'use client';

import React, { useMemo, useState } from 'react';
import { ChevronDown, Loader2, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { filterAndSortVideos } from '@/lib/research-logic';
import type { CategoryNode } from '@/lib/types';
import { useWorkspace } from '../WorkspaceProvider';
import { VideoCard } from '../VideoCard';

const PAGE_SIZE = 24;

type FeedSort = 'trending' | 'views' | 'likes' | 'gmv' | 'recent';

const SORT_OPTIONS: { id: FeedSort; label: string }[] = [
  { id: 'trending', label: 'Paling tren' },
  { id: 'views', label: 'Tayangan tertinggi' },
  { id: 'likes', label: 'Suka terbanyak' },
  { id: 'gmv', label: 'Perkiraan GMV tertinggi' },
  { id: 'recent', label: 'Terbaru dipublikasikan' },
];

export function HomePage() {
  const { videos, categories, navigateTo } = useWorkspace();
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<FeedSort>('trending');
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);

  const tree = useMemo(() => {
    const roots = categories
      .filter((c) => c.parentId === null && c.isActive && c.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder);
    return roots.map((root: CategoryNode) => ({
      main: root,
      count: videos.filter((v) => v.categoryId === root.id || v.category === root.name).length,
    }));
  }, [categories, videos]);

  const chips = useMemo(
    () => [
      { id: 'All', label: 'Semua' },
      ...tree
        .filter((t) => t.count > 0 || selectedCategory === t.main.id)
        .slice(0, 8)
        .map((t) => ({ id: t.main.id, label: t.main.name })),
    ],
    [tree, selectedCategory]
  );

  const filtered = useMemo(() => {
    const results = filterAndSortVideos(videos, {
      type: 'all',
      country: 'Indonesia',
      category: 'All',
      duration: 'All',
      views: 'All',
      promotion: 'All',
      source: 'All',
      dateRange: '30d',
      sortBy: 'trending',
    });
    let list = results;
    if (selectedCategory !== 'All') {
      list = list.filter(
        (v) => v.categoryId === selectedCategory || v.category === selectedCategory
      );
    }
    const sorted = [...list];
    switch (sortBy) {
      case 'views':
        sorted.sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
        break;
      case 'likes':
        sorted.sort((a, b) => (b.likes ?? 0) - (a.likes ?? 0));
        break;
      case 'gmv':
        sorted.sort((a, b) => (b.estimatedGmv ?? 0) - (a.estimatedGmv ?? 0));
        break;
      case 'recent':
        sorted.sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''));
        break;
      default:
        sorted.sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
        break;
    }
    return sorted;
  }, [videos, selectedCategory, sortBy]);

  const visibleCount = page * PAGE_SIZE;
  const visible = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;

  const handleLoadMore = () => {
    setLoadingMore(true);
    // Beri umpan balik singkat lalu naikkan halaman.
    setTimeout(() => {
      setPage((p) => p + 1);
      setLoadingMore(false);
    }, 180);
  };

  const resetFilters = () => {
    setSelectedCategory('All');
    setSortBy('trending');
    setPage(1);
  };

  return (
    <div className="mx-auto max-w-[1200px] space-y-5">
      {/* PageHeading (tengah) */}
      <section className="w-full pt-3 pb-6 flex flex-col items-center text-center">
        <h1 className="text-[28px] leading-9 font-bold tracking-[-0.5px] text-on-canvas text-balance">
          Jelajahi konten jualan yang sedang tren di TikTok
        </h1>
        <p className="text-sm text-on-surface-muted mt-1.5 max-w-xl">
          Saring kategori, urutkan, dan simpan video favorit Anda — atau buka
          filter lengkap di halaman Konten Trending.
        </p>
      </section>

      {/* Chip kategori + kontrol */}
      <section
        aria-label="Filter kategori konten"
        className="flex flex-wrap items-center gap-2"
      >
        <div className="flex flex-wrap items-center gap-1.5 min-w-0 flex-1">
          {chips.map((chip) => {
            const active = selectedCategory === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  setSelectedCategory(chip.id);
                  setPage(1);
                }}
                className={`rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors duration-150 ${
                  active
                    ? 'border-promo/40 bg-promo-container text-promo'
                    : 'border-border-subtle bg-surface text-on-surface-muted hover:bg-surface-hover hover:text-on-surface'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
          {(selectedCategory !== 'All' || sortBy !== 'trending') && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12px] font-medium text-on-surface-muted hover:text-error transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Reset
            </button>
          )}
        </div>
        <div className="relative">
          <SlidersHorizontal
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-on-surface-muted"
            aria-hidden
          />
          <select
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as FeedSort);
              setPage(1);
            }}
            aria-label="Urutkan konten"
            className="h-9 appearance-none rounded-lg border border-border-subtle bg-surface pl-8 pr-7 text-[12px] font-medium text-on-surface focus:outline-none focus:border-promo cursor-pointer"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-on-surface-muted"
            aria-hidden
          />
        </div>
      </section>

      {/* Grid video */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-border-subtle bg-surface p-10 text-center space-y-3">
          <p className="text-sm font-medium text-on-surface">
            Tidak ada konten yang cocok
          </p>
          <p className="text-[13px] text-on-surface-muted">
            Reset filter atau buka halaman Konten Trending untuk filter lengkap.
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 rounded-lg bg-surface-elevated border border-border-subtle px-3 py-2 text-[12px] font-medium text-on-surface hover:bg-surface-hover transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              Reset filter
            </button>
            <button
              type="button"
              onClick={() => navigateTo('trending-content')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary text-on-primary px-3 py-2 text-[12px] font-semibold hover:opacity-90 transition-opacity"
            >
              Filter Lanjutan
            </button>
          </div>
        </div>
      ) : (
        <>
          <p className="text-[11px] text-on-surface-muted tabular-nums">
            Menampilkan {visible.length} dari {filtered.length} konten
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 min-[900px]:grid-cols-4 min-[1100px]:grid-cols-6 gap-x-4 gap-y-5">
            {visible.map((video) => (
              <VideoCard key={video.id} video={video} />
            ))}
          </div>
          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="inline-flex items-center gap-2 rounded-lg bg-surface-elevated border border-border-subtle px-5 py-2.5 text-[13px] font-medium text-on-surface hover:bg-surface-hover transition-colors disabled:opacity-60"
              >
                {loadingMore && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                Muat lebih banyak
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
