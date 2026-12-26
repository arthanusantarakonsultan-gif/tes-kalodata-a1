'use client';

import React, { useMemo, useState } from 'react';
import { Bookmark, Copy, Hash, Search, TrendingUp } from 'lucide-react';
import { useWorkspace } from '../WorkspaceProvider';
import { StudioVisual } from '../StudioVisual';
import {
  formatCompactNumber,
  formatGrowth,
  formatIDR,
  formatPercent,
} from '@/lib/format';
import { extractProductIdFromInput } from '@/lib/request-utils';
import type { KeywordCompetition, KeywordItem, ProductItem } from '@/lib/types';

type IntentTab = 'all' | 'buyer' | 'produk' | 'edukasi';

const BUYER_WORDS = ['beli', 'harga', 'jual', 'promo', 'diskon', 'murah', 'cod', 'checkout', 'order', 'grosir', 'shop'];
const EDU_WORDS = ['cara', 'tutorial', 'review', 'tips', 'rekomendasi', 'manfaat', 'kegunaan', 'perbedaan', 'buat', 'ide'];

function detectIntent(keyword: string): IntentTab {
  const k = keyword.toLowerCase();
  if (BUYER_WORDS.some((w) => k.includes(w))) return 'buyer';
  if (EDU_WORDS.some((w) => k.includes(w))) return 'edukasi';
  return 'produk';
}

const INTENT_LABEL: Record<IntentTab, string> = {
  all: 'Semua',
  buyer: 'Buyer Intent',
  produk: 'Produk',
  edukasi: 'Edukasi',
};

function competitionColor(comp: KeywordCompetition | null): string {
  if (comp === 'Low') return 'text-success';
  if (comp === 'High') return 'text-error';
  return 'text-warning';
}

