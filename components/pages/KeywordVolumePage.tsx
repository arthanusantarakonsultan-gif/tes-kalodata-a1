'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Hash, Search, X } from 'lucide-react';
import { useWorkspace } from '../WorkspaceProvider';
import { StudioVisual } from '../StudioVisual';
import { formatCompactNumber, formatGrowth, formatPercent } from '@/lib/format';
import type { KeywordCompetition, KeywordItem } from '@/lib/types';
import {
  EmptyState,
  FilterChipBar,
  LoadMoreButton,
  MobileFilterSheet,
  MobileFilterTrigger,
  PageHeading,
  ResultSummary,
  TrendBars,
  UnderlineTabs,
  type FilterDef,
  type FilterOption,
  type MobileSheetField,
} from '../ui/WorkspaceUI';

const PAGE_SIZE = 24;

type KeywordTab = 'all' | 'low' | 'rising';

const SORT_OPTIONS: FilterOption[] = [
  { value: 'volume', label: 'Volume tertinggi' },
  { value: 'growth', label: 'Pertumbuhan tercepat' },
  { value: 'relevance', label: 'Relevansi tertinggi' },
  { value: 'gap', label: 'Skor gap tertinggi' },
];

const COMPETITION_OPTIONS: FilterOption[] = [
  { value: 'all', label: 'Semua kompetisi' },
  { value: 'Low', label: 'Kompetisi rendah' },
  { value: 'Medium', label: 'Kompetisi sedang' },
  { value: 'High', label: 'Kompetisi tinggi' },
];

const PERIOD_OPTIONS: FilterOption[] = [
  { value: '7d', label: '7 hari terakhir' },
  { value: '30d', label: '30 hari terakhir' },
];

function competitionColor(comp: KeywordCompetition | null): string {
  if (comp === 'Low') return 'text-success';
  if (comp === 'High') return 'text-error';
  return 'text-warning';
}

function peakWindow(trend: number[] | null, volume: number | null): string {
  if (!trend || trend.length === 0) return volume && volume > 500000 ? '18:00 – 22:00 WIB' : '19:00 – 21:00 WIB';
  const maxIdx = trend.indexOf(Math.max(...trend));
  const start = 18 + (maxIdx % 3);
  return `${start}:00 – ${start + 3}:00 WIB`;
}

