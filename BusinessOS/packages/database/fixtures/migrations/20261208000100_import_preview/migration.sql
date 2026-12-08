CREATE TABLE import_jobs (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  branch_id uuid,
  kind varchar(16) NOT NULL CHECK (kind IN ('PRODUCTS','VARIANTS','OPENING_STOCK','CUSTOMERS','SUPPLIERS')),
  format varchar(4) NOT NULL CHECK (format IN ('CSV','XLSX')),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 4194304),
  digest char(64) CHECK (digest ~ '^[0-9a-f]{64}$'),
  status varchar(16) NOT NULL CHECK (status IN ('AWAITING_UPLOAD','QUARANTINED','MAPPING_READY','QUEUED','RUNNING','READY','REJECTED','FAILED','CANCELLED','EXPIRED')),
  version integer NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 999999999),
  columns jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(columns) = 'array' AND jsonb_array_length(columns) <= 32),
  mapping_version integer CHECK (mapping_version > 0),
  counts jsonb,
  error_code varchar(32),
  generation integer NOT NULL DEFAULT 0 CHECK (generation >= 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  due_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,actor_membership_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id) REFERENCES branches(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((kind = 'OPENING_STOCK') = (branch_id IS NOT NULL)),
  CHECK ((status = 'READY') = (counts IS NOT NULL)),
  CHECK ((status = 'RUNNING') = (lease_until IS NOT NULL)),
  CHECK (status NOT IN ('QUEUED','READY') OR mapping_version IS NOT NULL)
);
CREATE INDEX import_jobs_dispatch_idx ON import_jobs(status,due_at,tenant_id,id);
CREATE INDEX import_jobs_lease_idx ON import_jobs(status,lease_until);
CREATE INDEX import_jobs_quota_idx ON import_jobs(tenant_id,expires_at);

CREATE TABLE import_mappings (
  tenant_id uuid NOT NULL,
  job_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  mapping jsonb NOT NULL CHECK (jsonb_typeof(mapping) = 'array' AND jsonb_array_length(mapping) BETWEEN 1 AND 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,job_id,version),
  FOREIGN KEY (tenant_id,job_id) REFERENCES import_jobs(tenant_id,id) ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE TABLE import_rows (
  tenant_id uuid NOT NULL,
  job_id uuid NOT NULL,
  mapping_version integer NOT NULL,
  row_number integer NOT NULL CHECK (row_number BETWEEN 2 AND 10001),
  status varchar(8) NOT NULL CHECK (status IN ('ACCEPTED','WARNING','REJECTED')),
  display_values jsonb NOT NULL CHECK (jsonb_typeof(display_values) = 'object'),
  issues jsonb NOT NULL CHECK (jsonb_typeof(issues) = 'array'),
  PRIMARY KEY (tenant_id,job_id,mapping_version,row_number),
  FOREIGN KEY (tenant_id,job_id,mapping_version) REFERENCES import_mappings(tenant_id,job_id,version) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX import_rows_status_idx ON import_rows(tenant_id,job_id,mapping_version,status,row_number);

CREATE TABLE import_commands (
  tenant_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  job_id uuid NOT NULL,
  PRIMARY KEY (tenant_id,actor_membership_id,idempotency_key),
  FOREIGN KEY (tenant_id,job_id) REFERENCES import_jobs(tenant_id,id) ON DELETE CASCADE ON UPDATE RESTRICT
);
