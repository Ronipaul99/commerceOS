CREATE TABLE branches (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  code varchar(32) NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
  name varchar(120) NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  is_default boolean NOT NULL DEFAULT false CHECK (NOT is_default OR status = 'ACTIVE'),
  primary_location_id uuid NOT NULL,
  fulfillment_origin_id uuid NOT NULL,
  operating_hours jsonb CHECK (operating_hours IS NULL OR jsonb_typeof(operating_hours) = 'array'),
  hours_timezone varchar(80),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((operating_hours IS NULL) = (hours_timezone IS NULL)),
  UNIQUE (tenant_id, id),
  UNIQUE (tenant_id, code)
);

CREATE UNIQUE INDEX branches_one_default_idx ON branches (tenant_id) WHERE is_default;

CREATE TABLE stock_locations (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  code varchar(32) NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
  name varchar(120) NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('WAREHOUSE', 'IN_STORE')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE (tenant_id, branch_id, id),
  UNIQUE (tenant_id, branch_id, code)
);

ALTER TABLE branches ADD CONSTRAINT branches_primary_location_fkey
  FOREIGN KEY (tenant_id, id, primary_location_id) REFERENCES stock_locations(tenant_id, branch_id, id)
  ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE branches ADD CONSTRAINT branches_fulfillment_origin_fkey
  FOREIGN KEY (tenant_id, id, fulfillment_origin_id) REFERENCES stock_locations(tenant_id, branch_id, id)
  ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE cash_registers (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  stock_location_id uuid NOT NULL,
  code varchar(32) NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
  name varchar(120) NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, branch_id, stock_location_id) REFERENCES stock_locations(tenant_id, branch_id, id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  UNIQUE (tenant_id, branch_id, id),
  UNIQUE (tenant_id, branch_id, code)
);
CREATE INDEX cash_registers_location_idx ON cash_registers (tenant_id, branch_id, stock_location_id);

CREATE TABLE branch_configuration_commands (
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  fingerprint bytea NOT NULL CHECK (octet_length(fingerprint) = 32),
  response jsonb NOT NULL CHECK (jsonb_typeof(response) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, membership_id, idempotency_key),
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id, id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE branch_settings_audit (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  resource_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('BRANCH_CREATED', 'BRANCH_UPDATED', 'BRANCH_REMOVED', 'DEFAULT_CHANGED',
    'LOCATION_CREATED', 'LOCATION_UPDATED', 'LOCATION_REMOVED', 'REGISTER_CREATED', 'REGISTER_UPDATED', 'REGISTER_REMOVED')),
  resource_version integer NOT NULL CHECK (resource_version > 0),
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id, id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX branch_settings_audit_scope_idx ON branch_settings_audit (tenant_id, branch_id, occurred_at, id);