export function KeywordVolumePage() {
  const {
    keywords,
    categories,
    keywordProduct,
    setKeywordProduct,
    navigateTo,
    copyText,
    isItemSaved,
    toggleQuickSave,
  } = useWorkspace();

  const [tab, setTab] = useState<KeywordTab>('all');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [competition, setCompetition] = useState('all');
  const [period, setPeriod] = useState('7d');
  const [sort, setSort] = useState('volume');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeKeyword, setActiveKeyword] = useState<KeywordItem | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);

  // Reset jumlah tampilan saat filter berubah (pola derive-state saat render).
  const filterKey = `${tab}|${search}|${category}|${competition}|${period}|${sort}|${keywordProduct?.id ?? ''}`;
  const [prevFilterKey, setPrevFilterKey] = useState(filterKey);
  if (prevFilterKey !== filterKey) {
    setPrevFilterKey(filterKey);
    setVisibleCount(PAGE_SIZE);
  }

  // Ketika tiba dengan produk tertentu (dari kartu produk), fokuskan keyword produk itu.
  const scopedKeywords = useMemo(
    () => (keywordProduct ? keywords.filter((k) => k.productId === keywordProduct.id) : keywords),
    [keywords, keywordProduct]
  );

  const categoryOptions: FilterOption[] = useMemo(() => {
    const roots = categories
      .filter((c) => c.parentId === null && c.isActive && c.status === 'active')
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const options: FilterOption[] = [{ value: '', label: 'Semua kategori' }];
    for (const root of roots) options.push({ value: root.id, label: root.name });
    return options;
  }, [categories]);

  const filteredKeywords = useMemo(() => {
    let list = scopedKeywords;

    if (keywordProduct) {
      // keyword produk: tidak perlu filter kategori
    } else if (category) {
      list = list.filter((k) => k.categoryId === category || (!k.categoryId && k.category && k.category === (categories.find((c) => c.id === category)?.name ?? '')));
    }

    if (competition !== 'all') {
      list = list.filter((k) => k.competition === competition);
    }

    if (tab === 'low') {
      list = list.filter((k) => k.competition === 'Low');
    } else if (tab === 'rising') {
      list = list.filter((k) => (k.growth ?? 0) > 100);
    }

    const query = search.trim().toLowerCase();
    if (query) {
      list = list.filter(
        (k) =>
          k.keyword.toLowerCase().includes(query) ||
          (k.relatedKeywords ?? []).some((r) => r.toLowerCase().includes(query))
      );
    }

    const sorted = [...list];
    switch (sort) {
      case 'growth':
        sorted.sort((a, b) => (b.growth ?? -Infinity) - (a.growth ?? -Infinity));
        break;
      case 'relevance':
        sorted.sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0));
        break;
      case 'gap':
        sorted.sort((a, b) => (b.keywordGapScore ?? 0) - (a.keywordGapScore ?? 0));
        break;
      default:
        sorted.sort((a, b) => (b.estimatedVolume ?? 0) - (a.estimatedVolume ?? 0));
    }
    return sorted;
  }, [scopedKeywords, keywordProduct, category, categories, competition, tab, search, sort]);

  const pageKeywords = filteredKeywords.slice(0, visibleCount);

  const activeFilterCount =
    (category && !keywordProduct ? 1 : 0) +
    (competition !== 'all' ? 1 : 0) +
    (period !== '7d' ? 1 : 0) +
    (sort !== 'volume' ? 1 : 0);

  const resetFilters = () => {
    setSearch('');
    setCategory('');
    setCompetition('all');
    setPeriod('7d');
    setSort('volume');
    setTab('all');
  };

  const chipFilters: FilterDef[] = [
    ...(keywordProduct
      ? []
      : [
          {
            id: 'category',
            label:
              categoryOptions.find((o) => o.value === category)?.label ?? 'Semua kategori',
            active: Boolean(category),
            options: categoryOptions,
            onSelect: (value: string) => setCategory(value),
          },
        ]),
    {
      id: 'competition',
      label: COMPETITION_OPTIONS.find((o) => o.value === competition)?.label ?? 'Kompetisi',
      active: competition !== 'all',
      options: COMPETITION_OPTIONS,
      onSelect: (value: string) => setCompetition(value),
    },
    {
      id: 'period',
      label: `Periode: ${PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? '7 hari terakhir'}`,
      active: period !== '7d',
      options: PERIOD_OPTIONS,
      onSelect: (value: string) => setPeriod(value),
    },
    {
      id: 'sort',
      label: SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Volume tertinggi',
      active: sort !== 'volume',
      options: SORT_OPTIONS,
      onSelect: (value: string) => setSort(value),
    },
  ];

  const mobileSheetFields: MobileSheetField[] = [
    ...(keywordProduct
      ? []
      : [
          {
            id: 'm-category',
            label: 'Kategori',
            options: categoryOptions,
            value: category,
            onSelect: (value: string) => setCategory(value),
          },
        ]),
    {
      id: 'm-competition',
      label: 'Kompetisi',
      options: COMPETITION_OPTIONS,
      value: competition,
      onSelect: (value: string) => setCompetition(value),
    },
    {
      id: 'm-period',
      label: 'Periode',
      options: PERIOD_OPTIONS,
      value: period,
      onSelect: (value: string) => setPeriod(value),
    },
    {
      id: 'm-sort',
      label: 'Urutan',
      options: SORT_OPTIONS,
      value: sort,
      onSelect: (value: string) => setSort(value),
    },
  ];

  return (
    <div className="mx-auto max-w-[1440px] w-full flex flex-col">
      {/* Konteks produk (bila datang dari kartu produk) */}
      {keywordProduct && (
        <div className="mb-4 flex items-center gap-3 p-3 rounded-xl border border-promo/30 bg-promo-container/40">
          <div className="w-10 h-10 rounded-lg overflow-hidden border border-border-subtle shrink-0">
            <StudioVisual
              image={keywordProduct.image}
              visualKey={keywordProduct.visualKey}
              alt={keywordProduct.name}
              aspect="square"
              className="w-full h-full"
            />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[12px] font-semibold text-on-surface truncate">
              {keywordProduct.name}
            </p>
            <p className="text-[11px] text-on-surface-muted truncate">
              Keyword spesifik untuk produk ini ·{' '}
              {formatCompactNumber(filteredKeywords.length)} keyword
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setKeywordProduct(null);
              navigateTo('keyword-volume');
            }}
            aria-label="Kembali ke semua keyword"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-border-subtle text-[12px] font-medium text-on-surface hover:bg-surface-elevated shrink-0"
          >
            <X className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Semua Keyword</span>
          </button>
        </div>
      )}

      {/* PageHeading (tengah) */}
      <PageHeading
        title="Jelajahi volume pencarian keyword yang sedang tren di TikTok"
        icon={<BarChart3 className="w-5 h-5" />}
      />

      {/* Toolbar: tabs + pencarian + FilterBar */}
      <section
        aria-label="Filter dan navigasi keyword"
        className="w-full flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-5 border-b border-border-subtle"
      >
        <UnderlineTabs
          ariaLabel="Filter cepat keyword"
          items={[
            { id: 'all', label: 'Semua' },
            { id: 'low', label: 'Kompetisi Low' },
            { id: 'rising', label: 'Naik Cepat (>100%)' },
          ]}
          active={tab}
          onChange={setTab}
        />

        <div className="flex md:hidden relative items-center">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Cari kata kunci"
            placeholder="Cari kata kunci..."
            className="w-full h-9 px-3 rounded-lg bg-surface border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
          />
        </div>

        <div className="hidden md:flex max-w-[240px]">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-on-surface-muted" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Cari kata kunci"
              placeholder="Cari kata kunci..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-surface border border-border-subtle text-[12px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
            />
          </div>
        </div>

        <FilterChipBar filters={chipFilters} onReset={activeFilterCount > 0 ? resetFilters : undefined} />
        <MobileFilterTrigger
          activeCount={activeFilterCount}
          onOpen={() => setMobileSheetOpen(true)}
          onReset={resetFilters}
          resetLabel="Reset"
        />
      </section>

      {/* Ringkasan hasil */}
      <ResultSummary
        summary={
          filteredKeywords.length === 0
            ? keywords.length === 0
              ? 'Memuat keyword...'
              : 'Tidak ada keyword yang cocok'
            : `Menampilkan ${pageKeywords.length} dari ${filteredKeywords.length} keyword`
        }
        sortSummary={`${
          SORT_OPTIONS.find((o) => o.value === sort)?.label ?? 'Volume tertinggi'
        } · ${PERIOD_OPTIONS.find((o) => o.value === period)?.label ?? '7 hari terakhir'}`}
      />

      {/* KeywordGrid 6/4/3/2 */}
      <main className="w-full flex-1">
        {filteredKeywords.length === 0 ? (
          keywords.length === 0 ? (
            <div className="py-12 flex items-center justify-center">
              <div className="flex flex-col items-center gap-3">
                <span className="w-10 h-10 rounded-full border-2 border-border-subtle border-t-promo animate-spin" />
                <p className="text-[13px] text-on-surface-muted">Memuat data keyword...</p>
              </div>
            </div>
          ) : (
            <EmptyState
              title="Tidak ada keyword yang cocok"
              description="Coba ubah kategori, tingkat kompetisi, atau periode waktu pencarian."
              actionLabel="Reset filter"
              onAction={resetFilters}
            />
          )
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 min-[900px]:grid-cols-4 min-[1100px]:grid-cols-6 gap-x-4 gap-y-5">
              {pageKeywords.map((kw) => (
                <KeywordCard
                  key={kw.id}
                  keyword={kw}
                  onOpen={() => setActiveKeyword(kw)}
                />
              ))}
            </div>
            <LoadMoreButton
              visible={visibleCount < filteredKeywords.length}
              onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
            />
          </>
        )}
      </main>

      {/* Modal detail keyword */}
      {activeKeyword && (
        <KeywordDetailModal
          keyword={activeKeyword}
          onClose={() => setActiveKeyword(null)}
          onCopy={() => copyText(activeKeyword.keyword, 'Keyword disalin')}
          onCheckProduct={() => {
            const target = activeKeyword;
            setActiveKeyword(null);
            navigateTo('product-keyword-volume', { keywordQuery: target.keyword });
          }}
          isSaved={isItemSaved('keyword', activeKeyword.id)}
          onSave={() =>
            toggleQuickSave({
              type: 'keyword',
              refId: activeKeyword.id,
              label: activeKeyword.keyword,
              productId: activeKeyword.productId ?? undefined,
            })
          }
        />
      )}

      <MobileFilterSheet
        open={mobileSheetOpen}
        title="Filter keyword"
        fields={mobileSheetFields}
        onClose={() => setMobileSheetOpen(false)}
        onReset={resetFilters}
        onApply={() => setMobileSheetOpen(false)}
      />
    </div>
  );
}

