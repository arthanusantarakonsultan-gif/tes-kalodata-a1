'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, Loader2, Send, XCircle } from 'lucide-react';
import { useWorkspace } from '../WorkspaceProvider';
import { formatRelativeTime } from '@/lib/format';
import { extractProductIdFromInput } from '@/lib/request-utils';
import type {
  ProductRequestStatus,
  ProductRequestType,
} from '@/lib/types';

const TYPE_OPTIONS: Array<{ id: ProductRequestType; label: string; hint: string }> = [
  { id: 'product_view', label: 'Produk TikTok Shop', hint: 'Detail produk dan harga' },
  { id: 'related_content', label: 'Konten / Video', hint: 'Video affiliate dengan metrik' },
  { id: 'keyword_volume', label: 'Keyword & Volume', hint: 'Volume, tren, kompetisi, gap' },
];

const STATUS_LABELS: Record<ProductRequestStatus, string> = {
  pending: 'Menunggu',
  processing: 'Diproses',
  available: 'Selesai',
  rejected: 'Perlu Revisi',
};

const PRIORITY_OPTIONS = ['Normal', 'Prioritas', 'Urgent'] as const;
type RequestPriority = (typeof PRIORITY_OPTIONS)[number];

interface RequestRow {
  id: string;
  productId: string;
  requestTypes: ProductRequestType[];
  note: string;
  status: ProductRequestStatus;
  publicNote: string;
  createdAt: string;
  resolvedAt: string | null;
}

interface Quota {
  used: number;
  limit: number;
  remaining: number;
  resetAt: string;
}

