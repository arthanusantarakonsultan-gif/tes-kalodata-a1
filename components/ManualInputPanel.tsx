'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FilePlus2,
  FolderTree,
  ImageIcon,
  Loader2,
  Play,
  RefreshCw,
  ScanSearch,
  Sparkles,
  Upload,
  Zap,
} from 'lucide-react';
import type { CategoryNode } from '@/lib/types';

type ManualSection = 'content' | 'products' | 'keywords';

interface ManualInputPanelProps {
  authToken: string;
  onRefreshOverview: () => Promise<boolean>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
  onOpenBulkImport?: () => void;
}

/** Hasil live-fetch video TikTok untuk preview & auto-fill. */
interface LiveVideoData {
  videoId: string;
  canonicalUrl: string;
  creator: string;
  nickname: string;
  avatarUrl: string | null;
  description: string;
  durationSeconds: number;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  coverUrl: string | null;
}

/** Hasil live-fetch produk TikTok Shop/Tokopedia untuk preview & auto-fill. */
interface LiveProductData {
  productId: string;
  title: string;
  priceText: string;
  priceIdr: number | null;
  image: string | null;
  canonicalUrl: string;
  shopName: string | null;
  soldCount: number | null;
  rating: number | null;
}

interface CategoryGroup {
  main: CategoryNode;
  subs: CategoryNode[];
}

interface CheckResult {
  ok: boolean;
  engine?: string;
  count?: number;
  stats?: {
    total?: number;
    enriched?: number;
    tiktokVerified?: number;
    shopVerified?: number;
    autoCategorized?: number;
    reviewCategories?: number;
    detectedCategories?: Record<string, number>;
  };
  warnings?: string[];
  error?: string;
  errors?: string[];
  thumbScheduled?: boolean;
}

type DraftState = {
  // content
  caption: string;
  creatorHandle: string;
  tiktokUrl: string;
  views: string;
  likes: string;
  comments: string;
  sales: string;
  estimatedGmv: string;
  // products
  name: string;
  shopName: string;
  price: string;
  tiktokShopUrl: string;
  image: string;
  // keywords
  keyword: string;
  estimatedVolume: string;
  growth: string;
  competition: 'Low' | 'Medium' | 'High';
  relevance: 'High' | 'Medium' | 'Niche';
};

const EMPTY_DRAFT: DraftState = {
  caption: '',
  creatorHandle: '',
  tiktokUrl: '',
  views: '',
  likes: '',
  comments: '',
  sales: '',
  estimatedGmv: '',
  name: '',
  shopName: '',
  price: '',
  tiktokShopUrl: '',
  image: '',
  keyword: '',
  estimatedVolume: '',
  growth: '',
  competition: 'Low',
  relevance: 'High',
};

const SECTION_TABS: { id: ManualSection; label: string; hint: string }[] = [
  {
    id: 'content',
    label: 'Konten (videos)',
    hint: 'Caption / URL TikTok, metrik views-likes-comments, sales & estimasi GMV.',
  },
  {
    id: 'products',
    label: 'Produk (products)',
    hint: 'Nama produk, toko, harga, URL TikTok Shop & gambar (opsional).',
  },
  {
    id: 'keywords',
    label: 'Keyword (keywords)',
    hint: 'Keyword, estimasi volume pencarian, growth, kompetisi & relevansi.',
  },
];

const SECTION_TITLES: Record<ManualSection, string> = {
  content: 'Trending Content',
  products: 'Trending Products',
  keywords: 'Keyword Volume',
};

function isHttpUrl(value: string): boolean {
  return /^https?:\/\/\S+$/i.test(value.trim());
}

function parseOptionalNumber(
  label: string,
  raw: string,
  opts?: { allowNegative?: boolean }
): { ok: true; value: number | null } | { ok: false; message: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  const normalized = trimmed.replace(/\s/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { ok: false, message: `${label} harus berupa angka yang valid.` };
  }
  if (!opts?.allowNegative && num < 0) {
    return { ok: false, message: `${label} tidak boleh negatif.` };
  }
  return { ok: true, value: Math.round(num * 100) / 100 };
}

