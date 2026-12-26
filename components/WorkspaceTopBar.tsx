'use client';

import React from 'react';
import { ThemeToggle } from './ThemeToggle';
import { useWorkspace } from './WorkspaceProvider';
import type { PageId } from '@/lib/types';

const PAGE_LABELS: Record<PageId, { group: string; label: string }> = {
  home: { group: 'Research Tools', label: 'Beranda' },
  'trending-content': { group: 'Research Tools', label: 'Konten Trending' },
  'trending-products': { group: 'Research Tools', label: 'Produk Trending' },
  'keyword-volume': { group: 'Research Tools', label: 'Keyword Volume' },
  'product-keyword-volume': { group: 'Research Tools', label: 'Keyword per Produk' },
  'product-view': { group: 'Research Tools', label: 'Produk View' },
  'tiktok-tools': { group: 'Research Tools', label: 'TikTok Tools' },
  'request-product': { group: 'Research Tools', label: 'Request Layanan' },
  'saved-collection': { group: 'Workspace', label: 'Koleksi Tersimpan' },
  history: { group: 'Workspace', label: 'Riwayat' },
};

function formatLastUpdated(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

/** TopBar workspace: breadcrumb halaman aktif, status koneksi realtime, waktu pembaruan terakhir, dan pengalih tema. */
export function WorkspaceTopBar() {
  const { activePage, realtimeStatus, lastUpdatedAt } = useWorkspace();
  const meta = PAGE_LABELS[activePage] ?? { group: 'Research Tools', label: 'Beranda' };
  const timeLabel = formatLastUpdated(lastUpdatedAt);

  const statusMeta =
    realtimeStatus === 'connected'
      ? { dot: 'bg-success', label: 'Terhubung' }
      : realtimeStatus === 'reconnecting'
        ? { dot: 'bg-warning animate-pulse', label: 'Menyambung ulang' }
        : realtimeStatus === 'disconnected'
          ? { dot: 'bg-error', label: 'Terputus' }
          : { dot: 'bg-promo animate-pulse', label: 'Menghubungkan' };

  return (
    <header
      data-component="TopBar"
      className="sticky top-0 z-30 bg-canvas border-b border-border-subtle px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-2 text-[12px] font-medium text-on-surface-muted min-w-0">
        <span className="hidden lg:inline truncate">{meta.group}</span>
        <span className="hidden lg:inline" aria-hidden>
          /
        </span>
        <span className="text-on-surface font-medium truncate">{meta.label}</span>
      </div>
      <div className="flex items-center gap-3 shrink-0">
        <div
          className="hidden sm:flex items-center gap-2 text-[11px] text-on-surface-muted"
          aria-live="polite"
        >
          <span className="inline-flex items-center gap-1.5">
            <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} aria-hidden />
            <span>{statusMeta.label}</span>
          </span>
          {timeLabel && (
            <span className="hidden md:inline text-on-surface-muted/80 tabular-nums">
              · Terakhir diperbarui {timeLabel}
            </span>
          )}
        </div>
        <ThemeToggle />
      </div>
    </header>
  );
}
