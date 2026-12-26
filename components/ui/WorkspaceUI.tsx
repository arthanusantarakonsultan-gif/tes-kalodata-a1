'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ChevronDown, Filter, RotateCcw, SearchX, X } from 'lucide-react';
import { useWorkspace } from '../WorkspaceProvider';
import type { PageId } from '@/lib/types';

/* ============ Kit UI bersama LarisData (sesuai design system TrenJual) ============
   Semua komponen flat: border 1px, radius control 8px / card 10px / badge 6px,
   transisi 150ms ease-out, teks label padat Inter + tabular-nums. */

/* ---------- PageHeading: judul headline-lg di tengah + chip ikon promo ---------- */
export function PageHeading({ title, icon }: { title: string; icon?: React.ReactNode }) {
  return (
    <section data-component="PageHeading" className="w-full pt-3 pb-8 flex flex-col items-center text-center">
      <h1 className="text-[28px] leading-9 font-bold tracking-[-0.5px] text-on-canvas inline-flex items-center justify-center gap-4 flex-wrap text-balance">
        <span>{title}</span>
        {icon && (
          <span
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-surface border border-border-subtle text-promo"
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
      </h1>
    </section>
  );
}

/* ---------- UnderlineTabs: tab garis bawah (ContentTabs design) ---------- */
export interface UnderlineTabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
}

export function UnderlineTabs<T extends string>({
  items,
  active,
  onChange,
  ariaLabel,
  className = '',
}: {
  items: UnderlineTabItem<T>[];
  active: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`flex items-center gap-6 overflow-x-auto shrink-0 ${className}`}
    >
      {items.map((item) => {
        const isActive = item.id === active;
        return (
          <button
            key={item.id}
            role="tab"
            type="button"
            aria-selected={isActive}
            onClick={() => onChange(item.id)}
            className={`min-h-10 px-1 pb-2 border-b-2 whitespace-nowrap text-[13px] font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              isActive
                ? 'border-primary text-on-surface'
                : 'border-transparent text-on-surface-muted hover:text-on-surface'
            }`}
          >
            {item.label}
            {item.count !== undefined && <span className="ml-1 tabular-nums">({item.count})</span>}
          </button>
        );
      })}
    </div>
  );
}

/* ---------- ResultSummary: baris ringkasan hasil + urutan ---------- */
export function ResultSummary({
  summary,
  sortSummary,
}: {
  summary: string;
  sortSummary?: string;
}) {
  return (
    <div className="flex items-center justify-between py-3 text-[12px] font-medium text-on-surface-muted">
      <span>{summary}</span>
      {sortSummary && (
        <span className="text-[13px] font-medium text-on-surface-muted hidden sm:inline">
          Urutan: {sortSummary}
        </span>
      )}
    </div>
  );
}

/* ---------- FilterChipBar: baris chip dropdown filter (FilterBar design) ---------- */
export interface FilterOption {
  value: string;
  label: string;
  hint?: string;
}

export interface FilterDef {
  id: string;
  label: string;
  active: boolean;
  options: FilterOption[];
  onSelect: (value: string) => void;
}

