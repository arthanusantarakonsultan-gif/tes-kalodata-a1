'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns3,
  Download,
  Edit3,
  FileSpreadsheet,
  Filter,
  History,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { CANONICAL_IMPORT_FIELDS } from '@/lib/import-mapping';
import { REVIEW_CATEGORY_LABEL, TIKTOK_SHOP_ID_SEED_TREE } from '@/lib/categories';
import type {
  AdminCatalogSection,
  ImportHistoryEntry,
  ImportRowStatus,
  ImportSectionChoice,
  StagedImportRow,
} from '@/lib/types';
import type { StagingViewResponse } from '@/lib/import-service';

const MANUAL_CATEGORY_OPTIONS = [
  ...TIKTOK_SHOP_ID_SEED_TREE.map((c) => c.name),
  REVIEW_CATEGORY_LABEL,
];

const SUBCATEGORY_BY_MAIN = new Map(
  TIKTOK_SHOP_ID_SEED_TREE.map((main) => [
    main.name,
    main.subcategories.map((sub) => sub.name),
  ])
);

const SECTION_LABELS: Record<AdminCatalogSection | 'REVIEW', string> = {
  content: 'Trending Content',
  products: 'Trending Products',
  keywords: 'Keyword Volume',
  'product-view': 'Product View',
  REVIEW: 'Perlu Tinjau',
};

const STATUS_BADGE_MAP: Record<
  ImportRowStatus,
  { label: string; className: string }
> = {
  NEW: {
    label: 'BARU',
    className: 'bg-success/15 text-success border-success/40',
  },
  UPDATE: {
    label: 'PEMBARUAN',
    className: 'bg-info/15 text-info border-info/30',
  },
  DUPLICATE: {
    label: 'DUPLIKAT',
    className: 'bg-surface-hover text-on-surface-muted border-border-subtle',
  },
  REVIEW: {
    label: 'PERLU TINJAU',
    className: 'bg-warning/15 text-warning border-amber-400/35',
  },
  INVALID: {
    label: 'TIDAK VALID',
    className: 'bg-error/15 text-error border-red-400/35',
  },
};

const MIXED_SAMPLE_TSV = [
  'section\tid\tproduct_id\tcaption\tname\tkeyword\tcreator_handle\tshop_name\tprice\tsales\tviews\tcategory\ttiktok_url',
  'content\t7719991112223334441\t1738327764336346660\tReview Sunscreen SPF 50 tanpa whitecast\t\t\t@nadia.glow\t\t\t1240\t88500\t\thttps://www.tiktok.com/@nadia.glow/video/7719991112223334441',
  'products\t\t1739000111222333445\t\tEarbuds TWS Bluetooth ANC Pro\t\t\tAudio Official ID\t249000\t640\t\t\t',
  'keywords\t\t1738327764336346660\t\t\tsunscreen ringan kulit berminyak\t\t\t\t\t42000\t\t',
  '\t\t1739000111222333999\t\tProduk Serbaguna Minimalis Unik\t\t\tToko Baru\t99000\t120\t\t\t',
  '\t\t\t\tProduk Harga Asing\t\t\tToko Luar\t$29\t10\t\tElectronics\t',
].join('\n');

const PARTIAL_VIDEO_SAMPLE_JSON = `[
  {"video_id":7698586464937954581,"total_sales":936,"gmv_idr":108440000,"product_id":1737796693388133506,"commission_pct":5},
  {"video_id":7699412184199187730,"total_sales":477,"gmv_idr":55220000,"product_id":1737796693388133506,"commission_pct":5}
]`;

