CREATE TABLE report_jobs (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  requester_membership_id uuid NOT NULL,
  requester_user_id uuid NOT NULL,
  requester_session_id uuid NOT NULL,
  workspace_revision varchar(64) NOT NULL,
  dataset varchar(16) NOT NULL CHECK (dataset IN ('CATALOG','OPENING_STOCK','CUSTOMERS')),
  format varchar(4) NOT NULL CHECK (format IN ('CSV','JSON')),
  branch_id uuid,
  idempotency_key varchar(128) NOT NULL,
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  request_id uuid NOT NULL,
  schema_version smallint NOT NULL DEFAULT 1 CHECK (schema_version=1),
  status varchar(12) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','RUNNING','READY','FAILED','CANCELLED','EXPIRED')),
  version int NOT NULL DEFAULT 1 CHECK (version>0),
  generation int NOT NULL DEFAULT 0 CHECK (generation>=0),
  attempts int NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_until timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  snapshot_at timestamptz,
  expires_at timestamptz,
  row_count int CHECK (row_count BETWEEN 0 AND 1000),
  byte_count int CHECK (byte_count BETWEEN 1 AND 524288),
  payload bytea CHECK (octet_length(payload)<=700000),
  key_version smallint CHECK (key_version=1),
  error_code varchar(32) CHECK (error_code IN ('EXPORT_LIMIT_EXCEEDED','EXPORT_ACCESS_CHANGED','EXPORT_UNAVAILABLE')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,requester_membership_id,requester_session_id,idempotency_key),
  FOREIGN KEY (tenant_id,requester_membership_id,requester_user_id)
    REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (requester_session_id,requester_user_id)
    REFERENCES sessions(id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id) REFERENCES audit_branch_refs(tenant_id,branch_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((dataset='OPENING_STOCK')=(branch_id IS NOT NULL)),
  CHECK ((status='RUNNING')=(lease_until IS NOT NULL)),
  CHECK ((status IN ('READY','FAILED','CANCELLED','EXPIRED'))=(finished_at IS NOT NULL)),
  CHECK ((status='FAILED')=(error_code IS NOT NULL)),
  CHECK ((status='READY')=(payload IS NOT NULL) AND (payload IS NULL)=(key_version IS NULL)),
  CHECK (status<>'READY' OR (expires_at IS NOT NULL AND snapshot_at IS NOT NULL AND row_count IS NOT NULL AND byte_count IS NOT NULL))
);
CREATE UNIQUE INDEX report_jobs_active_tenant_idx ON report_jobs(tenant_id) WHERE status IN ('QUEUED','RUNNING');
CREATE INDEX report_jobs_timeline_idx ON report_jobs(tenant_id,requester_membership_id,created_at DESC,id DESC);
CREATE INDEX report_jobs_due_idx ON report_jobs(status,due_at,tenant_id,id);
CREATE INDEX report_jobs_lease_idx ON report_jobs(status,lease_until);
CREATE INDEX report_jobs_expiry_idx ON report_jobs(status,expires_at);
CREATE INDEX fixture_import_entities_export_idx ON fixture_import_entities(tenant_id,namespace,id);
CREATE INDEX fixture_opening_movements_export_idx ON fixture_opening_movements(tenant_id,branch_id,id);

CREATE TABLE report_download_grants (
  tenant_id uuid NOT NULL,
  job_id uuid NOT NULL,
  generation smallint NOT NULL CHECK (generation BETWEEN 1 AND 5),
  nonce uuid NOT NULL,
  key_digest char(64) NOT NULL CHECK (key_digest ~ '^[0-9a-f]{64}$'),
  workspace_revision varchar(64) NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  PRIMARY KEY (tenant_id,job_id,generation),
  UNIQUE (tenant_id,job_id,key_digest),
  FOREIGN KEY (tenant_id,job_id) REFERENCES report_jobs(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (expires_at>issued_at AND (consumed_at IS NULL OR consumed_at<expires_at))
);

CREATE TABLE privacy_requests (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  requester_membership_id uuid NOT NULL,
  requester_user_id uuid NOT NULL,
  type varchar(20) NOT NULL CHECK (type IN ('ACCESS','CORRECTION','ERASURE','WORKSPACE_CLOSURE')),
  customer_id uuid,
  status varchar(24) NOT NULL DEFAULT 'AWAITING_VERIFICATION'
    CHECK (status IN ('AWAITING_VERIFICATION','AWAITING_POLICY','RETENTION_HOLD','WITHDRAWN','CLOSED_NO_ACTION')),
  version int NOT NULL DEFAULT 1 CHECK (version>0),
  idempotency_key varchar(128) NOT NULL,
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  decision_code varchar(24) CHECK (decision_code IN ('VERIFICATION_REQUIRED','POLICY_REQUIRED','ACTIVE_RETENTION_HOLD','NO_ACTION')),
  policy_revision int CHECK (policy_revision>0),
  assessed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,requester_membership_id,idempotency_key),
  FOREIGN KEY (tenant_id,requester_membership_id,requester_user_id)
    REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((type='WORKSPACE_CLOSURE')=(customer_id IS NULL)),
  CHECK ((assessed_at IS NULL)=(policy_revision IS NULL) AND (assessed_at IS NULL)=(decision_code IS NULL)),
  CHECK (status<>'RETENTION_HOLD' OR decision_code='ACTIVE_RETENTION_HOLD')
);
CREATE INDEX privacy_requests_timeline_idx ON privacy_requests(tenant_id,requester_membership_id,created_at DESC,id DESC);
CREATE INDEX privacy_requests_open_idx ON privacy_requests(tenant_id,status,created_at);
REVOKE ALL ON report_jobs,report_download_grants,privacy_requests FROM PUBLIC;

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_resource_kind_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_resource_kind_check CHECK (resource_kind IN
  ('BRANCH','LOCATION','REGISTER','ROLE_ASSIGNMENT','PROFILE_PROPOSAL','ONBOARDING','EMPLOYEE','IMPORT_COMMIT',
   'STOCK_MOVEMENT','AUDIT_EXPORT','SUPPORT_CASE','REPORT_JOB','PRIVACY_REQUEST'));

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_source_domain_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_source_domain_check CHECK (source_domain IN
  ('BRANCH','ROLE','PROFILE','ONBOARDING','EMPLOYEE','IMPORT','STOCK','EXPORT','SUPPORT','REPORT','PRIVACY'));

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_reason_code_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_reason_code_check CHECK (reason_code IN
  ('CREATED','UPDATED','REMOVED','DEFAULT_CHANGED','ROLE_GRANTED','ROLE_REVOKED','RESPONSIBILITY_CHANGED',
   'INCORRECT_ASSIGNMENT','ACCESS_REMOVED','PROFILE_DECISION','WORKSPACE_ACTIVATED','EMPLOYMENT_ENDED',
   'INVITE_REPLACED','INVITATION_EVENT','IMPORT_APPROVED','IMPORT_ERROR','IMPORT_STATUS','SCOPED_EXPORT','AUTHORIZED_CASE',
   'EXPORT_STATUS','EXPORT_DOWNLOAD','PRIVACY_STATUS','RETENTION_ASSESSMENT'));

CREATE OR REPLACE FUNCTION valid_audit_changes(entries jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS $$
DECLARE
  entry jsonb;
  field text;
  value jsonb;
  seen text[] := ARRAY[]::text[];
BEGIN
  IF jsonb_typeof(entries) <> 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(entries) > 12 OR octet_length(entries::text) > 4096 THEN RETURN false; END IF;
  FOR entry IN SELECT * FROM jsonb_array_elements(entries) LOOP
    IF jsonb_typeof(entry) <> 'object' OR NOT (entry ?& ARRAY['field','before','after'])
      OR (entry - ARRAY['field','before','after']) <> '{}'::jsonb THEN RETURN false; END IF;
    field := entry->>'field';
    IF field IS NULL OR field=ANY(seen) THEN RETURN false; END IF;
    seen := array_append(seen,field);
    FOREACH value IN ARRAY ARRAY[entry->'before',entry->'after'] LOOP
      IF value = 'null'::jsonb THEN CONTINUE; END IF;
      CASE field
        WHEN 'version' THEN
          IF jsonb_typeof(value)<>'number' OR value::text !~ '^[1-9][0-9]{0,15}$'
            OR value::text::numeric>9007199254740991 THEN RETURN false; END IF;
        WHEN 'status' THEN
          IF value NOT IN ('"ACTIVE"','"ARCHIVED"','"SUSPENDED"','"DRAFT"','"TERMINATED"','"QUEUED"','"PENDING"','"ACCEPTED"',
            '"REJECTED"','"PUBLISHED"','"WITHDRAWN"','"CANCELLED"','"REVOKED"','"FAILED_NEEDS_REVIEW"','"FAILED_RETRYABLE"',
            '"PREPARING"','"COMMITTED"','"COMMITTED_WITH_EXCLUSIONS"','"REVERSED"','"RUNNING"','"READY"','"FAILED"','"EXPIRED"',
            '"AWAITING_VERIFICATION"','"AWAITING_POLICY"','"RETENTION_HOLD"','"CLOSED_NO_ACTION"') THEN RETURN false; END IF;
        WHEN 'isDefault', 'hoursConfigured', 'labelChanged', 'expiresConfigured' THEN
          IF jsonb_typeof(value)<>'boolean' THEN RETURN false; END IF;
        WHEN 'locationKind' THEN
          IF value NOT IN ('"WAREHOUSE"','"IN_STORE"') THEN RETURN false; END IF;
        WHEN 'role' THEN
          IF value NOT IN ('"CASHIER_SALES"','"BRANCH_MANAGER_STOCK"') THEN RETURN false; END IF;
        WHEN 'quantity' THEN
          IF jsonb_typeof(value)<>'string' OR (value #>> '{}') !~ '^-?(0|[1-9][0-9]{0,15})(\.[0-9]{1,8})?$' THEN RETURN false; END IF;
        WHEN 'unit' THEN
          IF jsonb_typeof(value)<>'string' OR (value #>> '{}') !~ '^[A-Z][A-Z0-9_-]{0,15}$' THEN RETURN false; END IF;
        WHEN 'movementKind' THEN
          IF value NOT IN ('"OPENING"','"REVERSAL"') THEN RETURN false; END IF;
        WHEN 'primaryLocation', 'fulfillmentLocation', 'stockLocation' THEN
          IF jsonb_typeof(value)<>'string' OR (value #>> '{}') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN RETURN false; END IF;
        ELSE RETURN false;
      END CASE;
    END LOOP;
    IF field NOT IN ('version','status','isDefault','hoursConfigured','labelChanged','expiresConfigured','locationKind','role',
      'quantity','unit','movementKind','primaryLocation','fulfillmentLocation','stockLocation') THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$$;