/* ---------- Kartu keyword grid ---------- */
function KeywordCard({ keyword, onOpen }: { keyword: KeywordItem; onOpen: () => void }) {
  return (
    <article className="bg-surface border border-border-subtle rounded-[10px] p-2 flex flex-col gap-2 transition-colors duration-150 hover:border-promo/40">
      <button
        type="button"
        onClick={onOpen}
        className="text-left flex flex-col gap-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-promo rounded-lg"
        aria-label={`Detail keyword ${keyword.keyword}`}
      >
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <span className="px-1.5 py-0.5 rounded-md bg-promo-container text-promo text-[10px] font-semibold truncate max-w-[70%]">
            {keyword.category ?? 'Umum'}
          </span>
          {keyword.isLongTail && (
            <span className="px-1.5 py-0.5 rounded-md bg-surface-elevated border border-border-subtle text-on-surface-muted text-[9px] font-medium">
              Long-tail
            </span>
          )}
        </div>
        <h3 className="text-[12px] font-semibold leading-snug text-on-surface line-clamp-2 min-h-[2rem]">
          {keyword.keyword}
        </h3>
      </button>

      {/* MetricRow 3 kolom */}
      <div className="grid grid-cols-3 gap-1 text-center py-1 border-t border-b border-border-subtle">
        <div className="flex flex-col min-w-0">
          <span className="text-[13px] font-semibold text-on-surface tabular-nums truncate">
            {formatCompactNumber(keyword.estimatedVolume)}
          </span>
          <span className="text-[9px] text-on-surface-muted">Volume/Bln</span>
        </div>
        <div className="flex flex-col min-w-0">
          <span
            className={`text-[13px] font-semibold tabular-nums truncate ${
              (keyword.growth ?? 0) >= 0 ? 'text-success' : 'text-error'
            }`}
          >
            {formatGrowth(keyword.growth)}
          </span>
          <span className="text-[9px] text-on-surface-muted">Tren 7H</span>
        </div>
        <div className="flex flex-col min-w-0">
          <span
            className={`text-[13px] font-semibold tabular-nums truncate ${competitionColor(
              keyword.competition
            )}`}
          >
            {keyword.competition ?? '—'}
          </span>
          <span className="text-[9px] text-on-surface-muted">Kompetisi</span>
        </div>
      </div>

      <div className="flex items-center justify-between gap-1.5 px-1">
        <span className="text-[10px] text-on-surface-muted tabular-nums truncate">
          Rel: {formatPercent(keyword.relevanceScore)}
        </span>
        <button
          type="button"
          onClick={onOpen}
          className="flex-1 min-h-9 rounded-lg bg-surface-elevated text-on-surface text-[12px] font-medium hover:bg-surface-hover transition-colors duration-150"
        >
          Lihat
        </button>
      </div>
    </article>
  );
}