export function FilterChipBar({
  filters,
  onReset,
  resetLabel = 'Reset filter',
}: {
  filters: FilterDef[];
  onReset?: () => void;
  resetLabel?: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openId) return;
    const onDocClick = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpenId(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenId(null);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onEsc);
    };
  }, [openId]);

  return (
    <div
      ref={wrapRef}
      data-component="FilterBar"
      className="hidden md:flex flex-wrap items-center justify-start lg:justify-end gap-2 relative"
    >
      {filters.map((f) => {
        const isOpen = openId === f.id;
        return (
          <div key={f.id} className="relative">
            <button
              type="button"
              aria-expanded={isOpen}
              aria-haspopup="listbox"
              onClick={() => setOpenId(isOpen ? null : f.id)}
              className={`inline-flex items-center gap-1.5 min-h-10 px-3 rounded-lg bg-surface-elevated hover:bg-surface-hover border text-[12px] font-medium whitespace-nowrap transition-colors duration-150 ${
                f.active
                  ? 'border-primary text-on-surface'
                  : 'border-border-subtle text-on-surface-muted hover:text-on-surface'
              }`}
            >
              <span className="max-w-[160px] truncate">{f.label}</span>
              <ChevronDown className="w-3.5 h-3.5 opacity-75 shrink-0" />
            </button>
            {isOpen && (
              <div
                role="listbox"
                className="absolute right-0 top-full mt-2 z-40 min-w-[220px] max-h-[420px] overflow-y-auto bg-surface border border-border-subtle rounded-xl p-2 flex flex-col gap-1 shadow-lg"
              >
                {f.options.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={false}
                    onClick={() => {
                      f.onSelect(opt.value);
                      setOpenId(null);
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-lg text-[12px] font-medium text-on-surface hover:bg-surface-elevated transition-colors duration-150"
                  >
                    {opt.label}
                    {opt.hint && (
                      <span className="block text-[11px] font-normal text-on-surface-muted">
                        {opt.hint}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-lg text-on-surface-muted hover:text-on-surface text-[12px] font-medium transition-colors duration-150"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>{resetLabel}</span>
        </button>
      )}
    </div>
  );
}

/* ---------- MobileFilterTrigger: tombol filter + badge jumlah (mobile) ---------- */
export function MobileFilterTrigger({
  activeCount,
  onOpen,
  onReset,
  resetLabel = 'Reset filter',
}: {
  activeCount: number;
  onOpen: () => void;
  onReset?: () => void;
  resetLabel?: string;
}) {
  return (
    <div className="flex md:hidden items-center justify-between gap-2">
      <button
        type="button"
        onClick={onOpen}
        className="inline-flex items-center gap-2 min-h-10 px-4 rounded-lg bg-surface-elevated text-on-surface border border-border-subtle text-[12px] font-medium hover:bg-surface-hover"
      >
        <Filter className="w-4 h-4" aria-hidden="true" />
        <span>Filter</span>
        {activeCount > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-primary text-on-primary text-[10px] font-semibold tabular-nums">
            {activeCount}
          </span>
        )}
      </button>
      {onReset && activeCount > 0 && (
        <button
          type="button"
          onClick={onReset}
          className="min-h-10 px-3 rounded-lg text-on-surface-muted hover:text-on-surface text-[12px] font-medium"
        >
          {resetLabel}
        </button>
      )}
    </div>
  );
}

/* ---------- MobileFilterSheet: bottom sheet filter (design) ---------- */
export interface MobileSheetField {
  id: string;
  label: string;
  options: FilterOption[];
  value: string;
  onSelect: (value: string) => void;
}

export function MobileFilterSheet({
  open,
  title,
  fields,
  onClose,
  onReset,
  onApply,
}: {
  open: boolean;
  title: string;
  fields: MobileSheetField[];
  onClose: () => void;
  onReset: () => void;
  onApply: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 bg-scrim/80 flex items-end md:hidden"
      onClick={onClose}
    >
      <div
        className="w-full max-h-[85vh] bg-surface border-t border-border-subtle rounded-t-[10px] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-border-subtle">
          <h2 className="text-[18px] font-semibold text-on-surface">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup filter"
            className="w-10 h-10 rounded-lg bg-surface-elevated text-on-surface flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto flex flex-col gap-4">
          {fields.map((field) => (
            <div key={field.id} className="flex flex-col gap-1.5">
              <span className="text-[12px] font-medium text-on-surface">{field.label}</span>
              <div className="flex flex-wrap gap-1.5">
                {field.options.map((opt) => {
                  const isActive = opt.value === field.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => field.onSelect(opt.value)}
                      className={`px-3 py-1.5 rounded-lg text-[12px] font-medium border transition-colors duration-150 ${
                        isActive
                          ? 'bg-promo-container text-promo border-promo/30'
                          : 'bg-canvas text-on-surface-muted border-border-subtle hover:text-on-surface'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="p-4 border-t border-border-subtle flex items-center gap-2">
          <button
            type="button"
            onClick={onReset}
            className="min-h-10 px-4 rounded-lg bg-surface-elevated text-on-surface text-[12px] font-medium"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={onApply}
            className="flex-1 min-h-10 px-4 rounded-lg bg-primary text-on-primary text-[12px] font-medium"
          >
            Terapkan
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- EmptyState ---------- */
export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  tone = 'muted',
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  tone?: 'muted' | 'error';
}) {
  return (
    <div className="py-8 px-4 rounded-xl bg-surface border border-border-subtle flex flex-col items-center justify-center text-center gap-4">
      <div
        className={`w-14 h-14 rounded-[10px] bg-surface-elevated border border-border-subtle flex items-center justify-center ${
          tone === 'error' ? 'text-error' : 'text-on-surface-muted'
        }`}
      >
        {tone === 'error' ? (
          <AlertCircle className="w-7 h-7" aria-hidden="true" />
        ) : (
          <SearchX className="w-7 h-7" aria-hidden="true" />
        )}
      </div>
      <div className="flex flex-col gap-1">
        <h2 className="text-[18px] font-semibold text-on-surface">{title}</h2>
        <p className="text-[13px] text-on-surface-muted max-w-md">{description}</p>
      </div>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className={`min-h-10 px-4 rounded-lg text-[12px] font-medium transition-colors duration-150 ${
            tone === 'error'
              ? 'bg-primary text-on-primary hover:opacity-90'
              : 'bg-surface-elevated text-on-surface border border-border-subtle hover:bg-surface-hover'
          }`}
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/* ---------- LoadMore ---------- */
export function LoadMoreButton({
  visible,
  label = 'Muat lebih banyak',
  onClick,
}: {
  visible: boolean;
  label?: string;
  onClick: () => void;
}) {
  if (!visible) return null;
  return (
    <div className="w-full py-8 flex items-center justify-center">
      <button
        type="button"
        onClick={onClick}
        className="min-h-10 px-6 rounded-lg bg-surface-elevated text-on-surface border border-border-subtle hover:bg-surface-hover text-[12px] font-medium transition-colors duration-150"
      >
        {label}
      </button>
    </div>
  );
}

/* ---------- MobileToolsStrip: strip navigasi horizontal mobile ---------- */
const STRIP_ITEMS: { id: PageId; label: string }[] = [
  { id: 'trending-content', label: 'Konten Trending' },
  { id: 'trending-products', label: 'Produk Trending' },
  { id: 'keyword-volume', label: 'Keyword Volume' },
  { id: 'product-keyword-volume', label: 'Keyword per Produk' },
  { id: 'product-view', label: 'Produk View' },
  { id: 'tiktok-tools', label: 'TikTok Tools' },
  { id: 'request-product', label: 'Request Layanan' },
];

export function MobileToolsStrip() {
  const { activePage, navigateTo } = useWorkspace();
  const extra: { id: PageId; label: string }[] = [];
  if (activePage === 'saved-collection' || activePage === 'history') {
    extra.push({ id: 'saved-collection', label: 'Koleksi Tersimpan' });
    extra.push({ id: 'history', label: 'Riwayat' });
  }
  const items = extra.length ? STRIP_ITEMS.slice(0, 4).concat(extra) : STRIP_ITEMS;
  return (
    <div className="lg:hidden border-b border-border-subtle bg-sidebar px-4 py-2 overflow-x-auto no-scrollbar">
      <div className="flex items-center gap-1 w-max text-[13px] font-medium">
        {items.map((item) => {
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => navigateTo(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`px-3 py-1.5 rounded-lg whitespace-nowrap transition-colors duration-150 ${
                isActive
                  ? 'bg-promo-container text-promo border border-promo/30 font-medium'
                  : 'text-on-surface-muted hover:text-on-surface'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- KpiCard: kartu metrik kecil ---------- */
export function KpiCard({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: React.ReactNode;
  tone?: 'default' | 'promo' | 'success' | 'error';
}) {
  const toneClass =
    tone === 'promo'
      ? 'text-promo'
      : tone === 'success'
        ? 'text-success'
        : tone === 'error'
          ? 'text-error'
          : 'text-on-surface';
  return (
    <div className="bg-surface border border-border-subtle rounded-[10px] p-3 flex flex-col justify-between min-w-0">
      <span className="text-[11px] text-on-surface-muted truncate">{label}</span>
      <p className={`text-[18px] font-semibold leading-6 tabular-nums mt-1 truncate ${toneClass}`}>
        {value}
      </p>
    </div>
  );
}

/* ---------- TrendBars: bar tren 6 bulan (modal keyword) ---------- */
export function TrendBars({ trend, className = '' }: { trend: number[]; className?: string }) {
  const values = trend && trend.length ? trend : [0.4, 0.55, 0.5, 0.7, 0.65, 1];
  const max = Math.max(...values, 0.001);
  const months = ['Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const slice = values.slice(-6);
  return (
    <div className={`flex items-end justify-between gap-1.5 ${className}`} aria-hidden="true">
      {slice.map((v, i) => (
        <div key={i} className="flex-1 flex flex-col items-center gap-1 min-w-0">
          <div className="w-full flex items-end" style={{ height: 56 }}>
            <div
              className={`w-full rounded-sm ${i === slice.length - 1 ? 'bg-promo' : 'bg-promo/35'}`}
              style={{ height: `${Math.max(6, Math.round((v / max) * 56))}px` }}
            />
          </div>
          <span className="text-[9px] text-on-surface-muted">{months[i] ?? ''}</span>
        </div>
      ))}
    </div>
  );
}
