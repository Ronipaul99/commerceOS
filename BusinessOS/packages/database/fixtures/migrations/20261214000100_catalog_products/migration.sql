CREATE TABLE catalog_products (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  category_id uuid NOT NULL,
  name varchar(120) NOT NULL CHECK (length(name) > 0),
  description varchar(1000),
  brand varchar(80),
  tags text[] NOT NULL CHECK (cardinality(tags) <= 12),
  status varchar(8) NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'ARCHIVED')),
  version integer NOT NULL CHECK (version > 0),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, category_id) REFERENCES catalog_taxonomy_categories(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX catalog_products_category ON catalog_products(tenant_id, category_id, id);
CREATE INDEX catalog_products_status ON catalog_products(tenant_id, status, id);

CREATE TABLE catalog_variants (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  product_id uuid NOT NULL,
  normalized_sku varchar(48) NOT NULL CHECK (normalized_sku ~ '^[A-Z0-9][A-Z0-9._-]{0,47}$'),
  label varchar(120) NOT NULL CHECK (length(label) > 0),
  barcode varchar(48),
  status varchar(8) NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'ARCHIVED')),
  one_piece boolean NOT NULL,
  attributes jsonb NOT NULL CHECK (jsonb_typeof(attributes) = 'object'),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT catalog_variants_tenant_sku UNIQUE (tenant_id, normalized_sku),
  FOREIGN KEY (tenant_id, product_id) REFERENCES catalog_products(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE INDEX catalog_variants_product ON catalog_variants(tenant_id, product_id, id);

CREATE TABLE catalog_product_commands (
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  key varchar(128) NOT NULL,
  product_id uuid NOT NULL,
  fingerprint varchar(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  version integer NOT NULL CHECK (version > 0),
  status varchar(8) NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'ARCHIVED')),
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, membership_id, key),
  FOREIGN KEY (tenant_id, product_id) REFERENCES catalog_products(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
