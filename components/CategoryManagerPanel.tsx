'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  FolderTree,
  GitMerge,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { CategoryTreeWithCounts } from '@/lib/categories';
import type { CategoryNode } from '@/lib/types';

interface CategoryManagerPanelProps {
  authToken: string;
  onRefreshOverview: () => Promise<boolean>;
  onNotify: (type: 'ok' | 'err', text: string) => void;
}

export function CategoryManagerPanel({
  authToken,
  onRefreshOverview,
  onNotify,
}: CategoryManagerPanelProps) {
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [nodes, setNodes] = useState<CategoryNode[]>([]);
  const [tree, setTree] = useState<CategoryTreeWithCounts[]>([]);
  const [expandedMains, setExpandedMains] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');

  // Add main category
  const [newMainName, setNewMainName] = useState('');
  const [creatingMain, setCreatingMain] = useState(false);

  // Add subcategory
  const [addSubParentId, setAddSubParentId] = useState<string | null>(null);
  const [newSubName, setNewSubName] = useState('');

  // Rename inline
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  // Merge modal
  const [mergeSource, setMergeSource] = useState<CategoryNode | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [merging, setMerging] = useState(false);

  // Delete confirmation modal when category has items or children
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    node: CategoryNode;
    usedCount: number;
  } | null>(null);

  const loadCategories = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/categories', {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        nodes?: CategoryNode[];
        tree?: CategoryTreeWithCounts[];
        error?: string;
      };
      if (res.ok && payload.ok) {
        setNodes(payload.nodes ?? []);
        setTree(payload.tree ?? []);
      } else {
        onNotify('err', payload.error ?? 'Gagal memuat daftar kategori.');
      }
    } catch {
      onNotify('err', 'Gagal menghubungi server kategori.');
    } finally {
      setLoading(false);
    }
  }, [authToken, onNotify]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadCategories();
    });
    return () => {
      active = false;
    };
  }, [loadCategories]);

  const applyServerSnapshot = async (payload: {
    nodes?: CategoryNode[];
    tree?: CategoryTreeWithCounts[];
  }) => {
    if (payload.nodes) setNodes(payload.nodes);
    if (payload.tree) setTree(payload.tree);
    await onRefreshOverview();
  };

  const pendingNodes = useMemo(
    () => nodes.filter((c) => c.status === 'pending_review'),
    [nodes]
  );

  const filteredTree = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tree;
    return tree
      .map((group) => {
        const mainHit =
          group.main.name.toLowerCase().includes(q) ||
          group.main.slug.toLowerCase().includes(q);
        const matchingSubs = group.subcategories.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.slug.toLowerCase().includes(q)
        );
        if (!mainHit && matchingSubs.length === 0) return null;
        return {
          ...group,
          subcategories: mainHit ? group.subcategories : matchingSubs,
        };
      })
      .filter((x): x is CategoryTreeWithCounts => x !== null);
  }, [tree, searchQuery]);

  const handleCreateCategory = async (
    name: string,
    parentId: string | null
  ) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setCreatingMain(!parentId);
    setBusyId(parentId ?? 'new-main');
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ name: trimmed, parentId }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        nodes?: CategoryNode[];
        tree?: CategoryTreeWithCounts[];
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        onNotify('err', payload.error ?? 'Gagal menambahkan kategori.');
        return;
      }
      await applyServerSnapshot(payload);
      if (parentId) {
        setExpandedMains((prev) => ({ ...prev, [parentId]: true }));
        setAddSubParentId(null);
        setNewSubName('');
      } else {
        setNewMainName('');
      }
      onNotify(
        'ok',
        `${parentId ? 'Subkategori' : 'Kategori'} "${trimmed}" ditambahkan.`
      );
    } catch {
      onNotify('err', 'Gagal menghubungi server.');
    } finally {
      setCreatingMain(false);
      setBusyId(null);
    }
  };

  const handlePatchCategory = async (
    id: string,
    patch: {
      name?: string;
      isActive?: boolean;
      status?: 'active' | 'hidden' | 'pending_review';
      moveDirection?: 'up' | 'down';
    },
    successMsg?: string
  ) => {
    setBusyId(id);
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ id, ...patch }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        nodes?: CategoryNode[];
        tree?: CategoryTreeWithCounts[];
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        onNotify('err', payload.error ?? 'Gagal memperbarui kategori.');
        return;
      }
      await applyServerSnapshot(payload);
      if (patch.name !== undefined) {
        setEditingId(null);
        setEditingName('');
      }
      if (successMsg) onNotify('ok', successMsg);
    } catch {
      onNotify('err', 'Gagal menghubungi server.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCategory = async (
    node: CategoryNode,
    usedCount: number,
    reassignToReview: boolean
  ) => {
    setBusyId(node.id);
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ id: node.id, reassignToReview }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        reassignedCount?: number;
        nodes?: CategoryNode[];
        tree?: CategoryTreeWithCounts[];
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        if (res.status === 409 && !reassignToReview) {
          setDeleteConfirmTarget({ node, usedCount });
          return;
        }
        onNotify('err', payload.error ?? 'Gagal menghapus kategori.');
        return;
      }
      setDeleteConfirmTarget(null);
      await applyServerSnapshot(payload);
      onNotify(
        'ok',
        payload.reassignedCount
          ? `Kategori "${node.name}" dihapus (${payload.reassignedCount} item dipindah ke Perlu Tinjau).`
          : `Kategori "${node.name}" berhasil dihapus.`
      );
    } catch {
      onNotify('err', 'Gagal menghubungi server.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMergeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeSource || !mergeTargetId) return;
    setMerging(true);
    try {
      const res = await fetch('/api/admin/categories/merge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          sourceId: mergeSource.id,
          targetId: mergeTargetId,
        }),
      });
      const payload = (await res.json()) as {
        ok?: boolean;
        movedCount?: number;
        nodes?: CategoryNode[];
        tree?: CategoryTreeWithCounts[];
        error?: string;
      };
      if (!res.ok || !payload.ok) {
        onNotify('err', payload.error ?? 'Gagal menggabungkan kategori.');
        return;
      }
      setMergeSource(null);
      setMergeTargetId('');
      await applyServerSnapshot(payload);
      onNotify(
        'ok',
        `Kategori digabungkan (${payload.movedCount ?? 0} item dipindahkan).`
      );
    } catch {
      onNotify('err', 'Gagal menghubungi server.');
    } finally {
      setMerging(false);
    }
  };

  const mergeTargets = useMemo(() => {
    if (!mergeSource) return [];
    const isMain = mergeSource.parentId === null;
    const parentById = new Map(nodes.map((n) => [n.id, n]));
    return nodes
      .filter((n) => n.id !== mergeSource.id && (isMain ? n.parentId === null : n.parentId !== null))
      .map((n) => ({
        id: n.id,
        label: n.parentId
          ? `${parentById.get(n.parentId)?.name ?? 'Utama'} / ${n.name}`
          : n.name,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'));
  }, [mergeSource, nodes]);

  return (
    <div className="space-y-5">
      {/* Header + Add Main Category */}
      <section className="rounded-xl border border-border-subtle bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-on-canvas flex items-center gap-2">
              <FolderTree className="h-4 w-4 text-promo" />
              <span>Kelola Kategori TikTok Shop (28 Kategori + Subkategori)</span>
            </h2>
            <p className="text-xs text-on-surface-muted mt-0.5">
              Tambah, ubah nama (slug URL tetap terjaga), sembunyikan, atur urutan, gabungkan duplikat, atau setujui kategori baru otomatis dari impor.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadCategories()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-canvas px-3 py-1.5 text-xs text-on-surface-muted hover:text-on-canvas"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleCreateCategory(newMainName, null);
            }}
            className="flex flex-1 min-w-[260px] items-center gap-2"
          >
            <input
              type="text"
              value={newMainName}
              onChange={(e) => setNewMainName(e.target.value)}
              placeholder="Nama kategori utama baru..."
              maxLength={60}
              className="flex-1 rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas placeholder:text-on-surface-muted/80 focus:border-promo focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingMain || newMainName.trim().length < 2}
              className="inline-flex items-center gap-1.5 rounded-lg bg-promo px-3.5 py-2 text-xs font-semibold text-on-promo hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
            >
              {creatingMain ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Plus className="h-3.5 w-3.5" />
              )}
              <span>+ Tambah Kategori Utama</span>
            </button>
          </form>

          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari kategori atau subkategori..."
            className="w-full sm:w-64 rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas placeholder:text-on-surface-muted/80 focus:border-promo focus:outline-none"
          />
        </div>
      </section>

      {/* Pending auto-created categories review bar */}
      {pendingNodes.length > 0 && (
        <section className="rounded-xl border border-warning/30 bg-warning/15 p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-warning flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-warning" />
              <span>
                {pendingNodes.length} Kategori Baru Otomatis Menunggu Persetujuan
              </span>
            </h3>
            <span className="text-[11px] text-warning/80">
              Belum tampil di sidebar member sebelum disetujui
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingNodes.map((node) => {
              const parentName = node.parentId
                ? nodes.find((p) => p.id === node.parentId)?.name
                : null;
              return (
                <div
                  key={node.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-warning/30 bg-canvas px-2.5 py-1.5 text-xs"
                >
                  <span className="rounded bg-warning/20 px-1.5 py-0.5 text-[10px] font-medium text-warning">
                    Baru (auto)
                  </span>
                  <span className="text-on-canvas font-medium">
                    {parentName ? `${parentName} / ${node.name}` : node.name}
                  </span>
                  <button
                    type="button"
                    disabled={busyId === node.id}
                    onClick={() =>
                      void handlePatchCategory(
                        node.id,
                        { status: 'active', isActive: true },
                        `Kategori "${node.name}" disetujui & aktif untuk member.`
                      )
                    }
                    className="inline-flex items-center gap-1 rounded bg-success/20 px-2 py-0.5 text-[11px] font-medium text-success hover:bg-success/30"
                  >
                    <Check className="h-3 w-3" />
                    <span>Setujui</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMergeSource(node);
                      setMergeTargetId('');
                    }}
                    className="inline-flex items-center gap-1 rounded border border-border-subtle px-2 py-0.5 text-[11px] text-on-surface-muted hover:text-on-canvas"
                  >
                    <GitMerge className="h-3 w-3" />
                    <span>Gabung</span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Category Tree */}
      <section className="rounded-xl border border-border-subtle bg-surface overflow-hidden">
        <div className="border-b border-border-subtle px-5 py-3 flex items-center justify-between text-xs text-on-surface-muted">
          <span>
            Menampilkan <strong className="text-on-canvas">{filteredTree.length}</strong> kategori utama
          </span>
          <span>Urutan tampilan &bull; Konten / Produk / Keyword</span>
        </div>

        {loading && tree.length === 0 ? (
          <div className="p-8 text-center text-xs text-on-surface-muted">
            Memuat pohon kategori...
          </div>
        ) : (
          <div className="divide-y divide-border-subtle">
            {filteredTree.map((group) => {
              const { main, subcategories, counts } = group;
              const isExpanded = Boolean(
                expandedMains[main.id] || searchQuery.trim().length > 0
              );
              const isEditingMain = editingId === main.id;

              return (
                <div key={main.id} className="bg-surface">
                  {/* Main Category Row */}
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-surface-elevated">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        aria-label={`Buka subkategori ${main.name}`}
                        onClick={() =>
                          setExpandedMains((prev) => ({
                            ...prev,
                            [main.id]: !isExpanded,
                          }))
                        }
                        className="rounded p-1 text-on-surface-muted hover:bg-surface-hover hover:text-on-canvas"
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </button>

                      {isEditingMain ? (
                        <div className="flex items-center gap-1.5 flex-1 max-w-sm">
                          <input
                            type="text"
                            value={editingName}
                            onChange={(e) => setEditingName(e.target.value)}
                            maxLength={60}
                            className="flex-1 rounded border border-promo bg-canvas px-2.5 py-1 text-xs text-on-canvas focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              void handlePatchCategory(
                                main.id,
                                { name: editingName },
                                'Nama kategori diperbarui (slug URL tetap sama).'
                              )
                            }
                            className="rounded bg-promo px-2.5 py-1 text-[11px] font-semibold text-on-primary"
                          >
                            Simpan
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="rounded border border-border-subtle px-2 py-1 text-[11px] text-on-surface-muted"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`text-sm font-medium ${
                                main.isActive && main.status === 'active'
                                  ? 'text-on-canvas'
                                  : 'text-on-surface-muted/80 line-through'
                              }`}
                            >
                              {main.name}
                            </span>
                            {main.status === 'pending_review' && (
                              <span className="rounded bg-warning/20 px-1.5 py-0.5 text-[10px] text-warning">
                                Baru (auto)
                              </span>
                            )}
                            {(!main.isActive || main.status === 'hidden') && (
                              <span className="rounded bg-slate-700/60 px-1.5 py-0.5 text-[10px] text-on-surface-muted">
                                Tersembunyi
                              </span>
                            )}
                            <span className="font-mono text-[10px] text-on-surface-muted/80">
                              /{main.slug}
                            </span>
                          </div>
                          <p className="text-[11px] text-on-surface-muted tabular-nums">
                            {subcategories.length} subkategori &bull;{' '}
                            {counts.content} Konten / {counts.products} Produk /{' '}
                            {counts.keywords} Keyword
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        title="Tambah subkategori"
                        onClick={() => {
                          setExpandedMains((prev) => ({
                            ...prev,
                            [main.id]: true,
                          }));
                          setAddSubParentId(
                            addSubParentId === main.id ? null : main.id
                          );
                          setNewSubName('');
                        }}
                        className="inline-flex items-center gap-1 rounded-md border border-border-subtle bg-canvas px-2 py-1 text-[11px] text-promo hover:border-promo/50"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Sub</span>
                      </button>

                      {main.status === 'pending_review' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handlePatchCategory(
                              main.id,
                              { status: 'active', isActive: true },
                              `Kategori "${main.name}" disetujui.`
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-md bg-success/20 px-2 py-1 text-[11px] text-success"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          <span>Setujui</span>
                        </button>
                      )}

                      <button
                        type="button"
                        title="Naikkan urutan"
                        disabled={busyId === main.id}
                        onClick={() =>
                          void handlePatchCategory(main.id, {
                            moveDirection: 'up',
                          })
                        }
                        className="rounded-md border border-border-subtle bg-canvas p-1.5 text-on-surface-muted hover:text-on-canvas"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Turunkan urutan"
                        disabled={busyId === main.id}
                        onClick={() =>
                          void handlePatchCategory(main.id, {
                            moveDirection: 'down',
                          })
                        }
                        className="rounded-md border border-border-subtle bg-canvas p-1.5 text-on-surface-muted hover:text-on-canvas"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        title="Ubah nama"
                        onClick={() => {
                          setEditingId(main.id);
                          setEditingName(main.name);
                        }}
                        className="rounded-md border border-border-subtle bg-canvas p-1.5 text-on-surface-muted hover:text-on-canvas"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        title={
                          main.isActive && main.status !== 'hidden'
                            ? 'Sembunyikan dari user'
                            : 'Tampilkan ke user'
                        }
                        onClick={() =>
                          void handlePatchCategory(
                            main.id,
                            {
                              isActive: !(main.isActive && main.status !== 'hidden'),
                            },
                            main.isActive
                              ? `Kategori "${main.name}" disembunyikan.`
                              : `Kategori "${main.name}" ditampilkan.`
                          )
                        }
                        className="rounded-md border border-border-subtle bg-canvas p-1.5 text-on-surface-muted hover:text-on-canvas"
                      >
                        {main.isActive && main.status !== 'hidden' ? (
                          <Eye className="h-3.5 w-3.5" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        title="Gabungkan kategori"
                        onClick={() => {
                          setMergeSource(main);
                          setMergeTargetId('');
                        }}
                        className="rounded-md border border-border-subtle bg-canvas p-1.5 text-on-surface-muted hover:text-info"
                      >
                        <GitMerge className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        title="Hapus kategori"
                        onClick={() =>
                          void handleDeleteCategory(main, counts.total, false)
                        }
                        className="rounded-md border border-border-subtle bg-canvas p-1.5 text-on-surface-muted hover:text-error"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded Subcategories */}
                  {isExpanded && (
                    <div className="border-t border-white/5 bg-canvas/75 pl-10 pr-4 py-2 space-y-1.5">
                      {addSubParentId === main.id && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleCreateCategory(newSubName, main.id);
                          }}
                          className="flex items-center gap-2 py-1"
                        >
                          <input
                            type="text"
                            value={newSubName}
                            onChange={(e) => setNewSubName(e.target.value)}
                            placeholder={`Subkategori baru di ${main.name}...`}
                            maxLength={60}
                            className="flex-1 max-w-xs rounded border border-promo/50 bg-surface px-2.5 py-1 text-xs text-on-canvas focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={newSubName.trim().length < 2}
                            className="rounded bg-promo px-2.5 py-1 text-[11px] font-semibold text-on-primary disabled:opacity-50"
                          >
                            Simpan Sub
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddSubParentId(null)}
                            className="rounded border border-border-subtle px-2 py-1 text-[11px] text-on-surface-muted"
                          >
                            Batal
                          </button>
                        </form>
                      )}

                      {subcategories.length === 0 ? (
                        <p className="text-[11px] text-on-surface-muted/80 py-1">
                          Belum ada subkategori.
                        </p>
                      ) : (
                        subcategories.map((sub) => {
                          const isEditingSub = editingId === sub.id;
                          return (
                            <div
                              key={sub.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/5 bg-surface/70 px-3 py-1.5 text-xs"
                            >
                              {isEditingSub ? (
                                <div className="flex items-center gap-1.5 flex-1 max-w-sm">
                                  <input
                                    type="text"
                                    value={editingName}
                                    onChange={(e) => setEditingName(e.target.value)}
                                    maxLength={60}
                                    className="flex-1 rounded border border-promo bg-canvas px-2 py-1 text-xs text-on-canvas"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handlePatchCategory(
                                        sub.id,
                                        { name: editingName },
                                        'Nama subkategori diperbarui.'
                                      )
                                    }
                                    className="rounded bg-promo px-2 py-1 text-[11px] font-semibold text-on-primary"
                                  >
                                    Simpan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingId(null)}
                                    className="rounded border border-border-subtle px-2 py-1 text-[11px] text-on-surface-muted"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className={
                                      sub.isActive && sub.status === 'active'
                                        ? 'text-on-canvas'
                                        : 'text-on-surface-muted/80 line-through'
                                    }
                                  >
                                    {sub.name}
                                  </span>
                                  {sub.status === 'pending_review' && (
                                    <span className="rounded bg-warning/20 px-1.5 py-0.5 text-[10px] text-warning">
                                      Baru (auto)
                                    </span>
                                  )}
                                  <span className="text-[11px] text-on-surface-muted/80 tabular-nums">
                                    {sub.counts.content} Konten /{' '}
                                    {sub.counts.products} Produk /{' '}
                                    {sub.counts.keywords} Keyword
                                  </span>
                                </div>
                              )}

                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handlePatchCategory(sub.id, {
                                      moveDirection: 'up',
                                    })
                                  }
                                  className="rounded p-1 text-on-surface-muted hover:text-on-canvas"
                                >
                                  <ArrowUp className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handlePatchCategory(sub.id, {
                                      moveDirection: 'down',
                                    })
                                  }
                                  className="rounded p-1 text-on-surface-muted hover:text-on-canvas"
                                >
                                  <ArrowDown className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingId(sub.id);
                                    setEditingName(sub.name);
                                  }}
                                  className="rounded p-1 text-on-surface-muted hover:text-on-canvas"
                                >
                                  <Edit3 className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handlePatchCategory(sub.id, {
                                      isActive: !(
                                        sub.isActive && sub.status !== 'hidden'
                                      ),
                                    })
                                  }
                                  className="rounded p-1 text-on-surface-muted hover:text-on-canvas"
                                >
                                  {sub.isActive && sub.status !== 'hidden' ? (
                                    <Eye className="h-3 w-3" />
                                  ) : (
                                    <EyeOff className="h-3 w-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMergeSource(sub);
                                    setMergeTargetId('');
                                  }}
                                  className="rounded p-1 text-on-surface-muted hover:text-info"
                                >
                                  <GitMerge className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleDeleteCategory(
                                      sub,
                                      sub.counts.total,
                                      false
                                    )
                                  }
                                  className="rounded p-1 text-on-surface-muted hover:text-error"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Merge Modal */}
      {mergeSource && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[92] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <form
            onSubmit={handleMergeSubmit}
            className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-on-canvas">
                  Gabungkan Kategori &ldquo;{mergeSource.name}&rdquo;
                </h3>
                <p className="text-xs text-on-surface-muted mt-1">
                  Semua konten, produk, dan kata kunci dari kategori ini akan dipindahkan ke kategori tujuan, lalu nama lama disimpan sebagai alias impor.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMergeSource(null)}
                className="text-on-surface-muted hover:text-on-canvas"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] text-on-surface-muted mb-1">
                Kategori Tujuan
              </label>
              <select
                required
                value={mergeTargetId}
                onChange={(e) => setMergeTargetId(e.target.value)}
                className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-xs text-on-canvas focus:border-promo focus:outline-none"
              >
                <option value="">-- Pilih kategori tujuan --</option>
                {mergeTargets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setMergeSource(null)}
                className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs text-on-surface-muted"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={merging || !mergeTargetId}
                className="inline-flex items-center gap-1.5 rounded-lg bg-promo px-4 py-1.5 text-xs font-semibold text-on-primary disabled:opacity-50"
              >
                {merging && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Gabungkan Sekarang</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Confirmation Modal (with reassign to Perlu Tinjau) */}
      {deleteConfirmTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[92] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-warning/40 bg-surface p-5 shadow-2xl space-y-4">
            <h3 className="text-sm font-semibold text-on-canvas">
              Konfirmasi Hapus Kategori
            </h3>
            <p className="text-xs text-on-surface-muted leading-relaxed">
              Kategori <strong className="text-on-canvas">{deleteConfirmTarget.node.name}</strong>{' '}
              masih memiliki <strong className="text-warning">{deleteConfirmTarget.usedCount} item</strong>{' '}
              atau subkategori terkait. Jika dilanjutkan, semua item terkait akan dipindahkan ke{' '}
              <strong className="text-on-canvas">Perlu Tinjau</strong>.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmTarget(null)}
                className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs text-on-surface-muted"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleDeleteCategory(
                    deleteConfirmTarget.node,
                    deleteConfirmTarget.usedCount,
                    true
                  )
                }
                className="rounded-lg bg-error px-4 py-1.5 text-xs font-semibold text-on-canvas hover:bg-error"
              >
                Pindah ke Perlu Tinjau &amp; Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
