'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { PRODUCT_REQUEST_TYPE_LABELS } from '@/lib/types';
import type { ProductRequestAdminView } from '@/lib/types';
import { formatIDR, formatRelativeTime } from '@/lib/format';

interface ProductRequestsPanelProps {
  authToken: string;
  onOpenImport: (productId: string, section: 'keywords' | 'content' | 'product-view') => void;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

const STATUS_LABELS: Record<string, string> = {
  pending: 'Menunggu',
  processing: 'Diproses',
  available: 'Tersedia',
  rejected: 'Ditolak',
};

export function ProductRequestsPanel({
  authToken,
  onOpenImport,
  onNotify,
}: ProductRequestsPanelProps) {
  const [requests, setRequests] = useState<ProductRequestAdminView[]>([]);
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('newest');
  const [loading, setLoading] = useState(true);
  const [limit, setLimit] = useState(10);
  const [savingLimit, setSavingLimit] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/requests?status=${status}&sort=${sort}`, {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        requests?: ProductRequestAdminView[];
        error?: string;
      };
      if (res.ok && payload.ok) setRequests(payload.requests ?? []);
      else onNotify('err', payload.error ?? 'Gagal memuat permintaan produk.');
    } catch {
      onNotify('err', 'Gagal menghubungi server permintaan.');
    } finally {
      setLoading(false);
    }
  }, [authToken, status, sort, onNotify]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  useEffect(() => {
    const loadLimit = async () => {
      try {
        const res = await fetch('/api/admin/settings', {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        });
        const payload = (await res.json()) as { dailyProductRequestLimit?: number };
        if (typeof payload.dailyProductRequestLimit === 'number') {
          setLimit(payload.dailyProductRequestLimit);
        }
      } catch {
        // ignore
      }
    };
    void loadLimit();
  }, [authToken]);

  const patchStatus = async (
    id: string,
    next: 'processing' | 'available' | 'rejected',
    adminNote?: string
  ) => {
    try {
      const res = await fetch(`/api/admin/requests/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ status: next, adminNote }),
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (res.ok && payload.ok) {
        onNotify('ok', `Status permintaan diubah menjadi ${STATUS_LABELS[next]}.`);
        await load();
      } else {
        onNotify('err', payload.error ?? 'Gagal mengubah status.');
      }
    } catch {
      onNotify('err', 'Gagal menghubungi server.');
    }
  };

  const saveLimit = async () => {
    setSavingLimit(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ dailyProductRequestLimit: limit }),
      });
      const payload = (await res.json()) as { ok?: boolean; dailyProductRequestLimit?: number; error?: string };
      if (res.ok && payload.ok) {
        setLimit(payload.dailyProductRequestLimit ?? limit);
        onNotify('ok', 'Batas harian request produk diperbarui.');
      } else {
        onNotify('err', payload.error ?? 'Gagal menyimpan batas harian.');
      }
    } catch {
      onNotify('err', 'Gagal menghubungi server.');
    } finally {
      setSavingLimit(false);
    }
  };

  const pendingCount = requests.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border-subtle bg-surface p-4">
        <div>
          <h2 className="text-sm font-semibold text-on-canvas">Permintaan Produk</h2>
          <p className="mt-0.5 text-[11px] text-on-surface-muted">
            {pendingCount} permintaan menunggu. Data yang sudah tersedia masuk katalog global
            tanpa penanda pemohon.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="daily-request-limit" className="text-[11px] text-on-surface-muted">
            Batas harian per user
          </label>
          <input
            id="daily-request-limit"
            type="number"
            min={1}
            max={100}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
            className="w-20 rounded-lg border border-border-subtle bg-canvas px-2 py-1.5 text-xs text-on-canvas"
          />
          <button
            type="button"
            onClick={saveLimit}
            disabled={savingLimit}
            className="rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-primary disabled:opacity-50"
          >
            Simpan
          </button>
        </div>
      </section>

      <section className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Filter status permintaan"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-on-canvas"
        >
          <option value="all">Semua status</option>
          <option value="pending">Menunggu</option>
          <option value="processing">Diproses</option>
          <option value="available">Tersedia</option>
          <option value="rejected">Ditolak</option>
        </select>
        <select
          aria-label="Urutkan permintaan"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-on-canvas"
        >
          <option value="newest">Terbaru</option>
          <option value="requesters">Paling banyak diminta</option>
        </select>
        {loading && <Loader2 className="h-4 w-4 animate-spin text-on-surface-muted/80" />}
      </section>

      <section className="overflow-x-auto rounded-xl border border-border-subtle bg-surface">
        <table className="w-full text-left text-xs">
          <thead className="bg-canvas text-on-surface-muted/80">
            <tr>
              <th className="px-3 py-2.5 font-medium">Produk</th>
              <th className="px-3 py-2.5 font-medium">Jenis data</th>
              <th className="px-3 py-2.5 font-medium">Pemohon</th>
              <th className="px-3 py-2.5 font-medium">Peminta</th>
              <th className="px-3 py-2.5 font-medium">Waktu</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium">Aksi</th>
            </tr>
          </thead>
          <tbody>
            {requests.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-on-surface-muted/80">
                  Belum ada permintaan.
                </td>
              </tr>
            ) : (
              requests.map((request) => (
                <tr key={request.id} className="border-t border-white/5 align-top">
                  <td className="px-3 py-2.5">
                    <p className="font-mono text-[11px] text-on-canvas">{request.productId}</p>
                    {request.productName && (
                      <p className="mt-0.5 max-w-[200px] truncate text-[11px] text-on-surface-muted">
                        {request.productName}
                      </p>
                    )}
                    {request.productPrice !== null && request.productPrice !== undefined && (
                      <p className="text-[10px] tabular-nums text-on-surface-muted/80">
                        {formatIDR(request.productPrice)}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-on-surface-muted">
                    {request.requestTypes
                      .map((t) => PRODUCT_REQUEST_TYPE_LABELS[t])
                      .join(', ')}
                    {request.note && (
                      <p className="mt-1 max-w-[180px] truncate text-[10px] text-on-surface-muted/80">
                        {request.note}
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-on-canvas">
                    {request.requesterName}
                    <p className="text-[10px] text-on-surface-muted/80">{request.requesterEmail}</p>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums text-[11px] text-on-surface-muted">
                    {request.requesterCount}
                  </td>
                  <td className="px-3 py-2.5 text-[11px] text-on-surface-muted/80">
                    {formatRelativeTime(request.createdAt)}
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] ${
                        request.status === 'available'
                          ? 'border-success/30 bg-success/15 text-success'
                          : request.status === 'rejected'
                            ? 'border-error/30 bg-error/15 text-error'
                            : request.status === 'processing'
                              ? 'border-info/30 bg-info/15 text-info'
                              : 'border-warning/30 bg-warning/15 text-warning'
                      }`}
                    >
                      {STATUS_LABELS[request.status]}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {request.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => patchStatus(request.id, 'processing')}
                          className="rounded-md border border-border-subtle px-2 py-1 text-[10px] text-on-canvas hover:bg-surface-elevated"
                        >
                          Proses
                        </button>
                      )}
                      {(request.status === 'pending' || request.status === 'processing') && (
                        <button
                          type="button"
                          onClick={() => onOpenImport(request.productId, 'keywords')}
                          className="rounded-md bg-promo px-2 py-1 text-[10px] font-semibold text-on-primary"
                        >
                          Isi data
                        </button>
                      )}
                      {request.status === 'processing' && (
                        <button
                          type="button"
                          onClick={() => patchStatus(request.id, 'available')}
                          className="rounded-md border border-success/30 px-2 py-1 text-[10px] text-success"
                        >
                          Tandai tersedia
                        </button>
                      )}
                      {request.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => {
                            const reason = window.prompt('Alasan penolakan (internal):');
                            if (reason === null) return;
                            void patchStatus(request.id, 'rejected', reason);
                          }}
                          className="rounded-md border border-error/30 px-2 py-1 text-[10px] text-error"
                        >
                          Tolak
                        </button>
                      )}
                      <a
                        href={`https://shop-id.tiktok.com/view/product/${request.productId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Buka produk di TikTok Shop"
                        className="rounded-md border border-border-subtle p-1 text-on-surface-muted/80 hover:text-on-canvas"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
}