export function ManualInputPanel({
  authToken,
  onRefreshOverview,
  onNotify,
  onOpenBulkImport,
}: ManualInputPanelProps) {
  const [section, setSection] = useState<ManualSection>('content');
  const [drafts, setDrafts] = useState<Record<ManualSection, DraftState>>({
    content: { ...EMPTY_DRAFT },
    products: { ...EMPTY_DRAFT },
    keywords: { ...EMPTY_DRAFT },
  });

  // --- Kategori (dari GET /api/categories) ---
  const [categoryTree, setCategoryTree] = useState<CategoryGroup[]>([]);
  const [loadingCategories, setLoadingCategories] = useState(false);
  const [catMainId, setCatMainId] = useState('');
  const [catSubId, setCatSubId] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);

  // --- Live fetch (validasi online + auto-fill) ---
  const [liveBusy, setLiveBusy] = useState(false);
  const [liveVideo, setLiveVideo] = useState<LiveVideoData | null>(null);
  const [liveProduct, setLiveProduct] = useState<LiveProductData | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [thumbPreviewOk, setThumbPreviewOk] = useState(true);

  const draft = drafts[section];

  const loadCategories = useCallback(async () => {
    setLoadingCategories(true);
    try {
      const res = await fetch('/api/categories', {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onNotify('err', 'Sesi Admin berakhir. Silakan masuk kembali.');
        return;
      }
      if (!res.ok) {
        onNotify('err', 'Gagal memuat daftar kategori dari server.');
        return;
      }
      const payload = (await res.json()) as {
        ok?: boolean;
        tree?: { main: CategoryNode; subcategories: CategoryNode[] }[];
        nodes?: CategoryNode[];
      };
      if (!payload.ok) {
        onNotify('err', 'Respons kategori tidak valid dari server.');
        return;
      }
      if (Array.isArray(payload.tree)) {
        const groups: CategoryGroup[] = payload.tree
          .filter((g) => g.main?.isActive && g.main?.status === 'active')
          .map((g) => ({
            main: g.main,
            subs: (g.subcategories ?? []).filter(
              (s) => s.isActive && s.status === 'active'
            ),
          }));
        setCategoryTree(groups);
      } else if (Array.isArray(payload.nodes)) {
        // Fallback: bangun tree dari daftar node datar.
        const roots = payload.nodes.filter(
          (c) => c.parentId === null && c.isActive && c.status === 'active'
        );
        setCategoryTree(
          roots.map((main) => ({
            main,
            subs: payload.nodes!.filter(
              (c) => c.parentId === main.id && c.isActive && c.status === 'active'
            ),
          }))
        );
      }
    } catch {
      onNotify('err', 'Koneksi gagal saat memuat daftar kategori.');
    } finally {
      setLoadingCategories(false);
    }
  }, [authToken, onNotify]);

  useEffect(() => {
    let active = true;
    // Muat kategori di microtask agar tidak memicu setState sinkron dalam efek.
    queueMicrotask(() => {
      if (active) void loadCategories();
    });
    return () => {
      active = false;
    };
  }, [loadCategories]);

  const selectedMain = useMemo(
    () => categoryTree.find((g) => g.main.id === catMainId)?.main ?? null,
    [categoryTree, catMainId]
  );
  const selectedSub = useMemo(
    () =>
      categoryTree
        .find((g) => g.main.id === catMainId)
        ?.subs.find((s) => s.id === catSubId) ?? null,
    [categoryTree, catMainId, catSubId]
  );

  const updateDraft = <K extends keyof DraftState>(key: K, value: DraftState[K]) => {
    setDrafts((prev) => ({ ...prev, [section]: { ...prev[section], [key]: value } }));
    setFormError(null);
  };

  /** Ambil data live video TikTok (validasi online + auto-fill + cover). */
  const handleFetchLiveVideo = useCallback(async () => {
    const query = drafts.content.tiktokUrl.trim();
    if (!query) {
      setLiveError('Isi URL video TikTok / shortlink / Video ID terlebih dahulu.');
      return;
    }
    setLiveBusy(true);
    setLiveError(null);
    setLiveVideo(null);
    try {
      const res = await fetch('/api/tiktok-tools/resolve', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ query }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          videoId: string;
          canonicalUrl: string;
          author: { uniqueId: string; nickname: string; avatarUrl: string | null };
          description: string;
          durationSeconds: number;
          stats: {
            playCount: number | null;
            likeCount: number | null;
            commentCount: number | null;
            shareCount: number | null;
          };
          coverUrl: string | null;
        };
      };
      if (!res.ok || !payload.ok || !payload.data) {
        setLiveError(payload.error ?? 'Video tidak dapat divalidasi online saat ini.');
        return;
      }
      const d = payload.data;
      const live: LiveVideoData = {
        videoId: d.videoId,
        canonicalUrl: d.canonicalUrl,
        creator: d.author.uniqueId ? `@${d.author.uniqueId}` : '',
        nickname: d.author.nickname ?? '',
        avatarUrl: d.author.avatarUrl,
        description: d.description ?? '',
        durationSeconds: d.durationSeconds ?? 0,
        views: d.stats.playCount,
        likes: d.stats.likeCount,
        comments: d.stats.commentCount,
        shares: d.stats.shareCount,
        coverUrl: d.coverUrl,
      };
      setLiveVideo(live);
      // Auto-fill formulir (field kosong diisi; yang sudah diisi tidak ditimpa
      // kecuali berasal dari live-fetch sebelumnya).
      setDrafts((prev) => ({
        ...prev,
        content: {
          ...prev.content,
          caption: prev.content.caption.trim() || live.description.slice(0, 200),
          creatorHandle: prev.content.creatorHandle.trim() || live.creator,
          tiktokUrl: live.canonicalUrl || prev.content.tiktokUrl,
          views: prev.content.views.trim() || (live.views != null ? String(live.views) : ''),
          likes: prev.content.likes.trim() || (live.likes != null ? String(live.likes) : ''),
          comments:
            prev.content.comments.trim() ||
            (live.comments != null ? String(live.comments) : ''),
          image: prev.content.image.trim() || live.coverUrl || '',
        },
      }));
      setThumbPreviewOk(true);
      onNotify(
        'ok',
        `Data live tervalidasi: video ${live.videoId} oleh ${live.creator || 'kreator'} — metrik & cover terisi otomatis.`
      );
    } catch {
      setLiveError('Koneksi gagal saat mengambil data video live.');
    } finally {
      setLiveBusy(false);
    }
  }, [authToken, drafts.content.tiktokUrl, onNotify]);

  /** Ambil data live produk TikTok Shop / Tokopedia (validasi online + auto-fill). */
  const handleFetchLiveProduct = useCallback(async () => {
    const query = drafts.products.tiktokShopUrl.trim();
    if (!query) {
      setLiveError('Isi URL produk TikTok Shop / Tokopedia atau Product ID terlebih dahulu.');
      return;
    }
    setLiveBusy(true);
    setLiveError(null);
    setLiveProduct(null);
    try {
      const res = await fetch('/api/product-view', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ query }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        error?: string;
        data?: {
          productId: string;
          canonicalUrl: string;
          title: string;
          images: string[];
          price: { realPrice?: string; minSkuPrice?: string; maxSkuPrice?: string };
          soldCount: number | null;
          rating: number | null;
          seller?: { name?: string };
        };
      };
      if (!res.ok || !payload.ok || !payload.data) {
        setLiveError(payload.error ?? 'Produk tidak dapat divalidasi online saat ini.');
        return;
      }
      const d = payload.data;
      const priceText =
        d.price.realPrice || d.price.minSkuPrice || d.price.maxSkuPrice || '';
      const digits = priceText.replace(/[^\d]/g, '');
      const live: LiveProductData = {
        productId: d.productId,
        title: d.title ?? '',
        priceText,
        priceIdr: digits ? Number(digits) : null,
        image: d.images?.[0] ?? null,
        canonicalUrl: d.canonicalUrl,
        shopName: d.seller?.name ?? null,
        soldCount: d.soldCount ?? null,
        rating: d.rating ?? null,
      };
      setLiveProduct(live);
      setDrafts((prev) => ({
        ...prev,
        products: {
          ...prev.products,
          name: prev.products.name.trim() || live.title.slice(0, 200),
          shopName: prev.products.shopName.trim() || live.shopName || '',
          price: prev.products.price.trim() || (live.priceIdr ? String(live.priceIdr) : ''),
          tiktokShopUrl: live.canonicalUrl || prev.products.tiktokShopUrl,
          image: prev.products.image.trim() || live.image || '',
        },
      }));
      setThumbPreviewOk(true);
      onNotify(
        'ok',
        `Produk tervalidasi online: ${live.title.slice(0, 60)} — harga & gambar terisi otomatis.`
      );
    } catch {
      setLiveError('Koneksi gagal saat mengambil data produk live.');
    } finally {
      setLiveBusy(false);
    }
  }, [authToken, drafts.products.tiktokShopUrl, onNotify]);

  const buildItem = useCallback(
    (): Record<string, unknown> => {
      const d = drafts[section];
      const categoryPart: Record<string, unknown> = selectedMain
        ? {
            category: selectedMain.name,
            categoryId: selectedMain.id,
            ...(selectedSub
              ? {
                  subCategory: selectedSub.name,
                  subcategoryId: selectedSub.id,
                }
              : {}),
          }
        : {};

      if (section === 'content') {
        // Field tambahan hasil live-fetch (opsional, validator menerima bila ada).
        const liveExtras: Record<string, unknown> = liveVideo
          ? {
              ...(liveVideo.durationSeconds > 0
                ? { durationSeconds: liveVideo.durationSeconds }
                : {}),
              ...(liveVideo.shares != null ? { shares: liveVideo.shares } : {}),
              ...(liveVideo.views != null && liveVideo.likes != null
                ? {
                    engagementRate: Number(
                      (
                        ((liveVideo.likes + (liveVideo.comments ?? 0) + (liveVideo.shares ?? 0)) /
                          Math.max(liveVideo.views, 1)) *
                        100
                      ).toFixed(2)
                    ),
                  }
                : {}),
            }
          : {};
        return {
          ...(d.caption.trim() ? { caption: d.caption.trim() } : {}),
          ...(d.creatorHandle.trim() ? { creatorHandle: d.creatorHandle.trim() } : {}),
          ...(d.tiktokUrl.trim() ? { tiktokUrl: d.tiktokUrl.trim() } : {}),
          ...(d.views.trim() ? { views: Number(d.views) } : {}),
          ...(d.likes.trim() ? { likes: Number(d.likes) } : {}),
          ...(d.comments.trim() ? { comments: Number(d.comments) } : {}),
          ...(d.sales.trim() ? { sales: Number(d.sales) } : {}),
          ...(d.estimatedGmv.trim() ? { estimatedGmv: Number(d.estimatedGmv) } : {}),
          ...liveExtras,
          ...categoryPart,
        };
      }
      if (section === 'products') {
        const liveProductExtras: Record<string, unknown> = liveProduct
          ? {
              ...(liveProduct.soldCount != null ? { unitsSold: liveProduct.soldCount } : {}),
              ...(liveProduct.rating != null ? { rating: liveProduct.rating } : {}),
            }
          : {};
        return {
          ...(d.name.trim() ? { name: d.name.trim() } : {}),
          ...(d.shopName.trim() ? { shopName: d.shopName.trim() } : {}),
          ...(d.price.trim() ? { price: Number(d.price) } : {}),
          ...(d.tiktokShopUrl.trim() ? { tiktokShopUrl: d.tiktokShopUrl.trim() } : {}),
          ...(d.image.trim() ? { image: d.image.trim() } : {}),
          ...liveProductExtras,
          ...categoryPart,
        };
      }
      return {
        ...(d.keyword.trim() ? { keyword: d.keyword.trim() } : {}),
        ...(d.estimatedVolume.trim()
          ? { estimatedVolume: Number(d.estimatedVolume) }
          : {}),
        ...(d.growth.trim() ? { growth: Number(d.growth) } : {}),
        competition: d.competition,
        relevance: d.relevance,
        ...categoryPart,
      };
    },
    [drafts, section, selectedMain, selectedSub, liveVideo, liveProduct]
  );

  const validateDraft = useCallback((): string | null => {
    const d = drafts[section];

    if (section === 'content') {
      if (!d.caption.trim() && !d.tiktokUrl.trim()) {
        return 'Isi Caption atau URL TikTok terlebih dahulu (minimal salah satu).';
      }
      if (d.tiktokUrl.trim() && !isHttpUrl(d.tiktokUrl)) {
        return 'URL TikTok harus dimulai dengan http:// atau https://.';
      }
      for (const [label, key] of [
        ['Views', 'views'],
        ['Likes', 'likes'],
        ['Comments', 'comments'],
        ['Sales', 'sales'],
        ['Estimated GMV', 'estimatedGmv'],
      ] as const) {
        const res = parseOptionalNumber(label, d[key]);
        if (!res.ok) return res.message;
      }
      return null;
    }

    if (section === 'products') {
      if (!d.name.trim()) return 'Nama Produk wajib diisi.';
      const price = parseOptionalNumber('Harga', d.price);
      if (!price.ok) return price.message;
      if (d.tiktokShopUrl.trim() && !isHttpUrl(d.tiktokShopUrl)) {
        return 'URL TikTok Shop harus dimulai dengan http:// atau https://.';
      }
      if (d.image.trim() && !isHttpUrl(d.image)) {
        return 'URL Gambar harus dimulai dengan http:// atau https://.';
      }
      return null;
    }

    if (!d.keyword.trim()) return 'Keyword wajib diisi.';
    const vol = parseOptionalNumber('Estimasi Volume', d.estimatedVolume);
    if (!vol.ok) return vol.message;
    const growth = parseOptionalNumber('Growth', d.growth, { allowNegative: true });
    if (!growth.ok) return growth.message;
    return null;
  }, [drafts, section]);

  const postCatalog = useCallback(
    async (dryRun: boolean): Promise<CheckResult | null> => {
      const enrich = section === 'content';
      const res = await fetch('/api/admin/catalog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          section,
          item: buildItem(),
          enrich,
          dryRun,
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        dryRun?: boolean;
        count?: number;
        engine?: string;
        syncVersion?: number;
        stats?: CheckResult['stats'];
        warnings?: string[];
        error?: string;
        errors?: string[];
        thumbScheduled?: boolean;
      };
      if (!res.ok || !payload.ok) {
        return {
          ok: false,
          error: payload.error ?? 'Validasi server gagal.',
          errors: payload.errors ?? [],
          engine: payload.engine,
        };
      }
      return {
        ok: true,
        engine: payload.engine,
        count: payload.count,
        stats: payload.stats,
        warnings: payload.warnings ?? [],
        thumbScheduled: payload.thumbScheduled,
      };
    },
    [authToken, buildItem, section]
  );

  const handleCheck = async () => {
    const clientError = validateDraft();
    if (clientError) {
      setFormError(clientError);
      setCheckResult(null);
      return;
    }
    setChecking(true);
    setFormError(null);
    try {
      const result = await postCatalog(true);
      if (!result) {
        onNotify('err', 'Gagal menghubungi server saat memeriksa data.');
        return;
      }
      setCheckResult(result);
      if (result.ok) {
        onNotify(
          'ok',
          `Periksa lulus: ${result.count ?? 0} item tervalidasi (${(result.engine ?? 'python').toUpperCase()}).`
        );
      } else {
        onNotify('err', result.error ?? 'Validasi server menolak data ini.');
      }
    } catch {
      onNotify('err', 'Koneksi gagal saat mengirim data pemeriksaan.');
    } finally {
      setChecking(false);
    }
  };

  const handleSave = async () => {
    const clientError = validateDraft();
    if (clientError) {
      setFormError(clientError);
      setCheckResult(null);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const result = await postCatalog(false);
      if (!result) {
        onNotify('err', 'Gagal menghubungi server saat menyimpan data.');
        return;
      }
      if (!result.ok) {
        setCheckResult(result);
        onNotify('err', result.error ?? 'Server menolak data ini.');
        return;
      }
      setCheckResult(null);
      setDrafts((prev) => ({ ...prev, [section]: { ...EMPTY_DRAFT } }));
      setCatSubId('');
      setLiveVideo(null);
      setLiveProduct(null);
      setLiveError(null);
      onNotify(
        'ok',
        result.thumbScheduled
          ? `Data ${SECTION_TITLES[section]} tersimpan & tervalidasi (${(result.engine ?? 'python').toUpperCase()}). Thumbnail sedang dirender otomatis — kartu di workspace memakai gambar lokal dalam beberapa detik.`
          : `Data ${SECTION_TITLES[section]} tersimpan & sinkron real-time (${(result.engine ?? 'python').toUpperCase()} · ${result.count ?? 1} item). Data live pengguna diperbarui otomatis via SSE.`
      );
      await onRefreshOverview();
    } catch {
      onNotify('err', 'Koneksi gagal saat menyimpan data ke katalog.');
    } finally {
      setSaving(false);
    }
  };

  const inputClass =
    'w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none';

  const activeHint = SECTION_TABS.find((t) => t.id === section)?.hint;

  return (
    <div className="space-y-6">
      {/* Banner penjelasan */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-promo/30 bg-surface px-4 py-3 text-xs">
        <div className="flex items-center gap-2.5 text-on-surface-muted">
          <FilePlus2 className="h-4 w-4 shrink-0 text-promo" />
          <span>
            Input satu item secara terpandu per kategori/subkategori — data divalidasi mesin
            Python lewat tombol <strong className="text-on-canvas">Periksa</strong> sebelum{' '}
            <strong className="text-on-canvas">Simpan</strong>. Untuk banyak baris sekaligus gunakan{' '}
            <strong className="text-on-canvas">Impor Massal</strong>.
          </span>
        </div>
        {onOpenBulkImport && (
          <button
            type="button"
            onClick={onOpenBulkImport}
            className="rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-promo hover:opacity-90 whitespace-nowrap"
          >
            Buka Impor Massal
          </button>
        )}
      </section>

      {/* Pilih jenis data */}
      <section className="rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
        <h2 className="text-sm font-semibold text-on-canvas flex items-center gap-2">
          <FilePlus2 className="h-4 w-4 text-promo" />
          <span>Pilih Jenis Data</span>
        </h2>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {SECTION_TABS.map((tab) => {
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setSection(tab.id);
                  setFormError(null);
                  setCheckResult(null);
                  setCatSubId('');
                }}
                aria-pressed={active}
                className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                  active
                    ? 'border-promo bg-promo-container text-on-canvas'
                    : 'border-border-subtle bg-canvas text-on-surface-muted hover:border-border-subtle hover:text-on-canvas'
                }`}
              >
                <span className="block text-xs font-semibold">{tab.label}</span>
                <span className="mt-0.5 block text-[11px] opacity-80">{tab.hint}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Form terpandu */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-on-canvas">
              Formulir {SECTION_TITLES[section]} — 1 Item
            </h3>
            <p className="text-xs text-on-surface-muted">{activeHint}</p>
          </div>
          <button
            type="button"
            onClick={() => void loadCategories()}
            disabled={loadingCategories}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-on-surface-muted hover:text-on-canvas transition-colors disabled:opacity-60"
          >
            {loadingCategories ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>Muat Ulang Kategori</span>
          </button>
        </div>

        {/* Kategori utama + subkategori */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label
              htmlFor="manual-cat-main"
              className="mb-1 flex items-center gap-1.5 text-[11px] text-on-surface-muted"
            >
              <FolderTree className="h-3.5 w-3.5 text-promo" />
              Kategori Utama (opsional · kosongkan untuk Auto-Detect Python)
            </label>
            <select
              id="manual-cat-main"
              value={catMainId}
              onChange={(e) => {
                setCatMainId(e.target.value);
                setCatSubId('');
              }}
              className={inputClass}
            >
              <option value="">Tidak ada (Auto-Detect)</option>
              {categoryTree.map((group) => (
                <option key={group.main.id} value={group.main.id}>
                  {group.main.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="manual-cat-sub"
              className="mb-1 block text-[11px] text-on-surface-muted"
            >
              Subkategori (tergantung kategori utama)
            </label>
            <select
              id="manual-cat-sub"
              value={catSubId}
              onChange={(e) => setCatSubId(e.target.value)}
              disabled={!selectedMain}
              className={`${inputClass} disabled:opacity-50`}
            >
              <option value="">
                {selectedMain ? 'Semua subkategori' : 'Pilih kategori utama dulu'}
              </option>
              {(categoryTree.find((g) => g.main.id === catMainId)?.subs ?? []).map(
                (sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                )
              )}
            </select>
          </div>
        </div>

        {/* Field dinamis: Konten */}
        {section === 'content' && (
          <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="manual-caption" className="mb-1 block text-[11px] text-on-surface-muted">
                Caption * (wajib bila URL dikosongkan)
              </label>
              <input
                id="manual-caption"
                type="text"
                value={draft.caption}
                onChange={(e) => updateDraft('caption', e.target.value)}
                placeholder="contoh: Review serum glowing viral ⭐"
                className={inputClass}
              />
            </div>
            <div>
              <label
                htmlFor="manual-creator"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                Kreator Handle (opsional)
              </label>
              <input
                id="manual-creator"
                type="text"
                value={draft.creatorHandle}
                onChange={(e) => updateDraft('creatorHandle', e.target.value)}
                placeholder="@creator_shop"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-2">
              <label
                htmlFor="manual-tiktok-url"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                URL Video TikTok (opsional · auto-enrich data live)
              </label>
              <div className="flex gap-1.5">
                <input
                  id="manual-tiktok-url"
                  type="url"
                  value={draft.tiktokUrl}
                  onChange={(e) => updateDraft('tiktokUrl', e.target.value)}
                  placeholder="https://www.tiktok.com/@.../video/... atau ID video"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => void handleFetchLiveVideo()}
                  disabled={liveBusy || saving || checking}
                  title="Validasi online: ambil caption, kreator, metrik & cover dari TikTok"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-promo px-3 text-[11px] font-semibold text-on-primary hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                >
                  {liveBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">Ambil Data Live</span>
                  <span className="sm:hidden">Live</span>
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="manual-views" className="mb-1 block text-[11px] text-on-surface-muted">
                Views (opsional)
              </label>
              <input
                id="manual-views"
                type="number"
                min={0}
                value={draft.views}
                onChange={(e) => updateDraft('views', e.target.value)}
                placeholder="120000"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="manual-likes" className="mb-1 block text-[11px] text-on-surface-muted">
                Likes (opsional)
              </label>
              <input
                id="manual-likes"
                type="number"
                min={0}
                value={draft.likes}
                onChange={(e) => updateDraft('likes', e.target.value)}
                placeholder="8500"
                className={inputClass}
              />
            </div>
            <div>
              <label
                htmlFor="manual-comments"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                Comments (opsional)
              </label>
              <input
                id="manual-comments"
                type="number"
                min={0}
                value={draft.comments}
                onChange={(e) => updateDraft('comments', e.target.value)}
                placeholder="320"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="manual-sales" className="mb-1 block text-[11px] text-on-surface-muted">
                Sales (opsional)
              </label>
              <input
                id="manual-sales"
                type="number"
                min={0}
                value={draft.sales}
                onChange={(e) => updateDraft('sales', e.target.value)}
                placeholder="500"
                className={inputClass}
              />
            </div>
            <div className="lg:col-span-2">
              <label
                htmlFor="manual-gmv"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                Estimated GMV (IDR · opsional)
              </label>
              <input
                id="manual-gmv"
                type="number"
                min={0}
                value={draft.estimatedGmv}
                onChange={(e) => updateDraft('estimatedGmv', e.target.value)}
                placeholder="2750000"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-4">
              <label
                htmlFor="manual-content-image"
                className="mb-1 flex items-center gap-1.5 text-[11px] text-on-surface-muted"
              >
                <ImageIcon className="h-3.5 w-3.5 text-promo" />
                URL Thumbnail/Cover (opsional · otomatis dari live-fetch)
              </label>
              <div className="flex items-start gap-2.5">
                <input
                  id="manual-content-image"
                  type="url"
                  value={draft.image}
                  onChange={(e) => {
                    updateDraft('image', e.target.value);
                    setThumbPreviewOk(true);
                  }}
                  placeholder="https://p16-sign-va.tiktokcdn.com/... (kosongkan untuk ambil otomatis dari TikTok)"
                  className={inputClass}
                />
                {draft.image.trim().startsWith('https://') && thumbPreviewOk && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={draft.image.trim()}
                    alt="Preview thumbnail"
                    onError={() => setThumbPreviewOk(false)}
                    className="h-11 w-11 shrink-0 rounded-lg border border-border-subtle object-cover"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Panel hasil validasi online (live-fetch) */}
          {liveError && section === 'content' && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{liveError}</span>
            </div>
          )}
          {liveVideo && section === 'content' && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-success/30 bg-success/10 px-3 py-2.5">
              <div className="relative h-16 w-11 shrink-0 overflow-hidden rounded-md border border-border-subtle bg-canvas">
                {liveVideo.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={liveVideo.coverUrl}
                    alt={`Cover video ${liveVideo.videoId}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ImageIcon className="absolute inset-0 m-auto h-4 w-4 text-on-surface-muted" />
                )}
                <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-0.5 bg-black/70 py-0.5 text-[9px] font-medium text-on-canvas">
                  <Play className="h-2.5 w-2.5 fill-current" />
                  {liveVideo.durationSeconds > 0
                    ? `${Math.floor(liveVideo.durationSeconds / 60)}:${String(liveVideo.durationSeconds % 60).padStart(2, '0')}`
                    : '—'}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-on-canvas">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                  Tervalidasi online dari TikTok — Video ID{' '}
                  <code className="rounded bg-canvas px-1 py-0.5 text-[10px] text-promo">
                    {liveVideo.videoId}
                  </code>
                </p>
                <p className="mt-0.5 line-clamp-1 text-[11px] text-on-surface-muted">
                  {liveVideo.nickname || liveVideo.creator || 'Kreator'} ·{' '}
                  {liveVideo.views != null ? `${liveVideo.views.toLocaleString('id-ID')} tayangan` : 'tayangan —'} ·{' '}
                  {liveVideo.likes != null ? `${liveVideo.likes.toLocaleString('id-ID')} suka` : 'suka —'} ·{' '}
                  {liveVideo.comments != null
                    ? `${liveVideo.comments.toLocaleString('id-ID')} komentar`
                    : 'komentar —'}
                </p>
                <p className="mt-0.5 text-[11px] text-on-surface-muted">
                  Setelah disimpan: video bisa diputar langsung di workspace (embed TikTok) dan
                  thumbnail dirender otomatis ke penyimpanan lokal.
                </p>
              </div>
            </div>
          )}
          </>
        )}

        {/* Field dinamis: Produk */}
        {section === 'products' && (
          <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label htmlFor="manual-name" className="mb-1 block text-[11px] text-on-surface-muted">
                Nama Produk *
              </label>
              <input
                id="manual-name"
                type="text"
                value={draft.name}
                onChange={(e) => updateDraft('name', e.target.value)}
                placeholder="contoh: Sunscreen SPF 50+ PA++++"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2">
              <label
                htmlFor="manual-shop"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                Nama Toko (opsional)
              </label>
              <input
                id="manual-shop"
                type="text"
                value={draft.shopName}
                onChange={(e) => updateDraft('shopName', e.target.value)}
                placeholder="contoh: Official Store ID"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="manual-price" className="mb-1 block text-[11px] text-on-surface-muted">
                Harga (IDR · opsional)
              </label>
              <input
                id="manual-price"
                type="number"
                min={0}
                value={draft.price}
                onChange={(e) => updateDraft('price', e.target.value)}
                placeholder="89000"
                className={inputClass}
              />
            </div>
            <div className="sm:col-span-2 lg:col-span-2">
              <label
                htmlFor="manual-shop-url"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                URL TikTok Shop (opsional · validasi online & auto-fill)
              </label>
              <div className="flex gap-1.5">
                <input
                  id="manual-shop-url"
                  type="url"
                  value={draft.tiktokShopUrl}
                  onChange={(e) => updateDraft('tiktokShopUrl', e.target.value)}
                  placeholder="URL produk / Product ID / shortlink"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => void handleFetchLiveProduct()}
                  disabled={liveBusy || saving || checking}
                  title="Validasi online: ambil nama, harga, toko & gambar produk"
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-promo px-3 text-[11px] font-semibold text-on-primary hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                >
                  {liveBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">Ambil Data Live</span>
                  <span className="sm:hidden">Live</span>
                </button>
              </div>
            </div>
            <div className="sm:col-span-2 lg:col-span-2">
              <label
                htmlFor="manual-image"
                className="mb-1 flex items-center gap-1.5 text-[11px] text-on-surface-muted"
              >
                <ImageIcon className="h-3.5 w-3.5 text-promo" />
                URL Gambar (opsional · otomatis dari live-fetch)
              </label>
              <div className="flex items-start gap-2.5">
                <input
                  id="manual-image"
                  type="url"
                  value={draft.image}
                  onChange={(e) => {
                    updateDraft('image', e.target.value);
                    setThumbPreviewOk(true);
                  }}
                  placeholder="https://p16-o-va.capcutcdn.com/.../img.jpeg"
                  className={inputClass}
                />
                {draft.image.trim().startsWith('https://') && thumbPreviewOk && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={draft.image.trim()}
                    alt="Preview gambar produk"
                    onError={() => setThumbPreviewOk(false)}
                    className="h-11 w-11 shrink-0 rounded-lg border border-border-subtle object-cover"
                  />
                )}
              </div>
            </div>
          </div>

          {/* Panel hasil validasi online produk */}
          {liveError && section === 'products' && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{liveError}</span>
            </div>
          )}
          {liveProduct && section === 'products' && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-success/30 bg-success/10 px-3 py-2.5">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-md border border-border-subtle bg-canvas">
                {liveProduct.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={liveProduct.image}
                    alt={`Gambar produk ${liveProduct.productId}`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <ImageIcon className="m-auto h-5 w-5 text-on-surface-muted" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-on-canvas">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-success" />
                  Produk tervalidasi online — ID{' '}
                  <code className="rounded bg-canvas px-1 py-0.5 text-[10px] text-promo">
                    {liveProduct.productId}
                  </code>
                </p>
                <p className="mt-0.5 line-clamp-1 text-[11px] text-on-surface-muted">
                  {liveProduct.title}
                </p>
                <p className="mt-0.5 text-[11px] text-on-surface-muted">
                  {liveProduct.priceText || 'harga —'}
                  {liveProduct.soldCount != null
                    ? ` · ${liveProduct.soldCount.toLocaleString('id-ID')} terjual`
                    : ''}
                  {liveProduct.shopName ? ` · ${liveProduct.shopName}` : ''}
                </p>
                <p className="mt-0.5 text-[11px] text-on-surface-muted">
                  Setelah disimpan: gambar dirender otomatis ke penyimpanan lokal (potongan
                  persegi) dan kartu produk langsung tampil di workspace.
                </p>
              </div>
            </div>
          )}
          </>
        )}

        {/* Field dinamis: Keyword */}
        {section === 'keywords' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="manual-keyword"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                Keyword *
              </label>
              <input
                id="manual-keyword"
                type="text"
                value={draft.keyword}
                onChange={(e) => updateDraft('keyword', e.target.value)}
                placeholder="contoh: serum wajah glowing"
                className={inputClass}
              />
            </div>
            <div>
              <label
                htmlFor="manual-volume"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                Estimated Volume (opsional)
              </label>
              <input
                id="manual-volume"
                type="number"
                min={0}
                value={draft.estimatedVolume}
                onChange={(e) => updateDraft('estimatedVolume', e.target.value)}
                placeholder="42000"
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="manual-growth" className="mb-1 block text-[11px] text-on-surface-muted">
                Growth % (opsional · boleh negatif)
              </label>
              <input
                id="manual-growth"
                type="number"
                value={draft.growth}
                onChange={(e) => updateDraft('growth', e.target.value)}
                placeholder="12.5"
                className={inputClass}
              />
            </div>
            <div>
              <label
                htmlFor="manual-competition"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                Competition
              </label>
              <select
                id="manual-competition"
                value={draft.competition}
                onChange={(e) =>
                  updateDraft('competition', e.target.value as DraftState['competition'])
                }
                className={inputClass}
              >
                <option value="Low">Low</option>
                <option value="Medium">Medium</option>
                <option value="High">High</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="manual-relevance"
                className="mb-1 block text-[11px] text-on-surface-muted"
              >
                Relevance
              </label>
              <select
                id="manual-relevance"
                value={draft.relevance}
                onChange={(e) =>
                  updateDraft('relevance', e.target.value as DraftState['relevance'])
                }
                className={inputClass}
              >
                <option value="High">High</option>
                <option value="Medium">Medium</option>
                <option value="Niche">Niche</option>
              </select>
            </div>
          </div>
        )}

        {/* Error validasi klien */}
        {formError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-error/40 bg-error/10 px-3 py-2 text-xs text-error"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Tombol aksi */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-on-surface-muted/80">
            Target: <code className="text-promo">POST /api/admin/catalog</code> · section{' '}
            <code className="text-promo">{section}</code> · engine{' '}
            <code className="text-promo">sync_validator.py</code>
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCheck()}
              disabled={checking || saving}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3.5 py-2 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {checking ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ScanSearch className="h-3.5 w-3.5 text-promo" />
              )}
              <span>Periksa</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={checking || saving}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>Simpan</span>
            </button>
          </div>
        </div>

        {/* Hasil validasi server (Periksa) */}
        {checkResult && checkResult.ok && (
          <div className="space-y-2.5 rounded-lg border border-promo/30 bg-canvas p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="flex items-center gap-1.5 font-semibold text-promo">
                <CheckCircle2 className="h-4 w-4" />
                Validasi Python lulus — {checkResult.count ?? 0} item siap disimpan (
                {(checkResult.engine ?? 'python').toUpperCase()})
              </span>
              {checkResult.stats && (
                <span className="text-[11px] text-on-surface-muted">
                  · {checkResult.stats.autoCategorized ?? 0} auto-kategori ·{' '}
                  {checkResult.stats.tiktokVerified ?? 0} TikTok verified ·{' '}
                  {checkResult.stats.shopVerified ?? 0} Shop verified
                </span>
              )}
            </div>
            {checkResult.warnings && checkResult.warnings.length > 0 && (
              <p className="text-[11px] text-warning">
                Catatan: {checkResult.warnings.join(' | ')}
              </p>
            )}
            <p className="text-[11px] text-on-surface-muted">
              {selectedMain
                ? `Kategori dipilih: ${selectedMain.name}${
                    selectedSub ? ` › ${selectedSub.name}` : ''
                  }.`
                : 'Kategori dilewatkan — Python akan mendeteksi otomatis dari caption/nama/keyword.'}
            </p>
          </div>
        )}

        {/* Hasil penolakan server */}
        {checkResult && !checkResult.ok && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-error/40 bg-error/10 px-3 py-2.5 text-xs text-error"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="space-y-1">
              <span>{checkResult.error}</span>
              {checkResult.errors && checkResult.errors.length > 1 && (
                <span className="block text-error">
                  {checkResult.errors.slice(0, 6).join(' | ')}
                </span>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Petunjuk singkat */}
      <section className="rounded-xl border border-border-subtle bg-surface p-4 text-xs text-on-surface-muted">
        <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold text-on-canvas">
          <Sparkles className="h-3.5 w-3.5 text-promo" />
          <span>Cara Kerja</span>
        </h3>
        <ul className="list-disc space-y-1 pl-5 text-[11px] leading-relaxed">
          <li>
            <strong className="text-on-canvas">Periksa</strong> mengirim{' '}
            <code className="text-promo">dryRun: true</code> — data tidak disimpan, hanya
            divalidasi mesin Python (skema, angka, duplikat &amp; kategori).
          </li>
          <li>
            <strong className="text-on-canvas">Ambil Data Live</strong> memvalidasi URL/ID ke
            TikTok &amp; marketplace secara online — caption, kreator, metrik, durasi, harga,
            dan gambar terisi otomatis, lengkap dengan preview thumbnail.
          </li>
          <li>
            <strong className="text-on-canvas">Simpan</strong> menyimpan item ke katalog aktif,
            memicu render thumbnail otomatis (unduh → proses → penyimpanan lokal), dan
            memperbarui data live pengguna via SSE. Video tersimpan bisa diputar langsung di
            workspace.
          </li>
          <li>
            Kolom kategori kosong tetap aman: Python mengisi kategori/subkategori otomatis bila
            dikenali dari caption, nama produk, atau keyword.
          </li>
          <li>
            Field bertanda (opsional) boleh dikosongkan — validator tidak mewajibkannya, namun
            metrik kosong akan bernilai <code>null</code> di katalog.
          </li>
        </ul>
      </section>
    </div>
  );
}