export function ProductKeywordVolumePage() {
  const {
    products,
    keywords,
    keywordProduct,
    setKeywordProduct,
    navigateTo,
    showToast,
    copyText,
    isItemSaved,
    toggleQuickSave,
  } = useWorkspace();

  // Produk awal berasal dari navigasi (kartu produk / modal) — halaman ini
  // remount setiap kali activePage berganti sehingga state awal cukup dibaca sekali.
  const [selectedProduct, setSelectedProduct] = useState<ProductItem | null>(
    keywordProduct
  );
  const [query, setQuery] = useState(() =>
    keywordProduct ? keywordProduct.name.slice(0, 60) : ''
  );
  const [intentTab, setIntentTab] = useState<IntentTab>('all');
  const [tableSearch, setTableSearch] = useState('');

  const productKeywords = useMemo(
    () =>
      selectedProduct
        ? keywords.filter((k) => k.productId === selectedProduct.id)
        : [],
    [keywords, selectedProduct]
  );

  /** Populer: produk dengan keyword terbanyak (chip cepat). */
  const popularProducts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const kw of keywords) {
      if (kw.productId) counts.set(kw.productId, (counts.get(kw.productId) ?? 0) + 1);
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([id]) => products.find((p) => p.id === id))
      .filter((p): p is ProductItem => Boolean(p));
  }, [keywords, products]);

  // Pos berdasar volume di dalam produk.
  const rankedKeywords = useMemo(() => {
    const sorted = [...productKeywords].sort(
      (a, b) => (b.estimatedVolume ?? 0) - (a.estimatedVolume ?? 0)
    );
    const rank = new Map<string, number>();
    sorted.forEach((kw, i) => rank.set(kw.id, i + 1));
    return { sorted, rank };
  }, [productKeywords]);

  const kpi = useMemo(() => {
    const total = productKeywords.length;
    const volume = productKeywords.reduce((acc, k) => acc + (k.estimatedVolume ?? 0), 0);
    const rel = total
      ? productKeywords.reduce((acc, k) => acc + (k.relevanceScore ?? 0), 0) / total
      : 0;
    const bestPos = rankedKeywords.rank.get(rankedKeywords.sorted[0]?.id ?? '') ?? null;
    return { total, volume, rel, bestPos };
  }, [productKeywords, rankedKeywords]);

  const visibleKeywords = useMemo(() => {
    let list = rankedKeywords.sorted;
    if (intentTab !== 'all') {
      list = list.filter((kw) => detectIntent(kw.keyword) === intentTab);
    }
    const q = tableSearch.trim().toLowerCase();
    if (q) list = list.filter((k) => k.keyword.toLowerCase().includes(q));
    return list;
  }, [rankedKeywords, intentTab, tableSearch]);

  const intentCounts = useMemo(() => {
    const counts: Record<IntentTab, number> = { all: productKeywords.length, buyer: 0, produk: 0, edukasi: 0 };
    for (const kw of productKeywords) {
      counts[detectIntent(kw.keyword)] += 1;
    }
    return counts;
  }, [productKeywords]);

  /** Hashtag rekomendasi dari keyword produk + nama produk + kategori. */
  const recommendedHashtags = useMemo(() => {
    if (!selectedProduct) return [];
    const tags = new Set<string>();
    const toTag = (raw: string) => {
      const cleaned = raw
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 4)
        .join('');
      return cleaned && cleaned.length >= 3 ? `#${cleaned}` : null;
    };
    const topKeywords = [...productKeywords]
      .sort((a, b) => (b.estimatedVolume ?? 0) - (a.estimatedVolume ?? 0))
      .slice(0, 5);
    for (const kw of topKeywords) {
      const tag = toTag(kw.keyword);
      if (tag) tags.add(tag);
    }
    const nameTag = toTag(selectedProduct.name);
    if (nameTag) tags.add(nameTag);
    const catTag = toTag(selectedProduct.category);
    if (catTag) tags.add(catTag);
    tags.add('#racuntiktok');
    tags.add('#tiktokshop');
    return [...tags].slice(0, 10);
  }, [selectedProduct, productKeywords]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = query.trim();
    if (!raw) return;
    const productId = extractProductIdFromInput(raw);
    const found = productId
      ? products.find((p) => p.id === productId)
      : undefined;
    if (found) {
      setSelectedProduct(found);
      setKeywordProduct(found);
      showToast(`Keyword untuk ${found.name} dimuat`);
      return;
    }
    const byName = products.find((p) => p.name.toLowerCase().includes(raw.toLowerCase()));
    if (byName) {
      setSelectedProduct(byName);
      setKeywordProduct(byName);
      showToast(`Keyword untuk ${byName.name} dimuat`);
      return;
    }
    if (keywords.some((k) => k.keyword.toLowerCase() === raw.toLowerCase())) {
      const kw = keywords.find((k) => k.keyword.toLowerCase() === raw.toLowerCase())!;
      navigateTo('keyword-volume');
      showToast(`Keyword "${raw}" ditemukan di Keyword Volume`);
      if (kw.productId) {
        const p = products.find((pr) => pr.id === kw.productId);
        if (p) {
          setKeywordProduct(p);
          setSelectedProduct(p);
        }
      }
      return;
    }
    showToast('Produk tidak ditemukan di katalog. Coba pilih produk populer di bawah.');
  };

  const copyAllKeywords = () => {
    if (visibleKeywords.length === 0) return;
    copyText(visibleKeywords.map((k) => k.keyword).join(', '), 'Semua keyword disalin');
  };

  const copyAllHashtags = () => {
    if (recommendedHashtags.length === 0) return;
    copyText(recommendedHashtags.join(' '), 'Semua hashtag disalin');
  };

  return (
    <div className="mx-auto max-w-[1200px] w-full flex flex-col gap-8 py-1">
      {/* Heading */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-9 font-bold tracking-[-0.5px] text-on-canvas">
            Keyword per Produk
          </h1>
          <p className="text-sm text-on-surface-muted mt-1 max-w-2xl">
            Temukan kata kunci pencarian, buyer intent, dan hashtag yang mendatangkan trafik
            tertinggi ke produk TikTok Shop.
          </p>
        </div>
        <button
          type="button"
          onClick={copyAllKeywords}
          disabled={visibleKeywords.length === 0}
          className="h-10 px-4 rounded-lg bg-primary text-on-primary text-[13px] font-semibold hover:opacity-90 shrink-0 self-start md:self-auto disabled:opacity-40"
        >
          Salin Semua Keyword
        </button>
      </section>

      {/* Input pencarian + chip produk populer */}
      <section className="bg-surface border border-border-subtle rounded-[10px] p-4 flex flex-col gap-3">
        <form
          id="kp-search-form"
          onSubmit={submitSearch}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            id="kp-url-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tempel URL produk TikTok Shop / Tokopedia atau pilih produk populer di bawah..."
            className="flex-1 h-11 px-4 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
          />
          <button
            type="submit"
            className="h-11 px-5 rounded-lg bg-promo text-on-promo text-[13px] font-semibold hover:opacity-90 shrink-0"
          >
            Analisis Keyword
          </button>
        </form>
        {popularProducts.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[11px] text-on-surface-muted">Produk populer:</span>
            {popularProducts.map((p) => {
              const active = selectedProduct?.id === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setSelectedProduct(p);
                    setKeywordProduct(p);
                  }}
                  className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-lg border text-[13px] transition-colors ${
                    active
                      ? 'bg-promo-container text-promo border-promo/30 font-medium'
                      : 'bg-canvas text-on-surface-muted border-border-subtle hover:text-on-surface'
                  }`}
                >
                  <span className="w-5 h-5 rounded overflow-hidden border border-border-subtle shrink-0">
                    <StudioVisual
                      image={p.image}
                      visualKey={p.visualKey}
                      alt={p.name}
                      aspect="square"
                      className="w-full h-full"
                    />
                  </span>
                  <span className="max-w-[140px] truncate">{p.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {selectedProduct ? (
        <>
          {/* Ringkasan produk terpilih + 4 KPI */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-5 bg-surface border border-border-subtle rounded-[10px] p-4 flex items-center gap-4 min-w-0">
              <div className="w-16 h-16 rounded-lg overflow-hidden border border-border-subtle shrink-0">
                <StudioVisual
                  image={selectedProduct.image}
                  visualKey={selectedProduct.visualKey}
                  alt={selectedProduct.name}
                  aspect="square"
                  className="w-full h-full"
                />
              </div>
              <div className="min-w-0 flex-1">
                <span className="inline-block px-2 py-0.5 rounded-md bg-promo-container text-promo text-[11px] font-semibold">
                  {selectedProduct.category}
                </span>
                <h2 className="text-[18px] font-semibold leading-6 text-on-surface mt-1 truncate">
                  {selectedProduct.name}
                </h2>
                <p className="text-[13px] text-on-surface-muted truncate">
                  {selectedProduct.shopName} · {formatIDR(selectedProduct.price)}
                  {selectedProduct.commission !== null
                    ? ` · Komisi ${selectedProduct.commission}%`
                    : ''}
                </p>
              </div>
            </div>
            <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-surface border border-border-subtle rounded-[10px] p-3 flex flex-col justify-between min-w-0">
                <span className="text-[11px] text-on-surface-muted">Total Keyword</span>
                <p className="text-[18px] font-semibold tabular-nums text-on-surface mt-1">
                  {kpi.total}
                </p>
              </div>
              <div className="bg-surface border border-border-subtle rounded-[10px] p-3 flex flex-col justify-between min-w-0">
                <span className="text-[11px] text-on-surface-muted">Total Volume/Bln</span>
                <p className="text-[18px] font-semibold tabular-nums text-promo mt-1">
                  {formatCompactNumber(kpi.volume)}
                </p>
              </div>
              <div className="bg-surface border border-border-subtle rounded-[10px] p-3 flex flex-col justify-between min-w-0">
                <span className="text-[11px] text-on-surface-muted">Rata-rata Relevansi</span>
                <p className="text-[18px] font-semibold tabular-nums text-on-surface mt-1">
                  {formatPercent(kpi.rel)}
                </p>
              </div>
              <div className="bg-surface border border-border-subtle rounded-[10px] p-3 flex flex-col justify-between min-w-0">
                <span className="text-[11px] text-on-surface-muted">Posisi Terbaik</span>
                <p className="text-[18px] font-semibold tabular-nums text-success mt-1">
                  #{kpi.bestPos ?? '-'}
                </p>
              </div>
            </div>
          </section>

          {/* Tabel keyword dengan tab intent */}
          <section className="bg-surface border border-border-subtle rounded-[10px] overflow-hidden flex flex-col">
            <div className="p-4 border-b border-border-subtle flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div
                className="flex items-center gap-1 flex-wrap"
                role="tablist"
                aria-label="Filter tipe keyword"
              >
                {(
                  [
                    { id: 'all', label: `Semua (${intentCounts.all})` },
                    { id: 'buyer', label: `Buyer Intent (${intentCounts.buyer})` },
                    { id: 'produk', label: `Produk (${intentCounts.produk})` },
                    { id: 'edukasi', label: `Edukasi (${intentCounts.edukasi})` },
                  ] as { id: IntentTab; label: string }[]
                ).map((tab) => {
                  const active = intentTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setIntentTab(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-[13px] font-medium transition-colors ${
                        active
                          ? 'bg-surface-elevated text-on-surface'
                          : 'text-on-surface-muted hover:text-on-surface'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-on-surface-muted" />
                  <input
                    id="kw-filter-input"
                    type="text"
                    value={tableSearch}
                    onChange={(e) => setTableSearch(e.target.value)}
                    placeholder="Cari kata kunci..."
                    className="h-9 pl-8 pr-3 rounded-lg bg-canvas border border-border-subtle text-[12px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-border-subtle text-[11px] uppercase tracking-wider text-on-surface-muted bg-canvas/50">
                    <th className="py-3 px-4">Kata Kunci</th>
                    <th className="py-3 px-3">Intent</th>
                    <th className="py-3 px-3">Volume / Bln</th>
                    <th className="py-3 px-3">Tren 7H</th>
                    <th className="py-3 px-3">Relevansi</th>
                    <th className="py-3 px-3">Posisi</th>
                    <th className="py-3 px-3">Kompetisi</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle text-[13px]">
                  {visibleKeywords.map((kw) => {
                    const intent = detectIntent(kw.keyword);
                    const kwSaved = isItemSaved('keyword', kw.id);
                    return (
                      <tr
                        key={kw.id}
                        className="hover:bg-surface-elevated/40 transition-colors"
                      >
                        <td className="py-2.5 px-4 text-on-surface font-medium max-w-[240px] truncate">
                          {kw.keyword}
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                              intent === 'buyer'
                                ? 'bg-promo-container text-promo'
                                : intent === 'edukasi'
                                  ? 'bg-surface-elevated text-on-surface-muted'
                                  : 'bg-surface-elevated text-on-surface'
                            }`}
                          >
                            {INTENT_LABEL[intent]}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-on-surface tabular-nums">
                          {formatCompactNumber(kw.estimatedVolume)}
                        </td>
                        <td
                          className={`py-2.5 px-3 tabular-nums font-medium ${
                            (kw.growth ?? 0) >= 0 ? 'text-success' : 'text-error'
                          }`}
                        >
                          {formatGrowth(kw.growth)}
                        </td>
                        <td className="py-2.5 px-3 text-on-surface-muted tabular-nums">
                          {formatPercent(kw.relevanceScore)}
                        </td>
                        <td className="py-2.5 px-3 text-on-surface tabular-nums font-semibold">
                          #{rankedKeywords.rank.get(kw.id) ?? '-'}
                        </td>
                        <td
                          className={`py-2.5 px-3 tabular-nums font-medium ${competitionColor(
                            kw.competition
                          )}`}
                        >
                          {kw.competition ?? '—'}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => copyText(kw.keyword, 'Keyword disalin')}
                              aria-label={`Salin keyword ${kw.keyword}`}
                              title="Salin keyword"
                              className="w-7 h-7 rounded-lg bg-surface border border-border-subtle text-on-surface-muted hover:text-on-surface flex items-center justify-center"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                toggleQuickSave({
                                  type: 'keyword',
                                  refId: kw.id,
                                  label: kw.keyword,
                                  productId: kw.productId ?? undefined,
                                })
                              }
                              aria-label={
                                kwSaved
                                  ? `Hapus keyword ${kw.keyword} dari koleksi`
                                  : `Simpan keyword ${kw.keyword}`
                              }
                              title={kwSaved ? 'Tersimpan' : 'Simpan ke Koleksi'}
                              className={`w-7 h-7 rounded-lg border flex items-center justify-center ${
                                kwSaved
                                  ? 'bg-promo-container border-promo/40 text-promo'
                                  : 'bg-surface border-border-subtle text-on-surface-muted hover:text-on-surface'
                              }`}
                            >
                              <Bookmark className={`w-3.5 h-3.5 ${kwSaved ? 'fill-current' : ''}`} aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {visibleKeywords.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-[13px] text-on-surface-muted">
                        Tidak ada keyword yang cocok pada tab ini.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Hashtag rekomendasi */}
          <section className="bg-surface border border-border-subtle rounded-[10px] p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 className="text-[18px] font-semibold text-on-surface flex items-center gap-2">
                  <Hash className="w-4 h-4 text-promo" />
                  Hashtag Rekomendasi
                </h2>
                <p className="text-[13px] text-on-surface-muted mt-0.5">
                  Gunakan kombinasi hashtag ini pada caption video agar masuk ke pencarian
                  produk yang tepat.
                </p>
              </div>
              <button
                type="button"
                onClick={copyAllHashtags}
                className="px-3 py-2 rounded-lg bg-surface-elevated border border-border-subtle text-[13px] text-on-surface hover:border-promo/50"
              >
                Salin Semua Hashtag
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {recommendedHashtags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => copyText(tag, 'Hashtag disalin')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface hover:border-promo/50"
                >
                  <TrendingUp className="w-3 h-3 text-promo" />
                  {tag}
                </button>
              ))}
            </div>
          </section>
        </>
      ) : (
        <section className="py-12 px-6 rounded-[10px] border border-dashed border-border-subtle bg-canvas/50 text-center flex flex-col items-center gap-2">
          <p className="text-[13px] font-medium text-on-surface">
            Pilih produk untuk analisis keyword
          </p>
          <p className="text-[13px] text-on-surface-muted max-w-lg">
            Tempel URL produk atau pilih salah satu produk populer di atas untuk melihat
            keyword, buyer intent, dan hashtag rekomendasi.
          </p>
          <button
            type="button"
            onClick={() => navigateTo('trending-products')}
            className="mt-2 min-h-10 px-5 rounded-lg bg-primary text-on-primary text-[12px] font-semibold hover:opacity-90"
          >
            Jelajahi Produk Trending
          </button>
        </section>
      )}
    </div>
  );
}
