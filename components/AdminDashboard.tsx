'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileJson,
  FilePlus2,
  Flame,
  FolderTree,
  ClipboardList,
  KeyRound,
  Layers,
  LayoutDashboard,
  Loader2,
  LogOut,
  Minimize2,
  Plus,
  RefreshCw,
  RotateCw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { BulkImportPanel } from './BulkImportPanel';
import { CategoryManagerPanel } from './CategoryManagerPanel';
import { ManualInputPanel } from './ManualInputPanel';
import { ThumbnailManager } from './ThumbnailManager';
import { ProductRequestsPanel } from './ProductRequestsPanel';
import { LarisDataLogo } from './LarisDataLogo';
import { ThemeToggle } from './ThemeToggle';
import {
  COMPACT_FORMAT_TEMPLATES,
  JSON_SCHEMA_TEMPLATES,
  type ValidationStats,
} from '@/lib/admin-schemas';
import { formatCompactNumber, formatIDR } from '@/lib/research-logic';
import type {
  AdminCatalogSection,
  ClientKeyMode,
  ContentItem,
  ImportHistoryEntry,
  KeywordItem,
  ProductItem,
  ProductViewCatalogEntry,
  PublicUserRecord,
  SyncLogEntry,
} from '@/lib/types';

type AdminTab =
  | 'overview'
  | 'bulk-import'
  | 'categories'
  | 'data-modules';

/** Sub-modul di dalam tab "Kelola Data Modul". */
type AdminDataModule =
  | 'content'
  | 'products'
  | 'keywords'
  | 'product-view'
  | 'requests'
  | 'users'
  | 'manual-input';

const DATA_MODULES: {
  id: AdminDataModule;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'content', label: 'Konten Trending', hint: 'Video viral & metrik', icon: Flame },
  { id: 'products', label: 'Produk Trending', hint: 'Produk, harga & komisi', icon: ShoppingBag },
  { id: 'keywords', label: 'Keyword Volume', hint: 'Volume & gap keyword', icon: BarChart3 },
  { id: 'product-view', label: 'Produk View & Relevansi', hint: 'Analisis & kampanye', icon: ScanSearch },
  { id: 'requests', label: 'Request Layanan', hint: 'Antrean permintaan client', icon: ClipboardList },
  { id: 'users', label: 'Secret Key & Client', hint: 'User, durasi & akses', icon: Users },
  { id: 'manual-input', label: 'Input Manual', hint: 'Formulir tambah data cepat', icon: FilePlus2 },
];

interface AdminStats {
  totalUsers: number;
  activeUsers: number;
  expiredUsers: number;
  videosCount: number;
  productsCount: number;
  keywordsCount: number;
  productViewCount: number;
  syncVersion: number;
  pythonAvailable: boolean;
  updatedAt: string;
}

interface AdminDashboardProps {
  authToken: string;
  onOpenUserWorkspace: () => void;
  onLogout: () => void;
  onSessionInvalidated: (reason: string) => void;
}

const ADMIN_NAV: {
  id: AdminTab;
  label: string;
  badge?: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Overview & Monitoring', icon: LayoutDashboard },
  { id: 'bulk-import', label: 'Impor Massal', badge: 'Multi', icon: Layers },
  { id: 'categories', label: 'Kelola Kategori', badge: '3 Lv', icon: FolderTree },
  { id: 'data-modules', label: 'Kelola Data Modul', icon: ClipboardList },
];

