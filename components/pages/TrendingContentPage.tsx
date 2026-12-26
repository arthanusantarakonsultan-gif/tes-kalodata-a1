'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Search, TrendingUp } from 'lucide-react';
import { filterAndSortVideos } from '@/lib/research-logic';
import type { CategoryNode, ContentFilterState } from '@/lib/types';
import { useWorkspace } from '../WorkspaceProvider';
import { VideoCard } from '../VideoCard';
import {
  EmptyState,
  FilterChipBar,
  LoadMoreButton,
  MobileFilterSheet,
  MobileFilterTrigger,
  PageHeading,
  ResultSummary,
  UnderlineTabs,
  type FilterDef,
  type FilterOption,
  type MobileSheetField,
} from '../ui/WorkspaceUI';

const INITIAL_CONTENT_FILTERS: ContentFilterState = {
  type: 'all',
  country: 'Indonesia',
  category: 'All',
  duration: 'All',
  views: 'All',
  promotion: 'All',
  source: 'All',
  dateRange: '30d',
  sortBy: 'trending',
};

const PAGE_SIZE = 24;

const SORT_LABELS: Record<ContentFilterState['sortBy'], string> = {
  trending: 'Trending',
  most_viewed: 'Tayangan Tertinggi',
  highest_gmv: 'GMV Tertinggi',
  most_liked: 'Suka Terbanyak',
  newest: 'Terbaru',
};

const DURATION_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Durasi' },
  { value: 'under_15', label: '<15 dtk' },
  { value: '15_30', label: '15-30 dtk' },
  { value: '30_60', label: '31-60 dtk' },
  { value: 'over_60', label: '>60 dtk' },
];

const VIEWS_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Jumlah tayangan' },
  { value: '100k_plus', label: '>100 rb' },
  { value: '500k_plus', label: '>500 rb' },
  { value: '1m_plus', label: '>1 jt' },
];

const PROMO_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Promosi' },
  { value: 'ad', label: 'Iklan' },
  { value: 'ai', label: 'AI' },
  { value: 'organic', label: 'Organik' },
];

const SOURCE_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Sumber' },
  { value: 'Kreator Affiliate', label: 'Kreator Affiliate' },
  { value: 'Official Brand', label: 'Official Brand' },
  { value: 'TikTok Shop Live', label: 'TikTok Shop Live' },
];

const DATE_OPTIONS: FilterOption[] = [
  { value: '30d', label: '30 hari terakhir' },
  { value: '14d', label: '14 hari terakhir' },
  { value: '7d', label: '7 hari terakhir' },
];

function buildCategoryTree(categories: CategoryNode[]) {
  const roots = categories
    .filter((c) => c.parentId === null && c.isActive && c.status === 'active')
    .sort((a, b) => a.sortOrder - b.sortOrder);
  return roots.map((root) => ({
    main: root,
    subs: categories
      .filter((c) => c.parentId === root.id && c.isActive && c.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder),
  }));
}