const MAPPING_METHOD_LABELS: Record<string, { label: string; cls: string }> = {
  profile: { label: 'Profil Tersimpan', cls: 'bg-emerald-500/15 text-success border-success/30' },
  explicit: { label: 'Cocok Persis', cls: 'bg-promo-container text-promo border-promo/30' },
  alias: { label: 'Alias Kolom', cls: 'bg-info/15 text-info border-info/30' },
  suffix: { label: 'Deteksi Satuan', cls: 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30' },
  value: { label: 'Pola Nilai', cls: 'bg-warning/15 text-warning border-warning/30' },
  unmapped: { label: 'Simpan ke Ekstra', cls: 'bg-surface-hover text-on-surface-muted border-border-subtle' },
};

interface BulkImportPanelProps {
  authToken: string;
  importHistory: ImportHistoryEntry[];
  onRefreshOverview: () => Promise<boolean>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
  seed?: { productId: string; section: 'keywords' | 'content' | 'product-view' };
  onSeedConsumed?: () => void;
}

export function BulkImportPanel({
  authToken,
  importHistory,
  onRefreshOverview,
  onNotify,
  seed,
  onSeedConsumed,
}: BulkImportPanelProps) {
  const [rawInput, setRawInput] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [sourceName, setSourceName] = useState('Export Eksternal');
  const [sectionOverride, setSectionOverride] =
    useState<ImportSectionChoice>('auto');
  const [batchCategory, setBatchCategory] = useState('');
  const [batchSubCategory, setBatchSubCategory] = useState('');
  const [sheetName, setSheetName] = useState('');

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [patchingStaging, setPatchingStaging] = useState(false);
  const [committing, setCommitting] = useState(false);

  const [staging, setStaging] = useState<StagingViewResponse | null>(null);
  const [filterStatus, setFilterStatus] = useState<ImportRowStatus | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [previewBatchCategory, setPreviewBatchCategory] = useState('');
  const [previewBatchSubCategory, setPreviewBatchSubCategory] = useState('');
  const [showColumnReport, setShowColumnReport] = useState(false);
  const [rowCatDrafts, setRowCatDrafts] = useState<Record<string, string>>({});
  const [rowSubCatDrafts, setRowSubCatDrafts] = useState<Record<string, string>>({});

  const [bulkReviewCategory, setBulkReviewCategory] = useState('Beauty');
  const [bulkReviewSubCategory, setBulkReviewSubCategory] = useState('');
  const [saveMappingProfile, setSaveMappingProfile] = useState(true);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!seed?.productId) return;
    const timer = setTimeout(() => {
    const template =
      seed.section === 'keywords'
        ? JSON.stringify(
            {
              section: 'keywords',
              product_id: seed.productId,
              keyword: 'ganti dengan keyword',
              estimated_volume: 0,
              growth: 0,
              competition: 'Medium',
            },
            null,
            2
          )
        : seed.section === 'content'
          ? JSON.stringify(
              {
                section: 'content',
                video_id: 'ganti_dengan_video_id',
                product_id: seed.productId,
                caption: 'Ganti caption',
                views: 0,
                sales: 0,
              },
              null,
              2
            )
          : JSON.stringify(
              {
                section: 'product-view',
                product_id: seed.productId,
                harga_idr: 0,
                komisi_persen: 0,
                total_sales: 0,
                analisis: 'Ganti analisis',
              },
              null,
              2
            );
    setRawInput(template);
    setSectionOverride(seed.section);
    onNotify('ok', `Form impor diisi untuk produk ${seed.productId}.`);
    onSeedConsumed?.();
    }, 0);
    return () => clearTimeout(timer);
  }, [seed, onNotify, onSeedConsumed]);
  const [commitResult, setCommitResult] = useState<{
    syncVersion: number;
    historyEntry: ImportHistoryEntry;
  } | null>(null);

  const commitIdemRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeStep: 1 | 2 | 3 | 4 = useMemo(() => {
    if (commitResult) return 4;
    if (!staging) return 1;
    if (!staging.mappingConfirmed && staging.ambiguousColumns.length > 0) return 2;
    return 3;
  }, [commitResult, staging]);

  const runPreview = async (overrideSheet?: string) => {
    if (!selectedFile && !rawInput.trim()) {
      onNotify('err', 'Tempel data tabel/JSON atau pilih file terlebih dahulu.');
      return;
    }

    setLoadingPreview(true);
    setCommitResult(null);
    commitIdemRef.current = null;
    try {
      let res: Response;
      const targetSheet = overrideSheet ?? sheetName;

      if (selectedFile) {
        const form = new FormData();
        form.append('file', selectedFile);
        form.append('sectionOverride', sectionOverride);
        form.append('sourceName', sourceName.trim() || selectedFile.name);
        if (batchCategory.trim()) form.append('batchCategory', batchCategory.trim());
        if (batchSubCategory.trim()) form.append('batchSubCategory', batchSubCategory.trim());
        if (targetSheet) form.append('sheetName', targetSheet);
        res = await fetch('/api/admin/imports/preview', {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}` },
          body: form,
        });
      } else {
        res = await fetch('/api/admin/imports/preview', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            rawInput,
            sectionOverride,
            ...(batchCategory.trim() ? { batchCategory: batchCategory.trim() } : {}),
            ...(batchSubCategory.trim() ? { batchSubCategory: batchSubCategory.trim() } : {}),
            sourceName: sourceName.trim() || 'Tempel Tabel',
            ...(targetSheet ? { sheetName: targetSheet } : {}),
          }),
        });
      }

      const payload = (await res.json()) as {
        ok?: boolean;
        staging?: StagingViewResponse;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.staging) {
        onNotify('err', payload.error ?? 'Gagal memeriksa data impor.');
        return;
      }

      setStaging(payload.staging);
      setPreviewBatchCategory(payload.staging.batchCategory ?? '');
      setPreviewBatchSubCategory(payload.staging.batchSubCategory ?? '');
      setRowCatDrafts({});
      setRowSubCatDrafts({});
      if (payload.staging.sheetName) {
        setSheetName(payload.staging.sheetName);
      }
      setFilterStatus('ALL');
      setSearchQuery('');
      setPage(1);
      onNotify(
        'ok',
        `Pratinjau siap: ${payload.staging.summary.totalRows} baris diperiksa (${payload.staging.summary.newCount} baru, ${payload.staging.summary.reviewCount} perlu tinjau).`
      );
    } catch {
      onNotify('err', 'Koneksi gagal saat mengirim pratinjau impor.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const fetchStagingPage = async (
    nextFilter = filterStatus,
    nextSearch = searchQuery,
    nextPage = page
  ) => {
    if (!staging) return;
    try {
      const qs = new URLSearchParams({
        filterStatus: nextFilter,
        search: nextSearch,
        page: String(nextPage),
        pageSize: '50',
      });
      const res = await fetch(`/api/admin/imports/${staging.importId}?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        staging?: StagingViewResponse;
        error?: string;
      };
      if (res.ok && data.ok && data.staging) {
        setStaging(data.staging);
      }
    } catch {
      // ignore transient view error
    }
  };

  const patchStaging = async (body: Record<string, unknown>, successMsg?: string) => {
    if (!staging) return;
    setPatchingStaging(true);
    try {
      const res = await fetch(`/api/admin/imports/${staging.importId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          expectedRevision: staging.revision,
          ...body,
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        staging?: StagingViewResponse;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.staging) {
        onNotify('err', payload.error ?? 'Gagal memperbarui pratinjau staging.');
        return;
      }
      setStaging(payload.staging);
      setPreviewBatchCategory(payload.staging.batchCategory ?? '');
      setPreviewBatchSubCategory(payload.staging.batchSubCategory ?? '');
      setRowCatDrafts({});
      setRowSubCatDrafts({});
      if (successMsg) onNotify('ok', successMsg);
    } catch {
      onNotify('err', 'Gagal menghubungi server saat memperbarui staging.');
    } finally {
      setPatchingStaging(false);
    }
  };

  const handleDownloadProblemsCsv = async () => {
    if (!staging) return;
    try {
      const res = await fetch(
        `/api/admin/imports/${staging.importId}?format=csv-problems`,
        {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        }
      );
      if (!res.ok) {
        onNotify('err', 'Gagal mengunduh file baris bermasalah.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `baris_bermasalah_${staging.importId}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('ok', 'Daftar baris bermasalah (.csv) berhasil diunduh.');
    } catch {
      onNotify('err', 'Gagal mengunduh CSV baris bermasalah.');
    }
  };

  const handleCommit = async () => {
    if (!staging || committing) return;
    setCommitting(true);
    if (!commitIdemRef.current) {
      commitIdemRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `imp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }

    try {
      const res = await fetch(`/api/admin/imports/${staging.importId}/commit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
          'x-idempotency-key': commitIdemRef.current,
        },
        body: JSON.stringify({
          revision: staging.revision,
          saveMappingProfile,
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        syncVersion?: number;
        historyEntry?: ImportHistoryEntry;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.historyEntry) {
        onNotify('err', payload.error ?? 'Gagal menyimpan hasil impor ke katalog.');
        return;
      }

      setCommitResult({
        syncVersion: payload.syncVersion ?? staging.targetSyncVersion + 1,
        historyEntry: payload.historyEntry,
      });
      onNotify(
        'ok',
        `Impor tersimpan: ${payload.historyEntry.savedCount} baris dipublikasikan (v${payload.syncVersion}).`
      );
      await onRefreshOverview();
    } catch {
      onNotify('err', 'Gagal menghubungi server saat menyimpan katalog.');
    } finally {
      setCommitting(false);
    }
  };

  const openInlineEdit = (row: StagedImportRow) => {
    const raw = row.rawRow;
    const norm = row.normalized as Record<string, unknown> | null;
    setEditingRowId(row.rowId);
    setEditDraft({
      caption: String(norm?.caption ?? raw.caption ?? raw.desc ?? raw.judul ?? ''),
      name: String(norm?.name ?? raw.name ?? raw.nama ?? raw.nama_produk ?? ''),
      keyword: String(norm?.keyword ?? raw.keyword ?? raw.kata_kunci ?? ''),
      productId: String(norm?.productId ?? raw.productId ?? raw.product_id ?? raw.id ?? ''),
      price: String(norm?.price ?? raw.price ?? raw.harga ?? raw.harga_idr ?? ''),
      sales: String(norm?.sales ?? raw.sales ?? raw.total_sales ?? ''),
      estimatedGmv: String(norm?.estimatedGmv ?? raw.gmv_idr ?? raw.gmv ?? ''),
      commission: String(norm?.commission ?? raw.commission_pct ?? raw.commission ?? ''),
      tiktokUrl: String(norm?.tiktokUrl ?? raw.tiktokUrl ?? raw.tiktok_url ?? raw.url ?? ''),
    });
  };

  const saveInlineEdit = async (rowId: string) => {
    const cleanedCells: Record<string, string> = {};
    for (const [k, v] of Object.entries(editDraft)) {
      if (v.trim()) cleanedCells[k] = v.trim();
    }
    setEditingRowId(null);
    await patchStaging(
      { editCells: [{ rowId, cells: cleanedCells }] },
      'Perubahan baris diperiksa ulang.'
    );
  };

  const problemCount = staging
    ? staging.summary.reviewCount +
      staging.summary.invalidCount +
      staging.summary.duplicateCount
    : 0;

  return (
    <div className="space-y-6">
      <datalist id="katalis-category-suggestions">
        <option value="Beauty" />
        {MANUAL_CATEGORY_OPTIONS.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {/* 4-Step Progress Banner */}
      <section className="rounded-xl border border-border-subtle bg-surface p-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[
            { num: 1, title: '1. Tempel / Unggah', desc: 'TSV, CSV, XLSX, Markdown, JSON' },
            { num: 2, title: '2. Periksa', desc: 'Deteksi skema, section & kategori' },
            { num: 3, title: '3. Tinjau', desc: 'Koreksi anomali & pilih update' },
            { num: 4, title: '4. Simpan', desc: 'Publikasi atomik ke katalog aktif' },
          ].map((step) => {
            const isCurrent = activeStep === step.num;
            const isCompleted = activeStep > step.num;
            return (
              <div
                key={step.num}
                className={`rounded-lg border px-3 py-2.5 transition-colors ${
                  isCurrent
                    ? 'border-promo bg-promo-container text-on-canvas'
                    : isCompleted
                    ? 'border-success/40 bg-success/10 text-on-canvas'
                    : 'border-border-subtle bg-canvas text-on-surface-muted'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  {isCompleted ? (
                    <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <span
                      className={`inline-flex h-4 w-4 items-center justify-center rounded-full text-[10px] font-mono ${
                        isCurrent
                          ? 'bg-promo text-on-promo'
                          : 'bg-surface-hover text-on-surface-muted'
                      }`}
                    >
                      {step.num}
                    </span>
                  )}
                  <span>{step.title}</span>
                </div>
                <p className="mt-1 text-[11px] opacity-80">{step.desc}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Step 1: Upload / Paste Panel */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-on-canvas flex items-center gap-2">
              <Layers className="h-4 w-4 text-promo" />
              <span>Satu Pintu Impor Massal Multi-Format</span>
            </h2>
            <p className="text-xs text-on-surface-muted mt-0.5">
              Tempel JSON datar/terkelompok, tabel Markdown, CSV/TSV, atau unggah XLSX sekali. Sistem memahami kolom, ID 19 digit, dan tujuan setiap baris otomatis.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setRawInput(PARTIAL_VIDEO_SAMPLE_JSON);
                setSourceName('Contoh JSON Video 19-Digit');
                setSectionOverride('auto');
                setBatchCategory('Beauty');
                setBatchSubCategory('Serum');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-promo/30 bg-canvas px-3 py-1.5 text-xs font-medium text-promo hover:bg-surface-elevated"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Contoh JSON Video</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedFile(null);
                setRawInput(MIXED_SAMPLE_TSV);
                setSourceName('Contoh Campuran 4 Section');
                setSectionOverride('auto');
                setBatchCategory('');
                setBatchSubCategory('');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-on-surface-muted hover:text-on-canvas hover:bg-surface-elevated"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Muat Contoh Campuran</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label
              htmlFor="bulk-source-name"
              className="block text-[11px] text-on-surface-muted mb-1"
            >
              Nama Sumber Data
            </label>
            <input
              id="bulk-source-name"
              type="text"
              value={sourceName}
              onChange={(e) => setSourceName(e.target.value)}
              placeholder="contoh: Kalodata / FastMoss / Export JSON"
              className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor="bulk-section-override"
              className="block text-[11px] text-on-surface-muted mb-1"
            >
              Mode Deteksi Section
            </label>
            <select
              id="bulk-section-override"
              value={sectionOverride}
              onChange={(e) =>
                setSectionOverride(e.target.value as ImportSectionChoice)
              }
              className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
            >
              <option value="auto">Auto-Deteksi per Baris (Direkomendasikan)</option>
              <option value="content">Paksa semua ke Trending Content</option>
              <option value="products">Paksa semua ke Trending Products</option>
              <option value="keywords">Paksa semua ke Keyword Volume</option>
              <option value="product-view">Paksa semua ke Product View</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-on-surface-muted mb-1">
              Unggah File (.xlsx, .csv, .tsv, .json, .md · maks. 2MB)
            </label>
            <div className="flex items-center gap-2">
              <label className="flex-1 inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas hover:border-promo">
                <FileSpreadsheet className="h-3.5 w-3.5 text-promo" />
                <span className="truncate">
                  {selectedFile ? selectedFile.name : 'Pilih File Tabel / Excel...'}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.csv,.tsv,.json,.jsonl,.md,.markdown,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setSelectedFile(f);
                    setSheetName('');
                  }}
                />
              </label>
              {selectedFile && (
                <button
                  type="button"
                  aria-label="Hapus file terpilih"
                  onClick={() => {
                    setSelectedFile(null);
                    setSheetName('');
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="rounded-lg border border-border-subtle bg-canvas p-2 text-on-surface-muted hover:text-on-canvas"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border-subtle bg-canvas p-3 space-y-2">
          <p className="text-[11px] font-medium text-on-surface-muted">
            Kategori batch (default untuk seluruh baris)
          </p>
          <div className="grid grid-cols-1 gap-2 md:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-[10px] text-on-surface-muted/80">Kategori utama</span>
              <select
                aria-label="Kategori utama batch"
                value={batchCategory}
                onChange={(e) => {
                  setBatchCategory(e.target.value);
                  setBatchSubCategory('');
                }}
                className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
              >
                <option value="">Tidak ada (pakai data per baris)</option>
                {MANUAL_CATEGORY_OPTIONS.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] text-on-surface-muted/80">Subkategori</span>
              <select
                aria-label="Subkategori batch"
                value={batchSubCategory}
                onChange={(e) => setBatchSubCategory(e.target.value)}
                disabled={!batchCategory}
                className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none disabled:opacity-50"
              >
                <option value="">Semua subkategori</option>
                {(SUBCATEGORY_BY_MAIN.get(batchCategory) ?? []).map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] text-on-surface-muted/80">Atau kategori baru</span>
              <input
                aria-label="Tambah kategori baru"
                type="text"
                maxLength={60}
                placeholder="cth: Kriya Nusantara"
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  const value = (e.currentTarget as HTMLInputElement).value.trim();
                  if (!value) return;
                  setBatchCategory(value);
                  setBatchSubCategory('');
                  (e.currentTarget as HTMLInputElement).value = '';
                }}
                className="w-full rounded-lg border border-border-subtle bg-surface px-2.5 py-2 text-xs text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
              />
            </label>
          </div>
          <p className="text-[10px] text-on-surface-muted/80">
            Prioritas kategori per baris: kolom di data &gt; amplop JSON &gt; pilihan batch ini &gt;
            aturan keyword &gt; Perlu Tinjau.
          </p>
        </div>

        <textarea
          aria-label="Area tempel tabel atau JSON impor massal"
          rows={6}
          value={rawInput}
          disabled={Boolean(selectedFile)}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder={
            selectedFile
              ? `File "${selectedFile.name}" dipilih. Hapus file jika ingin menempel teks langsung.`
              : 'Tempel JSON datar/terkelompok (ID 19-digit tanpa kutip aman), tabel Markdown, salinan Excel/Sheets (TSV), CSV koma/titik koma, atau JSONL di sini...'
          }
          className="w-full rounded-lg border border-border-subtle bg-canvas p-3 font-mono text-xs text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none disabled:opacity-50"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-on-surface-muted/80">
            Tahap Periksa TIDAK mengubah katalog aktif sampai Anda meninjau pengecualian dan menekan Simpan.
          </p>
          <button
            type="button"
            disabled={loadingPreview}
            onClick={() => void runPreview()}
            className="inline-flex items-center gap-2 rounded-lg bg-promo px-4 py-2 text-xs font-semibold text-on-promo hover:opacity-90 disabled:opacity-60"
          >
            {loadingPreview ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            <span>Periksa & Analisis Data</span>
          </button>
        </div>
      </section>

      {/* Step 4 Success Card */}
      {commitResult && (
        <section className="rounded-xl border border-success/40 bg-success/10 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-success" />
              <div>
                <h3 className="text-sm font-semibold text-on-canvas">
                  Impor Massal Berhasil Dipublikasikan (v{commitResult.syncVersion})
                </h3>
                <p className="text-xs text-on-canvas">
                  {commitResult.historyEntry.savedCount} baris disimpan ({commitResult.historyEntry.newCount} baru, {commitResult.historyEntry.updatedCount} pembaruan, {commitResult.historyEntry.skippedCount} dilewati).
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void onRefreshOverview()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs text-on-canvas hover:bg-surface-elevated"
              >
                <RefreshCw className="h-3.5 w-3.5 text-promo" />
                <span>Segarkan Katalog</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStaging(null);
                  setCommitResult(null);
                  setRawInput('');
                  setSelectedFile(null);
                }}
                className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary"
              >
                Impor Batch Lain
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Step 2 & 3: Staging Review Workspace */}
      {staging && !commitResult && (
        <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-5">
          {/* Header & Multi-Sheet Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
            <div>
              <h3 className="text-sm font-semibold text-on-canvas">
                Hasil Pemeriksaan & Pratinjau ({staging.sourceName})
              </h3>
              <p className="text-[11px] text-on-surface-muted font-mono mt-0.5">
                Format: {staging.format.toUpperCase()} · Revisi #{staging.revision} · Katalog target v{staging.targetSyncVersion}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {staging.availableSheets && staging.availableSheets.length > 1 && (
                <select
                  aria-label="Pilih Sheet XLSX"
                  value={staging.sheetName ?? ''}
                  onChange={(e) => {
                    const nextSheet = e.target.value;
                    setSheetName(nextSheet);
                    void runPreview(nextSheet);
                  }}
                  className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-on-canvas"
                >
                  {staging.availableSheets.map((s) => (
                    <option key={s} value={s}>
                      Sheet: {s}
                    </option>
                  ))}
                </select>
              )}

              {problemCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleDownloadProblemsCsv()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-on-canvas hover:bg-surface-elevated"
                >
                  <Download className="h-3.5 w-3.5 text-promo" />
                  <span>Unduh Baris Bermasalah ({problemCount})</span>
                </button>
              )}
            </div>
          </div>

          {staging.warnings.length > 0 && (
            <div className="rounded-lg border border-warning/30 bg-warning/15 px-3.5 py-2.5 text-xs text-warning space-y-1">
              <p className="font-semibold text-amber-100 flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>Peringatan Kualitas & Info Katalog ({staging.warnings.length})</span>
              </p>
              <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
                {staging.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Batch Category Override & Schema Mapping Report */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 rounded-xl border border-border-subtle bg-canvas p-3.5">
            <div className="lg:col-span-5 space-y-2">
              <p className="text-[11px] font-semibold text-on-canvas">
                Kategori & Sub-Kategori Default Batch
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="Kategori batch pada pratinjau"
                  list="katalis-category-suggestions"
                  value={previewBatchCategory}
                  onChange={(e) => setPreviewBatchCategory(e.target.value)}
                  placeholder="Kategori batch (bebas ketik)..."
                  className="flex-1 min-w-[140px] rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-on-canvas focus:border-promo focus:outline-none"
                />
                <input
                  type="text"
                  aria-label="Sub-kategori batch pada pratinjau"
                  value={previewBatchSubCategory}
                  onChange={(e) => setPreviewBatchSubCategory(e.target.value)}
                  placeholder="Sub-kategori..."
                  className="flex-1 min-w-[120px] rounded-lg border border-border-subtle bg-surface px-2.5 py-1.5 text-xs text-on-canvas focus:border-promo focus:outline-none"
                />
                <button
                  type="button"
                  disabled={patchingStaging}
                  onClick={() =>
                    void patchStaging(
                      {
                        batchCategory: previewBatchCategory,
                        batchSubCategory: previewBatchSubCategory,
                      },
                      'Kategori batch diperbarui.'
                    )
                  }
                  className="rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-promo hover:opacity-90 disabled:opacity-50"
                >
                  Terapkan ke Batch
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-between space-y-2 lg:border-l lg:border-border-subtle lg:pl-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-on-canvas">
                  <Columns3 className="h-4 w-4 text-promo" />
                  <span className="font-semibold">
                    Pemetaan Kolom ({(staging.columnMappings ?? []).filter((m) => m.targetField).length}/{(staging.columnMappings ?? staging.detectedColumns).length} dikenali)
                  </span>
                  {(staging.columnMappings ?? []).some((m) => !m.targetField) && (
                    <span className="rounded border border-border-subtle bg-surface px-1.5 py-0.5 text-[10px] text-on-surface-muted">
                      {(staging.columnMappings ?? []).filter((m) => !m.targetField).length} kolom ekstra tersimpan aman
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowColumnReport((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-surface px-2.5 py-1 text-[11px] text-on-surface-muted hover:text-on-canvas"
                >
                  <span>{showColumnReport ? 'Tutup Detail Kolom' : 'Lihat & Ubah Mapping'}</span>
                  {showColumnReport ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {showColumnReport && (staging.columnMappings ?? []).length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 max-h-56 overflow-y-auto pr-1">
                  {(staging.columnMappings ?? []).map((cm) => {
                    const meta = MAPPING_METHOD_LABELS[cm.method] ?? MAPPING_METHOD_LABELS.unmapped;
                    return (
                      <div
                        key={cm.sourceColumn}
                        className="rounded-lg border border-border-subtle bg-surface p-2 text-[11px] space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-on-canvas truncate" title={cm.sourceColumn}>
                            {cm.sourceColumn}
                          </span>
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] whitespace-nowrap ${meta.cls}`}>
                            {meta.label}
                          </span>
                        </div>
                        <select
                          aria-label={`Target kolom untuk ${cm.sourceColumn}`}
                          disabled={patchingStaging}
                          value={staging.columnMap[cm.sourceColumn] ?? '__unmapped__'}
                          onChange={(e) =>
                            void patchStaging(
                              {
                                columnMap: {
                                  [cm.sourceColumn]: e.target.value,
                                },
                              },
                              `Pemetaan kolom "${cm.sourceColumn}" diperbarui.`
                            )
                          }
                          className="w-full rounded border border-border-subtle bg-canvas px-2 py-1 text-[11px] text-on-canvas"
                        >
                          <option value="__unmapped__">Simpan sebagai Ekstra (tidak dipetakan)</option>
                          {CANONICAL_IMPORT_FIELDS.map((field) => (
                            <option key={field} value={field}>
                              → {field}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Ambiguous Column Mapping Resolver */}
          {staging.ambiguousColumns.length > 0 && !staging.mappingConfirmed && (
            <div className="rounded-xl border border-warning/40 bg-warning/15 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-semibold text-on-canvas">
                    Konfirmasi Pemetaan Kolom Ambigu
                  </h4>
                  <p className="text-[11px] text-amber-100/90">
                    Beberapa kolom memiliki lebih dari satu kemungkinan arti. Periksa pilihan target kolom di bawah lalu konfirmasi sebelum menyimpan.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {staging.ambiguousColumns.map((amb) => (
                  <div
                    key={amb.sourceColumn}
                    className="rounded-lg border border-border-subtle bg-canvas p-2.5 text-xs space-y-1"
                  >
                    <p className="font-mono text-[11px] text-promo">
                      Kolom sumber: {amb.sourceColumn}
                    </p>
                    <select
                      value={staging.columnMap[amb.sourceColumn] ?? amb.candidates[0]}
                      onChange={(e) =>
                        void patchStaging({
                          columnMap: { [amb.sourceColumn]: e.target.value },
                        })
                      }
                      className="w-full rounded border border-border-subtle bg-canvas px-2 py-1.5 text-xs text-on-canvas"
                    >
                      {amb.candidates.map((cand) => (
                        <option key={cand} value={cand}>
                          Petakan ke: {cand}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={patchingStaging}
                  onClick={() =>
                    void patchStaging(
                      { confirmMapping: true },
                      'Pemetaan kolom dikonfirmasi.'
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-warning px-3.5 py-1.5 text-xs font-semibold text-on-primary hover:bg-warning"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Konfirmasi Pemetaan Kolom</span>
                </button>
              </div>
            </div>
          )}

          {/* 5 Mutually Exclusive Summary Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {[
              { label: 'Total Baris', val: staging.summary.totalRows, cls: 'text-on-canvas' },
              { label: 'Baru', val: staging.summary.newCount, cls: 'text-success' },
              { label: 'Pembaruan', val: staging.summary.updatedCount, cls: 'text-info' },
              { label: 'Duplikat', val: staging.summary.duplicateCount, cls: 'text-on-surface-muted' },
              { label: 'Perlu Tinjau', val: staging.summary.reviewCount, cls: 'text-warning' },
              { label: 'Tidak Valid', val: staging.summary.invalidCount, cls: 'text-error' },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-lg border border-border-subtle bg-canvas px-3 py-2.5"
              >
                <p className="text-[11px] text-on-surface-muted/80">{card.label}</p>
                <p className={`mt-0.5 text-xl font-semibold tabular-nums ${card.cls}`}>
                  {card.val}
                </p>
              </div>
            ))}
          </div>

          {/* Bulk Correction & Filter Bar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-xl border border-border-subtle bg-canvas p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: `Semua (${staging.summary.totalRows})` },
                  { id: 'NEW', label: `Baru (${staging.summary.newCount})` },
                  { id: 'UPDATE', label: `Pembaruan (${staging.summary.updatedCount})` },
                  { id: 'REVIEW', label: `Tinjau (${staging.summary.reviewCount})` },
                  { id: 'DUPLICATE', label: `Duplikat (${staging.summary.duplicateCount})` },
                  { id: 'INVALID', label: `Tidak Valid (${staging.summary.invalidCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setFilterStatus(tab.id);
                    setPage(1);
                    void fetchStagingPage(tab.id, searchQuery, 1);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    filterStatus === tab.id
                      ? 'bg-promo text-on-promo'
                      : 'bg-surface text-on-surface-muted hover:text-on-canvas border border-border-subtle'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-on-surface-muted/80 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    const q = e.target.value;
                    setSearchQuery(q);
                    setPage(1);
                    void fetchStagingPage(filterStatus, q, 1);
                  }}
                  placeholder="Cari ID, judul, alasan..."
                  className="rounded-lg border border-border-subtle bg-surface pl-8 pr-3 py-1.5 text-xs text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
                />
              </div>

              {staging.summary.updatedCount > 0 && (
                <button
                  type="button"
                  disabled={patchingStaging}
                  onClick={() => {
                    const allUpdatesChecked =
                      staging.summary.selectedUpdateCount ===
                      staging.summary.updatedCount;
                    void patchStaging(
                      { selectAllValidUpdates: !allUpdatesChecked },
                      !allUpdatesChecked
                        ? 'Semua pembaruan valid dipilih untuk disimpan.'
                        : 'Pilihan pembaruan dibatalkan.'
                    );
                  }}
                  className="rounded-lg border border-sky-400/35 bg-info/15 px-2.5 py-1.5 text-[11px] font-medium text-info hover:bg-sky-500/20"
                >
                  {staging.summary.selectedUpdateCount === staging.summary.updatedCount
                    ? 'Batalkan Pilihan Pembaruan'
                    : 'Pilih Semua Pembaruan Valid'}
                </button>
              )}
            </div>
          </div>

          {staging.summary.reviewCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning/15 px-4 py-3 text-xs">
              <div className="flex items-center gap-2 text-warning">
                <Filter className="h-4 w-4 text-warning shrink-0" />
                <span>
                  Terdapat <strong>{staging.summary.reviewCount}</strong> baris berstatus <strong>Perlu Tinjau</strong> (kategori/section ambigu). Perbaiki di tabel atau terapkan kategori massal:
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  list="katalis-category-suggestions"
                  aria-label="Pilih kategori untuk semua baris Perlu Tinjau"
                  value={bulkReviewCategory}
                  onChange={(e) => setBulkReviewCategory(e.target.value)}
                  placeholder="Kategori (cth: Beauty)..."
                  className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-on-canvas"
                />
                <input
                  type="text"
                  aria-label="Sub-kategori opsional untuk baris Perlu Tinjau"
                  value={bulkReviewSubCategory}
                  onChange={(e) => setBulkReviewSubCategory(e.target.value)}
                  placeholder="Sub-kategori (opsional)"
                  className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-xs text-on-canvas"
                />
                <button
                  type="button"
                  disabled={patchingStaging || !bulkReviewCategory.trim()}
                  onClick={() =>
                    void patchStaging(
                      {
                        fixReviewCategory: {
                          category: bulkReviewCategory.trim(),
                          ...(bulkReviewSubCategory.trim()
                            ? { subCategory: bulkReviewSubCategory.trim() }
                            : {}),
                        },
                      },
                      `Kategori "${bulkReviewCategory.trim()}" diterapkan pada baris Tinjau.`
                    )
                  }
                  className="rounded-lg bg-warning px-3 py-1.5 text-[11px] font-semibold text-on-primary hover:bg-warning disabled:opacity-50"
                >
                  Terapkan ke Baris Tinjau
                </button>
              </div>
            </div>
          )}

          {/* Review Table */}
          <div className="overflow-x-auto rounded-xl border border-border-subtle">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas text-[11px] text-on-surface-muted/80">
                  <th className="py-2.5 px-3 w-10">Pilih</th>
                  <th className="py-2.5 px-3">Baris & Status</th>
                  <th className="py-2.5 px-3">Section</th>
                  <th className="py-2.5 px-3">Kategori</th>
                  <th className="py-2.5 px-3">Ringkasan Data & Diff</th>
                  <th className="py-2.5 px-3 text-right">Koreksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {staging.rows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-on-surface-muted/80">
                      Tidak ada baris yang cocok dengan filter saat ini.
                    </td>
                  </tr>
                ) : (
                  staging.rows.map((row) => {
                    const badge = STATUS_BADGE_MAP[row.status];
                    const canSelect = row.status === 'NEW' || row.status === 'UPDATE';
                    const isEditing = editingRowId === row.rowId;
                    const norm = row.normalized as Record<string, unknown> | null;
                    const primaryLabel = String(
                      norm?.caption ??
                        norm?.name ??
                        norm?.keyword ??
                        norm?.product_id ??
                        row.rawRow.caption ??
                        row.rawRow.name ??
                        row.rawRow.keyword ??
                        row.rawRow.product_id ??
                        row.rawRow.url ??
                        `Baris #${row.sourceRowNumber}`
                    );

                    return (
                      <React.Fragment key={row.rowId}>
                        <tr className="align-top hover:bg-surface-elevated/60">
                          <td className="py-3 px-3">
                            <input
                              type="checkbox"
                              aria-label={`Pilih baris ${row.sourceRowNumber}`}
                              disabled={!canSelect || patchingStaging}
                              checked={row.selected}
                              onChange={(e) =>
                                void patchStaging({
                                  selectedRowIds: { [row.rowId]: e.target.checked },
                                })
                              }
                              className="mt-1 accent-[#F4A261] disabled:opacity-40"
                            />
                          </td>
                          <td className="py-3 px-3 space-y-1.5 min-w-[165px]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-[11px] text-on-surface-muted">
                                #{row.sourceRowNumber}
                              </span>
                              <span
                                className={`inline-block rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </div>
                            <p className="text-[11px] text-on-surface-muted leading-snug">
                              {row.reasons.join(' · ')}
                            </p>
                            {(row.warnings ?? []).length > 0 && (
                              <div className="space-y-0.5 pt-0.5">
                                {(row.warnings ?? []).map((rw, wIdx) => (
                                  <p
                                    key={wIdx}
                                    className="rounded border border-warning/30 bg-warning/15 px-1.5 py-0.5 text-[10px] text-warning"
                                  >
                                    {rw}
                                  </p>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 min-w-[140px]">
                            <select
                              aria-label={`Section baris ${row.sourceRowNumber}`}
                              value={row.effectiveSection}
                              disabled={patchingStaging}
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val === 'REVIEW') return;
                                void patchStaging({
                                  editCells: [
                                    {
                                      rowId: row.rowId,
                                      sectionOverride: val as AdminCatalogSection,
                                    },
                                  ],
                                });
                              }}
                              className="w-full rounded border border-border-subtle bg-canvas px-2 py-1 text-[11px] text-on-canvas"
                            >
                              {row.effectiveSection === 'REVIEW' && (
                                <option value="REVIEW">Perlu Tinjau</option>
                              )}
                              <option value="content">Trending Content</option>
                              <option value="products">Trending Products</option>
                              <option value="keywords">Keyword Volume</option>
                              <option value="product-view">Product View</option>
                            </select>
                            <p className="mt-1 text-[10px] text-on-surface-muted/80">
                              {SECTION_LABELS[row.effectiveSection]}
                            </p>
                          </td>
                          <td className="py-3 px-3 min-w-[175px] space-y-1.5">
                            <input
                              type="text"
                              list="katalis-category-suggestions"
                              aria-label={`Kategori baris ${row.sourceRowNumber}`}
                              value={
                                rowCatDrafts[row.rowId] !== undefined
                                  ? rowCatDrafts[row.rowId]
                                  : row.category === 'REVIEW'
                                  ? ''
                                  : row.category
                              }
                              disabled={patchingStaging}
                              placeholder="Ketik kategori..."
                              onChange={(e) =>
                                setRowCatDrafts((prev) => ({
                                  ...prev,
                                  [row.rowId]: e.target.value,
                                }))
                              }
                              onBlur={(e) => {
                                const val = e.target.value.trim();
                                if (val && val !== row.category) {
                                  void patchStaging({
                                    editCells: [
                                      { rowId: row.rowId, categoryOverride: val },
                                    ],
                                  });
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const val = (e.currentTarget.value ?? '').trim();
                                  if (val && val !== row.category) {
                                    void patchStaging({
                                      editCells: [
                                        { rowId: row.rowId, categoryOverride: val },
                                      ],
                                    });
                                  }
                                }
                              }}
                              className="w-full rounded border border-border-subtle bg-canvas px-2 py-1 text-[11px] text-on-canvas"
                            />
                            <input
                              type="text"
                              aria-label={`Sub-kategori baris ${row.sourceRowNumber}`}
                              value={
                                rowSubCatDrafts[row.rowId] !== undefined
                                  ? rowSubCatDrafts[row.rowId]
                                  : row.subCategory ?? ''
                              }
                              disabled={patchingStaging}
                              placeholder="Sub-kategori..."
                              onChange={(e) =>
                                setRowSubCatDrafts((prev) => ({
                                  ...prev,
                                  [row.rowId]: e.target.value,
                                }))
                              }
                              onBlur={(e) => {
                                const val = e.target.value.trim();
                                if (val !== (row.subCategory ?? '')) {
                                  void patchStaging({
                                    editCells: [
                                      { rowId: row.rowId, subCategoryOverride: val },
                                    ],
                                  });
                                }
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  const val = (e.currentTarget.value ?? '').trim();
                                  if (val !== (row.subCategory ?? '')) {
                                    void patchStaging({
                                      editCells: [
                                        { rowId: row.rowId, subCategoryOverride: val },
                                      ],
                                    });
                                  }
                                }
                              }}
                              className="w-full rounded border border-border-subtle bg-canvas px-2 py-1 text-[10px] text-on-canvas placeholder:text-on-surface-muted"
                            />
                            <p className="text-[10px] text-on-surface-muted/80 leading-snug">
                              {row.categoryReason}
                            </p>
                            {row.effectiveSection === 'content' && row.thumbnailStatus && (
                              <span
                                className={`inline-block rounded border px-1.5 py-0.5 text-[9px] ${
                                  row.thumbnailStatus === 'ready'
                                    ? 'border-success/30 bg-success/15 text-success'
                                    : row.thumbnailStatus === 'pending'
                                      ? 'border-info/30 bg-info/15 text-info'
                                      : 'border-warning/30 bg-warning/15 text-warning'
                                }`}
                              >
                                Thumbnail:{' '}
                                {row.thumbnailStatus === 'ready'
                                  ? 'siap'
                                  : row.thumbnailStatus === 'pending'
                                    ? 'akan diunduh'
                                    : row.thumbnailStatus === 'failed'
                                      ? 'gagal'
                                      : 'belum ada'}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-3 max-w-md space-y-1.5">
                            <p className="font-medium text-on-canvas break-words">
                              {primaryLabel}
                            </p>
                            <p className="font-mono text-[10px] text-on-surface-muted/80">
                              {row.identityKey}
                              {norm?.commission !== undefined && norm?.commission !== null
                                ? ` · Komisi ${String(norm.commission)}%`
                                : ''}
                              {norm?.sales !== undefined && norm?.sales !== null
                                ? ` · ${String(norm.sales)} terjual`
                                : ''}
                            </p>
                            {norm &&
                            norm.extra !== null &&
                            typeof norm.extra === 'object' &&
                            !Array.isArray(norm.extra) &&
                            Object.keys(norm.extra as Record<string, unknown>).length > 0 ? (
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {Object.entries(norm.extra as Record<string, unknown>)
                                  .slice(0, 4)
                                  .map(([ek, ev]) => (
                                    <span
                                      key={ek}
                                      className="rounded border border-border-subtle bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-on-surface-muted"
                                    >
                                      {ek}: {String(ev)}
                                    </span>
                                  ))}
                              </div>
                            ) : null}
                            {row.diffs.length > 0 && (
                              <div className="space-y-1 pt-1">
                                {row.diffs.slice(0, 5).map((d) => (
                                  <div
                                    key={d.field}
                                    className="flex flex-wrap items-center gap-1 rounded bg-canvas px-2 py-1 text-[10px]"
                                  >
                                    <span className="font-mono text-promo">
                                      {d.field}:
                                    </span>
                                    {d.protectedEmpty ? (
                                      <span className="text-success">
                                        {String(d.oldValue)} (data lama dipertahankan, sel baru kosong)
                                      </span>
                                    ) : (
                                      <span className="text-on-canvas">
                                        <span className="line-through text-on-surface-muted/80">
                                          {String(d.oldValue ?? '—')}
                                        </span>{' '}
                                        <ArrowRight className="inline h-2.5 w-2.5 text-info" />{' '}
                                        <span className="text-on-canvas font-medium">
                                          {String(d.newValue ?? '—')}
                                        </span>
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                isEditing ? setEditingRowId(null) : openInlineEdit(row)
                              }
                              className="inline-flex items-center gap-1 rounded border border-border-subtle bg-canvas px-2 py-1 text-[11px] text-on-surface-muted hover:text-on-canvas"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>{isEditing ? 'Tutup' : 'Edit Sel'}</span>
                            </button>
                          </td>
                        </tr>
                        {isEditing && (
                          <tr className="bg-canvas">
                            <td colSpan={6} className="p-3">
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                                {(
                                  [
                                    'caption',
                                    'name',
                                    'keyword',
                                    'productId',
                                    'price',
                                    'sales',
                                    'estimatedGmv',
                                    'commission',
                                    'tiktokUrl',
                                  ] as const
                                ).map((field) => (
                                  <div key={field}>
                                    <label className="block text-[10px] font-mono text-on-surface-muted mb-0.5">
                                      {field}
                                    </label>
                                    <input
                                      type="text"
                                      value={editDraft[field] ?? ''}
                                      onChange={(e) =>
                                        setEditDraft((prev) => ({
                                          ...prev,
                                          [field]: e.target.value,
                                        }))
                                      }
                                      className="w-full rounded border border-border-subtle bg-canvas px-2 py-1 text-xs text-on-canvas"
                                    />
                                  </div>
                                ))}
                              </div>
                              <div className="mt-2.5 flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => setEditingRowId(null)}
                                  className="rounded border border-border-subtle px-2.5 py-1 text-[11px] text-on-surface-muted"
                                >
                                  Batal
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void saveInlineEdit(row.rowId)}
                                  className="rounded bg-promo px-3 py-1 text-[11px] font-semibold text-on-primary"
                                >
                                  Simpan Koreksi & Periksa Ulang
                                </button>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {staging.totalFilteredRows > staging.pageSize && (
            <div className="flex items-center justify-between text-xs text-on-surface-muted">
              <span>
                Menampilkan halaman {staging.page} ({staging.rows.length} dari {staging.totalFilteredRows} baris)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={staging.page <= 1}
                  onClick={() => {
                    const p = Math.max(1, staging.page - 1);
                    setPage(p);
                    void fetchStagingPage(filterStatus, searchQuery, p);
                  }}
                  className="rounded border border-border-subtle bg-canvas px-2.5 py-1 text-on-canvas disabled:opacity-40"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={staging.page * staging.pageSize >= staging.totalFilteredRows}
                  onClick={() => {
                    const p = staging.page + 1;
                    setPage(p);
                    void fetchStagingPage(filterStatus, searchQuery, p);
                  }}
                  className="rounded border border-border-subtle bg-canvas px-2.5 py-1 text-on-canvas disabled:opacity-40"
                >
                  Berikutnya
                </button>
              </div>
            </div>
          )}

          {/* Commit Action Footer */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-border-subtle pt-4">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-on-surface-muted hover:text-on-canvas">
              <input
                type="checkbox"
                checked={saveMappingProfile}
                onChange={(e) => setSaveMappingProfile(e.target.checked)}
                className="accent-[#F4A261]"
              />
              <span>
                Simpan profil pemetaan kolom untuk sumber <strong>{staging.sourceName}</strong>
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-on-surface-muted">
                Siap disimpan:{' '}
                <strong className="text-success">
                  {staging.summary.selectedNewCount} Baru
                </strong>
                {' + '}
                <strong className="text-info">
                  {staging.summary.selectedUpdateCount} Pembaruan
                </strong>
              </span>
              <button
                type="button"
                disabled={committing || staging.summary.selectedCount === 0}
                onClick={() => void handleCommit()}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 disabled:opacity-50"
              >
                {committing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-on-primary" />
                )}
                <span>
                  Simpan & Publikasikan ({staging.summary.selectedCount} Baris)
                </span>
              </button>
            </div>
          </div>

          {staging.summary.selectedCount === 0 && (
            <p className="flex items-center gap-1.5 text-[11px] text-warning">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>
                Belum ada baris valid yang dipilih. Perbaiki baris Tinjau/Tidak Valid atau pilih pembaruan yang disetujui.
              </span>
            </p>
          )}
        </section>
      )}

      {/* Riwayat Impor Massal */}
      <section className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
          <h3 className="text-sm font-semibold text-on-canvas flex items-center gap-2">
            <History className="h-4 w-4 text-promo" />
            <span>Riwayat Impor Massal ({importHistory.length})</span>
          </h3>
        </div>
        {importHistory.length === 0 ? (
          <p className="p-6 text-xs text-on-surface-muted/80">
            Belum ada riwayat impor massal pada sesi penyimpanan saat ini.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-border-subtle bg-canvas text-[11px] text-on-surface-muted/80">
                  <th className="py-2.5 px-4">Sumber</th>
                  <th className="py-2.5 px-3">Admin</th>
                  <th className="py-2.5 px-3 text-right">Disimpan / Total</th>
                  <th className="py-2.5 px-3 text-right">Baru / Update</th>
                  <th className="py-2.5 px-3 text-right">Versi</th>
                  <th className="py-2.5 px-4 text-right">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle">
                {importHistory.map((h) => (
                  <tr key={h.id} className="hover:bg-surface-elevated">
                    <td className="py-2.5 px-4 font-medium text-on-canvas">
                      {h.sourceName}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-on-surface-muted">
                      {h.actor}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-on-canvas">
                      {h.savedCount} / {h.totalRows}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums text-success">
                      +{h.newCount} / ~{h.updatedCount}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-promo">
                      v{h.syncVersionAfter}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-on-surface-muted/80">
                      {h.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