interface ActiveIssuedSecret {
  userId: string;
  userName: string;
  key: string;
  expiresAtDisplay: string;
  copied: boolean;
  minimized: boolean;
  modalOpen: boolean;
  mode: 'create' | 'rotate';
  expiresAtMs: number;
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function AdminDashboard({
  authToken,
  onOpenUserWorkspace,
  onLogout,
  onSessionInvalidated,
}: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [adminNotice, setAdminNotice] = useState<string | null>(null);
  const [activeModule, setActiveModule] = useState<AdminDataModule>('content');

  /** Buka tab Kelola Data Modul pada modul tertentu. */
  const openDataModule = useCallback((mod: AdminDataModule) => {
    setActiveModule(mod);
    setActiveTab('data-modules');
  }, []);

  const restoreFileRef = useRef<HTMLInputElement | null>(null);

  /** Unduh snapshot backup JSON seluruh store. */
  const handleDownloadBackup = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/backup', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const payload = (await res.json().catch(() => null)) as { error?: string } | null;
        setAdminNotice(payload?.error ?? 'Gagal membuat backup.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `larisdata-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      setAdminNotice('Backup JSON berhasil diunduh.');
    } catch {
      setAdminNotice('Gangguan koneksi saat membuat backup.');
    }
  }, [authToken]);

  const [loadingRingkasan, setLoadingRingkasan] = useState(true);
  const [overviewError, setRingkasanError] = useState<string | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<PublicUserRecord[]>([]);
  const [videos, setVideos] = useState<ContentItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [keywords, setKeywords] = useState<KeywordItem[]>([]);
  const [productViewRecords, setProductViewRecords] = useState<
    Record<string, ProductViewCatalogEntry>
  >({});
  const [syncLogs, setSyncLogs] = useState<SyncLogEntry[]>([]);
  const [importHistory, setImportHistory] = useState<ImportHistoryEntry[]>([]);
  const [toast, setToast] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [importSeed, setImportSeed] = useState<{
    productId: string;
    section: 'keywords' | 'content' | 'product-view';
  } | null>(null);

  const overviewReqSeqRef = useRef(0);
  const latestUserMutationAtRef = useRef(0);
  const [pinnedUserIds, setPinnedUserIds] = useState<string[]>([]);
  const [highlightedUserId, setHighlightedUserId] = useState<string | null>(null);

  const notify = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  const fetchOverview = useCallback(async (): Promise<boolean> => {
    const reqSeq = ++overviewReqSeqRef.current;
    const startedAt = Date.now();
    try {
      const res = await fetch('/api/admin/overview', {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onSessionInvalidated('Sesi Admin berakhir. Silakan masuk kembali.');
        return false;
      }
      if (!res.ok) {
        if (reqSeq === overviewReqSeqRef.current) {
          setRingkasanError('Gagal menyegarkan data dari server.');
        }
        return false;
      }
      const payload = (await res.json()) as {
        ok?: boolean;
        stats?: AdminStats;
        users?: PublicUserRecord[];
        videos?: ContentItem[];
        products?: ProductItem[];
        keywords?: KeywordItem[];
        productViewRecords?: Record<string, ProductViewCatalogEntry>;
        syncLogs?: SyncLogEntry[];
        importHistory?: ImportHistoryEntry[];
      };
      // Guard against stale out-of-order fetch overwriting newer mutations
      if (reqSeq !== overviewReqSeqRef.current) {
        return true;
      }
      if (payload.ok) {
        setRingkasanError(null);
        if (payload.stats) setStats(payload.stats);
        if (payload.users && startedAt >= latestUserMutationAtRef.current) {
          setUsers(payload.users);
        } else if (payload.users) {
          // Merge server users while preserving newer optimistic/upserted rows
          setUsers((prev) => {
            const serverMap = new Map(payload.users!.map((u) => [u.id, u]));
            const merged = payload.users!.map((su) => {
              const local = prev.find((lu) => lu.id === su.id);
              if (local && (local.version ?? 1) > (su.version ?? 1)) {
                return local;
              }
              return su;
            });
            for (const local of prev) {
              if (!serverMap.has(local.id)) {
                merged.unshift(local);
              }
            }
            return merged;
          });
        }
        if (payload.videos) setVideos(payload.videos);
        if (payload.products) setProducts(payload.products);
        if (payload.keywords) setKeywords(payload.keywords);
        if (payload.productViewRecords) {
          setProductViewRecords(payload.productViewRecords);
        }
        if (payload.syncLogs) setSyncLogs(payload.syncLogs);
        if (payload.importHistory) setImportHistory(payload.importHistory);
        return true;
      }
      setRingkasanError('Respons server tidak valid saat memuat daftar.');
      return false;
    } catch {
      if (reqSeq === overviewReqSeqRef.current) {
        setRingkasanError('Koneksi ke server gagal saat memuat ulang daftar.');
      }
      return false;
    } finally {
      if (reqSeq === overviewReqSeqRef.current) {
        setLoadingRingkasan(false);
      }
    }
  }, [authToken, onSessionInvalidated]);

  /** Pulihkan store dari berkas backup JSON. */
  const handleRestoreBackup = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          setAdminNotice('Berkas backup bukan JSON yang valid.');
          return;
        }
        const res = await fetch('/api/admin/backup/restore', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ backup: parsed }),
        });
        const payload = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
          restored?: Record<string, number>;
        } | null;
        if (!res.ok || !payload?.ok) {
          setAdminNotice(payload?.error ?? 'Restore gagal.');
          return;
        }
        setAdminNotice(
          `Restore berhasil: ${payload.restored?.users ?? 0} user, ${payload.restored?.products ?? 0} produk, ${payload.restored?.videos ?? 0} video, ${payload.restored?.keywords ?? 0} keyword.`
        );
        await fetchOverview();
      } catch {
        setAdminNotice('Gangguan koneksi saat restore.');
      }
    },
    [authToken, fetchOverview]
  );

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        void fetchOverview();
      }
    });
    return () => {
      active = false;
    };
  }, [fetchOverview]);

  // Real-time SSE sync inside Admin Dashboard
  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const listen = async () => {
      try {
        const res = await fetch('/api/sync/stream', {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!res.ok || !res.body) return;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx = buffer.indexOf('\n\n');
          while (idx !== -1) {
            const block = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 2);
            idx = buffer.indexOf('\n\n');
            if (block.includes('event: session_invalidated')) {
              onSessionInvalidated('Sesi Administrator berakhir karena rotasi kredensial.');
              return;
            }
            if (
              block.includes('event: catalog_updated') ||
              block.includes('event: admin_updated')
            ) {
              void fetchOverview();
            }
          }
        }
      } catch {
        // aborted or disconnected
      }
    };

    void listen();
    return () => {
      active = false;
      controller.abort();
    };
  }, [authToken, fetchOverview, onSessionInvalidated]);

  // --- Client Monitoring, Secret Key Issuance & Async Clipboard State ---
  const [userSearch, setUserSearch] = useState('');
  const [userPage, setUserPage] = useState(1);
  const USER_PAGE_SIZE = 10;

  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uKeyMode, setUKeyMode] = useState<ClientKeyMode>('auto');
  const [uSecretKey, setUSecretKey] = useState('');
  const [generatingKey, setGeneratingKey] = useState(false);
  const [uDurationDays, setUDurationDays] = useState(30);
  const [uNote, setUNote] = useState('');
  const [submittingUser, setSubmittingUser] = useState(false);
  const submittingUserRef = useRef(false);
  const pendingCreateIdemRef = useRef<string | null>(null);
  const [replayWithoutKeyNotice, setReplayWithoutKeyNotice] = useState<{
    userId: string;
    userName: string;
  } | null>(null);

  const [activeIssuedSecret, setActiveIssuedSecret] =
    useState<ActiveIssuedSecret | null>(null);
  const [showModalSecret, setShowModalSecret] = useState(true);
  const [confirmPermanentClose, setConfirmPermanentClose] = useState(false);
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [listRefreshWarning, setListRefreshWarning] = useState<string | null>(null);

  const [clipboardFallback, setClipboardFallback] = useState<{
    value: string;
    label: string;
  } | null>(null);
  const fallbackInputRef = useRef<HTMLInputElement | null>(null);

  const [adminEmails, setAdminEmails] = useState<string[]>([]);
  const [adminKeyRotated, setAdminKeyRotated] = useState<{
    key: string;
    copied: boolean;
  } | null>(null);
  const [rotatingAdminKey, setRotatingAdminKey] = useState(false);
  const [showAdminRotatedKey, setShowAdminRotatedKey] = useState(false);

  // Rotate / Issue key modal for existing client
  const [rotateTargetUser, setRotateTargetUser] =
    useState<PublicUserRecord | null>(null);
  const [rotateKeyMode, setRotateKeyMode] = useState<'auto' | 'custom'>('auto');
  const [rotateCustomKey, setRotateCustomKey] = useState('');
  const [rotatingUserKey, setRotatingUserKey] = useState(false);
  const rotatingUserRef = useRef(false);
  const pendingRotateIdemRef = useRef<string | null>(null);

  // TTL timer for temporary issued secret (5 minutes) & unmount cleanup
  useEffect(() => {
    if (!activeIssuedSecret) return;
    const timer = setInterval(() => {
      const now = Date.now();
      setNowTickMs(now);
      setActiveIssuedSecret((prev) => {
        if (!prev) return null;
        if (now >= prev.expiresAtMs) {
          return null;
        }
        return prev;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [activeIssuedSecret]);

  useEffect(() => {
    return () => {
      setActiveIssuedSecret(null);
      setAdminKeyRotated(null);
      setClipboardFallback(null);
    };
  }, []);

  useEffect(() => {
    if (clipboardFallback && fallbackInputRef.current) {
      fallbackInputRef.current.focus();
      fallbackInputRef.current.select();
    }
  }, [clipboardFallback]);

  const handleLogoutSecure = () => {
    setActiveIssuedSecret(null);
    setAdminKeyRotated(null);
    setClipboardFallback(null);
    setConfirmPermanentClose(false);
    onLogout();
  };

  useEffect(() => {
    let active = true;
    const loadSecurity = async () => {
      try {
        const res = await fetch('/api/admin/security', {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          adminEmails?: string[];
          adminEmailCount?: number;
          adminEmailConfigured?: boolean;
        };
        if (active && data.ok) {
          if (Array.isArray(data.adminEmails)) {
            setAdminEmails(data.adminEmails);
          } else if (data.adminEmailConfigured && typeof data.adminEmailCount === 'number') {
            setAdminEmails([`${data.adminEmailCount} email admin terdaftar via env ADMIN_EMAIL`]);
          }
        }
      } catch {
        // ignore
      }
    };
    void loadSecurity();
    return () => {
      active = false;
    };
  }, [authToken]);

  const generateMemberKey = async () => {
    setGeneratingKey(true);
    try {
      const res = await fetch('/api/admin/generate-key', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({}),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        key?: string;
        error?: string;
      };
      if (res.ok && data.ok && data.key) {
        setUSecretKey(data.key);
        setUKeyMode('auto');
        notify('ok', 'Secret Key acak berhasil disiapkan di formulir.');
        return;
      }
      notify('err', data.error ?? 'Gagal membuat Secret Key dari server.');
    } catch {
      notify('err', 'Gagal menghubungi server pembuat Secret Key.');
    } finally {
      setGeneratingKey(false);
    }
  };

  const handleRotateAdminKey = async () => {
    setRotatingAdminKey(false);
    notify(
      'err',
      'Rotasi ADMIN_SECRET_KEY sudah dinonaktifkan. Akses Admin kini dikelola melalui Firebase Authentication dengan email terverifikasi pada env ADMIN_EMAIL.'
    );
  };

  const copySecretValue = async (
    val: string,
    label: string,
    onResolved?: () => void
  ): Promise<boolean> => {
    if (!val || val.includes('••••')) {
      notify('err', 'Nilai Secret Key penuh tidak tersedia untuk disalin.');
      return false;
    }

    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === 'function'
      ) {
        await navigator.clipboard.writeText(val);
        setClipboardFallback(null);
        onResolved?.();
        notify('ok', `${label}: Berhasil disalin.`);
        return true;
      }
      throw new Error('Clipboard API tidak tersedia.');
    } catch {
      setClipboardFallback({ value: val, label });
      notify(
        'err',
        'Clipboard otomatis diblokir browser/iframe. Gunakan salin manual di bawah.'
      );
      return false;
    }
  };

  const handleCopyUserKey = async (u: PublicUserRecord) => {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(u.id)}/reveal-key`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
      });
      const data = (await res.json()) as { ok?: boolean; key?: string; error?: string };
      if (!res.ok || !data.ok || !data.key) {
        notify('err', data.error ?? 'Gagal mengambil Secret Key.');
        return;
      }
      await copySecretValue(data.key, `Secret Key ${u.name}`);
    } catch {
      notify('err', 'Gagal menghubungi server.');
    }
  };

  const upsertUserLocally = useCallback((upserted: PublicUserRecord) => {
    latestUserMutationAtRef.current = Date.now();
    setUsers((prev) => {
      const filtered = prev.filter((u) => u.id !== upserted.id);
      return [upserted, ...filtered];
    });
    setPinnedUserIds((prev) =>
      prev.includes(upserted.id) ? prev : [upserted.id, ...prev]
    );
    setHighlightedUserId(upserted.id);
    setUserPage(1);
  }, []);

  const activateIssuedSecretModal = useCallback(
    (
      user: PublicUserRecord,
      key: string,
      mode: 'create' | 'rotate'
    ) => {
      const expiresAtMs = Date.now() + 5 * 60 * 1000;
      setNowTickMs(Date.now());
      setShowModalSecret(true);
      setConfirmPermanentClose(false);
      setActiveIssuedSecret({
        userId: user.id,
        userName: user.name,
        key,
        expiresAtDisplay: `${user.expiresAt.slice(0, 10)} (${user.durationDays} hari)`,
        copied: false,
        minimized: false,
        modalOpen: true,
        mode,
        expiresAtMs,
      });
    },
    []
  );

  const handleRegisterUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingUserRef.current) return;

    if (uKeyMode === 'custom' && !uSecretKey.trim()) {
      notify('err', 'Masukkan Secret Key kustom terlebih dahulu.');
      return;
    }

    submittingUserRef.current = true;
    setSubmittingUser(true);
    setListRefreshWarning(null);
    setReplayWithoutKeyNotice(null);

    if (!pendingCreateIdemRef.current) {
      pendingCreateIdemRef.current = createIdempotencyKey();
    }
    const idempotencyKey = pendingCreateIdemRef.current;

    try {
      const payloadBody: Record<string, unknown> = {
        name: uName,
        email: uEmail,
        phone: uPhone,
        keyMode: uKeyMode,
        generateKey: uKeyMode === 'auto',
        durationDays: uDurationDays,
        note: uNote,
        idempotencyKey,
      };
      if (uKeyMode === 'custom') {
        payloadBody.secretKey = uSecretKey.trim();
      } else if (uKeyMode === 'auto' && uSecretKey.trim()) {
        // Honor key already generated in the form without generating a second key
        payloadBody.secretKey = uSecretKey.trim();
      }

      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        cache: 'no-store',
        body: JSON.stringify(payloadBody),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        user?: PublicUserRecord;
        issuedKey?: string | null;
        idempotentReplay?: boolean;
        error?: string;
      };
      if (!res.ok || !payload.ok || !payload.user) {
        notify('err', payload.error ?? 'Gagal menyimpan klien baru.');
        return;
      }

      // Reset idempotency token only on successful commit
      pendingCreateIdemRef.current = null;

      // 1) Save temporary issued key BEFORE resetting form state
      const savedUser = payload.user;
      const resolvedKey =
        payload.issuedKey ??
        (uKeyMode === 'custom' ? uSecretKey.trim() : null);

      if (resolvedKey) {
        activateIssuedSecretModal(savedUser, resolvedKey, 'create');
      } else if (payload.idempotentReplay) {
        setReplayWithoutKeyNotice({
          userId: savedUser.id,
          userName: savedUser.name,
        });
      }

      // 2) Upsert row immediately using server ID so it stays visible/highlighted
      upsertUserLocally(savedUser);
      setStats((prev) =>
        prev
          ? {
              ...prev,
              totalUsers: prev.totalUsers + (payload.idempotentReplay ? 0 : 1),
              activeUsers:
                prev.activeUsers + (payload.idempotentReplay ? 0 : 1),
            }
          : prev
      );

      // 3) Reset form cleanly
      setUName('');
      setUEmail('');
      setUPhone('');
      setUSecretKey('');
      setUKeyMode('auto');
      setUNote('');
      setUDurationDays(30);

      notify('ok', `Klien ${savedUser.name} berhasil ditambahkan.`);

      // 4) Refresh overview from server without risking loss of modal/key
      const refreshed = await fetchOverview();
      if (!refreshed) {
        setListRefreshWarning(
          'Klien sudah tersimpan di server, namun gagal memuat ulang daftar terbaru.'
        );
      }
    } catch {
      notify('err', 'Gagal menghubungi server saat menyimpan klien.');
    } finally {
      submittingUserRef.current = false;
      setSubmittingUser(false);
    }
  };

  const openRotateModal = (u: PublicUserRecord) => {
    setRotateTargetUser(u);
    setRotateKeyMode('auto');
    setRotateCustomKey('');
    pendingRotateIdemRef.current = createIdempotencyKey();
  };

  const handleConfirmRotateUserKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rotateTargetUser || rotatingUserRef.current) return;
    if (rotateKeyMode === 'custom' && !rotateCustomKey.trim()) {
      notify('err', 'Secret Key baru wajib diisi pada mode key kustom.');
      return;
    }

    rotatingUserRef.current = true;
    setRotatingUserKey(true);
    setListRefreshWarning(null);
    const target = rotateTargetUser;
    const idempotencyKey =
      pendingRotateIdemRef.current || createIdempotencyKey();
    pendingRotateIdemRef.current = idempotencyKey;

    try {
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(target.id)}/rotate-key`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          cache: 'no-store',
          body: JSON.stringify({
            mode: rotateKeyMode,
            generateKey: rotateKeyMode === 'auto',
            ...(rotateKeyMode === 'custom'
              ? { secretKey: rotateCustomKey.trim() }
              : {}),
            expectedVersion: target.version ?? 1,
            idempotencyKey,
          }),
        }
      );

      const payload = (await res.json()) as {
        ok?: boolean;
        user?: PublicUserRecord;
        issuedKey?: string | null;
        idempotentReplay?: boolean;
        error?: string;
      };

      if (!res.ok || !payload.ok || !payload.user) {
        notify('err', payload.error ?? 'Gagal mengganti Secret Key klien.');
        if (res.status === 409) {
          void fetchOverview();
        }
        return;
      }

      pendingRotateIdemRef.current = null;
      setRotateTargetUser(null);
      setRotateCustomKey('');
      upsertUserLocally(payload.user);
      setReplayWithoutKeyNotice(null);

      if (payload.issuedKey) {
        activateIssuedSecretModal(payload.user, payload.issuedKey, 'rotate');
      } else if (payload.idempotentReplay) {
        notify(
          'ok',
          `Permintaan rotasi untuk ${payload.user.name} sudah diproses sebelumnya.`
        );
      }

      notify(
        'ok',
        `Secret Key ${payload.user.name} diperbarui & sesi lama dihentikan.`
      );
      const refreshed = await fetchOverview();
      if (!refreshed) {
        setListRefreshWarning(
          'Key baru sudah aktif, namun gagal menyegarkan daftar klien.'
        );
      }
    } catch {
      notify('err', 'Gagal menghubungi server saat mengganti Secret Key.');
    } finally {
      rotatingUserRef.current = false;
      setRotatingUserKey(false);
    }
  };

  const handleUserPatch = async (
    userId: string,
    patch: {
      extendDays?: number;
      status?: 'active' | 'revoked';
      expectedVersion?: number;
    },
    successMsg: string
  ) => {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        cache: 'no-store',
        body: JSON.stringify(patch),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        user?: PublicUserRecord;
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        notify('err', payload.error ?? 'Gagal memperbarui akses user.');
        if (res.status === 409) {
          void fetchOverview();
        }
        return;
      }
      if (payload.user) {
        upsertUserLocally(payload.user);
      }
      notify('ok', successMsg);
      await fetchOverview();
    } catch {
      notify('err', 'Gagal menghubungi server.');
    }
  };

  const handleUserDelete = async (userId: string) => {
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(userId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) {
        notify('err', payload.error ?? 'Gagal menghapus user.');
        return;
      }
      if (activeIssuedSecret?.userId === userId) {
        setActiveIssuedSecret(null);
      }
      setPinnedUserIds((prev) => prev.filter((id) => id !== userId));
      notify('ok', 'User dihapus dan sesi langsung dicabut.');
      await fetchOverview();
    } catch {
      notify('err', 'Gagal menghubungi server.');
    }
  };

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        pinnedUserIds.includes(u.id) ||
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q) ||
        (u.secretKeyMasked ?? '').toLowerCase().includes(q)
    );
  }, [users, userSearch, pinnedUserIds]);

  const totalUserPages = Math.max(
    1,
    Math.ceil(filteredUsers.length / USER_PAGE_SIZE)
  );
  const safeUserPage = Math.min(userPage, totalUserPages);
  const visibleUsers = useMemo(() => {
    const start = (safeUserPage - 1) * USER_PAGE_SIZE;
    const paged = filteredUsers.slice(start, start + USER_PAGE_SIZE);
    const pagedIds = new Set(paged.map((u) => u.id));
    const pinnedExtra = filteredUsers.filter(
      (u) => pinnedUserIds.includes(u.id) && !pagedIds.has(u.id)
    );
    return [...pinnedExtra, ...paged];
  }, [filteredUsers, safeUserPage, pinnedUserIds]);

  // --- Shared Polymorphic JSON / Quick-Paste Import State ---
  const [jsonInputs, setJsonInputs] = useState<Record<AdminCatalogSection, string>>({
    content: JSON_SCHEMA_TEMPLATES.content,
    products: JSON_SCHEMA_TEMPLATES.products,
    keywords: JSON_SCHEMA_TEMPLATES.keywords,
    'product-view': JSON_SCHEMA_TEMPLATES['product-view'],
  });
  const [enrichBySection, setEnrichBySection] = useState<
    Record<AdminCatalogSection, boolean>
  >({
    content: true,
    products: false,
    keywords: false,
    'product-view': true,
  });
  const [previewBySection, setPreviewBySection] = useState<
    Partial<
      Record<
        AdminCatalogSection,
        {
          engine: string;
          stats?: ValidationStats;
          warnings: string[];
          items: (
            | ContentItem
            | ProductItem
            | KeywordItem
            | ProductViewCatalogEntry
          )[];
        }
      >
    >
  >({});
  const [importingSection, setImportingSection] =
    useState<AdminCatalogSection | null>(null);

  const submitCatalogJson = async (
    section: AdminCatalogSection,
    rawJson: string,
    options?: { dryRun?: boolean }
  ) => {
    setImportingSection(section);
    const enrich = enrichBySection[section];
    const dryRun = Boolean(options?.dryRun);
    try {
      const res = await fetch('/api/admin/catalog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ section, rawJson, enrich, dryRun }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        dryRun?: boolean;
        count?: number;
        engine?: 'python' | 'typescript';
        syncVersion?: number;
        stats?: ValidationStats;
        warnings?: string[];
        items?: (
          | ContentItem
          | ProductItem
          | KeywordItem
          | ProductViewCatalogEntry
        )[];
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        notify('err', payload.error ?? 'Validasi data gagal.');
        return;
      }

      if (dryRun) {
        setPreviewBySection((prev) => ({
          ...prev,
          [section]: {
            engine: payload.engine ?? 'python',
            stats: payload.stats,
            warnings: payload.warnings ?? [],
            items: payload.items ?? [],
          },
        }));
        notify(
          'ok',
          `Preview siap: ${payload.count ?? 0} item tervalidasi (${payload.engine?.toUpperCase()})`
        );
        return;
      }

      setPreviewBySection((prev) => {
        const copy = { ...prev };
        delete copy[section];
        return copy;
      });
      const autoCat = payload.stats?.autoCategorized ?? 0;
      notify(
        'ok',
        `${payload.count} item disinkronkan (${payload.engine?.toUpperCase()}${
          autoCat > 0 ? ` · ${autoCat} auto-kategori` : ''
        }) · v${payload.syncVersion}`
      );
      await fetchOverview();
    } catch {
      notify('err', 'Gagal mengunggah data ke server.');
    } finally {
      setImportingSection(null);
    }
  };

  const submitCatalogSingleItem = async (
    section: AdminCatalogSection,
    item: Record<string, unknown>,
    resetFn: () => void
  ) => {
    setImportingSection(section);
    try {
      const res = await fetch('/api/admin/catalog', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          section,
          item,
          enrich: enrichBySection[section],
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        engine?: string;
        syncVersion?: number;
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        notify('err', payload.error ?? 'Gagal menyimpan data.');
        return;
      }
      resetFn();
      notify(
        'ok',
        `Data tersimpan & sinkron real-time (${payload.engine?.toUpperCase()} · v${payload.syncVersion})`
      );
      await fetchOverview();
    } catch {
      notify('err', 'Gagal menghubungi server.');
    } finally {
      setImportingSection(null);
    }
  };

  const handleCatalogDelete = async (
    section: AdminCatalogSection,
    id: string
  ) => {
    try {
      const res = await fetch('/api/admin/catalog', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ section, id }),
      });
      const payload = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !payload.ok) {
        notify('err', payload.error ?? 'Gagal menghapus item.');
        return;
      }
      notify('ok', `Item ${id} dihapus & disinkronkan.`);
      await fetchOverview();
    } catch {
      notify('err', 'Gagal menghubungi server.');
    }
  };

  const handleJsonFileUpload = (
    section: AdminCatalogSection,
    file: File | null
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setJsonInputs((prev) => ({ ...prev, [section]: reader.result as string }));
        notify('ok', `File ${file.name} dimuat ke editor.`);
      }
    };
    reader.readAsText(file);
  };

  // --- Single Item Form States ---
  // 1) Content (category defaults empty for auto-categorization)
  const [cId, setCId] = useState('');
  const [cCaption, setCCaption] = useState('');
  const [cKreator, setCKreator] = useState('@');
  const [cCategory, setCCategory] = useState('');
  const [cViews, setCViews] = useState('');
  const [cSales, setCSales] = useState('');
  const [cProductId, setCProductId] = useState('');
  const [cUrl, setCUrl] = useState('');

  // 2) Product
  const [pId, setPId] = useState('');
  const [pName, setPName] = useState('');
  const [pCategory, setPCategory] = useState('');
  const [pShop, setPShop] = useState('');
  const [pPrice, setPPrice] = useState('');
  const [pCommission, setPCommission] = useState('');
  const [pSold, setPSold] = useState('');
  const [pGrowth, setPGrowth] = useState('');
  const [pUrl, setPUrl] = useState('');

  // 3) Keyword
  const [kProductId, setKProductId] = useState('');
  const [kKeyword, setKKeyword] = useState('');
  const [kVolume, setKVolume] = useState('');
  const [kGrowth, setKGrowth] = useState('');
  const [kComp, setKComp] = useState<'Low' | 'Medium' | 'High'>('Low');
  const [kDemand, setKDemand] = useState('');
  const [kSupply, setKSupply] = useState('');

  // 4) Product View & Content Relevance
  const [pvProductId, setPvProductId] = useState('');
  const [pvHarga, setPvHarga] = useState('');
  const [pvKomisi, setPvKomisi] = useState('');
  const [pvTotalSales, setPvTotalSales] = useState('');
  const [pvPertumbuhan, setPvPertumbuhan] = useState('');
  const [pvKategori, setPvKategori] = useState('');
  const [pvPeriode, setPvPeriode] = useState('');
  const [pvAnalisis, setPvAnalisis] = useState('');
  const [pvRelevantIds, setPvRelevantIds] = useState<string[]>([]);
  const [pvTopVideosText, setPvTopVideosText] = useState('');

  const toggleRelevantContentId = (vidId: string) => {
    setPvRelevantIds((prev) =>
      prev.includes(vidId) ? prev.filter((id) => id !== vidId) : [...prev, vidId]
    );
  };

  const categoryBreakdown = useMemo(() => {
    const map = new Map<string, { content: number; products: number }>();
    for (const v of videos) {
      const curr = map.get(v.category) ?? { content: 0, products: 0 };
      curr.content += 1;
      map.set(v.category, curr);
    }
    for (const p of products) {
      const curr = map.get(p.category) ?? { content: 0, products: 0 };
      curr.products += 1;
      map.set(p.category, curr);
    }
    return Array.from(map.entries()).sort(
      (a, b) => b[1].content + b[1].products - (a[1].content + a[1].products)
    );
  }, [videos, products]);

  const renderJsonImportBox = (
    section: AdminCatalogSection,
    title: string,
    description: string
  ) => {
    const preview = previewBySection[section];
    return (
      <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-on-canvas flex flex-wrap items-center gap-2">
              <FileJson className="h-4 w-4 text-promo" />
              <span>{title}</span>
              <span className="inline-flex items-center gap-1 rounded-md border border-promo/30 bg-promo-container px-2 py-0.5 text-[10px] font-medium text-promo">
                <Sparkles className="h-3 w-3" />
                Auto-Kategori & Multi-Format
              </span>
            </h3>
            <p className="text-xs text-on-surface-muted">{description}</p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setJsonInputs((prev) => ({
                  ...prev,
                  [section]: JSON_SCHEMA_TEMPLATES[section],
                }))
              }
              className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-on-surface-muted hover:text-on-canvas transition-colors whitespace-nowrap"
            >
              Template JSON
            </button>

            <button
              type="button"
              onClick={() =>
                setJsonInputs((prev) => ({
                  ...prev,
                  [section]: COMPACT_FORMAT_TEMPLATES[section],
                }))
              }
              className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-promo hover:bg-surface-elevated transition-colors whitespace-nowrap"
            >
              Template Ringkas / Paste
            </button>

            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap">
              <Upload className="h-3.5 w-3.5 text-promo" />
              <span>Upload .json / .txt</span>
              <input
                type="file"
                accept=".json,.txt,.csv,application/json,text/plain"
                className="hidden"
                onChange={(e) =>
                  handleJsonFileUpload(section, e.target.files?.[0] ?? null)
                }
              />
            </label>
          </div>
        </div>

        <textarea
          aria-label={`Editor JSON ${section}`}
          rows={8}
          value={jsonInputs[section]}
          onChange={(e) =>
            setJsonInputs((prev) => ({ ...prev, [section]: e.target.value }))
          }
          placeholder="Tempel JSON array/object, JSON lines, daftar URL TikTok/Tokopedia, atau teks baris..."
          className="w-full rounded-lg border border-border-subtle bg-canvas p-3 font-mono text-xs text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
        />

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-on-surface-muted hover:text-on-canvas">
              <input
                type="checkbox"
                checked={enrichBySection[section]}
                onChange={(e) =>
                  setEnrichBySection((prev) => ({
                    ...prev,
                    [section]: e.target.checked,
                  }))
                }
                className="accent-[#F4A261]"
              />
              <span>
                Validasi & Ambil Data TikTok / TikTok Shop Live (Auto-Enrich)
              </span>
            </label>
            <span className="text-[11px] text-on-surface-muted/80">
              Engine: <code className="text-promo">sync_validator.py</code>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={importingSection === section}
              onClick={() =>
                void submitCatalogJson(section, jsonInputs[section], {
                  dryRun: true,
                })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3.5 py-2 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5 text-promo" />
              <span>Cek & Preview Hasil</span>
            </button>

            <button
              type="button"
              disabled={importingSection === section}
              onClick={() =>
                void submitCatalogJson(section, jsonInputs[section], {
                  dryRun: false,
                })
              }
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors disabled:opacity-60 whitespace-nowrap"
            >
              {importingSection === section ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              <span>Validasi Python & Sinkron Real-Time</span>
            </button>
          </div>
        </div>

        {preview && preview.items.length > 0 && (
          <div className="rounded-lg border border-promo/30 bg-canvas p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-promo">
                  Preview Validasi Python ({preview.items.length} item)
                </span>
                {preview.stats && (
                  <span className="text-[11px] text-on-surface-muted">
                    · {preview.stats.autoCategorized} auto-kategori ·{' '}
                    {preview.stats.tiktokVerified} TikTok verified ·{' '}
                    {preview.stats.shopVerified} Shop verified
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  void submitCatalogJson(section, jsonInputs[section], {
                    dryRun: false,
                  })
                }
                className="rounded-md bg-promo px-2.5 py-1 text-[11px] font-semibold text-on-promo hover:opacity-90"
              >
                Terapkan & Sinkron Sekarang
              </button>
            </div>

            {preview.warnings.length > 0 && (
              <p className="text-[11px] text-warning">
                Catatan: {preview.warnings.join(' | ')}
              </p>
            )}

            <div className="max-h-52 overflow-y-auto divide-y divide-border-subtle text-xs">
              {preview.items.slice(0, 12).map((item, idx) => {
                if (section === 'content') {
                  const v = item as ContentItem;
                  return (
                    <div
                      key={`${v.id}-${idx}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-on-canvas truncate">{v.caption}</p>
                        <p className="text-[11px] text-on-surface-muted/80 font-mono">
                          {v.creatorHandle} · ID: {v.id} · Sales: {v.sales} · Views:{' '}
                          {formatCompactNumber(v.views)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 text-[10px]">
                        <span className="rounded bg-surface-elevated px-2 py-0.5 text-promo">
                          {v.category}
                          {v.autoCategorized ? ' (Auto)' : ''}
                        </span>
                        <span
                          className={`rounded px-2 py-0.5 ${
                            v.validationStatus === 'verified'
                              ? 'bg-success/15 text-success'
                              : 'bg-surface-hover text-on-surface-muted'
                          }`}
                        >
                          {v.validationStatus === 'verified'
                            ? 'TikTok Live OK'
                            : 'Parsed OK'}
                        </span>
                      </div>
                    </div>
                  );
                }
                if (section === 'products') {
                  const p = item as ProductItem;
                  return (
                    <div
                      key={`${p.id}-${idx}`}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <span className="text-on-canvas truncate">{p.name}</span>
                      <span className="text-[11px] font-mono text-promo shrink-0">
                        {p.category} · {formatIDR(p.price)}
                      </span>
                    </div>
                  );
                }
                if (section === 'keywords') {
                  const k = item as KeywordItem;
                  return (
                    <div
                      key={`${k.id}-${idx}`}
                      className="flex items-center justify-between gap-2 py-2"
                    >
                      <span className="text-on-canvas">{k.keyword}</span>
                      <span className="text-[11px] font-mono text-promo">
                        Vol{' '}
                        {k.estimatedVolume !== null
                          ? k.estimatedVolume.toLocaleString('id-ID')
                          : '—'}{' '}
                        · Gap {k.keywordGapScore ?? '—'}
                      </span>
                    </div>
                  );
                }
                const pv = item as ProductViewCatalogEntry;
                return (
                  <div
                    key={`${pv.product_id}-${idx}`}
                    className="flex items-center justify-between gap-2 py-2"
                  >
                    <span className="font-mono text-on-canvas">{pv.product_id}</span>
                    <span className="text-[11px] text-promo">
                      {pv.campaign.kategori} · {pv.campaign.videos.length} top ·{' '}
                      {pv.campaign.relevantContentIds?.length ?? 0} relevan
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>
    );
  };

  const productViewList = useMemo(
    () => Object.values(productViewRecords),
    [productViewRecords]
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-canvas text-on-canvas">
      {/* Left Admin Sidebar */}
      <aside className="hidden md:flex w-[228px] shrink-0 flex-col border-r border-border-subtle bg-sidebar sticky top-0 h-screen">
        <div className="flex h-14 items-center gap-2.5 border-b border-border-subtle px-4">
          <LarisDataLogo size="sm" />
          <span className="ml-auto flex flex-col items-end leading-none">
            <span className="text-[9px] font-semibold tracking-wider text-on-surface-muted">ADMIN STUDIO</span>
            <span className="mt-0.5 rounded-md bg-promo-container px-1.5 py-0.5 text-[9px] font-bold text-promo">v2.0</span>
          </span>
        </div>

        <nav
          aria-label="Navigasi Admin Studio"
          className="flex-1 overflow-y-auto px-2.5 py-3 flex flex-col gap-4"
        >
          <div className="flex flex-col gap-1">
            <span className="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-on-surface-muted">
              Pusat Kendali
            </span>
          {ADMIN_NAV.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors text-left ${
                  active
                    ? 'bg-surface-elevated text-on-canvas border border-border-subtle'
                    : 'text-on-surface-muted hover:bg-surface-hover hover:text-on-canvas'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    active ? 'text-promo' : 'text-on-surface-muted'
                  }`}
                />
                <span className="truncate flex-1">{item.label}</span>
                {item.badge && (
                  <span className="rounded-md bg-surface-elevated px-1.5 py-0.5 text-[9px] font-semibold text-on-surface-muted">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
          </div>
        </nav>

        <div className="border-t border-border-subtle p-3 space-y-2">
          <button
            type="button"
            onClick={onOpenUserWorkspace}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 py-2 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
          >
            <ExternalLink className="h-3.5 w-3.5 text-promo" />
            <span>Buka User Workspace</span>
          </button>
          <button
            type="button"
            onClick={handleLogoutSecure}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-on-surface-muted hover:text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Keluar Admin</span>
          </button>
        </div>
      </aside>

      {/* Mobile Nav Bar */}
      <div className="md:hidden border-b border-border-subtle bg-sidebar px-4 py-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <LarisDataLogo size="sm" />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onOpenUserWorkspace}
              className="rounded-md border border-border-subtle bg-surface px-2.5 py-1 text-[11px] text-on-canvas"
            >
              Workspace
            </button>
            <button
              type="button"
              onClick={handleLogoutSecure}
              className="rounded-md border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] text-on-surface-muted"
            >
              Keluar
            </button>
          </div>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {ADMIN_NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-primary text-on-primary'
                  : 'bg-surface text-on-surface-muted border border-border-subtle'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 min-w-0 px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
        <div className="mx-auto max-w-[1360px] space-y-6">
          {/* Top Bar Admin Studio */}
          <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border-subtle pb-4">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-[11px] text-on-surface-muted">
                <span>Admin Studio</span>
                <span aria-hidden>/</span>
                <span className="text-on-surface font-medium truncate">
                  {activeTab === 'data-modules'
                    ? `Kelola Data Modul · ${DATA_MODULES.find((m) => m.id === activeModule)?.label ?? ''}`
                    : ADMIN_NAV.find((n) => n.id === activeTab)?.label}
                </span>
              </p>
              <h1 className="text-xl font-bold text-on-canvas mt-0.5">
                {activeTab === 'data-modules'
                  ? 'Kelola Data Modul'
                  : ADMIN_NAV.find((n) => n.id === activeTab)?.label}
              </h1>
              <p className="text-xs text-on-surface-muted mt-0.5">
                Pusat kendali modular — otomatis tersimpan ke penyimpanan server.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => void handleDownloadBackup()}
                title="Unduh snapshot seluruh data (JSON)"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-[11px] font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-promo" />
                <span>Backup JSON</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      'Restore akan menimpa seluruh data katalog, user, dan request dengan isi berkas backup. Sesi admin tetap aman. Lanjutkan?'
                    )
                  ) {
                    restoreFileRef.current?.click();
                  }
                }}
                title="Pulihkan data dari berkas backup JSON"
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-[11px] font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5 text-promo" />
                <span>Restore</span>
              </button>
              <button
                type="button"
                onClick={() => openDataModule('manual-input')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-semibold text-on-primary hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah Data</span>
              </button>
              <ThemeToggle />
              {stats && (
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 font-mono text-[11px] text-on-surface-muted">
                  <Activity className="h-3.5 w-3.5 text-promo" />
                  <span>
                    Sinkron · v
                    {stats.syncVersion}
                  </span>
                </span>
              )}
              <button
                type="button"
                onClick={() => void fetchOverview()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-on-canvas hover:bg-surface-elevated transition-colors whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Refresh</span>
              </button>
            </div>
          </header>

          {/* Banner notifikasi operasi admin */}
          {adminNotice && (
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-lg border border-promo/30 bg-promo-container px-3.5 py-2.5 text-xs text-on-promo-container"
            >
              <span className="leading-relaxed">{adminNotice}</span>
              <button
                type="button"
                onClick={() => setAdminNotice(null)}
                aria-label="Tutup notifikasi"
                className="shrink-0 rounded-md p-1 hover:bg-surface-elevated text-on-promo-container"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Baris pemilih modul untuk Kelola Data Modul */}
          {activeTab === 'data-modules' && (
            <nav
              aria-label="Pilih modul data"
              className="flex flex-wrap items-center gap-1.5 border-b border-border-subtle pb-4"
            >
              {DATA_MODULES.map((mod) => {
                const Icon = mod.icon;
                const active = activeModule === mod.id;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => setActiveModule(mod.id)}
                    title={mod.hint}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[11px] font-medium transition-colors duration-150 whitespace-nowrap ${
                      active
                        ? 'border-promo/40 bg-promo-container text-promo'
                        : 'border-border-subtle bg-surface text-on-surface-muted hover:bg-surface-hover hover:text-on-surface'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {mod.label}
                  </button>
                );
              })}
            </nav>
          )}

          {/* Input berkas tersembunyi untuk Restore JSON */}
          <input
            ref={restoreFileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-hidden="true"
            tabIndex={-1}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void handleRestoreBackup(file);
            }}
          />

          {loadingRingkasan && !stats ? (
            <div className="flex items-center justify-center py-20 text-sm text-on-surface-muted">
              <Loader2 className="h-5 w-5 animate-spin mr-2 text-promo" />
              Memuat panel monitoring admin...
            </div>
          ) : null}

          {/* TAB 1: OVERVIEW & MONITORING */}
          {activeTab === 'overview' && stats && (
            <div className="space-y-6">
              <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  {
                    label: 'Member Aktif',
                    value: stats.activeUsers,
                    color: 'text-success',
                  },
                  {
                    label: 'Member Kedaluwarsa',
                    value: stats.expiredUsers,
                    color: 'text-warning',
                  },
                  { label: 'Trending Content', value: stats.videosCount },
                  { label: 'Trending Products', value: stats.productsCount },
                  { label: 'Keyword Volume', value: stats.keywordsCount },
                  {
                    label: 'Product View & Relevansi',
                    value: stats.productViewCount,
                    color: 'text-promo',
                  },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="rounded-xl border border-border-subtle bg-surface px-4 py-3.5"
                  >
                    <p className="text-[11px] text-on-surface-muted/80">{card.label}</p>
                    <p
                      className={`mt-1 text-2xl font-semibold tabular-nums ${
                        card.color ?? 'text-on-canvas'
                      }`}
                    >
                      {card.value}
                    </p>
                  </div>
                ))}
              </section>

              {/* Category Distribution & Engine Monitoring */}
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7 rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold text-on-canvas flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-promo" />
                      Distribusi Kategori Otomatis (Konten & Produk)
                    </h2>
                    <span className="text-[11px] text-on-surface-muted/80">
                      {categoryBreakdown.length} kategori terindeks
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {categoryBreakdown.map(([cat, counts]) => (
                      <div
                        key={cat}
                        className="rounded-lg border border-border-subtle bg-canvas px-3 py-2"
                      >
                        <p className="text-[11px] font-medium text-on-canvas truncate">
                          {cat}
                        </p>
                        <p className="mt-1 text-[11px] font-mono tabular-nums text-on-surface-muted">
                          {counts.content} vid · {counts.products} prod
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="lg:col-span-5 rounded-xl border border-border-subtle bg-surface p-4 space-y-3">
                  <h2 className="text-xs font-semibold text-on-canvas flex items-center gap-2">
                    <Activity className="h-4 w-4 text-promo" />
                    Monitoring Mesin Validasi & Sinkronisasi
                  </h2>
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-canvas px-3 py-2">
                      <span className="text-on-surface-muted">Validasi data</span>
                      <span className="font-mono text-success">
                        Aktif (TypeScript)
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-canvas px-3 py-2">
                      <span className="text-on-surface-muted">Auto-Kategori & Shop Validator</span>
                      <span className="font-mono text-promo">Aktif · Multi-Format</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-border-subtle bg-canvas px-3 py-2">
                      <span className="text-on-surface-muted">Stream Real-Time SSE</span>
                      <span className="font-mono text-on-canvas">
                        Sinkron v{stats.syncVersion}
                      </span>
                    </div>
                  </div>
                </div>
              </section>

              {/* Quick Actions */}
              <section className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <button
                  type="button"
                  onClick={() => setActiveTab('bulk-import')}
                  className="rounded-xl border border-promo/30 bg-surface p-4 text-left hover:bg-surface-elevated transition-colors space-y-1.5"
                >
                  <p className="text-xs font-semibold text-on-canvas flex items-center gap-2">
                    <Layers className="h-4 w-4 text-promo" />
                    Impor Massal (Satu Pintu)
                  </p>
                  <p className="text-xs text-on-surface-muted">
                    Tempel tabel atau unggah CSV/TSV/XLSX/JSON — deteksi section, cek kualitas & tinjau sebelum simpan.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => openDataModule('users')}
                  className="rounded-xl border border-border-subtle bg-surface p-4 text-left hover:bg-surface-elevated transition-colors space-y-1.5"
                >
                  <p className="text-xs font-semibold text-on-canvas flex items-center gap-2">
                    <Users className="h-4 w-4 text-promo" />
                    Daftarkan Member Baru
                  </p>
                  <p className="text-xs text-on-surface-muted">
                    Tambah klien, buat/rotasi Secret Key acak server, dan atur durasi akses.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => openDataModule('product-view')}
                  className="rounded-xl border border-border-subtle bg-surface p-4 text-left hover:bg-surface-elevated transition-colors space-y-1.5"
                >
                  <p className="text-xs font-semibold text-on-canvas flex items-center gap-2">
                    <ScanSearch className="h-4 w-4 text-info" />
                    Upload Product View & Relevansi
                  </p>
                  <p className="text-xs text-on-surface-muted">
                    Input performa produk beserta konten video relevan pilihan admin.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => openDataModule('content')}
                  className="rounded-xl border border-border-subtle bg-surface p-4 text-left hover:bg-surface-elevated transition-colors space-y-1.5"
                >
                  <p className="text-xs font-semibold text-on-canvas flex items-center gap-2">
                    <Flame className="h-4 w-4 text-success" />
                    Kelola Trending Content
                  </p>
                  <p className="text-xs text-on-surface-muted">
                    Input satuan atau quick-paste URL TikTok untuk Trending Content.
                  </p>
                </button>
              </section>

              {/* Live Sync Audit Log */}
              <section className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
                <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-on-canvas">
                    Log Sinkronisasi Real-Time
                  </h2>
                  <span className="text-[11px] font-mono text-on-surface-muted/80">
                    Terakhir diperbarui: {stats.updatedAt.slice(0, 19).replace('T', ' ')}
                  </span>
                </div>
                {syncLogs.length === 0 ? (
                  <p className="p-6 text-xs text-on-surface-muted/80">
                    Belum ada aktivitas sinkronisasi tambahan. Gunakan menu sebelah
                    kiri untuk mendaftarkan user atau mengunggah JSON katalog.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border-subtle bg-canvas text-[11px] text-on-surface-muted/80">
                          <th className="py-2.5 px-4">Section</th>
                          <th className="py-2.5 px-3">Aksi</th>
                          <th className="py-2.5 px-3">Ringkasan</th>
                          <th className="py-2.5 px-3">Engine</th>
                          <th className="py-2.5 px-4 text-right">Waktu</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border-subtle">
                        {syncLogs.slice(0, 15).map((log) => (
                          <tr key={log.id} className="hover:bg-surface-elevated">
                            <td className="py-2.5 px-4 font-mono text-promo">
                              {log.section}
                            </td>
                            <td className="py-2.5 px-3 text-on-surface-muted">
                              {log.action}
                            </td>
                            <td className="py-2.5 px-3 text-on-canvas">{log.summary}</td>
                            <td className="py-2.5 px-3 font-mono text-success">
                              {log.engine}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono text-on-surface-muted/80">
                              {log.timestamp.slice(0, 19).replace('T', ' ')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 2: USERS & DURATION CONTROL (MONITORING KLIEN) */}
          {activeTab === 'data-modules' && activeModule === 'users' && (
            <div className="space-y-6">
              {(listRefreshWarning || overviewError) && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/30 bg-warning/15 px-4 py-3 text-xs text-warning"
                >
                  <div className="flex items-center gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 text-warning" />
                    <span>
                      {listRefreshWarning ??
                        overviewError ??
                        'Gagal menyegarkan daftar klien.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setListRefreshWarning(null);
                      void fetchOverview();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/40 bg-canvas px-3 py-1.5 text-[11px] font-semibold text-on-canvas hover:bg-surface-elevated"
                  >
                    <RefreshCw className="h-3 w-3 text-promo" />
                    <span>Muat Ulang</span>
                  </button>
                </div>
              )}

              {replayWithoutKeyNotice && (
                <div
                  role="status"
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-promo/30 bg-promo-container px-4 py-3 text-xs text-slate-100"
                >
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 shrink-0 text-promo" />
                    <span>
                      Akun <strong>{replayWithoutKeyNotice.userName}</strong> sudah tersimpan dari permintaan sebelumnya. Karena key awal hanya tampil sekali saat penerbitan, gunakan rotasi jika perlu membuat key baru.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const target = users.find(
                        (u) => u.id === replayWithoutKeyNotice.userId
                      );
                      if (target) openRotateModal(target);
                    }}
                    className="rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-promo hover:opacity-90"
                  >
                    Terbitkan Key Baru
                  </button>
                </div>
              )}

              {activeIssuedSecret && activeIssuedSecret.minimized && !activeIssuedSecret.modalOpen && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-promo/40 bg-surface px-4 py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <KeyRound className="h-4 w-4 text-promo" />
                    <span className="text-on-canvas">
                      Secret Key baru untuk <strong>{activeIssuedSecret.userName}</strong> masih tersedia selama{' '}
                      <strong className="font-mono text-promo">
                        {Math.max(
                          0,
                          Math.ceil((activeIssuedSecret.expiresAtMs - nowTickMs) / 1000)
                        )}d
                      </strong>
                      .
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void copySecretValue(
                          activeIssuedSecret.key,
                          `Secret Key ${activeIssuedSecret.userName}`,
                          () =>
                            setActiveIssuedSecret((prev) =>
                              prev ? { ...prev, copied: true } : null
                            )
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-promo hover:opacity-90"
                    >
                      {activeIssuedSecret.copied ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {activeIssuedSecret.copied
                          ? 'Berhasil disalin'
                          : 'Salin Secret Key'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveIssuedSecret((prev) =>
                          prev ? { ...prev, modalOpen: true, minimized: false } : null
                        )
                      }
                      className="rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] text-on-canvas hover:bg-surface-elevated"
                    >
                      Buka Dialog
                    </button>
                  </div>
                </div>
              )}

              {/* Admin Secret Security Card */}
              <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <h2 className="text-sm font-semibold text-on-canvas flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-promo" />
                      <span>Akses Administrator & Rotasi Kunci Admin</span>
                    </h2>
                    <p className="text-xs text-on-surface-muted">
                      Email Admin terdaftar:{' '}
                      <span className="font-mono text-promo">
                        {adminEmails.join(', ') || 'arthanusantarakonsultan@gmail.com'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={rotatingAdminKey}
                    onClick={() => void handleRotateAdminKey()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-promo/30 bg-promo-container px-3 py-1.5 text-xs font-medium text-promo hover:bg-promo-container transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    {rotatingAdminKey ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    <span>Buat / Rotasi Admin Secret Key</span>
                  </button>
                </div>

                {adminKeyRotated && (
                  <div className="rounded-lg border border-promo/30 bg-canvas p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-1 min-w-0 flex-1">
                      <p className="text-[11px] text-warning">
                        Admin Secret Key baru (hanya tampil sementara, simpan sekarang):
                      </p>
                      <div className="flex items-center gap-2">
                        <code className="font-mono text-on-canvas break-all">
                          {showAdminRotatedKey
                            ? adminKeyRotated.key
                            : '••••••••••••••••••••••••••••'}
                        </code>
                        <button
                          type="button"
                          aria-label="Tampilkan atau sembunyikan Admin Secret Key"
                          onClick={() => setShowAdminRotatedKey((v) => !v)}
                          className="text-on-surface-muted hover:text-on-canvas"
                        >
                          {showAdminRotatedKey ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          void copySecretValue(
                            adminKeyRotated.key,
                            'Admin Secret Key',
                            () =>
                              setAdminKeyRotated((prev) =>
                                prev ? { ...prev, copied: true } : null
                              )
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-[11px] font-semibold text-on-primary hover:opacity-90"
                      >
                        {adminKeyRotated.copied ? (
                          <Check className="h-3 w-3 text-emerald-700" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>
                          {adminKeyRotated.copied ? 'Berhasil disalin' : 'Salin Admin Key'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setAdminKeyRotated(null)}
                        className="rounded-md border border-border-subtle bg-surface px-2.5 py-1.5 text-[11px] text-on-surface-muted hover:text-on-canvas"
                      >
                        Tutup
                      </button>
                    </div>
                  </div>
                )}
              </section>

              {/* Tambah Klien */}
              <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-on-canvas">
                    Tambah Klien Baru & Pengaturan Secret Key
                  </h2>
                  <p className="text-xs text-on-surface-muted mt-0.5">
                    Pilih mode pembuatan Secret Key, isi identitas klien dan durasi aktif. Secret Key aktif dapat disalin langsung setelah penyimpanan sukses.
                  </p>
                </div>

                <form onSubmit={handleRegisterUser} className="space-y-4">
                  {/* Key Mode Selector */}
                  <div className="space-y-2">
                    <span className="block text-[11px] font-medium text-on-surface-muted">
                      Metode Autentikasi Klien
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label
                        className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs transition-colors ${
                          uKeyMode === 'auto'
                            ? 'border-promo bg-promo-container text-on-canvas'
                            : 'border-border-subtle bg-canvas text-on-surface-muted hover:text-on-canvas'
                        }`}
                      >
                        <input
                          type="radio"
                          name="client-key-mode"
                          value="auto"
                          checked={uKeyMode === 'auto'}
                          onChange={() => setUKeyMode('auto')}
                          className="mt-0.5 accent-[#F4A261]"
                        />
                        <span>
                          <strong className="block text-on-canvas">Buat key otomatis</strong>
                          <span className="text-[11px] text-on-surface-muted">
                            Acak kriptografis server &ge; 128-bit (Default)
                          </span>
                        </span>
                      </label>

                      <label
                        className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs transition-colors ${
                          uKeyMode === 'custom'
                            ? 'border-promo bg-promo-container text-on-canvas'
                            : 'border-border-subtle bg-canvas text-on-surface-muted hover:text-on-canvas'
                        }`}
                      >
                        <input
                          type="radio"
                          name="client-key-mode"
                          value="custom"
                          checked={uKeyMode === 'custom'}
                          onChange={() => setUKeyMode('custom')}
                          className="mt-0.5 accent-[#F4A261]"
                        />
                        <span>
                          <strong className="block text-on-canvas">Key kustom</strong>
                          <span className="text-[11px] text-on-surface-muted">
                            Tentukan sendiri (minimal 16 karakter kuat)
                          </span>
                        </span>
                      </label>

                      <label
                        title="Opsi Tanpa Key dinonaktifkan karena belum ada metode autentikasi alternatif terverifikasi."
                        className="flex cursor-not-allowed items-start gap-2.5 rounded-lg border border-border-subtle bg-canvas/60 p-3 text-xs text-on-surface-muted/80 opacity-75"
                      >
                        <input
                          type="radio"
                          name="client-key-mode"
                          value="none"
                          disabled
                          checked={uKeyMode === 'none'}
                          onChange={() => setUKeyMode('none')}
                          className="mt-0.5 accent-[#F4A261]"
                        />
                        <span>
                          <strong className="block text-on-surface-muted">Tanpa key</strong>
                          <span className="text-[11px]">
                            Perlu metode autentikasi alternatif terverifikasi server (OAuth/OTP belum aktif)
                          </span>
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    <div>
                      <label
                        htmlFor="admin-user-name"
                        className="block text-[11px] text-on-surface-muted mb-1"
                      >
                        Nama Klien *
                      </label>
                      <input
                        id="admin-user-name"
                        type="text"
                        required
                        value={uName}
                        onChange={(e) => setUName(e.target.value)}
                        placeholder="contoh: Nadia Kreator"
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="admin-user-email"
                        className="block text-[11px] text-on-surface-muted mb-1"
                      >
                        Gmail / Email (Opsional)
                      </label>
                      <input
                        id="admin-user-email"
                        type="email"
                        value={uEmail}
                        onChange={(e) => setUEmail(e.target.value)}
                        placeholder="contoh: nadia@gmail.com"
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="admin-user-phone"
                        className="block text-[11px] text-on-surface-muted mb-1"
                      >
                        Nomor HP / WhatsApp (Opsional)
                      </label>
                      <input
                        id="admin-user-phone"
                        type="text"
                        value={uPhone}
                        onChange={(e) => setUPhone(e.target.value)}
                        placeholder="contoh: 081234567890"
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>

                    <div className="sm:col-span-2 lg:col-span-1">
                      <label
                        htmlFor="admin-user-secret"
                        className="block text-[11px] text-on-surface-muted mb-1"
                      >
                        {uKeyMode === 'custom'
                          ? 'Secret Key Kustom * (min. 16 karakter)'
                          : 'Secret Key Otomatis (Opsional pra-isi)'}
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          id="admin-user-secret"
                          type="text"
                          value={uSecretKey}
                          onChange={(e) => {
                            const val = e.target.value;
                            setUSecretKey(val);
                          }}
                          placeholder={
                            uKeyMode === 'custom'
                              ? 'Minimal 16 karakter acak kuat...'
                              : 'Otomatis dibuat server saat simpan'
                          }
                          className="flex-1 min-w-0 rounded-lg border border-border-subtle bg-canvas px-3 py-2 font-mono text-xs text-on-canvas focus:border-promo focus:outline-none"
                        />
                        {uKeyMode === 'auto' && (
                          <button
                            type="button"
                            disabled={generatingKey}
                            onClick={() => void generateMemberKey()}
                            className="inline-flex items-center gap-1 rounded-lg border border-promo/30 bg-promo-container px-2.5 py-2 text-[11px] font-medium text-promo hover:bg-promo-container whitespace-nowrap disabled:opacity-60"
                          >
                            {generatingKey ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <KeyRound className="h-3 w-3" />
                            )}
                            <span>Pra-isi Key</span>
                          </button>
                        )}
                        {uSecretKey && (
                          <button
                            type="button"
                            aria-label="Salin Secret Key Formulir"
                            onClick={() =>
                              void copySecretValue(
                                uSecretKey,
                                'Secret Key Formulir'
                              )
                            }
                            className="inline-flex items-center justify-center rounded-lg border border-border-subtle bg-canvas px-2.5 py-2 text-on-surface-muted hover:text-on-canvas"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="admin-user-duration"
                        className="block text-[11px] text-on-surface-muted mb-1"
                      >
                        Durasi Akses (Hari) *
                      </label>
                      <div className="flex items-center gap-1.5">
                        <input
                          id="admin-user-duration"
                          type="number"
                          min={1}
                          max={3650}
                          required
                          value={uDurationDays}
                          onChange={(e) =>
                            setUDurationDays(Number(e.target.value) || 30)
                          }
                          className="w-20 rounded-lg border border-border-subtle bg-canvas px-3 py-2 font-mono text-xs text-on-canvas focus:border-promo focus:outline-none"
                        />
                        {[7, 30, 90, 365].map((days) => (
                          <button
                            key={days}
                            type="button"
                            onClick={() => setUDurationDays(days)}
                            className={`rounded-md border px-2 py-2 text-[11px] font-mono ${
                              uDurationDays === days
                                ? 'border-promo bg-promo-container text-on-canvas'
                                : 'border-border-subtle bg-canvas text-on-surface-muted hover:text-on-canvas'
                            }`}
                          >
                            {days}h
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="admin-user-note"
                        className="block text-[11px] text-on-surface-muted mb-1"
                      >
                        Catatan Paket (Opsional)
                      </label>
                      <input
                        id="admin-user-note"
                        type="text"
                        value={uNote}
                        onChange={(e) => setUNote(e.target.value)}
                        placeholder="contoh: Batch Desember"
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submittingUser}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors disabled:opacity-60 whitespace-nowrap"
                    >
                      {submittingUser ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" />
                      )}
                      <span>Simpan Klien ({uDurationDays} Hari)</span>
                    </button>
                  </div>
                </form>
              </section>

              {/* Users List (Monitoring Klien) */}
              <section className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border-subtle px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-on-canvas">
                    Monitoring Klien & Secret Key ({filteredUsers.length})
                  </h2>
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => {
                      setUserSearch(e.target.value);
                      setUserPage(1);
                    }}
                    placeholder="Cari nama, email, HP, atau mask key..."
                    className="rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none sm:w-64"
                  />
                </div>

                {visibleUsers.length === 0 ? (
                  <p className="p-8 text-center text-xs text-on-surface-muted/80">
                    Belum ada klien terdaftar. Gunakan formulir di atas untuk menambahkan klien baru.
                  </p>
                ) : (
                  <>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-border-subtle bg-canvas text-[11px] text-on-surface-muted/80">
                            <th className="py-2.5 px-4">Klien</th>
                            <th className="py-2.5 px-3">Secret Key & Identitas</th>
                            <th className="py-2.5 px-3">Durasi & Berakhir</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-4 text-right">Kontrol</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border-subtle">
                          {visibleUsers.map((u) => {
                            const statusLabel =
                              u.status === 'revoked'
                                ? 'Dinonaktifkan'
                                : u.isExpired
                                ? 'Kedaluwarsa'
                                : 'Aktif';
                            const statusColor =
                              u.status === 'revoked'
                                ? 'text-error'
                                : u.isExpired
                                ? 'text-warning'
                                : 'text-success';
                            const isHighlighted = highlightedUserId === u.id;
                            const hasTempIssued =
                              activeIssuedSecret !== null &&
                              activeIssuedSecret.userId === u.id;

                            return (
                              <tr
                                key={u.id}
                                className={`transition-colors ${
                                  isHighlighted
                                    ? 'bg-promo-container ring-1 ring-inset ring-promo'
                                    : 'hover:bg-surface-elevated'
                                }`}
                              >
                                <td className="py-3 px-4">
                                  <div className="flex items-center gap-2">
                                    <p className="font-semibold text-on-canvas">
                                      {u.name}
                                    </p>
                                    {isHighlighted && (
                                      <span className="rounded bg-promo-container px-1.5 py-0.5 text-[10px] font-semibold text-promo">
                                        Baru
                                      </span>
                                    )}
                                  </div>
                                  {u.note && (
                                    <p className="text-[11px] text-on-surface-muted/80">
                                      {u.note}
                                    </p>
                                  )}
                                </td>
                                <td className="py-3 px-3 space-y-1 font-mono text-[11px] text-on-surface-muted">
                                  {u.email && <p>{u.email}</p>}
                                  {u.phone && <p>{u.phone}</p>}
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-promo">
                                      <KeyRound className="inline h-3 w-3 mr-1" />
                                      {u.secretKeyMasked || 'Belum ada key'}
                                    </span>
                                    {u.hasSecretKey && !hasTempIssued && (
                                      <button
                                        type="button"
                                        onClick={() => void handleCopyUserKey(u)}
                                        aria-label={`Salin Secret Key ${u.name}`}
                                        className="inline-flex items-center gap-1 rounded border border-border-subtle bg-canvas px-2 py-0.5 font-sans text-[10px] font-semibold text-on-canvas hover:bg-surface-elevated"
                                      >
                                        <Copy className="h-2.5 w-2.5" />
                                        <span>Salin Key</span>
                                      </button>
                                    )}
                                    {hasTempIssued && activeIssuedSecret && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void copySecretValue(
                                            activeIssuedSecret.key,
                                            `Secret Key Baru (${u.name})`,
                                            () =>
                                              setActiveIssuedSecret((prev) =>
                                                prev ? { ...prev, copied: true } : null
                                              )
                                          )
                                        }
                                        className="inline-flex items-center gap-1 rounded bg-promo px-2 py-0.5 font-sans text-[10px] font-semibold text-on-promo hover:opacity-90"
                                      >
                                        <Copy className="h-2.5 w-2.5" />
                                        <span>Salin Key Baru</span>
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="py-3 px-3 tabular-nums">
                                  <p className="text-on-canvas font-medium flex items-center gap-1">
                                    <Clock className="h-3 w-3 text-promo" />
                                    {u.remainingDays} hari tersisa
                                  </p>
                                  <p className="text-[11px] font-mono text-on-surface-muted/80">
                                    s.d. {u.expiresAt.slice(0, 10)} ({u.durationDays}{' '}
                                    hari)
                                  </p>
                                </td>
                                <td className={`py-3 px-3 font-medium ${statusColor}`}>
                                  {statusLabel}
                                </td>
                                <td className="py-3 px-4 text-right">
                                  <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openRotateModal(u)}
                                      className="inline-flex items-center gap-1 rounded-md border border-promo/30 bg-promo-container px-2.5 py-1 text-[11px] font-medium text-promo hover:bg-promo-container whitespace-nowrap"
                                    >
                                      <RotateCw className="h-3 w-3" />
                                      <span>
                                        {u.hasSecretKey ? 'Ganti Key' : 'Buat Key'}
                                      </span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleUserPatch(
                                          u.id,
                                          {
                                            extendDays: 30,
                                            status: 'active',
                                            expectedVersion: u.version ?? 1,
                                          },
                                          `Durasi ${u.name} diperpanjang +30 hari`
                                        )
                                      }
                                      className="rounded-md border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] font-medium text-promo hover:bg-surface-elevated whitespace-nowrap"
                                    >
                                      +30 Hari
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleUserPatch(
                                          u.id,
                                          {
                                            status:
                                              u.status === 'active'
                                                ? 'revoked'
                                                : 'active',
                                            expectedVersion: u.version ?? 1,
                                          },
                                          u.status === 'active'
                                            ? `Akses ${u.name} dinonaktifkan`
                                            : `Akses ${u.name} diaktifkan kembali`
                                        )
                                      }
                                      className="rounded-md border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] font-medium text-on-canvas hover:bg-surface-elevated whitespace-nowrap"
                                    >
                                      {u.status === 'active'
                                        ? 'Nonaktifkan'
                                        : 'Aktifkan'}
                                    </button>

                                    <button
                                      type="button"
                                      aria-label={`Hapus user ${u.name}`}
                                      onClick={() => void handleUserDelete(u.id)}
                                      className="flex h-7 w-7 items-center justify-center rounded-md border border-border-subtle bg-canvas text-on-surface-muted hover:text-error"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {totalUserPages > 1 && (
                      <div className="flex items-center justify-between border-t border-border-subtle px-5 py-3 text-xs text-on-surface-muted">
                        <span>
                          Halaman {safeUserPage} dari {totalUserPages}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={safeUserPage <= 1}
                            onClick={() => setUserPage((p) => Math.max(1, p - 1))}
                            className="rounded border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] text-on-canvas disabled:opacity-40"
                          >
                            Sebelumnya
                          </button>
                          <button
                            type="button"
                            disabled={safeUserPage >= totalUserPages}
                            onClick={() =>
                              setUserPage((p) => Math.min(totalUserPages, p + 1))
                            }
                            className="rounded border border-border-subtle bg-canvas px-2.5 py-1 text-[11px] text-on-canvas disabled:opacity-40"
                          >
                            Berikutnya
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>
          )}

          {/* TAB 2B: IMPOR MASSAL SATU PINTU */}
          {activeTab === 'bulk-import' && (
            <BulkImportPanel
              authToken={authToken}
              seed={importSeed ?? undefined}
              onSeedConsumed={() => setImportSeed(null)}
              importHistory={importHistory}
              onRefreshOverview={fetchOverview}
              onNotify={notify}
            />
          )}

          {/* TAB 2C: INPUT MANUAL TERPANDU (SATU ITEM) */}
          {activeTab === 'data-modules' && activeModule === 'manual-input' && (
            <ManualInputPanel
              authToken={authToken}
              onRefreshOverview={fetchOverview}
              onNotify={notify}
              onOpenBulkImport={() => setActiveTab('bulk-import')}
            />
          )}

          {/* TAB 2D: KELOLA KATEGORI */}
          {activeTab === 'categories' && (
            <CategoryManagerPanel
              authToken={authToken}
              onRefreshOverview={fetchOverview}
              onNotify={notify}
            />
          )}

          {/* TAB 3: TRENDING CONTENT */}
          {activeTab === 'data-modules' && activeModule === 'content' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-promo/30 bg-surface px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5 text-on-surface-muted">
                  <Layers className="h-4 w-4 text-promo shrink-0" />
                  <span>
                    Ingin impor tabel gabungan atau file Excel/CSV sekaligus? Gunakan{' '}
                    <strong className="text-on-canvas">Impor Massal Satu Pintu</strong> dengan pratinjau & validasi otomatis.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('bulk-import')}
                  className="rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-promo hover:opacity-90 whitespace-nowrap"
                >
                  Buka Impor Massal
                </button>
              </div>

              <ThumbnailManager authToken={authToken} onNotify={notify} />

              {renderJsonImportBox(
                'content',
                'Upload Massal Trending Content (Multi-Format & Auto-Kategori)',
                'Tempel banyak URL TikTok, teks baris (URL | sales: 1200 | product: ID), NDJSON, atau JSON array. Kategori, thumbnail, dan metrik otomatis dilengkapi.'
              )}

              <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-on-canvas">
                    Input Satuan Cepat (Tanpa Wajib Isi Kategori)
                  </h2>
                  <p className="text-xs text-on-surface-muted mt-0.5">
                    Cukup masukkan URL TikTok atau Caption + Sales — kategori dan metrik yang kosong otomatis diproses.
                  </p>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitCatalogSingleItem(
                      'content',
                      {
                        ...(cId.trim() ? { id: cId.trim() } : {}),
                        ...(cCaption.trim() ? { caption: cCaption.trim() } : {}),
                        ...(cKreator.trim() && cKreator.trim() !== '@'
                          ? { creatorHandle: cKreator.trim() }
                          : {}),
                        ...(cCategory.trim() ? { category: cCategory.trim() } : {}),
                        ...(cViews.trim() ? { views: Number(cViews) || 0 } : {}),
                        ...(cSales.trim() ? { sales: Number(cSales) || 0 } : {}),
                        productId: cProductId.trim(),
                        tiktokUrl: cUrl.trim(),
                      },
                      () => {
                        setCId('');
                        setCCaption('');
                        setCUrl('');
                      }
                    );
                  }}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      URL Video TikTok
                    </label>
                    <input
                      type="url"
                      value={cUrl}
                      onChange={(e) => setCUrl(e.target.value)}
                      placeholder="https://www.tiktok.com/@.../video/..."
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Caption Video (Opsional jika URL diisi)
                    </label>
                    <input
                      type="text"
                      value={cCaption}
                      onChange={(e) => setCCaption(e.target.value)}
                      placeholder="Otomatis diambil dari TikTok jika dikosongkan..."
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Sales Video
                    </label>
                    <input
                      type="number"
                      value={cSales}
                      onChange={(e) => setCSales(e.target.value)}
                      placeholder="500"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Product ID TikTok Shop
                    </label>
                    <input
                      type="text"
                      value={cProductId}
                      onChange={(e) => setCProductId(e.target.value)}
                      placeholder="1738327764336346660"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 font-mono text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Kategori (Opsional · Auto-Detect)
                    </label>
                    <input
                      type="text"
                      value={cCategory}
                      onChange={(e) => setCCategory(e.target.value)}
                      placeholder="Auto-Detect oleh Python"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Kreator Handle (Opsional)
                    </label>
                    <input
                      type="text"
                      value={cKreator}
                      onChange={(e) => setCKreator(e.target.value)}
                      placeholder="@creator.handle"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={importingSection === 'content'}
                      className="w-full rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors"
                    >
                      Simpan Content
                    </button>
                  </div>
                </form>
              </section>

              <section className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
                <div className="border-b border-border-subtle px-5 py-3.5 text-sm font-semibold text-on-canvas">
                  Daftar Trending Content ({videos.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border-subtle bg-canvas text-[11px] text-on-surface-muted/80">
                        <th className="py-2.5 px-4">ID</th>
                        <th className="py-2.5 px-3">Caption & Kreator</th>
                        <th className="py-2.5 px-3">Product ID</th>
                        <th className="py-2.5 px-3 text-right">Views / Sales</th>
                        <th className="py-2.5 px-4 text-right">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {videos.map((v) => (
                        <tr key={v.id} className="hover:bg-surface-elevated">
                          <td className="py-2.5 px-4 font-mono text-promo">
                            {v.id}
                          </td>
                          <td className="py-2.5 px-3 max-w-md">
                            <p className="text-on-canvas truncate">{v.caption}</p>
                            <p className="text-[11px] text-on-surface-muted/80">
                              {v.creatorHandle} · {v.category}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-on-surface-muted">
                            {v.productId || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-on-canvas">
                            {formatCompactNumber(v.views)} /{' '}
                            {formatCompactNumber(v.sales)}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              aria-label={`Hapus video ${v.id}`}
                              onClick={() => void handleCatalogDelete('content', v.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-border-subtle bg-canvas text-on-surface-muted hover:text-error"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: TRENDING PRODUCTS */}
          {activeTab === 'data-modules' && activeModule === 'products' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-promo/30 bg-surface px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5 text-on-surface-muted">
                  <Layers className="h-4 w-4 text-promo shrink-0" />
                  <span>
                    Punya ekspor tabel produk + konten sekaligus? Gunakan{' '}
                    <strong className="text-on-canvas">Impor Massal Satu Pintu</strong> untuk inspeksi duplikat & kategori otomatis.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('bulk-import')}
                  className="rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-promo hover:opacity-90 whitespace-nowrap"
                >
                  Buka Impor Massal
                </button>
              </div>

              {renderJsonImportBox(
                'products',
                'Upload Massal Trending Products (Multi-Format & Auto-Kategori)',
                'Mendukung JSON array/object, NDJSON, atau teks baris (Product ID | Nama Produk | Harga | Komisi% | Sales). Kategori dideteksi otomatis.'
              )}

              <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
                <h2 className="text-sm font-semibold text-on-canvas">
                  Tambah / Update Trending Product Satuan
                </h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitCatalogSingleItem(
                      'products',
                      {
                        ...(pId.trim() ? { id: pId.trim() } : {}),
                        name: pName,
                        ...(pCategory.trim() ? { category: pCategory.trim() } : {}),
                        ...(pShop.trim() ? { shopName: pShop.trim() } : {}),
                        ...(pPrice.trim() ? { price: Number(pPrice) } : {}),
                        ...(pCommission.trim()
                          ? { commission: Number(pCommission) }
                          : {}),
                        ...(pSold.trim() ? { unitsSold: Number(pSold) } : {}),
                        ...(pGrowth.trim() ? { salesGrowth: Number(pGrowth) } : {}),
                        ...(pUrl.trim() ? { tiktokShopUrl: pUrl.trim() } : {}),
                        badge: 'Trending',
                      },
                      () => {
                        setPId('');
                        setPName('');
                        setPShop('');
                        setPPrice('');
                        setPCommission('');
                        setPSold('');
                        setPGrowth('');
                        setPUrl('');
                      }
                    );
                  }}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Product ID (Opsional)
                    </label>
                    <input
                      type="text"
                      value={pId}
                      onChange={(e) => setPId(e.target.value)}
                      placeholder="1738327764336346660"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 font-mono text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Nama Produk *
                    </label>
                    <input
                      type="text"
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      placeholder="contoh: Sunscreen SPF 50+ PA++++"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Kategori (Opsional · Auto-Detect)
                    </label>
                    <input
                      type="text"
                      value={pCategory}
                      onChange={(e) => setPCategory(e.target.value)}
                      placeholder="Auto-Detect oleh Python"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Nama Toko
                    </label>
                    <input
                      type="text"
                      value={pShop}
                      onChange={(e) => setPShop(e.target.value)}
                      placeholder="contoh: Nama Toko Resmi"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Harga (IDR)
                    </label>
                    <input
                      type="number"
                      value={pPrice}
                      onChange={(e) => setPPrice(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Komisi (%)
                    </label>
                    <input
                      type="number"
                      value={pCommission}
                      onChange={(e) => setPCommission(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Units Sold
                    </label>
                    <input
                      type="number"
                      value={pSold}
                      onChange={(e) => setPSold(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Pertumbuhan (%)
                    </label>
                    <input
                      type="number"
                      value={pGrowth}
                      onChange={(e) => setPGrowth(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      URL TikTok Shop
                    </label>
                    <input
                      type="url"
                      value={pUrl}
                      onChange={(e) => setPUrl(e.target.value)}
                      placeholder="https://shop-id.tiktok.com/view/product/..."
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="submit"
                      disabled={importingSection === 'products'}
                      className="w-full rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors"
                    >
                      Simpan Produk
                    </button>
                  </div>
                </form>
              </section>

              <section className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
                <div className="border-b border-border-subtle px-5 py-3.5 text-sm font-semibold text-on-canvas">
                  Daftar Trending Products ({products.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border-subtle bg-canvas text-[11px] text-on-surface-muted/80">
                        <th className="py-2.5 px-4">Product ID</th>
                        <th className="py-2.5 px-3">Nama Produk</th>
                        <th className="py-2.5 px-3 text-right">Harga</th>
                        <th className="py-2.5 px-3 text-right">Komisi</th>
                        <th className="py-2.5 px-4 text-right">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {products.map((p) => (
                        <tr key={p.id} className="hover:bg-surface-elevated">
                          <td className="py-2.5 px-4 font-mono text-promo">
                            {p.id}
                          </td>
                          <td className="py-2.5 px-3 max-w-md">
                            <p className="text-on-canvas truncate">{p.name}</p>
                            <p className="text-[11px] text-on-surface-muted/80">
                              {p.shopName} · {p.category}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-on-canvas">
                            {formatIDR(p.price)}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-success">
                            {p.commission !== null ? `${p.commission}%` : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              aria-label={`Hapus produk ${p.id}`}
                              onClick={() => void handleCatalogDelete('products', p.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-border-subtle bg-canvas text-on-surface-muted hover:text-error"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 5: KEYWORD VOLUME */}
          {activeTab === 'data-modules' && activeModule === 'keywords' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-promo/30 bg-surface px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5 text-on-surface-muted">
                  <Layers className="h-4 w-4 text-promo shrink-0" />
                  <span>
                    Impor daftar keyword dari Excel/CSV/TSV tanpa kehilangan angka null atau skor gap? Gunakan{' '}
                    <strong className="text-on-canvas">Impor Massal Satu Pintu</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('bulk-import')}
                  className="rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-promo hover:opacity-90 whitespace-nowrap"
                >
                  Buka Impor Massal
                </button>
              </div>

              {renderJsonImportBox(
                'keywords',
                'Upload & Ketik Massal Keyword Volume (Multi-Format)',
                'Ketik daftar kata kunci per baris, pisahkan dengan koma, atau tempel JSON. Skor gap & opportunity dihitung otomatis jika demand/supply diisi.'
              )}

              <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
                <h2 className="text-sm font-semibold text-on-canvas">
                  Tambah Keyword Volume Satuan
                </h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void submitCatalogSingleItem(
                      'keywords',
                      {
                        ...(kProductId.trim() ? { productId: kProductId.trim() } : {}),
                        keyword: kKeyword.trim(),
                        ...(kVolume.trim() ? { estimatedVolume: Number(kVolume) } : {}),
                        ...(kGrowth.trim() ? { growth: Number(kGrowth) } : {}),
                        competition: kComp,
                        ...(kDemand.trim() ? { demandIndex: Number(kDemand) } : {}),
                        ...(kSupply.trim() ? { supplyIndex: Number(kSupply) } : {}),
                      },
                      () => {
                        setKKeyword('');
                        setKVolume('');
                        setKGrowth('');
                        setKDemand('');
                        setKSupply('');
                      }
                    );
                  }}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
                >
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Product ID (Opsional)
                    </label>
                    <input
                      type="text"
                      value={kProductId}
                      onChange={(e) => setKProductId(e.target.value)}
                      placeholder="contoh: 1729401829301"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 font-mono text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Kata Kunci Riset *
                    </label>
                    <input
                      type="text"
                      required
                      value={kKeyword}
                      onChange={(e) => setKKeyword(e.target.value)}
                      placeholder="contoh: sunscreen tanpa whitecast"
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Tingkat Kompetisi
                    </label>
                    <select
                      value={kComp}
                      onChange={(e) =>
                        setKComp(e.target.value as 'Low' | 'Medium' | 'High')
                      }
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    >
                      <option value="Low">Kompetisi: Low</option>
                      <option value="Medium">Kompetisi: Medium</option>
                      <option value="High">Kompetisi: High</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Estimasi Volume
                    </label>
                    <input
                      type="number"
                      value={kVolume}
                      onChange={(e) => setKVolume(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Growth (%)
                    </label>
                    <input
                      type="number"
                      value={kGrowth}
                      onChange={(e) => setKGrowth(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Indeks Permintaan (0-100)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={kDemand}
                      onChange={(e) => setKDemand(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-on-surface-muted mb-1">
                      Supply Index (0-100)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={kSupply}
                      onChange={(e) => setKSupply(e.target.value)}
                      className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4 flex justify-end">
                    <button
                      type="submit"
                      disabled={importingSection === 'keywords'}
                      className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors"
                    >
                      Simpan Keyword
                    </button>
                  </div>
                </form>
              </section>

              <section className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
                <div className="border-b border-border-subtle px-5 py-3.5 text-sm font-semibold text-on-canvas">
                  Daftar Keyword Terindeks ({keywords.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border-subtle bg-canvas text-[11px] text-on-surface-muted/80">
                        <th className="py-2.5 px-4">Keyword</th>
                        <th className="py-2.5 px-3">Product ID</th>
                        <th className="py-2.5 px-3 text-right">Volume</th>
                        <th className="py-2.5 px-3 text-right">Gap / Opp</th>
                        <th className="py-2.5 px-4 text-right">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {keywords.slice(0, 30).map((kw) => (
                        <tr key={kw.id} className="hover:bg-surface-elevated">
                          <td className="py-2.5 px-4 font-medium text-on-canvas">
                            {kw.keyword}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-on-surface-muted">
                            {kw.productId || '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-on-canvas">
                            {kw.estimatedVolume !== null
                              ? kw.estimatedVolume.toLocaleString('id-ID')
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-promo">
                            {kw.keywordGapScore ?? '—'} / {kw.opportunityScore ?? '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              aria-label={`Hapus keyword ${kw.keyword}`}
                              onClick={() => void handleCatalogDelete('keywords', kw.id)}
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-border-subtle bg-canvas text-on-surface-muted hover:text-error"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* TAB 6: PRODUCT VIEW & RELEVANSI KONTEN */}
          {activeTab === 'data-modules' && activeModule === 'requests' && (
            <ProductRequestsPanel
              authToken={authToken}
              onOpenImport={(productId, section) => {
                setActiveTab('bulk-import');
                setImportSeed({ productId, section });
              }}
              onNotify={notify}
            />
          )}

          {activeTab === 'data-modules' && activeModule === 'product-view' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-promo/30 bg-surface px-4 py-3 text-xs">
                <div className="flex items-center gap-2.5 text-on-surface-muted">
                  <Layers className="h-4 w-4 text-promo shrink-0" />
                  <span>
                    Perlu mengimpor banyak kampanye Product View sekaligus? Buka{' '}
                    <strong className="text-on-canvas">Impor Massal Satu Pintu</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('bulk-import')}
                  className="rounded-lg bg-promo px-3 py-1.5 text-[11px] font-semibold text-on-promo hover:opacity-90 whitespace-nowrap"
                >
                  Buka Impor Massal
                </button>
              </div>

              <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-semibold text-on-canvas">
                    Input Product View & Tautkan Relevansi Konten
                  </h2>
                  <p className="text-xs text-on-surface-muted mt-0.5">
                    Data ini tampil saat member memeriksa Product ID di Product View,
                    lengkap dengan video top sales dan konten relevan pilihan Admin.
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsedVideos = pvTopVideosText
                      .split('\n')
                      .map((line) => line.trim())
                      .filter(Boolean)
                      .map((line) => {
                        const [video_id, salesStr, erStr] = line
                          .split(',')
                          .map((s) => s.trim());
                        return {
                          video_id,
                          sales: Number(salesStr) || 0,
                          engagement_rate: erStr ? Number(erStr) : null,
                        };
                      })
                      .filter((v) => Boolean(v.video_id));

                    void submitCatalogSingleItem(
                      'product-view',
                      {
                        product_id: pvProductId.trim(),
                        ...(pvHarga.trim() ? { harga_idr: Number(pvHarga) } : {}),
                        ...(pvKomisi.trim()
                          ? { komisi_persen: Number(pvKomisi) }
                          : {}),
                        ...(pvTotalSales.trim()
                          ? { total_sales: Number(pvTotalSales) }
                          : {}),
                        tren: 'naik',
                        ...(pvPertumbuhan.trim()
                          ? { pertumbuhan_persen: Number(pvPertumbuhan) }
                          : {}),
                        ...(pvKategori.trim() ? { kategori: pvKategori.trim() } : {}),
                        ...(pvPeriode.trim() ? { periode: pvPeriode.trim() } : {}),
                        ...(pvAnalisis.trim() ? { analisis: pvAnalisis.trim() } : {}),
                        tingkat_keyakinan: 'tinggi',
                        market: 'Indonesia',
                        relevant_content_ids: pvRelevantIds,
                        videos: parsedVideos,
                      },
                      () => {
                        setPvProductId('');
                        setPvAnalisis('');
                      }
                    );
                  }}
                  className="space-y-4"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] text-on-surface-muted mb-1">
                        Product ID Numerik *
                      </label>
                      <input
                        type="text"
                        required
                        value={pvProductId}
                        onChange={(e) => setPvProductId(e.target.value)}
                        placeholder="contoh: 1738327764336346660"
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 font-mono text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-muted mb-1">
                        Harga Referensi (IDR)
                      </label>
                      <input
                        type="number"
                        value={pvHarga}
                        onChange={(e) => setPvHarga(e.target.value)}
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-muted mb-1">
                        Komisi (%)
                      </label>
                      <input
                        type="number"
                        value={pvKomisi}
                        onChange={(e) => setPvKomisi(e.target.value)}
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-muted mb-1">
                        Total Penjualan Periode
                      </label>
                      <input
                        type="number"
                        value={pvTotalSales}
                        onChange={(e) => setPvTotalSales(e.target.value)}
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-muted mb-1">
                        Pertumbuhan (%)
                      </label>
                      <input
                        type="text"
                        value={pvPertumbuhan}
                        onChange={(e) => setPvPertumbuhan(e.target.value)}
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-on-surface-muted mb-1">
                        Kategori (Opsional · Auto-Detect)
                      </label>
                      <input
                        type="text"
                        value={pvKategori}
                        onChange={(e) => setPvKategori(e.target.value)}
                        placeholder="Auto-Detect oleh Python"
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-on-surface-muted mb-1">
                        Periode Riset
                      </label>
                      <input
                        type="text"
                        value={pvPeriode}
                        onChange={(e) => setPvPeriode(e.target.value)}
                        placeholder="2026-12-01 hingga 2026-12-15"
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="block text-[11px] text-on-surface-muted">
                        Pilih Konten Relevan dari Katalog Video (klik untuk tautkan)
                      </label>
                      <div className="max-h-40 overflow-y-auto rounded-lg border border-border-subtle bg-canvas p-2 space-y-1">
                        {videos.map((v) => {
                          const checked = pvRelevantIds.includes(v.id);
                          return (
                            <label
                              key={v.id}
                              className="flex cursor-pointer items-center gap-2.5 rounded px-2 py-1.5 text-xs hover:bg-surface-elevated"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRelevantContentId(v.id)}
                                className="accent-[#F4A261]"
                              />
                              <span className="font-mono text-[11px] text-promo">
                                {v.id}
                              </span>
                              <span className="truncate text-on-canvas">
                                {v.caption}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-[11px] text-on-surface-muted">
                        Video Top Sales (format per baris: video_id,sales,engagement_rate opsional)
                      </label>
                      <textarea
                        rows={3}
                        value={pvTopVideosText}
                        onChange={(e) => setPvTopVideosText(e.target.value)}
                        className="w-full rounded-lg border border-border-subtle bg-canvas p-2.5 font-mono text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                      <input
                        type="text"
                        value={pvAnalisis}
                        onChange={(e) => setPvAnalisis(e.target.value)}
                        placeholder="Catatan analisis performa produk..."
                        className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={importingSection === 'product-view'}
                      className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors"
                    >
                      Simpan Product View & Relevansi
                    </button>
                  </div>
                </form>
              </section>

              {renderJsonImportBox(
                'product-view',
                'Upload JSON Product View & Relevansi Konten',
                'Mendukung format object atau array JSON (product_id, harga_idr, komisi_persen, total_sales, relevant_content_ids, videos).'
              )}

              <section className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
                <div className="border-b border-border-subtle px-5 py-3.5 text-sm font-semibold text-on-canvas">
                  Product View Terkonfigurasi ({productViewList.length})
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-border-subtle bg-canvas text-[11px] text-on-surface-muted/80">
                        <th className="py-2.5 px-4">Product ID</th>
                        <th className="py-2.5 px-3">Kategori & Periode</th>
                        <th className="py-2.5 px-3 text-right">Harga / Komisi</th>
                        <th className="py-2.5 px-3 text-right">Video / Relevan</th>
                        <th className="py-2.5 px-4 text-right">Hapus</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {productViewList.map((entry) => (
                        <tr key={entry.product_id} className="hover:bg-surface-elevated">
                          <td className="py-2.5 px-4 font-mono text-promo">
                            {entry.product_id}
                          </td>
                          <td className="py-2.5 px-3">
                            <p className="text-on-canvas">{entry.campaign.kategori}</p>
                            <p className="text-[11px] text-on-surface-muted/80">
                              {entry.campaign.periode}
                            </p>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-on-canvas">
                            {formatIDR(entry.campaign.harga_idr)} ·{' '}
                            <span className="text-success">
                              {entry.campaign.komisi_persen}%
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right tabular-nums text-on-surface-muted">
                            {entry.campaign.videos.length} top ·{' '}
                            {entry.campaign.relevantContentIds?.length ?? 0}{' '}
                            relevan
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              aria-label={`Hapus product view ${entry.product_id}`}
                              onClick={() =>
                                void handleCatalogDelete(
                                  'product-view',
                                  entry.product_id
                                )
                              }
                              className="inline-flex h-7 w-7 items-center justify-center rounded border border-border-subtle bg-canvas text-on-surface-muted hover:text-error"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}
        </div>
      </main>

      {/* Modal: Klien Berhasil Ditambahkan / Key Klien Diperbarui */}
      {activeIssuedSecret && activeIssuedSecret.modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="issued-secret-title"
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-promo/30 bg-surface p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h3
                  id="issued-secret-title"
                  className="text-base font-semibold text-on-canvas flex items-center gap-2"
                >
                  <CheckCircle2 className="h-5 w-5 text-promo" />
                  <span>
                    {activeIssuedSecret.mode === 'create'
                      ? 'Klien berhasil ditambahkan'
                      : 'Key Klien Diperbarui'}
                  </span>
                </h3>
                <p className="text-xs text-on-surface-muted">
                  Klien: <strong className="text-on-canvas">{activeIssuedSecret.userName}</strong> · Masa aktif s.d.{' '}
                  <strong className="text-on-canvas">{activeIssuedSecret.expiresAtDisplay}</strong>
                </p>
              </div>
              <button
                type="button"
                aria-label="Minimalkan dialog"
                onClick={() =>
                  setActiveIssuedSecret((prev) =>
                    prev ? { ...prev, modalOpen: false, minimized: true } : null
                  )
                }
                className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-canvas px-2.5 py-1.5 text-[11px] text-on-surface-muted hover:text-on-canvas"
              >
                <Minimize2 className="h-3.5 w-3.5" />
                <span>Minimalkan</span>
              </button>
            </div>

            <div className="rounded-xl border border-warning/30 bg-warning/15 px-3.5 py-2.5 text-xs text-warning leading-relaxed">
              Secret Key ini hanya ditampilkan sementara dan akan hilang setelah dialog ditutup permanen atau setelah{' '}
              <strong className="font-mono text-on-canvas">
                {Math.max(
                  0,
                  Math.floor((activeIssuedSecret.expiresAtMs - nowTickMs) / 60000)
                )}
                m{' '}
                {String(
                  Math.max(
                    0,
                    Math.ceil((activeIssuedSecret.expiresAtMs - nowTickMs) / 1000)
                  ) % 60
                ).padStart(2, '0')}
                d
              </strong>{' '}
              (batas 5 menit).
            </div>

            <div className="space-y-2">
              <label className="block text-[11px] font-medium text-on-surface-muted">
                Secret Key Aktif
              </label>
              <div className="flex items-center gap-2 rounded-xl border border-border-subtle bg-canvas px-3.5 py-2.5">
                <code className="flex-1 min-w-0 font-mono text-sm text-promo break-all">
                  {showModalSecret
                    ? activeIssuedSecret.key
                    : '•'.repeat(Math.min(28, activeIssuedSecret.key.length))}
                </code>
                <button
                  type="button"
                  aria-label={
                    showModalSecret ? 'Sembunyikan Secret Key' : 'Tampilkan Secret Key'
                  }
                  onClick={() => setShowModalSecret((v) => !v)}
                  className="rounded-md border border-border-subtle bg-surface p-1.5 text-on-surface-muted hover:text-on-canvas"
                >
                  {showModalSecret ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {confirmPermanentClose && (
              <div className="rounded-xl border border-error/40 bg-error/15 p-3.5 space-y-2.5 text-xs text-error">
                <p>
                  Anda belum menekan <strong>Salin Secret Key</strong>. Jika ditutup permanen sekarang, key ini tidak dapat dilihat lagi (harus rotasi key baru).
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmPermanentClose(false)}
                    className="rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-[11px] text-on-canvas"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveIssuedSecret(null);
                      setConfirmPermanentClose(false);
                    }}
                    className="rounded-lg bg-error px-3 py-1.5 text-[11px] font-semibold text-on-error hover:opacity-90"
                  >
                    Ya, Tutup Permanen
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (!activeIssuedSecret.copied) {
                    setConfirmPermanentClose(true);
                    return;
                  }
                  setActiveIssuedSecret(null);
                }}
                className="rounded-lg border border-border-subtle bg-canvas px-3.5 py-2 text-xs text-on-surface-muted hover:text-on-canvas"
              >
                Tutup Permanen
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void copySecretValue(
                      activeIssuedSecret.key,
                      'Secret Key Klien',
                      () =>
                        setActiveIssuedSecret((prev) =>
                          prev ? { ...prev, copied: true } : null
                        )
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-promo px-4 py-2 text-xs font-semibold text-on-promo hover:opacity-90"
                >
                  {activeIssuedSecret.copied ? (
                    <Check className="h-4 w-4" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  <span>
                    {activeIssuedSecret.copied
                      ? 'Berhasil disalin'
                      : 'Salin Secret Key'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Konfirmasi Buat / Ganti Key Klien */}
      {rotateTargetUser && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rotate-key-modal-title"
          className="fixed inset-0 z-[88] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleConfirmRotateUserKey}
            className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3
                  id="rotate-key-modal-title"
                  className="text-base font-semibold text-on-canvas"
                >
                  {rotateTargetUser.hasSecretKey
                    ? `Ganti Secret Key — ${rotateTargetUser.name}`
                    : `Buat Secret Key — ${rotateTargetUser.name}`}
                </h3>
                <p className="text-xs text-on-surface-muted mt-1">
                  Key lama (jika ada) dan seluruh sesi login klien ini akan langsung dibatalkan. Status, histori, dan masa aktif tetap dipertahankan.
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup dialog rotasi"
                onClick={() => setRotateTargetUser(null)}
                className="text-on-surface-muted hover:text-on-canvas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setRotateKeyMode('auto')}
                className={`rounded-lg border px-3 py-2 text-left ${
                  rotateKeyMode === 'auto'
                    ? 'border-promo bg-promo-container text-on-canvas'
                    : 'border-border-subtle bg-canvas text-on-surface-muted'
                }`}
              >
                <strong className="block">Buat key otomatis</strong>
                <span className="text-[11px] text-on-surface-muted">Acak &ge; 128-bit</span>
              </button>
              <button
                type="button"
                onClick={() => setRotateKeyMode('custom')}
                className={`rounded-lg border px-3 py-2 text-left ${
                  rotateKeyMode === 'custom'
                    ? 'border-promo bg-promo-container text-on-canvas'
                    : 'border-border-subtle bg-canvas text-on-surface-muted'
                }`}
              >
                <strong className="block">Key kustom</strong>
                <span className="text-[11px] text-on-surface-muted">Min. 16 karakter kuat</span>
              </button>
            </div>

            {rotateKeyMode === 'custom' && (
              <div>
                <label className="block text-[11px] text-on-surface-muted mb-1">
                  Secret Key Baru *
                </label>
                <input
                  type="text"
                  required
                  value={rotateCustomKey}
                  onChange={(e) => setRotateCustomKey(e.target.value)}
                  placeholder="Minimal 16 karakter kuat..."
                  className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 font-mono text-xs text-on-canvas focus:border-promo focus:outline-none"
                />
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRotateTargetUser(null)}
                className="rounded-lg border border-border-subtle bg-canvas px-3.5 py-2 text-xs text-on-surface-muted hover:text-on-canvas"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={rotatingUserKey}
                className="inline-flex items-center gap-1.5 rounded-lg bg-promo px-4 py-2 text-xs font-semibold text-on-promo hover:opacity-90 disabled:opacity-60"
              >
                {rotatingUserKey && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {rotateTargetUser.hasSecretKey
                    ? 'Konfirmasi & Ganti Key'
                    : 'Terbitkan Key Baru'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fallback Manual Copy Modal when Clipboard API blocked / unavailable */}
      {clipboardFallback && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clipboard-fallback-title"
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-warning/40 bg-surface p-5 shadow-2xl space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <h3
                id="clipboard-fallback-title"
                className="text-sm font-semibold text-on-canvas"
              >
                Salin Manual — {clipboardFallback.label}
              </h3>
              <button
                type="button"
                aria-label="Tutup salin manual"
                onClick={() => setClipboardFallback(null)}
                className="text-on-surface-muted hover:text-on-canvas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-on-surface-muted leading-relaxed">
              Browser atau iframe preview membatasi akses clipboard otomatis. Pilih teks di bawah lalu tekan{' '}
              <strong className="text-on-canvas">Ctrl+C</strong> (Windows/Linux),{' '}
              <strong className="text-on-canvas">Cmd+C</strong> (Mac), atau{' '}
              <strong className="text-on-canvas">tekan lama &rarr; Salin</strong> di HP.
            </p>
            <input
              ref={fallbackInputRef}
              type="text"
              readOnly
              value={clipboardFallback.value}
              onFocus={(e) => e.currentTarget.select()}
              onClick={(e) => e.currentTarget.select()}
              className="w-full rounded-lg border border-promo/50 bg-canvas px-3 py-2.5 font-mono text-xs text-promo focus:outline-none"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setClipboardFallback(null)}
                className="rounded-lg bg-primary px-3.5 py-1.5 text-xs font-semibold text-on-primary"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-[100] flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-xl ${
            toast.type === 'ok'
              ? 'border-border-subtle bg-surface text-on-canvas'
              : 'border-error/40 bg-surface text-error'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 text-promo" />
          ) : (
            <AlertCircle className="h-4 w-4 text-error" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
