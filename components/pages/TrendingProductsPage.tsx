'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Package } from 'lucide-react';
import { filterAndSortProducts } from '@/lib/research-logic';
import type { ProductFilterState, ProductSortOption } from '@/lib/types';
import { useWorkspace } from '../WorkspaceProvider';
import { ProductCard } from '../ProductCard';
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

const INITIAL_PRODUCT_FILTERS: ProductFilterState = {
  country: 'Indonesia',
  category: 'All Products',
  subcategory: 'All',
  priceRange: 'All',
  unitsSold: 'All',
  productViews: 'All',
  commission: 'All',
  salesGrowth: 'All',
  dateRange: '30d',
  sortBy: 'trending',
  searchQuery: '',
};

const PAGE_SIZE = 24;

const SORT_LABELS: Record<ProductSortOption, string> = {
  trending: 'Trending',
  best_selling: 'Terjual Terbanyak',
  most_viewed: 'Tayangan Tertinggi',
  fastest_growing: 'Tercepat Naik',
  highest_commission: 'Komisi Tertinggi',
  highest_gmv: 'GMV Tertinggi',
  recently_added: 'Terbaru',
};

const PRICE_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Harga Jual' },
  { value: 'under_50k', label: '< Rp 50.000' },
  { value: '50k_150k', label: 'Rp 50.000 – Rp 150.000' },
  { value: '150k_300k', label: 'Rp 150.000 – Rp 300.000' },
  { value: 'over_300k', label: '> Rp 300.000' },
];

const UNITS_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Terjual 7 Hari' },
  { value: '1k_plus', label: '1 rb+ unit' },
  { value: '5k_plus', label: '5 rb+ unit' },
  { value: '10k_plus', label: '10 rb+ unit' },
];

const VIEWS_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Tayangan' },
  { value: '100k_plus', label: '>100 rb' },
  { value: '500k_plus', label: '>500 rb' },
  { value: '1m_plus', label: '>1 jt' },
];

const COMMISSION_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Komisi Affiliate' },
  { value: '5_plus', label: '≥ 5%' },
  { value: '10_plus', label: '≥ 10%' },
  { value: '15_plus', label: '≥ 15%' },
];

const GROWTH_OPTIONS: FilterOption[] = [
  { value: 'All', label: 'Pertumbuhan' },
  { value: 'positive', label: 'Positif' },
  { value: '20_plus', label: '≥ +20%' },
  { value: '50_plus', label: '≥ +50%' },
];

const DATE_OPTIONS: FilterOption[] = [
  { value: '30d', label: '30 hari terakhir' },
  { value: '14d', label: '14 hari terakhir' },
  { value: '7d', label: '7 hari terakhir' },
];

type ProductTab = 'all' | 'high-comm';