export function RequestProductPage() {
  const { products, syncVersion, navigateTo, showToast, authToken, sessionUser } = useWorkspace();
  const [productIdInput, setProductIdInput] = useState('');
  const [types, setTypes] = useState<ProductRequestType[]>(['keyword_volume']);
  const [topic, setTopic] = useState('');
  const [priority, setPriority] = useState<RequestPriority>('Normal');
  const [referenceLink, setReferenceLink] = useState('');
  const [detail, setDetail] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'processing' | 'available'>('all');
  const [submitting, setSubmitting] = useState(false);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [quota, setQuota] = useState<Quota | null>(null);
  const [loading, setLoading] = useState(true);

  const loadRequests = useCallback(async () => {
    // Endpoint /api/requests khusus akun member — akun admin memantau request
    // lewat Admin Studio, jadi jangan panggil endpoint ini dari workspace admin.
    if (sessionUser.role !== 'member') return;
    try {
      const res = await fetch('/api/requests', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) return;
      const payload = (await res.json()) as {
        requests?: RequestRow[];
        quota?: Quota;
      };
      if (Array.isArray(payload.requests)) setRequests(payload.requests);
      if (payload.quota) setQuota(payload.quota);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [authToken, sessionUser.role]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadRequests();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadRequests, syncVersion]);

  const resetLabel = useMemo(() => {
    if (!quota?.resetAt) return '00:00 WIB';
    return formatRelativeTime(quota.resetAt);
  }, [quota]);

  const toggleType = (id: ProductRequestType) => {
    setTypes((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]
    );
  };

  const composedNote = useMemo(() => {
    const parts: string[] = [];
    if (topic.trim()) parts.push(topic.trim());
    if (priority !== 'Normal') parts.push(`[${priority}]`);
    if (detail.trim()) parts.push(detail.trim());
    if (referenceLink.trim()) parts.push(`Ref: ${referenceLink.trim()}`);
    return parts.join(' — ').slice(0, 280);
  }, [topic, priority, detail, referenceLink]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          productId: productIdInput,
          requestTypes: types,
          note: composedNote,
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        available?: boolean;
        remaining?: number;
        limit?: number;
        resetAt?: string;
      };
      if (!res.ok || !payload.ok) {
        showToast(payload.error ?? 'Gagal mengirim permintaan.');
        return;
      }
      if (payload.available) {
        showToast('Data produk ini sudah tersedia di katalog.');
        const id = extractProductIdFromInput(productIdInput);
        const product = products.find((item) => item.id === id);
        navigateTo('product-keyword-volume', product ? { product } : undefined);
        return;
      }
      showToast(`Permintaan terkirim. Sisa ${payload.remaining ?? 0} dari ${payload.limit ?? 10} hari ini.`);
      setProductIdInput('');
      setTopic('');
      setPriority('Normal');
      setReferenceLink('');
      setDetail('');
      setTypes(['keyword_volume']);
      await loadRequests();
    } catch {
      showToast('Gagal menghubungi server.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredRequests = useMemo(() => {
    if (statusFilter === 'processing') {
      return requests.filter((r) => r.status === 'pending' || r.status === 'processing');
    }
    if (statusFilter === 'available') {
      return requests.filter((r) => r.status === 'available' || r.status === 'rejected');
    }
    return requests;
  }, [requests, statusFilter]);

  const totalRequests = requests.length;
  const processingCount = requests.filter(
    (r) => r.status === 'pending' || r.status === 'processing'
  ).length;
  const doneCount = requests.filter(
    (r) => r.status === 'available' || r.status === 'rejected'
  ).length;

  return (
    <div className="mx-auto max-w-[1220px] w-full flex flex-col gap-8 py-1">
      {/* Heading + KPI */}
      <section className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] leading-9 font-bold tracking-[-0.5px] text-on-canvas">
            Request Data &amp; Layanan
          </h1>
          <p className="text-sm text-on-surface-muted mt-1 max-w-2xl">
            Ajukan permintaan data produk, konten trending, riset keyword, fitur baru,
            atau kebutuhan layanan lainnya.
          </p>
          {quota && (
            <p className="mt-2 inline-flex rounded-lg border border-promo/30 bg-promo-container px-2.5 py-1 text-[11px] text-promo">
              Sisa {quota.remaining} dari {quota.limit} permintaan hari ini (reset {resetLabel})
            </p>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 shrink-0">
          <div className="bg-surface border border-border-subtle rounded-[10px] px-4 py-3 text-center">
            <span className="text-[11px] text-on-surface-muted block">Total Request</span>
            <span className="text-[18px] font-semibold tabular-nums text-on-surface">
              {totalRequests}
            </span>
          </div>
          <div className="bg-surface border border-border-subtle rounded-[10px] px-4 py-3 text-center">
            <span className="text-[11px] text-on-surface-muted block">Diproses</span>
            <span className="text-[18px] font-semibold tabular-nums text-promo">
              {processingCount}
            </span>
          </div>
          <div className="bg-surface border border-border-subtle rounded-[10px] px-4 py-3 text-center">
            <span className="text-[11px] text-on-surface-muted block">Selesai</span>
            <span className="text-[18px] font-semibold tabular-nums text-success">
              {doneCount}
            </span>
          </div>
        </div>
      </section>

      {/* Ruang kerja 2 kolom */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Kiri: formulir */}
        <div className="lg:col-span-7 bg-surface border border-border-subtle rounded-[10px] p-5 sm:p-6 flex flex-col gap-5">
          <div>
            <span className="text-[13px] font-semibold text-on-surface block mb-2">
              Pilih Jenis Layanan / Request
            </span>
            <div className="flex flex-wrap gap-1.5" id="type-pills">
              {TYPE_OPTIONS.map((option) => {
                const active = types.includes(option.id);
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => toggleType(option.id)}
                    aria-pressed={active}
                    title={option.hint}
                    className={`px-3 py-1.5 rounded-lg border text-[13px] font-medium transition-colors duration-150 ${
                      active
                        ? 'bg-promo-container text-promo border-promo/30'
                        : 'bg-canvas text-on-surface-muted border-border-subtle hover:text-on-surface'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <form id="req-form" onSubmit={submit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="request-product-id" className="text-[12px] font-medium text-on-surface">
                Product ID / URL TikTok Shop
              </label>
              <input
                id="request-product-id"
                type="text"
                value={productIdInput}
                onChange={(e) => setProductIdInput(e.target.value)}
                placeholder="1729401829301 atau https://shop-id.tiktok.com/view/product/..."
                className="h-11 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="request-topic" className="text-[12px] font-medium text-on-surface">
                Judul / Topik Request
              </label>
              <input
                id="request-topic"
                type="text"
                value={topic}
                onChange={(e) => setTopic(e.target.value.slice(0, 80))}
                placeholder="Contoh: Tambahkan data keyword kategori Skincare Bayi atau fitur export CSV"
                className="h-11 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="request-service" className="text-[12px] font-medium text-on-surface">
                  Layanan Terkait
                </label>
                <select
                  id="request-service"
                  value={types[0] ?? 'keyword_volume'}
                  onChange={(e) => setTypes([e.target.value as ProductRequestType])}
                  className="h-11 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface focus:border-promo focus:outline-none"
                >
                  {TYPE_OPTIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="request-priority" className="text-[12px] font-medium text-on-surface">
                  Prioritas
                </label>
                <select
                  id="request-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as RequestPriority)}
                  className="h-11 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface focus:border-promo focus:outline-none"
                >
                  {PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="request-reference" className="text-[12px] font-medium text-on-surface">
                Link / Referensi <span className="text-on-surface-muted font-normal">(Opsional)</span>
              </label>
              <input
                id="request-reference"
                type="text"
                value={referenceLink}
                onChange={(e) => setReferenceLink(e.target.value.slice(0, 300))}
                placeholder="Tempel URL produk, video TikTok, atau referensi lainnya..."
                className="h-11 px-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="request-note" className="text-[12px] font-medium text-on-surface">
                Detail Kebutuhan
              </label>
              <textarea
                id="request-note"
                value={detail}
                onChange={(e) => setDetail(e.target.value.slice(0, 280))}
                rows={3}
                placeholder="Jelaskan data, niche, atau layanan spesifik yang Anda butuhkan..."
                className="p-3 rounded-lg bg-canvas border border-border-subtle text-[13px] text-on-surface placeholder:text-on-surface-muted focus:border-promo focus:outline-none resize-none"
              />
              <p className="text-right text-[10px] tabular-nums text-on-surface-muted">
                {composedNote.length}/280
              </p>
            </div>

            <div className="flex items-center justify-end pt-1">
              <button
                type="submit"
                disabled={submitting || types.length === 0}
                className="inline-flex items-center gap-2 h-11 px-5 rounded-lg bg-primary text-on-primary text-[13px] font-semibold hover:opacity-90 transition-opacity disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                Kirim Request
              </button>
            </div>
          </form>
        </div>

        {/* Kanan: riwayat & status */}
        <div
          id="history"
          className="lg:col-span-5 bg-surface border border-border-subtle rounded-[10px] p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between gap-2 flex-wrap pb-2 border-b border-border-subtle">
            <h2 className="text-[18px] font-semibold text-on-surface">
              Riwayat &amp; Status Request
            </h2>
            <div className="flex items-center gap-1" role="tablist">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'processing', label: 'Diproses' },
                  { id: 'available', label: 'Selesai' },
                ] as const
              ).map((t) => {
                const active = statusFilter === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setStatusFilter(t.id)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium ${
                      active
                        ? 'bg-surface-elevated text-on-surface'
                        : 'text-on-surface-muted hover:text-on-surface'
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {loading ? (
              <p className="text-[13px] text-on-surface-muted py-4 text-center">Memuat...</p>
            ) : filteredRequests.length === 0 ? (
              <p className="text-[13px] text-on-surface-muted py-4 text-center">
                Belum ada permintaan yang cocok.
              </p>
            ) : (
              filteredRequests.map((request) => (
                <div
                  key={request.id}
                  className="p-3 rounded-lg bg-canvas border border-border-subtle flex flex-col gap-1"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[13px] font-medium text-on-surface leading-snug min-w-0">
                      {request.note.split(' — ')[0] || `Produk ${request.productId}`}
                    </p>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
                        request.status === 'available'
                          ? 'bg-success/15 text-success'
                          : request.status === 'rejected'
                            ? 'bg-error/15 text-error'
                            : 'bg-promo-container text-promo'
                      }`}
                    >
                      {request.status === 'available' && <CheckCircle2 className="w-3 h-3 inline mr-0.5" />}
                      {request.status === 'rejected' && <XCircle className="w-3 h-3 inline mr-0.5" />}
                      {request.status !== 'available' &&
                        request.status !== 'rejected' &&
                        <Clock className="w-3 h-3 inline mr-0.5" />}
                      {STATUS_LABELS[request.status]}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-on-surface-muted flex-wrap">
                    <span className="text-promo">
                      {request.requestTypes
                        .map((t) => TYPE_OPTIONS.find((o) => o.id === t)?.label ?? t)
                        .join(', ')}
                    </span>
                    <span>·</span>
                    <span className="font-mono">{request.productId}</span>
                  </div>
                  {request.publicNote && (
                    <p className="text-[11px] text-promo">{request.publicNote}</p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
