CREATE TABLE import_commits (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  source_job_id uuid NOT NULL,
  branch_id uuid,
  kind varchar(16) NOT NULL CHECK (kind IN ('PRODUCTS','VARIANTS','OPENING_STOCK','CUSTOMERS','SUPPLIERS')),
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  preview_version integer NOT NULL CHECK (preview_version > 0),
  mapping_version integer NOT NULL CHECK (mapping_version > 0),
  source_digest char(64) NOT NULL CHECK (source_digest ~ '^[0-9a-f]{64}$'),
  review_version char(64) NOT NULL CHECK (review_version ~ '^[0-9a-f]{64}$'),
  policy varchar(18) NOT NULL CHECK (policy IN ('ALL_ROWS','ELIGIBLE_ROWS_ONLY')),
  status varchar(26) NOT NULL CHECK (status IN ('QUEUED','PREPARING','COMMITTED','COMMITTED_WITH_EXCLUSIONS',
    'FAILED_RETRYABLE','FAILED_NEEDS_REVIEW','CANCELLED','REVERSED')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  generation integer NOT NULL DEFAULT 0 CHECK (generation >= 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  approved_count integer NOT NULL CHECK (approved_count BETWEEN 1 AND 10000),
  excluded_count integer NOT NULL CHECK (excluded_count >= 0),
  prepared_count integer NOT NULL DEFAULT 0 CHECK (prepared_count >= 0),
  posted_count integer NOT NULL DEFAULT 0 CHECK (posted_count >= 0),
  reversed_count integer NOT NULL DEFAULT 0 CHECK (reversed_count >= 0),
  error_code varchar(40),
  approved_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  completed_at timestamptz,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,source_job_id),
  FOREIGN KEY (tenant_id,actor_membership_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id) REFERENCES branches(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((kind = 'OPENING_STOCK') = (branch_id IS NOT NULL)),
  CHECK (approved_count + excluded_count <= 10000),
  CHECK (policy <> 'ALL_ROWS' OR excluded_count = 0),
  CHECK (reversed_count <= posted_count AND posted_count <= prepared_count AND prepared_count <= approved_count),
  CHECK ((status = 'PREPARING') = (lease_until IS NOT NULL)),
  CHECK ((status IN ('COMMITTED','COMMITTED_WITH_EXCLUSIONS','REVERSED')) = (completed_at IS NOT NULL)),
  CHECK (completed_at IS NULL OR posted_count = approved_count)
);
CREATE INDEX import_commits_due_idx ON import_commits(status,due_at,tenant_id,id);
CREATE INDEX import_commits_lease_idx ON import_commits(status,lease_until);

CREATE TABLE import_commit_rows (
  tenant_id uuid NOT NULL,
  commit_id uuid NOT NULL,
  row_number integer NOT NULL CHECK (row_number BETWEEN 2 AND 10001),
  status varchar(8) NOT NULL CHECK (status IN ('PENDING','PREPARED','EXCLUDED','POSTED','REVERSED')),
  row_hash char(64) CHECK (row_hash ~ '^[0-9a-f]{64}$'),
  payload bytea,
  issues jsonb NOT NULL CHECK (jsonb_typeof(issues) = 'array'),
  destination_id uuid,
  movement_id uuid,
  PRIMARY KEY (tenant_id,commit_id,row_number),
  FOREIGN KEY (tenant_id,commit_id) REFERENCES import_commits(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (status NOT IN ('POSTED','REVERSED') OR (destination_id IS NOT NULL AND payload IS NULL)),
  CHECK (status = 'PREPARED' OR payload IS NULL)
);
CREATE INDEX import_commit_rows_status_idx ON import_commit_rows(tenant_id,commit_id,status,row_number);

CREATE TABLE import_commit_commands (
  tenant_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  action varchar(8) NOT NULL CHECK (action IN ('commit','cancel','retry','reverse')),
  idempotency_key varchar(128) NOT NULL,
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  commit_id uuid NOT NULL,
  PRIMARY KEY (tenant_id,actor_membership_id,action,idempotency_key),
  FOREIGN KEY (tenant_id,actor_membership_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,commit_id) REFERENCES import_commits(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE import_commit_audit (
  tenant_id uuid NOT NULL,
  commit_id uuid NOT NULL,
  version integer NOT NULL,
  action varchar(12) NOT NULL CHECK (action IN ('APPROVED','POSTED','REVERSED','RETRIED','CANCELLED','FAILED')),
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  reason_code varchar(40),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,commit_id,version),
  FOREIGN KEY (tenant_id,commit_id) REFERENCES import_commits(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,actor_membership_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE fixture_import_entities (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  id uuid NOT NULL,
  namespace varchar(9) NOT NULL CHECK (namespace IN ('CATALOG','CUSTOMERS','SUPPLIERS')),
  normal_key varchar(80) NOT NULL,
  kind varchar(9) NOT NULL CHECK (kind IN ('PRODUCTS','VARIANTS','CUSTOMERS','SUPPLIERS')),
  parent_id uuid,
  unit varchar(32),
  quantity_scale integer CHECK (quantity_scale BETWEEN 0 AND 8),
  details bytea NOT NULL,
  source_commit_id uuid,
  source_row integer,
  archived boolean NOT NULL DEFAULT false,
  referenced boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,namespace,normal_key),
  UNIQUE (tenant_id,source_commit_id,source_row),
  FOREIGN KEY (tenant_id,parent_id) REFERENCES fixture_import_entities(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,source_commit_id,source_row) REFERENCES import_commit_rows(tenant_id,commit_id,row_number) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((source_commit_id IS NULL) = (source_row IS NULL)),
  CHECK ((namespace = 'CATALOG') = (unit IS NOT NULL AND quantity_scale IS NOT NULL)),
  CHECK ((kind = 'VARIANTS') = (parent_id IS NOT NULL))
);

CREATE TABLE fixture_opening_movements (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  sku_id uuid NOT NULL,
  commit_id uuid NOT NULL,
  row_number integer NOT NULL,
  kind varchar(8) NOT NULL CHECK (kind IN ('OPENING','REVERSAL')),
  quantity numeric(24,8) NOT NULL,
  unit varchar(32) NOT NULL,
  cost_minor bigint CHECK (cost_minor >= 0),
  currency char(3),
  effective_at timestamptz NOT NULL,
  posted_at timestamptz NOT NULL DEFAULT now(),
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  reason varchar(24) NOT NULL,
  reverses_id uuid,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,commit_id,row_number,kind),
  UNIQUE (tenant_id,reverses_id),
  FOREIGN KEY (tenant_id,actor_membership_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,sku_id) REFERENCES fixture_import_entities(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,commit_id,row_number) REFERENCES import_commit_rows(tenant_id,commit_id,row_number) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,reverses_id) REFERENCES fixture_opening_movements(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (quantity <> 'NaN'::numeric AND ((kind = 'OPENING' AND quantity > 0 AND reverses_id IS NULL)
    OR (kind = 'REVERSAL' AND quantity < 0 AND reverses_id IS NOT NULL))),
  CHECK ((cost_minor IS NULL) = (currency IS NULL))
);
CREATE UNIQUE INDEX fixture_opening_movements_opening_key ON fixture_opening_movements(tenant_id,branch_id,location_id,sku_id) WHERE kind='OPENING';

CREATE TABLE fixture_stock_balances (
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  sku_id uuid NOT NULL,
  quantity numeric(24,8) NOT NULL CHECK (quantity >= 0 AND quantity <> 'NaN'::numeric),
  reserved numeric(24,8) NOT NULL DEFAULT 0 CHECK (reserved >= 0 AND reserved <= quantity AND reserved <> 'NaN'::numeric),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  referenced boolean NOT NULL DEFAULT false,
  PRIMARY KEY (tenant_id,branch_id,location_id,sku_id),
  FOREIGN KEY (tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,sku_id) REFERENCES fixture_import_entities(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE FUNCTION reject_import_history_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Import history is append-only' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER import_commit_audit_immutable BEFORE UPDATE OR DELETE ON import_commit_audit
  FOR EACH ROW EXECUTE FUNCTION reject_import_history_edit();
CREATE TRIGGER fixture_opening_movement_immutable BEFORE UPDATE OR DELETE ON fixture_opening_movements
  FOR EACH ROW EXECUTE FUNCTION reject_import_history_edit();
