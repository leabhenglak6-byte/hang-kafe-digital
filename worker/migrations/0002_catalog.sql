-- Café catalog and modifier schema.

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  image_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS revenue_groups (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY NOT NULL,
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  revenue_group_id TEXT REFERENCES revenue_groups(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  sku TEXT UNIQUE,
  description TEXT,
  image_url TEXT,
  is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_variants (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  selling_price REAL NOT NULL CHECK (selling_price >= 0),
  cost_price REAL CHECK (cost_price IS NULL OR cost_price >= 0),
  is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS modifier_groups (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  selection_type TEXT NOT NULL CHECK (selection_type IN ('single', 'multiple')),
  is_required INTEGER NOT NULL DEFAULT 0 CHECK (is_required IN (0, 1)),
  min_select INTEGER NOT NULL DEFAULT 0 CHECK (min_select >= 0),
  max_select INTEGER NOT NULL DEFAULT 1 CHECK (max_select >= 1),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (min_select <= max_select),
  CHECK (is_required = 0 OR min_select >= 1),
  CHECK (selection_type != 'single' OR max_select = 1)
);

CREATE TABLE IF NOT EXISTS modifier_options (
  id TEXT PRIMARY KEY NOT NULL,
  group_id TEXT NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  additional_price REAL NOT NULL DEFAULT 0 CHECK (additional_price >= 0),
  is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS product_modifier_groups (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  modifier_group_id TEXT NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
  display_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE (product_id, modifier_group_id)
);

CREATE INDEX IF NOT EXISTS products_category_id_idx ON products(category_id);
CREATE INDEX IF NOT EXISTS products_revenue_group_id_idx ON products(revenue_group_id);
CREATE INDEX IF NOT EXISTS products_is_available_idx ON products(is_available);
CREATE INDEX IF NOT EXISTS categories_is_active_idx ON categories(is_active);
CREATE INDEX IF NOT EXISTS revenue_groups_is_active_idx ON revenue_groups(is_active);
CREATE INDEX IF NOT EXISTS product_variants_product_id_idx ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS product_variants_is_available_idx ON product_variants(is_available);
CREATE INDEX IF NOT EXISTS modifier_groups_is_active_idx ON modifier_groups(is_active);
CREATE INDEX IF NOT EXISTS modifier_options_group_id_idx ON modifier_options(group_id);
CREATE INDEX IF NOT EXISTS modifier_options_is_available_idx ON modifier_options(is_available);
CREATE INDEX IF NOT EXISTS product_modifier_groups_product_id_idx ON product_modifier_groups(product_id);
CREATE INDEX IF NOT EXISTS product_modifier_groups_group_id_idx ON product_modifier_groups(modifier_group_id);