export function TrendingProductsPage() {
  const { products, categories } = useWorkspace();
  const [filters, setFilters] = useState<ProductFilterState>(
    INITIAL_PRODUCT_FILTERS
  );
  const [tab, setTab] = useState<ProductTab>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const categoryTree = useMemo(
    () =>
      categories
        .filter((c) => c.parentId === null && c.isActive && c.status === 'active')
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((main) => ({
          main,
          subs: categories
            .filter((c) => c.parentId === main.id && c.isActive && c.status === 'active')
            .sort((a, b) => a.sortOrder - b.sortOrder),
        })),
    [categories]
  );

  const countsByCategory = useMemo(() => {
    const map = new Map<string, number>();
    for (const product of products) {
      if (product.categoryId) {
        map.set(product.categoryId, (map.get(product.categoryId) ?? 0) + 1);
      } else {
        const node = categories.find((c) => c.name === product.category);
        if (node) map.set(node.id, (map.get(node.id) ?? 0) + 1);
      }
    }
    return map;
  }, [products, categories]);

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
      next = { ...next, subcategory: 'All', subcategoryId: undefined };
    }
    if (next.categoryId && !categories.some((c) => c.id === next.categoryId)) {
      next = {
        ...next,
        category: 'All Products',
        categoryId: undefined,
        subcategory: 'All',
        subcategoryId: undefined,
      };
    }
    return next;
  }, [filters, categories]);

  const selectedMain = effectiveFilters.categoryId
    ? categories.find((c) => c.id === effectiveFilters.categoryId) ?? null
    : null;
  const selectedSub = effectiveFilters.subcategoryId
    ? categories.find((c) => c.id === effectiveFilters.subcategoryId) ?? null
    : null;

  const availableSubcategories = useMemo(
    () =>
      selectedMain
        ? categories.filter(
            (c) => c.parentId === selectedMain.id && c.isActive && c.status === 'active'
          )
        : [],
    [categories, selectedMain]
  );

  const filteredProducts = useMemo(() => {
    const base = filterAndSortProducts(products, effectiveFilters);
    if (tab === 'high-comm') {
      return base.filter((p) => (p.commission ?? 0) >= 15);
    }
    return base;
  }, [products, effectiveFilters, tab]);

  // Reset jumlah tampilan saat filter berubah (pola derive-state saat render).
  const filterKey = JSON.stringify(effectiveFilters) + tab;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setVisibleCount(PAGE_SIZE);
  }

  const pageProducts = filteredProducts.slice(0, visibleCount);

  const updateFilter = <K extends keyof ProductFilterState>(
    key: K,
    value: ProductFilterState[K]
  ) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      ...(key === 'category'
        ? { subcategory: 'All', subcategoryId: undefined }
        : {}),
    }));
  };

  const resetFilters = () => {
    setFilters(INITIAL_PRODUCT_FILTERS);
    setTab('all');
  };

  const chooseMain = (mainId: string | null) => {
    const main = mainId ? categories.find((c) => c.id === mainId) ?? null : null;
    setFilters((prev) => ({
      ...prev,
      category: main?.name ?? 'All Products',
      categoryId: main?.id,
      subcategory: 'All',
      subcategoryId: undefined,
    }));
  };

  const chooseSub = (subId: string | null) => {
    const sub = subId ? categories.find((c) => c.id === subId) ?? null : null;
    setFilters((prev) => ({
      ...prev,
      subcategory: sub?.name ?? 'All',
      subcategoryId: sub?.id,
    }));
  };

  const mainOptions: FilterOption[] = useMemo(() => {
    const options: FilterOption[] = [{ value: '', label: 'Main Kategori' }];
    for (const group of categoryTree) {
      options.push({
        value: group.main.id,
        label: group.main.name,
        hint: `${countsByCategory.get(group.main.id) ?? 0} produk`,
      });
    }
    return options;
  }, [categoryTree, countsByCategory]);

  const subOptions: FilterOption[] = useMemo(() => {
    const options: FilterOption[] = [{ value: '', label: 'Semua Sub Kategori' }];
    for (const sub of availableSubcategories) {
      options.push({ value: sub.id, label: sub.name });
    }
    return options;
  }, [availableSubcategories]);

  const activeFilterCount =
    (tab !== 'all' ? 1 : 0) +
    (effectiveFilters.categoryId ? 1 : 0) +
    (effectiveFilters.subcategoryId ? 1 : 0) +
    (effectiveFilters.searchQuery.trim() !== '' ? 1 : 0) +
    (effectiveFilters.priceRange !== 'All' ? 1 : 0) +
    (effectiveFilters.unitsSold !== 'All' ? 1 : 0) +
    (effectiveFilters.productViews !== 'All' ? 1 : 0) +
    (effectiveFilters.commission !== 'All' ? 1 : 0) +
    (effectiveFilters.salesGrowth !== 'All' ? 1 : 0) +
    (effectiveFilters.dateRange !== '30d' ? 1 : 0);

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
      onSelect: (value) => chooseMain(value || null),
    },
    ...(selectedMain
      ? [
          {
            id: 'subCategory',
            label: selectedSub ? selectedSub.name : 'Sub Kategori',
            active: Boolean(selectedSub),
            options: subOptions,
            onSelect: (value: string) => chooseSub(value || null),
          },
        ]
      : []),
    {
      id: 'sortBy',
      label: SORT_LABELS[filters.sortBy],
      active: filters.sortBy !== 'trending',
      options: (Object.keys(SORT_LABELS) as ProductSortOption[]).map((key) => ({
        value: key,
        label: SORT_LABELS[key],
      })),
      onSelect: (value) => updateFilter('sortBy', value as ProductSortOption),
    },
    {
      id: 'price',
      label: PRICE_OPTIONS.find((o) => o.value === filters.priceRange)?.label ?? 'Harga Jual',
      active: filters.priceRange !== 'All',
      options: PRICE_OPTIONS,
      onSelect: (value) => updateFilter('priceRange', value),
    },
    {
      id: 'units',
      label: UNITS_OPTIONS.find((o) => o.value === filters.unitsSold)?.label ?? 'Terjual 7 Hari',
      active: filters.unitsSold !== 'All',
      options: UNITS_OPTIONS,
      onSelect: (value) => updateFilter('unitsSold', value),
    },
    {
      id: 'views',
      label: VIEWS_OPTIONS.find((o) => o.value === filters.productViews)?.label ?? 'Tayangan',
      active: filters.productViews !== 'All',
      options: VIEWS_OPTIONS,
      onSelect: (value) => updateFilter('productViews', value),
    },
    {
      id: 'commission',
      label:
        COMMISSION_OPTIONS.find((o) => o.value === filters.commission)?.label ??
        'Komisi Affiliate',
      active: filters.commission !== 'All',
      options: COMMISSION_OPTIONS,
      onSelect: (value) => updateFilter('commission', value),
    },
    {
      id: 'growth',
      label: GROWTH_OPTIONS.find((o) => o.value === filters.salesGrowth)?.label ?? 'Pertumbuhan',
      active: filters.salesGrowth !== 'All',
      options: GROWTH_OPTIONS,
      onSelect: (value) => updateFilter('salesGrowth', value),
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
      id: 'm-search',
      label: 'Cari produk',
      options: [],
      value: effectiveFilters.searchQuery,
      onSelect: () => undefined,
    },
    {
      id: 'm-main',
      label: 'Kategori utama',
      options: mainOptions,
      value: effectiveFilters.categoryId ?? '',
      onSelect: (value) => chooseMain(value || null),
    },
    ...(selectedMain
      ? [
          {
            id: 'm-sub',
            label: 'Sub kategori',
            options: subOptions,
            value: effectiveFilters.subcategoryId ?? '',
            onSelect: (value: string) => chooseSub(value || null),
          },
        ]
      : []),
    {
      id: 'm-price',
      label: 'Harga jual',
      options: PRICE_OPTIONS,
      value: filters.priceRange,
      onSelect: (value) => updateFilter('priceRange', value),
    },
    {
      id: 'm-units',
      label: 'Terjual 7 hari',
      options: UNITS_OPTIONS,
      value: filters.unitsSold,
      onSelect: (value) => updateFilter('unitsSold', value),
    },
    {
      id: 'm-views',
      label: 'Tayangan',
      options: VIEWS_OPTIONS,
      value: filters.productViews,
      onSelect: (value) => updateFilter('productViews', value),
    },
    {
      id: 'm-commission',
      label: 'Komisi affiliate',
      options: COMMISSION_OPTIONS,
      value: filters.commission,
      onSelect: (value) => updateFilter('commission', value),
    },
    {
      id: 'm-growth',
      label: 'Pertumbuhan',
      options: GROWTH_OPTIONS,
      value: filters.salesGrowth,
      onSelect: (value) => updateFilter('salesGrowth', value),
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
      options: (Object.keys(SORT_LABELS) as ProductSortOption[]).map((key) => ({
        value: key,
        label: SORT_LABELS[key],
      })),
      value: filters.sortBy,
      onSelect: (value) => updateFilter('sortBy', value as ProductSortOption),
    },
  ];

  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  return (
    <div className="mx-auto max-w-[1440px] w-full flex flex-col">
      {/* PageHeading (tengah) */}
      <PageHeading
        title="Jelajahi produk jualan yang sedang tren di TikTok"
        icon={<Package className="w-5 h-5" />}
      />

      {/* Toolbar: ContentTabs + pencarian + FilterBar */}
      <section
        aria-label="Filter dan navigasi produk"
        className="w-full flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-5 border-b border-border-subtle"
      >
        <UnderlineTabs
          ariaLabel="Jenis produk"
          items={[
            { id: 'all', label: 'Semua' },
            { id: 'high-comm', label: 'Komisi ≥ 15%' },
          ]}
          active={tab}
          onChange={setTab}
        />

        <div className="flex md:hidden relative items-center">
          <input
            type="search"
            value={filters.searchQuery}
            onChange={(e) => updateFilter('searchQuery', e.target.value)}
            aria-label="Cari nama produk atau Product ID"
            placeholder="Cari nama produk atau Product ID..."
            className="w-full h-9 px-3 rounded-lg bg-surface border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
          />
        </div>

        <div className="hidden md:flex flex-1 max-w-xs lg:max-w-[240px]">
          <input
            type="search"
            value={filters.searchQuery}
            onChange={(e) => updateFilter('searchQuery', e.target.value)}
            aria-label="Cari nama produk atau Product ID"
            placeholder="Cari nama produk atau Product ID..."
            className="w-full h-9 px-3 rounded-lg bg-surface border border-border-subtle text-[12px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
          />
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
          filteredProducts.length === 0
            ? products.length === 0
              ? 'Memuat produk...'
              : 'Tidak ada produk yang cocok'
            : `Menampilkan ${pageProducts.length} dari ${filteredProducts.length} produk`
        }
        sortSummary={SORT_LABELS[filters.sortBy]}
      />

      {/* ProductGrid 6/4/3/2 */}
      <main className="w-full flex-1">
        {filteredProducts.length === 0 ? (
          products.length === 0 ? (
            <div className="py-12 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <span className="w-10 h-10 rounded-full border-2 border-border-subtle border-t-promo animate-spin" />
                <p className="text-[13px] text-on-surface-muted">Memuat produk trending...</p>
              </div>
            </div>
          ) : (
            <EmptyState
              title="Tidak ada produk yang cocok"
              description="Coba ubah atau reset filter untuk melihat produk jualan yang sedang tren lainnya."
              actionLabel="Reset filter"
              onAction={resetFilters}
            />
          )
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 min-[900px]:grid-cols-4 min-[1100px]:grid-cols-6 gap-x-4 gap-y-5">
              {pageProducts.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
            <LoadMoreButton
              visible={visibleCount < filteredProducts.length}
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            />
          </>
        )}
      </main>

      <MobileFilterSheet
        open={mobileSheetOpen}
        title="Filter produk"
        fields={mobileSheetFields}
        onClose={() => setMobileSheetOpen(false)}
        onReset={resetFilters}
        onApply={() => setMobileSheetOpen(false)}
      />
    </div>
  );
}
