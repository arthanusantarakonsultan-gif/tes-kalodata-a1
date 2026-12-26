-- Migration 002: kategori dinamis (source, unique parent+slug), thumbnail, harga, request produk
-- Idempoten: aman dijalankan berulang.

ALTER TABLE categories ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'seed';
DO $$ BEGIN
  ALTER TABLE categories ADD CONSTRAINT categories_source_check
    CHECK (source IN ('seed', 'admin', 'auto'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE categories ALTER COLUMN status SET DEFAULT 'active';
ALTER TABLE categories ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS visual_key TEXT;

DROP INDEX IF EXISTS idx_categories_unique_name_per_parent;
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_root_slug
  ON categories (slug) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_child_slug
  ON categories (parent_id, slug) WHERE parent_id IS NOT NULL;

ALTER TABLE videos ADD COLUMN IF NOT EXISTS thumbnail_key TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS thumbnail_status TEXT NOT NULL DEFAULT 'missing';
ALTER TABLE videos ADD COLUMN IF NOT EXISTS thumbnail_source TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS thumbnail_updated_at TIMESTAMPTZ;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS sale_status TEXT NOT NULL DEFAULT 'tidak_diketahui';
ALTER TABLE videos ADD COLUMN IF NOT EXISTS is_ad BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS subcategory_id TEXT;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS sub_category TEXT;
CREATE INDEX IF NOT EXISTS idx_videos_category_id ON videos (category_id);
CREATE INDEX IF NOT EXISTS idx_videos_subcategory_id ON videos (subcategory_id);
CREATE INDEX IF NOT EXISTS idx_videos_thumbnail_status ON videos (thumbnail_status);

ALTER TABLE products ADD COLUMN IF NOT EXISTS thumbnail_key TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS thumbnail_status TEXT NOT NULL DEFAULT 'missing';
ALTER TABLE products ADD COLUMN IF NOT EXISTS thumbnail_source TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS thumbnail_updated_at TIMESTAMPTZ;
ALTER TABLE products ADD COLUMN IF NOT EXISTS price_min BIGINT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS price_max BIGINT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS subcategory_id TEXT;
ALTER TABLE products ADD COLUMN IF NOT EXISTS sub_category TEXT;
CREATE INDEX IF NOT EXISTS idx_products_category_id ON products (category_id);
CREATE INDEX IF NOT EXISTS idx_products_subcategory_id ON products (subcategory_id);
CREATE INDEX IF NOT EXISTS idx_products_thumbnail_status ON products (thumbnail_status);

ALTER TABLE keywords ADD COLUMN IF NOT EXISTS category_id TEXT;
ALTER TABLE keywords ADD COLUMN IF NOT EXISTS subcategory_id TEXT;
ALTER TABLE keywords ADD COLUMN IF NOT EXISTS sub_category TEXT;
CREATE INDEX IF NOT EXISTS idx_keywords_category_id ON keywords (category_id);
CREATE INDEX IF NOT EXISTS idx_keywords_subcategory_id ON keywords (subcategory_id);

CREATE TABLE IF NOT EXISTS product_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_url_raw TEXT NOT NULL DEFAULT '',
  request_types JSONB NOT NULL DEFAULT '[]'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'available', 'rejected')),
  admin_note TEXT NOT NULL DEFAULT '',
  public_note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  fulfilled_by_batch_id TEXT
);

CREATE INDEX IF NOT EXISTS idx_product_requests_user_created
  ON product_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_product_requests_product_status
  ON product_requests (product_id, status);
