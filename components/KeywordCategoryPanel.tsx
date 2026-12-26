'use client';

import React, { useMemo, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import type { CategoryNode, KeywordItem } from '@/lib/types';
import { formatCompactNumber, formatPercent } from '@/lib/format';

interface KeywordCategoryPanelProps {
  categories: CategoryNode[];
  keywords: KeywordItem[];
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Skor peluang 0-1 dari demand, supply, dan gap yang sudah ada. */
export function opportunityScore(kw: KeywordItem): number | null {
  if (kw.demandIndex === null || kw.supplyIndex === null) return null;
  const demand = kw.demandIndex / 100;
  const supply = kw.supplyIndex / 100;
  const gap = (kw.keywordGapScore ?? 50) / 100;
  return demand * 0.45 + (1 - supply) * 0.35 + gap * 0.2;
}

export function buildKeywordRecommendations(keywords: KeywordItem[]) {
  const volumes = keywords
    .map((k) => k.estimatedVolume)
    .filter((v): v is number => v !== null);
  const supplies = keywords
    .map((k) => k.relatedContentCount)
    .filter((v): v is number => v !== null);
  const volumeMedian = median(volumes);
  const supplyMedian = median(supplies);

  const opportunity = keywords
    .map((kw) => ({ kw, score: opportunityScore(kw) }))
    .filter((x) => x.score !== null && x.score >= 0.62)
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, 6)
    .map((x) => x.kw);

  const longTail = keywords
    .filter((kw) => kw.isLongTail && (kw.estimatedVolume ?? 0) >= 1_000)
    .sort((a, b) => (b.estimatedVolume ?? 0) - (a.estimatedVolume ?? 0))
    .slice(0, 6);

  const rising = keywords
    .filter((kw) => (kw.growth ?? 0) >= 25)
    .sort((a, b) => (b.growth ?? 0) - (a.growth ?? 0))
    .slice(0, 6);

  const lowSupply = keywords
    .filter(
      (kw) =>
        (kw.estimatedVolume ?? 0) >= volumeMedian &&
        (kw.relatedContentCount ?? 0) <= supplyMedian
    )
    .sort((a, b) => (b.estimatedVolume ?? 0) - (a.estimatedVolume ?? 0))
    .slice(0, 6);

  return { opportunity, longTail, rising, lowSupply, volumeMedian, supplyMedian };
}

function LineTrendChart({ data, label }: { data: number[]; label: string }) {
  const width = 320;
  const height = 120;
  const pad = 18;
  const max = Math.max(...data, 1);
  const points = data
    .map((value, idx) => {
      const x = pad + (idx / Math.max(1, data.length - 1)) * (width - pad * 2);
      const y = height - pad - (value / max) * (height - pad * 2);
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-32 w-full" role="img" aria-label={label}>
      <polyline
        points={points}
        fill="none"
        stroke="#F4A261"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {data.map((value, idx) => {
        const x = pad + (idx / Math.max(1, data.length - 1)) * (width - pad * 2);
        const y = height - pad - (value / max) * (height - pad * 2);
        return <circle key={idx} cx={x} cy={y} r="2.5" fill="#F4A261" />;
      })}
    </svg>
  );
}

function BarList({
  items,
  label,
}: {
  items: Array<{ label: string; value: number }>;
  label: string;
}) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <div className="space-y-1.5" role="img" aria-label={label}>
      {items.slice(0, 8).map((item) => (
        <div key={item.label} className="flex items-center gap-2 text-[11px]">
          <span className="w-28 shrink-0 truncate text-on-surface-muted">{item.label}</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-hover">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#F4A261] to-[#60A5FA]"
              style={{ width: `${Math.max(4, (item.value / max) * 100)}%` }}
            />
          </div>
          <span className="w-14 shrink-0 text-right tabular-nums text-on-canvas">
            {formatCompactNumber(item.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

export function KeywordCategoryPanel({ categories, keywords }: KeywordCategoryPanelProps) {
  const [mainId, setMainId] = useState('');
  const [subId, setSubId] = useState('');

  const mains = useMemo(
    () =>
      categories
        .filter((c) => c.parentId === null && c.isActive && c.status === 'active')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );
  const subs = useMemo(
    () =>
      mainId
        ? categories
            .filter((c) => c.parentId === mainId && c.isActive && c.status === 'active')
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [categories, mainId]
  );

  const scoped = useMemo(() => {
    if (!mainId) return [];
    if (subId) return keywords.filter((k) => k.subcategoryId === subId);
    return keywords.filter((k) => k.categoryId === mainId);
  }, [keywords, mainId, subId]);

  const summary = useMemo(() => {
    const volumes = scoped.map((k) => k.estimatedVolume ?? 0);
    const growths = scoped.map((k) => k.growth ?? 0).filter((g) => g !== 0);
    return {
      totalVolume: volumes.reduce((a, b) => a + b, 0),
      avgGrowth: growths.length ? growths.reduce((a, b) => a + b, 0) / growths.length : 0,
      count: scoped.length,
      longTail: scoped.filter((k) => k.isLongTail).length,
    };
  }, [scoped]);

  const recs = useMemo(() => buildKeywordRecommendations(scoped), [scoped]);

  const topVolume = useMemo(
    () =>
      [...scoped]
        .sort((a, b) => (b.estimatedVolume ?? 0) - (a.estimatedVolume ?? 0))
        .slice(0, 8)
        .map((k) => ({ label: k.keyword, value: k.estimatedVolume ?? 0 })),
    [scoped]
  );

  const competition = useMemo(() => {
    const map = { Low: 0, Medium: 0, High: 0 } as Record<string, number>;
    for (const kw of scoped) {
      if (kw.competition) map[kw.competition] += 1;
    }
    return Object.entries(map).map(([label, value]) => ({ label, value }));
  }, [scoped]);

  const growthBars = useMemo(
    () =>
      [...scoped]
        .filter((k) => k.growth !== null)
        .sort((a, b) => (b.growth ?? 0) - (a.growth ?? 0))
        .slice(0, 8)
        .map((k) => ({ label: k.keyword, value: Math.max(0, k.growth ?? 0) })),
    [scoped]
  );

  const trendSeries = useMemo(() => {
    const withTrend = scoped.find((k) => Array.isArray(k.trend) && k.trend.length >= 3);
    return withTrend?.trend ?? [];
  }, [scoped]);

  return (
    <section className="space-y-4 rounded-xl border border-border-subtle bg-surface p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-sm font-semibold text-on-canvas">Analisis Keyword per Kategori</h2>
          <p className="text-[11px] text-on-surface-muted/80">
            Ringkasan pasar, tren, dan rekomendasi keyword dari data yang diinput admin.
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <select
            aria-label="Pilih kategori utama"
            value={mainId}
            onChange={(e) => {
              setMainId(e.target.value);
              setSubId('');
            }}
            className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-on-canvas focus:border-promo focus:outline-none"
          >
            <option value="">Kategori: Semua</option>
            {mains.map((main) => (
              <option key={main.id} value={main.id}>
                {main.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Pilih subkategori"
            value={subId}
            onChange={(e) => setSubId(e.target.value)}
            disabled={!mainId}
            className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-on-canvas focus:border-promo focus:outline-none disabled:opacity-50"
          >
            <option value="">Subkategori: Semua</option>
            {subs.map((sub) => (
              <option key={sub.id} value={sub.id}>
                {sub.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!mainId ? (
        <p className="rounded-lg border border-dashed border-border-subtle bg-canvas p-4 text-xs text-on-surface-muted/80">
          Pilih kategori utama untuk melihat ringkasan pasar, grafik, dan rekomendasi keyword.
        </p>
      ) : scoped.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border-subtle bg-canvas p-4 text-xs text-on-surface-muted/80">
          Belum ada data keyword untuk kategori ini.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[
              { label: 'Total estimasi volume', value: formatCompactNumber(summary.totalVolume) },
              { label: 'Rata-rata pertumbuhan', value: formatPercent(summary.avgGrowth) },
              { label: 'Jumlah keyword', value: String(summary.count) },
              { label: 'Keyword long-tail', value: String(summary.longTail) },
            ].map((stat) => (
              <div key={stat.label} className="rounded-lg border border-border-subtle bg-canvas p-3">
                <p className="text-[10px] text-on-surface-muted/80">{stat.label}</p>
                <p className="mt-1 text-lg font-semibold tabular-nums text-on-canvas">{stat.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
            <div className="rounded-lg border border-border-subtle bg-canvas p-3">
              <p className="mb-1 text-[11px] font-medium text-on-surface-muted">Tren volume keyword</p>
              {trendSeries.length >= 3 ? (
                <LineTrendChart data={trendSeries} label="Grafik tren volume" />
              ) : (
                <p className="text-[11px] text-on-surface-muted/80">Belum ada data tren.</p>
              )}
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas p-3">
              <p className="mb-1 text-[11px] font-medium text-on-surface-muted">Top keyword (volume)</p>
              <BarList items={topVolume} label="Grafik keyword volume tertinggi" />
            </div>
            <div className="rounded-lg border border-border-subtle bg-canvas p-3">
              <p className="mb-1 text-[11px] font-medium text-on-surface-muted">Distribusi kompetisi</p>
              <BarList items={competition} label="Grafik distribusi kompetisi" />
              <p className="mt-3 mb-1 text-[11px] font-medium text-on-surface-muted">Pertumbuhan</p>
              <BarList items={growthBars} label="Grafik pertumbuhan keyword" />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {[
              { title: 'Keyword peluang', items: recs.opportunity },
              { title: 'Long-tail berpotensi', items: recs.longTail },
              { title: 'Keyword naik cepat', items: recs.rising },
              { title: 'Demand tinggi, supply rendah', items: recs.lowSupply },
            ].map((group) => (
              <div key={group.title} className="rounded-lg border border-border-subtle bg-canvas p-3">
                <p className="mb-2 flex items-center gap-1.5 text-[11px] font-medium text-promo">
                  <TrendingUp className="h-3.5 w-3.5" />
                  {group.title}
                </p>
                {group.items.length === 0 ? (
                  <p className="text-[11px] text-on-surface-muted/80">Tidak ada rekomendasi.</p>
                ) : (
                  <ul className="space-y-1 text-[11px]">
                    {group.items.map((kw) => (
                      <li key={kw.id} className="flex items-center justify-between gap-2">
                        <span className="truncate text-on-canvas">{kw.keyword}</span>
                        <span className="shrink-0 tabular-nums text-on-surface-muted">
                          {formatCompactNumber(kw.estimatedVolume)} · {formatPercent(kw.growth)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-lg border border-border-subtle">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-canvas text-on-surface-muted/80">
                <tr>
                  <th className="px-3 py-2 font-medium">Keyword</th>
                  <th className="px-3 py-2 font-medium">Volume</th>
                  <th className="px-3 py-2 font-medium">Pertumbuhan</th>
                  <th className="px-3 py-2 font-medium">Kompetisi</th>
                  <th className="px-3 py-2 font-medium">Relevansi</th>
                  <th className="px-3 py-2 font-medium">Gap</th>
                  <th className="px-3 py-2 font-medium">Peluang</th>
                </tr>
              </thead>
              <tbody>
                {[...scoped]
                  .sort((a, b) => (b.opportunityScore ?? 0) - (a.opportunityScore ?? 0))
                  .slice(0, 50)
                  .map((kw) => (
                    <tr key={kw.id} className="border-t border-white/5">
                      <td className="px-3 py-2 text-on-canvas">{kw.keyword}</td>
                      <td className="px-3 py-2 tabular-nums text-on-canvas">
                        {formatCompactNumber(kw.estimatedVolume)}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-promo">
                        {formatPercent(kw.growth)}
                      </td>
                      <td className="px-3 py-2 text-on-surface-muted">{kw.competition ?? '-'}</td>
                      <td className="px-3 py-2 text-on-surface-muted">{kw.relevance ?? '-'}</td>
                      <td className="px-3 py-2 tabular-nums text-on-surface-muted">
                        {kw.keywordGapScore ?? '-'}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-on-surface-muted">
                        {kw.opportunityScore ?? '-'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
