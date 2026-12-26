'use client';

import React, { useState } from 'react';
import { Bookmark, Check, FolderPlus, X } from 'lucide-react';
import { useWorkspace } from './WorkspaceProvider';

export function SaveToCollectionModal() {
  const {
    saveModalTarget,
    closeSaveModal,
    collections,
    savedItems,
    saveItemToCollection,
    createCollection,
  } = useWorkspace();

  const [selectedFolderId, setSelectedFolderId] = useState<string>('');
  const [showNewForm, setShowNewForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  if (!saveModalTarget) return null;

  const activeFolderId =
    selectedFolderId || (collections.length > 0 ? collections[0].id : '');

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (showNewForm) {
      if (!newName.trim()) return;
      const folder = createCollection(newName, newDesc);
      saveItemToCollection(saveModalTarget, folder.id);
      setNewName('');
      setNewDesc('');
      setShowNewForm(false);
      closeSaveModal();
      return;
    }
    if (!activeFolderId) {
      // Belum ada koleksi sama sekali — buat koleksi bawaan agar penyimpanan
      // selalu berhasil tanpa harus membuat folder secara manual lebih dulu.
      const fallback = createCollection('Koleksi Utama', 'Koleksi bawaan untuk item pertama');
      saveItemToCollection(saveModalTarget, fallback.id);
      closeSaveModal();
      return;
    }
    saveItemToCollection(saveModalTarget, activeFolderId);
    closeSaveModal();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-modal-title"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/75 p-4"
    >
      <div className="w-full max-w-md rounded-xl border border-border-subtle bg-surface shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-border-subtle px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Bookmark className="h-4 w-4 text-promo" />
            <h2 id="save-modal-title" className="text-base font-semibold text-on-canvas">
              Simpan ke Koleksi
            </h2>
          </div>
          <button
            type="button"
            onClick={closeSaveModal}
            aria-label="Tutup modal simpan ke koleksi"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-on-surface-muted hover:bg-surface-elevated hover:text-on-canvas transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-5 space-y-4">
          <div className="rounded-lg border border-border-subtle bg-canvas px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-on-surface-muted/80 uppercase tracking-wider">
              {{ product: 'Produk', video: 'Video', keyword: 'Keyword' }[saveModalTarget.type as 'product' | 'video' | 'keyword'] ?? 'Item'} dipilih
            </p>
            <p className="mt-0.5 text-sm font-medium text-on-canvas line-clamp-2">
              {saveModalTarget.label}
            </p>
          </div>

          {!showNewForm ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-on-surface-muted">
                  Pilih folder koleksi
                </label>
                <button
                  type="button"
                  onClick={() => setShowNewForm(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-promo hover:underline"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>Folder baru</span>
                </button>
              </div>

              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {collections.length === 0 && (
                  <p className="rounded-lg border border-border-subtle bg-canvas px-3.5 py-2.5 text-xs text-on-surface-muted">
                    Belum ada folder. Item akan disimpan ke “Koleksi Utama”.
                  </p>
                )}
                {collections.map((folder) => {
                  const alreadyInFolder = savedItems.some(
                    (s) =>
                      s.type === saveModalTarget.type &&
                      s.refId === saveModalTarget.refId &&
                      s.collectionId === folder.id
                  );
                  const isSelected = activeFolderId === folder.id;
                  return (
                    <button
                      key={folder.id}
                      type="button"
                      onClick={() => setSelectedFolderId(folder.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'border-promo bg-surface-elevated'
                          : 'border-border-subtle bg-canvas hover:bg-surface-elevated'
                      }`}
                    >
                      <div className="min-w-0 pr-3">
                        <p className="text-sm font-medium text-on-canvas truncate">
                          {folder.name}
                        </p>
                        <p className="text-xs text-on-surface-muted/80 truncate">
                          {folder.description}
                        </p>
                      </div>
                      {alreadyInFolder ? (
                        <span className="text-[11px] font-medium text-success shrink-0">
                          Tersimpan
                        </span>
                      ) : isSelected ? (
                        <Check className="h-4 w-4 text-promo shrink-0" />
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-on-surface-muted">
                  Buat Koleksi Baru
                </span>
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="text-xs text-on-surface-muted hover:text-on-canvas"
                >
                  Kembali
                </button>
              </div>
              <div>
                <label htmlFor="new-collection-name" className="block text-xs text-on-surface-muted mb-1">
                  Nama koleksi
                </label>
                <input
                  id="new-collection-name"
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="contoh: Ide Konten Ramadan"
                  required
                  className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-sm text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="new-collection-desc" className="block text-xs text-on-surface-muted mb-1">
                  Catatan (opsional)
                </label>
                <input
                  id="new-collection-desc"
                  type="text"
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Deskripsi singkat…"
                  className="w-full rounded-lg border border-border-subtle bg-canvas px-3 py-2 text-sm text-on-canvas placeholder:text-on-surface-muted focus:border-promo focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border-subtle">
            <button
              type="button"
              onClick={closeSaveModal}
              className="rounded-lg border border-border-subtle bg-canvas px-4 py-2 text-xs font-medium text-on-surface-muted hover:bg-surface-elevated hover:text-on-canvas transition-colors"
            >
              Batal
            </button>
            <button
              type="submit"
              className="rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-on-primary hover:opacity-90 transition-colors"
            >
              {showNewForm ? 'Buat & Simpan' : 'Simpan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
