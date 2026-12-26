'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImageOff, Package, RefreshCw, Upload, Video } from 'lucide-react';

interface ThumbnailRow {
  id: string;
  caption: string;
  thumbnailStatus?: string;
  thumbnailSource?: string;
  thumbnailKey?: string;
  image?: string;
}

interface ThumbCounts {
  all: number;
  ready: number;
  pending: number;
  missing: number;
}

interface ThumbnailManagerProps {
  authToken: string;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

function StatusBadge({ status }: { status?: string }) {
  return (
    <span
      className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] ${
        status === 'ready'
          ? 'border-success/30 bg-success/15 text-success'
          : status === 'pending'
            ? 'border-info/30 bg-info/15 text-info'
            : 'border-error/30 bg-error/15 text-error'
      }`}
    >
      {status === 'ready'
        ? 'Siap'
        : status === 'pending'
          ? 'Menunggu'
          : status === 'failed'
            ? 'Gagal'
            : 'Belum ada'}
    </span>
  );
}

function ThumbnailList({
  kind,
  rows,
  authToken,
  onNotify,
  reload,
}: {
  kind: 'video' | 'product';
  rows: ThumbnailRow[];
  authToken: string;
  onNotify: (type: 'ok' | 'err', text: string) => void;
  reload: () => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const idField = kind === 'video' ? 'videoId' : 'productId';

  const replaceThumbnail = async (row: ThumbnailRow) => {
    const url = window.prompt('URL thumbnail (https):');
    if (!url) return;
    setBusyId(row.id);
    try {
      const res = await fetch('/api/admin/thumbnails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ action: 'replace', [idField]: row.id, url }),
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      onNotify(
        payload.ok ? 'ok' : 'err',
        payload.ok ? 'Thumbnail diganti & dirender ulang.' : payload.error ?? 'Gagal mengganti thumbnail.'
      );
      await reload();
    } catch {
      onNotify('err', 'Koneksi gagal saat mengganti thumbnail.');
    } finally {
      setBusyId(null);
    }
  };

  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-border-subtle p-4 text-center text-[11px] text-on-surface-muted/80">
        Tidak ada {kind === 'video' ? 'video' : 'produk'} pada filter ini.
      </p>
    );
  }

  return (
    <>
      {rows.slice(0, 120).map((row) => (
        <div
          key={row.id}
          className="flex flex-col gap-2 rounded-lg border border-white/5 bg-canvas p-2 sm:flex-row sm:items-center"
        >
          <div
            className={`flex shrink-0 items-center justify-center overflow-hidden border border-border-subtle bg-surface-elevated ${
              kind === 'video' ? 'h-12 w-8' : 'h-12 w-12'
            } rounded-md`}
          >
            {row.image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={row.image} alt="" className="h-full w-full object-cover" />
            ) : (
              <ImageOff className="h-4 w-4 text-on-surface-muted/80" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] text-on-canvas">{row.caption}</p>
            <p className="font-mono text-[10px] text-on-surface-muted/80">{row.id}</p>
          </div>
          <StatusBadge status={row.thumbnailStatus} />
          <button
            type="button"
            onClick={() => void replaceThumbnail(row)}
            disabled={busyId === row.id}
            className="shrink-0 rounded-md border border-border-subtle px-2 py-1 text-[10px] text-on-surface-muted hover:text-on-canvas disabled:opacity-50"
          >
            {busyId === row.id ? 'Merender…' : 'Ganti thumbnail'}
          </button>
        </div>
      ))}
    </>
  );
}

export function ThumbnailManager({ authToken, onNotify }: ThumbnailManagerProps) {
  const [videoRows, setVideoRows] = useState<ThumbnailRow[]>([]);
  const [productRows, setProductRows] = useState<ThumbnailRow[]>([]);
  const [counts, setCounts] = useState<ThumbCounts>({ all: 0, ready: 0, pending: 0, missing: 0 });
  const [productCounts, setProductCounts] = useState<ThumbCounts>({
    all: 0,
    ready: 0,
    pending: 0,
    missing: 0,
  });
  const [warning, setWarning] = useState<string | null>(null);
  const [filter, setFilter] = useState<'missing' | 'all' | 'pending'>('missing');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/admin/thumbnails?filter=${filter}`, {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        videos?: ThumbnailRow[];
        products?: ThumbnailRow[];
        counts?: ThumbCounts;
        productCounts?: ThumbCounts;
        warning?: string;
        error?: string;
      };
      if (res.ok && payload.ok) {
        setVideoRows(payload.videos ?? []);
        setProductRows(payload.products ?? []);
        if (payload.counts) setCounts(payload.counts);
        if (payload.productCounts) setProductCounts(payload.productCounts);
        setWarning(payload.warning ?? null);
      } else {
        onNotify('err', payload.error ?? 'Gagal memuat status thumbnail.');
      }
    } catch {
      onNotify('err', 'Gagal menghubungi server thumbnail.');
    }
  }, [authToken, filter, onNotify]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const retryAll = async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/thumbnails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ action: 'retry' }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        processed?: number;
        failed?: number;
        error?: string;
      };
      if (res.ok && payload.ok) {
        onNotify('ok', `Thumbnail diproses: ${payload.processed ?? 0} (gagal ${payload.failed ?? 0}).`);
        await load();
      } else {
        onNotify('err', payload.error ?? 'Gagal memproses thumbnail.');
      }
    } catch {
      onNotify('err', 'Gagal menghubungi server thumbnail.');
    } finally {
      setBusy(false);
    }
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('action', 'upload');
      Array.from(files).forEach((file) => form.append('files', file));
      const res = await fetch('/api/admin/thumbnails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
        body: form,
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        results?: Array<{ file: string; ok: boolean; error?: string }>;
        error?: string;
      };
      if (res.ok && payload.ok) {
        onNotify('ok', 'Thumbnail berhasil diunggah.');
      } else {
        const failed = payload.results?.filter((r) => !r.ok) ?? [];
        onNotify('err', failed[0]?.error ?? payload.error ?? 'Sebagian thumbnail gagal diproses.');
      }
      await load();
    } catch {
      onNotify('err', 'Gagal mengunggah thumbnail.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-border-subtle bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-on-canvas">Manajemen Thumbnail</h2>
          <p className="mt-0.5 text-[11px] text-on-surface-muted">
            Pipeline otomatis: setiap input konten/produk dengan gambar atau URL TikTok dirender
            otomatis (unduh → proses → penyimpanan lokal). Upload manual dengan nama{' '}
            <code className="rounded bg-canvas px-1 py-0.5">&lt;video_id&gt;.jpg|png|webp</code>{' '}
            tetap tersedia.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter status thumbnail"
            value={filter}
            onChange={(e) => setFilter(e.target.value as 'missing' | 'all' | 'pending')}
            className="rounded-lg border border-border-subtle bg-canvas px-2 py-1.5 text-xs text-on-canvas"
          >
            <option value="missing">Belum ada / gagal</option>
            <option value="pending">Menunggu diproses</option>
            <option value="all">Semua item</option>
          </select>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-on-primary hover:opacity-80 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" />
            Upload gambar
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(e) => void uploadFiles(e.target.files)}
          />
          <button
            type="button"
            onClick={retryAll}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-[11px] text-on-canvas hover:bg-surface-elevated disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
            Proses ulang
          </button>
        </div>
      </div>

      {warning && (
        <p className="rounded-lg border border-warning/30 bg-warning/15 px-3 py-2 text-[11px] text-warning">
          {warning}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {/* Video */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-on-surface-muted">
            <Video className="h-3.5 w-3.5 text-promo" />
            <span className="font-semibold text-on-canvas">Thumbnail Video</span>
            <span>Siap: {counts.ready}</span>
            <span>·</span>
            <span>Pending: {counts.pending}</span>
            <span>·</span>
            <span>Belum/gagal: {counts.missing}</span>
            <span>·</span>
            <span>Total: {counts.all}</span>
          </div>
          <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
            <ThumbnailList
              kind="video"
              rows={videoRows}
              authToken={authToken}
              onNotify={onNotify}
              reload={load}
            />
          </div>
        </div>

        {/* Produk */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-on-surface-muted">
            <Package className="h-3.5 w-3.5 text-promo" />
            <span className="font-semibold text-on-canvas">Thumbnail Produk</span>
            <span>Siap: {productCounts.ready}</span>
            <span>·</span>
            <span>Pending: {productCounts.pending}</span>
            <span>·</span>
            <span>Belum/gagal: {productCounts.missing}</span>
            <span>·</span>
            <span>Total: {productCounts.all}</span>
          </div>
          <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
            <ThumbnailList
              kind="product"
              rows={productRows}
              authToken={authToken}
              onNotify={onNotify}
              reload={load}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
