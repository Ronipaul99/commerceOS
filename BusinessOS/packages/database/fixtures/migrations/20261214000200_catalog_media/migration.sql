-- Literal substring search without a privileged extension or a stale secondary projection.
CREATE FUNCTION catalog_terms(value text) RETURNS text[]
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT ARRAY(SELECT DISTINCT substr(value, n, 3) FROM generate_series(1, length(value)-2) n)
$$;

CREATE INDEX catalog_products_name_terms ON catalog_products USING gin (catalog_terms(lower(name)));
CREATE INDEX catalog_variants_terms ON catalog_variants USING gin (catalog_terms(lower(normalized_sku || ' ' || label)));

ALTER TABLE catalog_products ADD COLUMN media_version integer NOT NULL DEFAULT 1 CHECK (media_version > 0);

CREATE TABLE catalog_product_media (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  product_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  media_type varchar(10) NOT NULL CHECK (media_type IN ('image/jpeg','image/png')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  sha256 varchar(64) NOT NULL CHECK (sha256 ~ '^[a-f0-9]{64}$'),
  alt varchar(180) NOT NULL CHECK (length(trim(alt)) > 0),
  position integer CHECK (position BETWEEN 1 AND 12),
  output_digest varchar(64) CHECK (output_digest ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz,
  CHECK ((position IS NULL) = (output_digest IS NULL) AND (position IS NULL) = (published_at IS NULL)),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT catalog_media_position UNIQUE (tenant_id, product_id, position) DEFERRABLE INITIALLY IMMEDIATE,
  FOREIGN KEY (tenant_id, product_id) REFERENCES catalog_products(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE catalog_media_commands (
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  key varchar(128) NOT NULL,
  product_id uuid NOT NULL,
  fingerprint varchar(64) NOT NULL,
  receipt jsonb NOT NULL,
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, membership_id, key),
  FOREIGN KEY (tenant_id, product_id) REFERENCES catalog_products(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
