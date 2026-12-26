-- Migration 003: Persistensi penuh PostgreSQL (secret_key_enc, settings, extra, thumbnail, index pencarian)
-- Aman dijalankan berulang (idempoten). Tidak menghapus tabel atau kolom yang berisi data.

-- 1. store_meta: kredensial admin + versi token + sync + pengaturan aplikasi
CREATE TABLE IF NOT EXISTS store_meta (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  admin_credential_hash TEXT,
  admin_token_version INTEGER NOT NULL DEFAULT 1,
  sync_version INTEGER NOT NULL DEFAULT 1,
  daily_product_request_limit INTEGER NOT NULL DEFAULT 10,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE store_meta ADD COLUMN IF NOT EXISTS daily_product_request_limit INTEGER NOT NULL DEFAULT 10;
ALTER TABLE store_meta ADD COLUMN IF NOT EXISTS settings JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 2. users: simpan salinan terenkripsi AES-256-GCM Secret Key agar Admin bisa menyalin ulang
ALTER TABLE users ADD COLUMN IF NOT EXISTS secret_key_enc TEXT;

CREATE INDEX IF NOT EXISTS idx_users_status_expires ON users (status, expires_at);
CREATE INDEX IF NOT EXISTS idx_users_created_at ON users (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_users_lower_name ON users (LOWER(name));
CREATE INDEX IF NOT EXISTS idx_users_lower_email ON users (LOWER(email)) WHERE email <> '';

-- 3. categories: lepaskan constraint slug global warisan migrasi 001 (karena slug unik per parent)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'categories_slug_key'
      AND conrelid = 'categories'::regclass
  ) THEN
    ALTER TABLE categories DROP CONSTRAINT categories_slug_key;
  END IF;
END $$;

ALTER TABLE categories ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'seed';
ALTER TABLE categories ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS visual_key TEXT;
ALTER TABLE categories ADD COLUMN IF NOT EXISTS aliases JSONB NOT NULL DEFAULT '[]'::jsonb;

-- Perluas constraint status agar konsisten antara migrasi 001 & schema.sql tanpa menghapus data
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'categories_status_check'
      AND conrelid = 'categories'::regclass
  ) THEN
    ALTER TABLE categories DROP CONSTRAINT categories_status_check;
  END IF;
  ALTER TABLE categories ADD CONSTRAINT categories_status_check
    CHECK (status IN ('active', 'hidden', 'pending_review', 'archived'));
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_root_slug
  ON categories (slug) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_child_slug
  ON categories (parent_id, slug) WHERE parent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_categories_parent_sort
  ON categories (parent_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_categories_status_active
  ON categories (status, is_active);

-- 4. videos: kolom commission & extra + index pencarian/pengurutan
ALTER TABLE videos ADD COLUMN IF NOT EXISTS commission DOUBLE PRECISION;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS extra JSONB;
ALTER TABLE videos ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE videos ALTER COLUMN views DROP NOT NULL;
ALTER TABLE videos ALTER COLUMN likes DROP NOT NULL;
ALTER TABLE videos ALTER COLUMN comments DROP NOT NULL;
ALTER TABLE videos ALTER COLUMN shares DROP NOT NULL;
ALTER TABLE videos ALTER COLUMN sales DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_videos_updated_at ON videos (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_videos_views_desc ON videos (views DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_videos_gmv_desc ON videos (estimated_gmv DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_videos_posted_at_desc ON videos (posted_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_videos_creator_handle ON videos (LOWER(creator_handle));

-- 5. products: kolom extra + index pencarian/pengurutan
ALTER TABLE products ADD COLUMN IF NOT EXISTS extra JSONB;
ALTER TABLE products ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_products_updated_at ON products (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_products_trending_rank ON products (trending_rank ASC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_products_units_sold_desc ON products (units_sold DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_products_gmv_desc ON products (estimated_gmv DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_products_commission_desc ON products (commission DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_products_lower_name ON products (LOWER(name));

-- 6. keywords: kolom extra + index pencarian/pengurutan
ALTER TABLE keywords ADD COLUMN IF NOT EXISTS extra JSONB;
ALTER TABLE keywords ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_keywords_product_id ON keywords (product_id);
CREATE INDEX IF NOT EXISTS idx_keywords_category_id ON keywords (category_id);
CREATE INDEX IF NOT EXISTS idx_keywords_subcategory_id ON keywords (subcategory_id);
CREATE INDEX IF NOT EXISTS idx_keywords_opportunity_desc ON keywords (opportunity_score DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_keywords_volume_desc ON keywords (estimated_volume DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_keywords_lower_kw ON keywords (LOWER(keyword));

-- 7. product_view_records: kolom extra + index waktu update
ALTER TABLE product_view_records ADD COLUMN IF NOT EXISTS extra JSONB;
ALTER TABLE product_view_records ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

CREATE INDEX IF NOT EXISTS idx_product_view_updated_at ON product_view_records (updated_at DESC);

-- 8. product_requests: pastikan tabel & index lengkap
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
CREATE INDEX IF NOT EXISTS idx_product_requests_status_created
  ON product_requests (status, created_at DESC);

-- 9. mapping_profiles, import_history, sync_logs, idempotency_records: index pendukung
CREATE INDEX IF NOT EXISTS idx_mapping_profiles_updated_at ON mapping_profiles (updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_import_history_created_at ON import_history (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_logs_timestamp_desc ON sync_logs (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_sync_logs_section_ts ON sync_logs (section, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_idempotency_created_at ON idempotency_records (created_at DESC);

-- Pastikan baris singleton store_meta selalu ada
INSERT INTO store_meta (id, admin_token_version, sync_version, daily_product_request_limit, settings, updated_at)
VALUES (1, 1, 1, 10, '{}'::jsonb, NOW())
ON CONFLICT (id) DO NOTHING;
