CREATE TABLE catalog_taxonomies (
  tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  revision integer NOT NULL CHECK (revision > 1),
  presets jsonb NOT NULL CHECK (jsonb_typeof(presets) = 'array' AND jsonb_array_length(presets) <= 20)
);

CREATE TABLE catalog_taxonomy_categories (
  tenant_id uuid NOT NULL REFERENCES catalog_taxonomies(tenant_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  id uuid NOT NULL,
  parent_id uuid,
  slug varchar(64) NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  tree_path varchar(296) NOT NULL,
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition) = 'object'),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT catalog_taxonomy_slug UNIQUE (tenant_id, slug) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_id, parent_id) REFERENCES catalog_taxonomy_categories(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (parent_id IS DISTINCT FROM id)
);

CREATE INDEX catalog_taxonomy_categories_parent ON catalog_taxonomy_categories(tenant_id, parent_id);
CREATE INDEX catalog_taxonomy_categories_path ON catalog_taxonomy_categories(tenant_id, tree_path);

CREATE TABLE catalog_taxonomy_commands (
  tenant_id uuid NOT NULL REFERENCES catalog_taxonomies(tenant_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  key varchar(128) NOT NULL,
  fingerprint varchar(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  revision integer NOT NULL CHECK (revision > 1),
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, membership_id, key),
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
