'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AffiliateCampaignProduct,
  CategoryNode,
  CollectionFolder,
  CollectionItemType,
  ContentItem,
  HistoryActivityType,
  HistoryEntry,
  KeywordItem,
  PageId,
  ProductItem,
  ProductViewCatalogEntry,
  ProductViewData,
  SavedItem,
  SessionUser,
} from '@/lib/types';

export type RealtimeStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

export interface LiveProductViewState {
  data: ProductViewData;
  campaignInsight: AffiliateCampaignProduct | null;
}

interface SaveTarget {
  type: CollectionItemType;
  refId: string;
  label: string;
  productId?: string;
}

interface NavigateOptions {
  product?: ProductItem | null;
  video?: ContentItem | null;
  keywordQuery?: string;
}

interface WorkspaceContextValue {
  activePage: PageId;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (val: boolean) => void;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (val: boolean) => void;
  selectedProduct: ProductItem | null;
  setSelectedProduct: (product: ProductItem | null) => void;
  liveProductView: LiveProductViewState | null;
  setLiveProductView: (live: LiveProductViewState | null) => void;
  keywordProduct: ProductItem | null;
  setKeywordProduct: (product: ProductItem | null) => void;
  activeVideoModal: ContentItem | null;
  openVideoModal: (video: ContentItem) => void;
  closeVideoModal: () => void;
  activeProductModal: ProductItem | null;
  openProductModal: (product: ProductItem) => void;
  closeProductModal: () => void;
  saveModalTarget: SaveTarget | null;
  openSaveModal: (target: SaveTarget) => void;
  closeSaveModal: () => void;
  collections: CollectionFolder[];
  savedItems: SavedItem[];
  historyEntries: HistoryEntry[];
  isItemSaved: (type: CollectionItemType, refId: string) => boolean;
  toggleQuickSave: (target: SaveTarget) => void;
  saveItemToCollection: (target: SaveTarget, collectionId: string) => void;
  createCollection: (name: string, description: string) => CollectionFolder;
  removeSavedItem: (savedId: string) => void;
  logHistory: (
    activityType: HistoryActivityType,
    title: string,
    opts?: { query?: string; productId?: string; videoId?: string }
  ) => void;
  deleteHistoryEntry: (id: string) => void;
  clearAllHistory: () => void;
  navigateTo: (page: PageId, options?: NavigateOptions) => void;
  showToast: (msg: string) => void;
  copyText: (text: string, successLabel?: string) => void;
  products: ProductItem[];
  videos: ContentItem[];
  keywords: KeywordItem[];
  categories: CategoryNode[];
  productViewRecords: Record<string, ProductViewCatalogEntry>;
  syncVersion: number;
  realtimeStatus: RealtimeStatus;
  lastUpdatedAt: string | null;
  getKeywordsByProduct: (product: ProductItem) => KeywordItem[];
  authToken: string;
  sessionUser: SessionUser;
  onLogout: () => void;
  onOpenAdmin?: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

interface WorkspaceProviderProps {
  children: React.ReactNode;
  authToken: string;
  sessionUser: SessionUser;
  onLogout: () => void;
  onSessionInvalidated: (reason: string) => void;
  onOpenAdmin?: () => void;
}

export function WorkspaceProvider({
  children,
  authToken,
  sessionUser,
  onLogout,
  onSessionInvalidated,
  onOpenAdmin,
}: WorkspaceProviderProps) {
  const [activePage, setActivePage] = useState<PageId>('home');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<ProductItem | null>(null);
  const [liveProductView, setLiveProductView] = useState<LiveProductViewState | null>(null);
  const [keywordProduct, setKeywordProduct] = useState<ProductItem | null>(null);
  const [activeVideoModal, setActiveVideoModal] = useState<ContentItem | null>(null);
  const [activeProductModal, setActiveProductModal] = useState<ProductItem | null>(null);
  const [saveModalTarget, setSaveModalTarget] = useState<SaveTarget | null>(null);

  // Semua data dimulai kosong (jujur "Belum ada data") dan dimuat langsung dari Firestore via API.
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [videos, setVideos] = useState<ContentItem[]>([]);
  const [keywords, setKeywords] = useState<KeywordItem[]>([]);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [productViewRecords, setProductViewRecords] = useState<
    Record<string, ProductViewCatalogEntry>
  >({});
  const [syncVersion, setSyncVersion] = useState<number>(1);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);