export function TrendingContentPage() {
  const { videos, categories } = useWorkspace();
  const [filters, setFilters] = useState<ContentFilterState>(INITIAL_CONTENT_FILTERS);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  const tree = useMemo(() => buildCategoryTree(categories), [categories]);
  const categoryById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories]
  );

  const countsByCategory = useMemo(() => {
    const counts = new Map<string, number>();
    for (const video of videos) {
      if (video.categoryId) counts.set(video.categoryId, (counts.get(video.categoryId) ?? 0) + 1);
      else if (video.category) {
        const node = categories.find((c) => c.name === video.category);
        if (node) counts.set(node.id, (counts.get(node.id) ?? 0) + 1);
      }
    }
    return counts;
  }, [videos, categories]);

  const visibleTree = useMemo(
    () =>
      showAllCategories
        ? tree
        : tree.filter((group) => (countsByCategory.get(group.main.id) ?? 0) > 0),
    [tree, countsByCategory, showAllCategories]
  );

  // Filter efektif: pilihan kategori/subkategori yang tidak lagi valid (kategori
  // dihapus/digabung/dipindah via SSE) dibersihkan secara turunan — tanpa efek.
  const effectiveFilters = useMemo(() => {
    if (categories.length === 0) return filters;
    let next = filters;
    if (
      next.subcategoryId &&
      !categories.some(
        (c) => c.id === next.subcategoryId && c.parentId === next.categoryId
      )
    ) {
      next = { ...next, subcategory: undefined, subcategoryId: undefined };
    }
    if (next.categoryId && !categories.some((c) => c.id === next.categoryId)) {
      next = {
        ...next,
        category: 'All',
        categoryId: undefined,
        subcategory: undefined,
        subcategoryId: undefined,
      };
    }
    return next;
  }, [filters, categories]);

  const selectedMain = effectiveFilters.categoryId
    ? categoryById.get(effectiveFilters.categoryId) ?? null
    : null;
  const selectedSub = effectiveFilters.subcategoryId
    ? categoryById.get(effectiveFilters.subcategoryId) ?? null
    : null;

  // Sinkronkan pilihan kategori ke URL agar bisa dibagikan / di-refresh.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const catSlug = params.get('cat');
    const subSlug = params.get('sub');
    if (!catSlug && !subSlug) return;
    const main = categories.find(
      (c) => c.parentId === null && (c.slug === catSlug || c.id === catSlug)
    );
    let sub: CategoryNode | undefined;
    if (subSlug) {
      sub = categories.find(
        (c) =>
          c.parentId !== null &&
          c.slug === subSlug &&
          (!main || c.parentId === main.id)
      );
      if (!sub && main) {
        sub = categories.find(
          (c) => c.parentId === main.id && (c.slug === subSlug || c.id === subSlug)
        );
      }
    }
    const timer = setTimeout(() => {
      setFilters((prev) => ({
        ...prev,
        category: main?.name ?? prev.category,
        categoryId: main?.id,
        subcategory: sub?.name,
        subcategoryId: sub?.id,
      }));
    }, 0);
    return () => clearTimeout(timer);
  }, [categories]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams();
    if (selectedMain) params.set('cat', selectedMain.slug);
    if (selectedSub) params.set('sub', selectedSub.slug);
    const query = params.toString();
    const next = query ? `${window.location.pathname}?${query}` : window.location.pathname;
    window.history.replaceState(null, '', next);
  }, [selectedMain, selectedSub]);

  const filteredVideos = useMemo(() => {
    const base = filterAndSortVideos(videos, effectiveFilters);
    const query = search.trim().toLowerCase();
    if (!query) return base;
    // Pencarian ringan di sisi klien (caption, creator, product id terkait).
    return base.filter(
      (v) =>
        v.caption.toLowerCase().includes(query) ||
        v.creatorHandle.toLowerCase().includes(query) ||
        (v.productId && v.productId.toLowerCase().includes(query))
    );
  }, [videos, effectiveFilters, search]);

  // Reset jumlah tampilan saat filter berubah (pola derive-state saat render).
  const filterKey = JSON.stringify(effectiveFilters) + search;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setVisibleCount(PAGE_SIZE);
  }

  const pageVideos = filteredVideos.slice(0, visibleCount);

  const updateFilter = <K extends keyof ContentFilterState>(
    key: K,
    value: ContentFilterState[K]
  ) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const chooseMain = (node: CategoryNode | null) => {
    setFilters((prev) => ({
      ...prev,
      category: node?.name ?? 'All',
      categoryId: node?.id,
      subcategory: undefined,
      subcategoryId: undefined,
    }));
  };

  const chooseSub = (node: CategoryNode | null) => {
    setFilters((prev) => ({
      ...prev,
      subcategory: node?.name,
      subcategoryId: node?.id,
    }));
  };

  const resetFilters = () => {
    setSearch('');
    setFilters(INITIAL_CONTENT_FILTERS);
    setShowAllCategories(false);
  };

  const subOptions: FilterOption[] = useMemo(() => {
    const subs = selectedMain
      ? categories
          .filter((c) => c.parentId === selectedMain.id && c.isActive && c.status === 'active')
          .sort((a, b) => a.sortOrder - b.sortOrder)
      : [];
    const options: FilterOption[] = [{ value: '', label: 'Semua Sub Kategori' }];
    for (const sub of subs) {
      options.push({ value: sub.id, label: sub.name });
    }
    return options;
  }, [selectedMain, categories]);

  const mainOptions: FilterOption[] = useMemo(() => {
    const options: FilterOption[] = [{ value: '', label: 'Main Kategori' }];
    for (const group of visibleTree) {
      options.push({
        value: group.main.id,
        label: group.main.name,
        hint: `${countsByCategory.get(group.main.id) ?? 0} konten`,
      });
    }
    return options;
  }, [visibleTree, countsByCategory]);

  const activeFilterCount =
    (filters.type !== 'all' ? 1 : 0) +
    (selectedMain ? 1 : 0) +
    (selectedSub ? 1 : 0) +
    (filters.duration !== 'All' ? 1 : 0) +
    (filters.views !== 'All' ? 1 : 0) +
    (filters.promotion !== 'All' ? 1 : 0) +
    (filters.source !== 'All' ? 1 : 0) +
    (filters.dateRange !== '30d' ? 1 : 0);

  const chipFilters: FilterDef[] = [
    {
      id: 'country',
      label: 'Indonesia',
      active: false,
      options: [{ value: 'Indonesia', label: 'Indonesia' }],
      onSelect: () => undefined,
    },
    {
      id: 'mainCategory',
      label: selectedMain ? selectedMain.name : 'Main Kategori',
      active: Boolean(selectedMain),
      options: mainOptions,
      onSelect: (value) =>
        chooseMain(value ? (categoryById.get(value) ?? null) : null),
    },
    ...(selectedMain
      ? [
          {
            id: 'subCategory',
            label: selectedSub ? selectedSub.name : 'Sub Kategori',
            active: Boolean(selectedSub),
            options: subOptions,
            onSelect: (value: string) =>
              chooseSub(value ? (categoryById.get(value) ?? null) : null),
          },
        ]
      : []),
    {
      id: 'sortBy',
      label: SORT_LABELS[filters.sortBy],
      active: filters.sortBy !== 'trending',
      options: [
        { value: 'trending', label: 'Trending' },
        { value: 'most_viewed', label: 'Tayangan Tertinggi' },
        { value: 'highest_gmv', label: 'GMV Tertinggi' },
        { value: 'most_liked', label: 'Suka Terbanyak' },
        { value: 'newest', label: 'Terbaru' },
      ],
      onSelect: (value) => updateFilter('sortBy', value as ContentFilterState['sortBy']),
    },
    {
      id: 'duration',
      label: DURATION_OPTIONS.find((o) => o.value === filters.duration)?.label ?? 'Durasi',
      active: filters.duration !== 'All',
      options: DURATION_OPTIONS,
      onSelect: (value) => updateFilter('duration', value),
    },
    {
      id: 'views',
      label: VIEWS_OPTIONS.find((o) => o.value === filters.views)?.label ?? 'Jumlah tayangan',
      active: filters.views !== 'All',
      options: VIEWS_OPTIONS,
      onSelect: (value) => updateFilter('views', value),
    },
    {
      id: 'promo',
      label: PROMO_OPTIONS.find((o) => o.value === filters.promotion)?.label ?? 'Promosi',
      active: filters.promotion !== 'All',
      options: PROMO_OPTIONS,
      onSelect: (value) => updateFilter('promotion', value),
    },
    {
      id: 'source',
      label: SOURCE_OPTIONS.find((o) => o.value === filters.source)?.label ?? 'Sumber',
      active: filters.source !== 'All',
      options: SOURCE_OPTIONS,
      onSelect: (value) => updateFilter('source', value),
    },
    {
      id: 'date',
      label: `Periode: ${DATE_OPTIONS.find((o) => o.value === filters.dateRange)?.label ?? '30 hari terakhir'}`,
      active: filters.dateRange !== '30d',
      options: DATE_OPTIONS,
      onSelect: (value) => updateFilter('dateRange', value),
    },
  ];

  const mobileSheetFields: MobileSheetField[] = [
    {
      id: 'm-type',
      label: 'Jenis konten',
      options: [
        { value: 'all', label: 'Semua' },
        { value: 'videos', label: 'Video' },
        { value: 'photos', label: 'Foto' },
      ],
      value: filters.type,
      onSelect: (value) => updateFilter('type', value as ContentFilterState['type']),
    },
    {
      id: 'm-main',
      label: 'Kategori utama',
      options: mainOptions,
      value: effectiveFilters.categoryId ?? '',
      onSelect: (value) => chooseMain(value ? (categoryById.get(value) ?? null) : null),
    },
    ...(selectedMain
      ? [
          {
            id: 'm-sub',
            label: 'Sub kategori',
            options: subOptions,
            value: effectiveFilters.subcategoryId ?? '',
            onSelect: (value: string) =>
              chooseSub(value ? (categoryById.get(value) ?? null) : null),
          },
        ]
      : []),
    {
      id: 'm-duration',
      label: 'Durasi',
      options: DURATION_OPTIONS,
      value: filters.duration,
      onSelect: (value) => updateFilter('duration', value),
    },
    {
      id: 'm-views',
      label: 'Jumlah tayangan',
      options: VIEWS_OPTIONS,
      value: filters.views,
      onSelect: (value) => updateFilter('views', value),
    },
    {
      id: 'm-promo',
      label: 'Promosi',
      options: PROMO_OPTIONS,
      value: filters.promotion,
      onSelect: (value) => updateFilter('promotion', value),
    },
    {
      id: 'm-source',
      label: 'Sumber',
      options: SOURCE_OPTIONS,
      value: filters.source,
      onSelect: (value) => updateFilter('source', value),
    },
    {
      id: 'm-date',
      label: 'Periode',
      options: DATE_OPTIONS,
      value: filters.dateRange,
      onSelect: (value) => updateFilter('dateRange', value),
    },
    {
      id: 'm-sort',
      label: 'Urutan',
      options: [
        { value: 'trending', label: 'Trending' },
        { value: 'most_viewed', label: 'Tayangan Tertinggi' },
        { value: 'highest_gmv', label: 'GMV Tertinggi' },
        { value: 'most_liked', label: 'Suka Terbanyak' },
        { value: 'newest', label: 'Terbaru' },
      ],
      value: filters.sortBy,
      onSelect: (value) => updateFilter('sortBy', value as ContentFilterState['sortBy']),
    },
  ];

  return (
    <div className="mx-auto max-w-[1440px] w-full flex flex-col">
      {/* PageHeading (tengah) */}
      <PageHeading
        title="Jelajahi konten jualan yang sedang tren di TikTok"
        icon={<TrendingUp className="w-5 h-5" />}
      />

      {/* Toolbar: ContentTabs + pencarian + FilterBar */}
      <section
        aria-label="Filter dan navigasi konten"
        className="w-full flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-5 border-b border-border-subtle"
      >
        <UnderlineTabs
          ariaLabel="Jenis konten"
          items={[
            { id: 'all', label: 'Semua' },
            { id: 'videos', label: 'Video' },
            { id: 'photos', label: 'Foto' },
          ]}
          active={filters.type}
          onChange={(id) => updateFilter('type', id)}
        />

        {/* Pencarian */}
        <div className="flex md:hidden relative items-center">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-on-surface-muted" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Cari caption, creator, atau Product ID"
            placeholder="Cari caption, creator, atau Product ID..."
            className="w-full h-9 pl-8 pr-3 rounded-lg bg-surface border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
          />
        </div>

        <div className="hidden md:flex flex-1 max-w-xs lg:max-w-[240px]">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-on-surface-muted" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Cari caption, creator, atau Product ID"
              placeholder="Cari caption, creator, atau ID..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-surface border border-border-subtle text-[12px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
            />
          </div>
        </div>

        <FilterChipBar filters={chipFilters} onReset={activeFilterCount > 0 ? resetFilters : undefined} />
        <MobileFilterTrigger
          activeCount={activeFilterCount}
          onOpen={() => setMobileSheetOpen(true)}
          onReset={resetFilters}
        />
      </section>

      {/* Ringkasan hasil */}
      <ResultSummary
        summary={
          filteredVideos.length === 0
            ? videos.length === 0
              ? 'Memuat konten...'
              : 'Tidak ada konten yang cocok'
            : `Menampilkan ${pageVideos.length} dari ${filteredVideos.length} konten`
        }
        sortSummary={SORT_LABELS[filters.sortBy]}
      />

      {/* VideoGrid 6/4/3/2 */}
      <main className="w-full flex-1">
        {filteredVideos.length === 0 ? (
          videos.length === 0 ? (
            <div className="py-12 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <span className="w-10 h-10 rounded-full border-2 border-border-subtle border-t-promo animate-spin" />
                <p className="text-[13px] text-on-surface-muted">Memuat konten trending...</p>
              </div>
            </div>
          ) : (
            <EmptyState
              title="Tidak ada konten yang cocok"
              description="Coba ubah atau reset filter untuk melihat video jualan yang sedang tren lainnya."
              actionLabel="Reset filter"
              onAction={resetFilters}
            />
          )
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 min-[900px]:grid-cols-4 min-[1100px]:grid-cols-6 gap-x-4 gap-y-5">
              {pageVideos.map((video) => (
                <VideoCard key={video.id} video={video} />
              ))}
            </div>
            <LoadMoreButton
              visible={visibleCount < filteredVideos.length}
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            />
          </>
        )}
      </main>

      <MobileFilterSheet
        open={mobileSheetOpen}
        title="Filter konten"
        fields={mobileSheetFields}
        onClose={() => setMobileSheetOpen(false)}
        onReset={resetFilters}
        onApply={() => setMobileSheetOpen(false)}
      />
    </div>
  );
}
