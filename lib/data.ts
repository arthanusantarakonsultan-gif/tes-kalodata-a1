import type {
  CollectionFolder,
  ContentItem,
  HistoryEntry,
  KeywordItem,
  ProductItem,
  SavedItem,
} from './types';

/**
 * Data contoh/mock telah dinonaktifkan sepenuhnya untuk produksi.
 * Seluruh katalog diambil dari Cloud Firestore (input/impor Admin nyata).
 */
export const SAMPLE_PRODUCTS: ProductItem[] = [];
export const SAMPLE_VIDEOS: ContentItem[] = [];
export const SAMPLE_KEYWORDS: KeywordItem[] = [];
export const DEFAULT_COLLECTIONS: CollectionFolder[] = [];
export const INITIAL_SAVED_ITEMS: SavedItem[] = [];
export const INITIAL_HISTORY: HistoryEntry[] = [];