  const [collections, setCollections] = useState<CollectionFolder[]>([]);
  const [savedItems, setSavedItems] = useState<SavedItem[]>([]);
  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const onSessionInvalidatedRef = useRef(onSessionInvalidated);
  useEffect(() => {
    onSessionInvalidatedRef.current = onSessionInvalidated;
  }, [onSessionInvalidated]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const refreshWorkspaceData = useCallback(
    async (notify = false, scope?: string) => {
      if (!authToken) return;
      try {
        const query = scope && scope !== 'all' ? `?scope=${encodeURIComponent(scope)}` : '';
        const res = await fetch(`/api/workspace/data${query}`, {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        });
        if (res.status === 401 || res.status === 403) {
          const err = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          onSessionInvalidatedRef.current(
            err?.error || 'Sesi akses Anda sudah berakhir.'
          );
          return;
        }
        if (!res.ok) return;
        const payload = (await res.json()) as {
          ok?: boolean;
          videos?: ContentItem[];
          products?: ProductItem[];
          keywords?: KeywordItem[];
          categories?: CategoryNode[];
          productViewRecords?: Record<string, ProductViewCatalogEntry>;
          syncVersion?: number;
          updatedAt?: string;
        };
        if (payload.ok) {
          if (Array.isArray(payload.products)) setProducts(payload.products);
          if (Array.isArray(payload.videos)) setVideos(payload.videos);
          if (Array.isArray(payload.keywords)) setKeywords(payload.keywords);
          if (Array.isArray(payload.categories)) setCategories(payload.categories);
          if (payload.productViewRecords) {
            setProductViewRecords(payload.productViewRecords);
          }
          if (typeof payload.syncVersion === 'number') {
            setSyncVersion(payload.syncVersion);
          }
          setLastUpdatedAt(payload.updatedAt ?? new Date().toISOString());
          if (notify) {
            showToast('Data diperbarui');
          }
        }
      } catch {
        // ignore transient network errors
      }
    },
    [authToken, showToast]
  );

  // Koleksi tersimpan dan riwayat disimpan di Firestore per akun (bukan localStorage)
  const refreshUserCloudState = useCallback(async () => {
    if (!authToken) return;
    try {
      const [colRes, histRes] = await Promise.all([
        fetch('/api/workspace/collections', {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        }),
        fetch('/api/workspace/history', {
          headers: { Authorization: `Bearer ${authToken}` },
          cache: 'no-store',
        }),
      ]);
      if (colRes.ok) {
        const data = (await colRes.json()) as {
          ok?: boolean;
          collections?: CollectionFolder[];
          savedItems?: SavedItem[];
        };
        if (data.ok) {
          if (Array.isArray(data.collections)) setCollections(data.collections);
          if (Array.isArray(data.savedItems)) setSavedItems(data.savedItems);
        }
      }
      if (histRes.ok) {
        const data = (await histRes.json()) as {
          ok?: boolean;
          entries?: HistoryEntry[];
        };
        if (data.ok && Array.isArray(data.entries)) {
          setHistoryEntries(data.entries);
        }
      }
    } catch {
      // ignore transient errors
    }
  }, [authToken]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        void refreshWorkspaceData(false);
        void refreshUserCloudState();
      }
    });
    return () => {
      active = false;
    };
  }, [refreshWorkspaceData, refreshUserCloudState]);

  // Authenticated SSE stream over fetch() ReadableStream (Firestore onSnapshot di server)
  useEffect(() => {
    if (!authToken) return;
    const controller = new AbortController();
    let active = true;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let streamHealthy = false;
    const pollingTimer = setInterval(() => {
      if (streamHealthy) return;
      void refreshWorkspaceData(false);
    }, 30_000);

    const connectStream = async () => {
      if (active) {
        setRealtimeStatus(attempts > 0 ? 'reconnecting' : 'connecting');
      }
      try {
        const res = await fetch('/api/sync/stream', {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: controller.signal,
          cache: 'no-store',
        });

        if (res.status === 401 || res.status === 403) {
          const err = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          onSessionInvalidatedRef.current(
            err?.error || 'Masa akses Anda telah berakhir.'
          );
          return;
        }

        if (!res.ok || !res.body) {
          throw new Error('Stream unavailable');
        }
        streamHealthy = true;
        const wasReconnect = attempts > 0;
        attempts = 0;
        if (active) {
          setRealtimeStatus('connected');
          if (wasReconnect) {
            void refreshWorkspaceData(false);
            void refreshUserCloudState();
          }
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (active) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let boundaryIdx = buffer.indexOf('\n\n');
          while (boundaryIdx !== -1) {
            const rawBlock = buffer.slice(0, boundaryIdx);
            buffer = buffer.slice(boundaryIdx + 2);
            boundaryIdx = buffer.indexOf('\n\n');

            if (!rawBlock.trim() || rawBlock.startsWith(':')) continue;

            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of rawBlock.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }

            const dataText = dataLines.join('\n');
            let parsed: Record<string, unknown> = {};
            try {
              parsed = JSON.parse(dataText) as Record<string, unknown>;
            } catch {
              // ignore malformed event
            }

            if (eventName === 'connected') {
              setRealtimeStatus('connected');
              if (typeof parsed.updatedAt === 'string') {
                setLastUpdatedAt(parsed.updatedAt);
              }
            } else if (eventName === 'catalog_updated' || eventName === 'admin_updated') {
              const scope =
                typeof parsed.scope === 'string' && parsed.scope !== 'all'
                  ? parsed.scope
                  : undefined;
              void refreshWorkspaceData(true, scope);
            } else if (eventName === 'settings_updated') {
              showToast('Pengaturan sistem diperbarui Admin');
            } else if (eventName === 'request_updated') {
              void refreshWorkspaceData(false, 'products');
            } else if (eventName === 'sync_error') {
              setRealtimeStatus('reconnecting');
            } else if (eventName === 'session_invalidated') {
              const reason =
                typeof parsed.reason === 'string' && parsed.reason
                  ? parsed.reason
                  : 'Akses akun Anda telah dinonaktifkan oleh Admin.';
              onSessionInvalidatedRef.current(reason);
              return;
            }
          }
        }
      } catch {
        // Reconnect cleanly on drop
      } finally {
        streamHealthy = false;
      }

      if (active && !controller.signal.aborted) {
        attempts += 1;
        setRealtimeStatus('reconnecting');
        const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempts - 1, 5));
        reconnectTimer = setTimeout(() => {
          void connectStream();
        }, delay);
      } else if (active) {
        setRealtimeStatus('disconnected');
      }
    };

    void connectStream();

    return () => {
      active = false;
      clearInterval(pollingTimer);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      controller.abort();
    };
  }, [authToken, refreshWorkspaceData, refreshUserCloudState, showToast]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 2600);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const copyText = useCallback(
    (text: string, successLabel = 'Disalin ke clipboard') => {
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
      showToast(successLabel);
    },
    [showToast]
  );

  const logHistory = useCallback(
    (
      activityType: HistoryActivityType,
      title: string,
      opts?: { query?: string; productId?: string; videoId?: string }
    ) => {
      const entry: HistoryEntry = {
        id: `hist_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        activityType,
        title,
        query: opts?.query,
        productId: opts?.productId,
        videoId: opts?.videoId,
        timestamp: new Date().toISOString(),
      };
      setHistoryEntries((prev) => [entry, ...prev].slice(0, 100));
      void fetch('/api/workspace/history', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(entry),
      }).catch(() => {});
    },
    [authToken]
  );

  const openVideoModal = useCallback(
    (video: ContentItem) => {
      setActiveProductModal(null);
      setActiveVideoModal(video);
      logHistory('viewed_video', video.caption.slice(0, 72), {
        productId: video.productId,
        videoId: video.id,
      });
    },
    [logHistory]
  );

  const closeVideoModal = useCallback(() => setActiveVideoModal(null), []);

  const openProductModal = useCallback(
    (product: ProductItem) => {
      setActiveVideoModal(null);
      setActiveProductModal(product);
      logHistory('viewed_product', product.name, { productId: product.id });
    },
    [logHistory]
  );

  const closeProductModal = useCallback(() => setActiveProductModal(null), []);

  const openSaveModal = useCallback((target: SaveTarget) => {
    setSaveModalTarget(target);
  }, []);

  const closeSaveModal = useCallback(() => {
    setSaveModalTarget(null);
  }, []);

  const savedItemKeys = useMemo(() => {
    const set = new Set<string>();
    for (const item of savedItems) {
      set.add(`${item.type}:${item.refId}`);
    }
    return set;
  }, [savedItems]);

  const isItemSaved = useCallback(
    (type: CollectionItemType, refId: string) =>
      savedItemKeys.has(`${type}:${refId}`),
    [savedItemKeys]
  );

  const saveItemToCollection = useCallback(
    (target: SaveTarget, collectionId: string) => {
      const newItem: SavedItem = {
        id: `sav_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        type: target.type,
        refId: target.refId,
        collectionId,
        savedAt: new Date().toISOString(),
        productId: target.productId,
        label: target.label,
      };
      setSavedItems((prev) => {
        const exists = prev.some(
          (i) =>
            i.type === target.type &&
            i.refId === target.refId &&
            i.collectionId === collectionId
        );
        if (exists) return prev;
        return [newItem, ...prev];
      });
      void fetch('/api/workspace/collections', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ kind: 'savedItem', ...newItem }),
      })
        .then((res) => {
          if (!res.ok) {
            showToast('Gagal menyimpan item ke cloud.');
            void refreshUserCloudState();
          }
        })
        .catch(() => {
          showToast('Koneksi gagal saat menyimpan koleksi.');
          void refreshUserCloudState();
        });
      const colName =
        collections.find((c) => c.id === collectionId)?.name ?? 'Koleksi';
      showToast(`Disimpan ke "${colName}"`);
    },
    [authToken, collections, refreshUserCloudState, showToast]
  );

  const toggleQuickSave = useCallback(
    (target: SaveTarget) => {
      const existing = savedItems.find(
        (i) => i.type === target.type && i.refId === target.refId
      );
      if (existing) {
        setSavedItems((prev) => prev.filter((i) => i.id !== existing.id));
        void fetch(`/api/workspace/collections?id=${encodeURIComponent(existing.id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        }).catch(() => {
          void refreshUserCloudState();
        });
        showToast('Dihapus dari Koleksi Tersimpan');
      } else {
        openSaveModal(target);
      }
    },
    [authToken, savedItems, showToast, openSaveModal, refreshUserCloudState]
  );

  const createCollection = useCallback(
    (name: string, description: string): CollectionFolder => {
      const folder: CollectionFolder = {
        id: `col_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim(),
        description: description.trim() || 'Folder riset khusus',
        createdAt: new Date().toISOString(),
      };
      setCollections((prev) => [folder, ...prev]);
      void fetch('/api/workspace/collections', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ kind: 'collection', ...folder }),
      })
        .then((res) => {
          if (!res.ok) {
            showToast('Gagal menyimpan folder ke cloud.');
            void refreshUserCloudState();
          }
        })
        .catch(() => {
          showToast('Koneksi gagal saat membuat koleksi.');
          void refreshUserCloudState();
        });
      showToast(`Koleksi "${folder.name}" dibuat`);
      return folder;
    },
    [authToken, refreshUserCloudState, showToast]
  );

  const removeSavedItem = useCallback(
    (savedId: string) => {
      setSavedItems((prev) => prev.filter((i) => i.id !== savedId));
      void fetch(`/api/workspace/collections?id=${encodeURIComponent(savedId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {
        void refreshUserCloudState();
      });
      showToast('Item dihapus dari koleksi');
    },
    [authToken, refreshUserCloudState, showToast]
  );

  const deleteHistoryEntry = useCallback(
    (id: string) => {
      setHistoryEntries((prev) => prev.filter((h) => h.id !== id));
      void fetch(`/api/workspace/history?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {
        void refreshUserCloudState();
      });
    },
    [authToken, refreshUserCloudState]
  );

  const clearAllHistory = useCallback(() => {
    setHistoryEntries([]);
    void fetch('/api/workspace/history?all=true', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    }).catch(() => {
      void refreshUserCloudState();
    });
    showToast('Riwayat riset dibersihkan');
  }, [authToken, refreshUserCloudState, showToast]);

  const navigateTo = useCallback(
    (page: PageId, options?: NavigateOptions) => {
      setActiveVideoModal(null);
      setActiveProductModal(null);
      setMobileMenuOpen(false);

      if (options?.product) {
        if (page === 'product-view') {
          setLiveProductView(null);
          setSelectedProduct(options.product);
          logHistory('viewed_product', options.product.name, {
            productId: options.product.id,
          });
        } else if (page === 'keyword-volume' || page === 'product-keyword-volume') {
          setKeywordProduct(options.product);
          logHistory(
            'keyword_research',
            `Riset keyword untuk ${options.product.name}`,
            {
              productId: options.product.id,
              query: options.keywordQuery,
            }
          );
        }
      }

      if (options?.video) {
        setActiveVideoModal(options.video);
      }

      setActivePage(page);
      if (typeof window !== 'undefined') {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [logHistory]
  );

  const keywordsByProductId = useMemo(() => {
    const map = new Map<string, KeywordItem[]>();
    for (const kw of keywords) {
      if (!kw.productId) continue;
      const list = map.get(kw.productId);
      if (list) list.push(kw);
      else map.set(kw.productId, [kw]);
    }
    return map;
  }, [keywords]);

  const getKeywordsByProduct = useCallback(
    (product: ProductItem): KeywordItem[] =>
      keywordsByProductId.get(product.id) ?? [],
    [keywordsByProductId]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      activePage,
      sidebarCollapsed,
      setSidebarCollapsed,
      mobileMenuOpen,
      setMobileMenuOpen,
      selectedProduct,
      setSelectedProduct,
      liveProductView,
      setLiveProductView,
      keywordProduct,
      setKeywordProduct,
      activeVideoModal,
      openVideoModal,
      closeVideoModal,
      activeProductModal,
      openProductModal,
      closeProductModal,
      saveModalTarget,
      openSaveModal,
      closeSaveModal,
      collections,
      savedItems,
      historyEntries,
      isItemSaved,
      toggleQuickSave,
      saveItemToCollection,
      createCollection,
      removeSavedItem,
      logHistory,
      deleteHistoryEntry,
      clearAllHistory,
      navigateTo,
      showToast,
      copyText,
      products,
      videos,
      keywords,
      categories,
      productViewRecords,
      syncVersion,
      realtimeStatus,
      lastUpdatedAt,
      getKeywordsByProduct,
      authToken,
      sessionUser,
      onLogout,
      onOpenAdmin,
    }),
    [
      activePage,
      sidebarCollapsed,
      mobileMenuOpen,
      selectedProduct,
      liveProductView,
      keywordProduct,
      activeVideoModal,
      openVideoModal,
      closeVideoModal,
      activeProductModal,
      openProductModal,
      closeProductModal,
      saveModalTarget,
      openSaveModal,
      closeSaveModal,
      collections,
      savedItems,
      historyEntries,
      isItemSaved,
      toggleQuickSave,
      saveItemToCollection,
      createCollection,
      removeSavedItem,
      logHistory,
      deleteHistoryEntry,
      clearAllHistory,
      navigateTo,
      showToast,
      copyText,
      products,
      videos,
      keywords,
      categories,
      productViewRecords,
      syncVersion,
      realtimeStatus,
      lastUpdatedAt,
      getKeywordsByProduct,
      authToken,
      sessionUser,
      onLogout,
      onOpenAdmin,
    ]
  );

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[100] flex items-center gap-2.5 rounded-xl border border-border-subtle bg-surface px-4 py-2.5 text-sm font-medium text-on-canvas shadow-xl"
        >
          <span className="h-2 w-2 rounded-full bg-promo" aria-hidden="true" />
          <span>{toastMessage}</span>
        </div>
      )}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
