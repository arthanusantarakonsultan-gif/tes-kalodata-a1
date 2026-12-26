-- Migration 001: Taksonomi Kategori & Subkategori Dinamis TikTok Shop Indonesia

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  parent_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
  aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_review', 'archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_auto_created BOOLEAN NOT NULL DEFAULT FALSE,
  visual_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories (parent_id);
CREATE INDEX IF NOT EXISTS idx_categories_status ON categories (status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_unique_name_per_parent
  ON categories (COALESCE(parent_id, '__root__'), LOWER(name));

ALTER TABLE videos ADD COLUMN IF NOT EXISTS sub_category TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS subcategory_id TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS is_ad BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS sale_status TEXT NOT NULL DEFAULT 'tidak_diketahui';
ALTER TABLE videos ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ;

ALTER TABLE products ADD COLUMN IF NOT EXISTS sub_category TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS subcategory_id TEXT;

ALTER TABLE keywords ADD COLUMN IF NOT EXISTS sub_category TEXT;
ALTER TABLE keywords ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE keywords ADD COLUMN IF NOT EXISTS subcategory_id TEXT;