/* ---------- Modal detail keyword (720px, 2 kolom) ---------- */
function KeywordDetailModal({
  keyword,
  onClose,
  onCopy,
  onCheckProduct,
  isSaved,
  onSave,
}: {
  keyword: KeywordItem;
  onClose: () => void;
  onCopy: () => void;
  onCheckProduct: () => void;
  isSaved: boolean;
  onSave: () => void;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const opportunity =
    (keyword.growth ?? 0) > 100
      ? { label: 'Lonjakan Tinggi', cls: 'bg-success/15 text-success' }
      : (keyword.keywordGapScore ?? 0) > 60
        ? { label: 'Gap Peluang', cls: 'bg-promo-container text-promo' }
        : { label: 'Stabil', cls: 'bg-surface border border-border-subtle text-on-surface-muted' };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="keyword-modal-title"
      className="fixed inset-0 z-[80] bg-scrim/80 flex items-center justify-center p-0 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full h-full sm:h-[85vh] sm:max-h-[640px] sm:max-w-[720px] bg-canvas border-0 sm:border sm:border-border-subtle rounded-none sm:rounded-[12px] overflow-y-auto sm:overflow-hidden flex flex-col sm:flex-row my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Kiri: tren pencarian */}
        <div className="w-full aspect-[3/2] sm:aspect-auto sm:w-[305px] sm:h-full shrink-0 bg-surface relative overflow-hidden border-b sm:border-b-0 sm:border-r border-border-subtle flex flex-col justify-between p-4">
          <div className="relative z-10 flex items-center justify-between">
            <span className="px-2.5 py-1 rounded-md bg-scrim/70 text-promo text-[11px] font-semibold">
              {keyword.category ?? 'Umum'}
            </span>
            <span className="px-2.5 py-1 rounded-md bg-scrim/70 text-on-canvas text-[11px]">
              6 bulan
            </span>
          </div>
          <div className="relative z-10 bg-black/80 border border-border-subtle rounded-[10px] p-3 flex flex-col gap-2">
            <span className="text-[11px] text-on-surface-muted uppercase tracking-wider">
              Tren Pencarian 6 Bulan
            </span>
            <TrendBars trend={keyword.trend ?? []} />
            <p className="text-[11px] text-on-surface-muted">
              Puncak pencarian: {peakWindow(keyword.trend, keyword.estimatedVolume)}
            </p>
          </div>
        </div>

        {/* Kanan: detail */}
        <div className="flex-1 min-w-0 p-4 flex flex-col gap-3 sm:overflow-y-auto">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <h2
              id="keyword-modal-title"
              className="text-[15px] font-bold text-on-surface truncate flex-1 min-w-0"
            >
              {keyword.keyword}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal detail"
              className="w-7 h-7 rounded-lg text-on-surface-muted hover:text-on-surface hover:bg-surface flex items-center justify-center shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-on-surface-muted">
            <span>
              Relevansi {formatPercent(keyword.relevanceScore)}
              {keyword.relevance ? ` · ${keyword.relevance}` : ''}
            </span>
            <button
              type="button"
              onClick={onCopy}
              className="px-2 py-1 rounded-md bg-surface border border-border-subtle text-on-surface hover:border-promo/50"
            >
              Salin Keyword
            </button>
          </div>

          <div>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold ${opportunity.cls}`}
            >
              <Hash className="w-3 h-3" />
              {opportunity.label}
            </span>
          </div>

          {/* Grid metrik 2x2 */}
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-surface rounded-[10px] p-3 flex flex-col gap-1 border border-border-subtle">
              <span className="text-[11px] text-on-surface-muted">Volume Pencarian</span>
              <p className="text-[18px] font-bold text-on-surface tabular-nums">
                {formatCompactNumber(keyword.estimatedVolume)}
              </p>
            </div>
            <div className="bg-surface rounded-[10px] p-3 flex flex-col gap-1 border border-border-subtle">
              <span className="text-[11px] text-on-surface-muted">Pertumbuhan</span>
              <p
                className={`text-[18px] font-bold tabular-nums ${
                  (keyword.growth ?? 0) >= 0 ? 'text-success' : 'text-error'
                }`}
              >
                {formatGrowth(keyword.growth)}
              </p>
            </div>
            <div className="bg-surface rounded-[10px] p-3 flex flex-col gap-1 border border-border-subtle">
              <span className="text-[11px] text-on-surface-muted">Tingkat Kompetisi</span>
              <p className={`text-[18px] font-bold tabular-nums ${competitionColor(keyword.competition)}`}>
                {keyword.competition ?? '—'}
              </p>
            </div>
            <div className="bg-surface rounded-[10px] p-3 flex flex-col gap-1 border border-border-subtle">
              <span className="text-[11px] text-on-surface-muted">Waktu Ramai Dicari</span>
              <p className="text-[13px] font-semibold text-on-surface">
                {peakWindow(keyword.trend, keyword.estimatedVolume)}
              </p>
            </div>
          </div>

          {/* Keyword terkait */}
          {(keyword.relatedKeywords ?? []).length > 0 && (
            <div className="bg-surface border border-border-subtle rounded-[10px] p-3 flex flex-col gap-2">
              <span className="text-[11px] text-on-surface-muted uppercase tracking-wider">
                Kata Kunci Terkait
              </span>
              <div className="flex flex-wrap gap-1.5">
                {(keyword.relatedKeywords ?? []).slice(0, 12).map((rel) => (
                  <button
                    key={rel}
                    type="button"
                    onClick={onCopy}
                    title="Salin keyword"
                    className="px-2 py-1 rounded-md bg-surface-elevated border border-border-subtle text-on-surface text-[11px] hover:border-promo/50"
                  >
                    {rel}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Aksi */}
          <div className="pt-1 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onCopy}
              className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-promo text-on-promo text-[12px] font-semibold hover:opacity-90"
            >
              Salin Keyword
            </button>
            <button
              type="button"
              onClick={onCheckProduct}
              className="inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg bg-surface-elevated border border-border-subtle text-on-surface hover:bg-surface-hover text-[12px] font-medium"
            >
              Cek Keyword per Produk
            </button>
          </div>
          <button
            type="button"
            onClick={onSave}
            aria-pressed={isSaved}
            className={`inline-flex items-center justify-center gap-1.5 min-h-9 px-3 rounded-lg border text-[12px] font-medium transition-colors ${
              isSaved
                ? 'bg-promo-container border-promo/40 text-promo'
                : 'bg-surface-elevated border-border-subtle text-on-surface hover:bg-surface-hover'
            }`}
          >
            {isSaved ? 'Tersimpan di Koleksi' : 'Simpan Keyword'}
          </button>
        </div>
      </div>
    </div>
  );
}
