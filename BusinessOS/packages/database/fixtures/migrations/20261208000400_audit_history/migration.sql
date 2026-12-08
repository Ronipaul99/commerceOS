-- Audit branch references survive deletion of a branch from the active directory.
CREATE TABLE audit_branch_refs (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  branch_id uuid NOT NULL,
  PRIMARY KEY (tenant_id,branch_id)
);

CREATE FUNCTION valid_audit_changes(entries jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS $$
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
            '"PREPARING"','"COMMITTED"','"COMMITTED_WITH_EXCLUSIONS"','"REVERSED"') THEN RETURN false; END IF;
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

CREATE TABLE audit_logs (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  id uuid NOT NULL,
  branch_id uuid,
  category varchar(12) NOT NULL CHECK (category IN ('SETTINGS','ACCESS','INVENTORY','AUDIT')),
  action varchar(40) NOT NULL CHECK (action ~ '^[A-Z][A-Z_]{2,39}$'),
  resource_kind varchar(24) NOT NULL CHECK (resource_kind IN ('BRANCH','LOCATION','REGISTER','ROLE_ASSIGNMENT','PROFILE_PROPOSAL',
    'ONBOARDING','EMPLOYEE','IMPORT_COMMIT','STOCK_MOVEMENT','AUDIT_EXPORT','SUPPORT_CASE')),
  resource_id uuid NOT NULL,
  related_kind varchar(24) CHECK (related_kind IN ('BRANCH','MEMBERSHIP','PROFILE_PROPOSAL','INVITATION','IMPORT_COMMIT','STOCK_MOVEMENT')),
  related_id uuid,
  actor_kind varchar(12) NOT NULL CHECK (actor_kind IN ('MEMBER','SYSTEM','SUPPORT')),
  actor_member_id uuid,
  actor_user_id uuid,
  operator_ref uuid,
  support_case_ref uuid,
  reason_code varchar(32) NOT NULL CHECK (reason_code IN ('CREATED','UPDATED','REMOVED','DEFAULT_CHANGED','ROLE_GRANTED','ROLE_REVOKED',
    'RESPONSIBILITY_CHANGED','INCORRECT_ASSIGNMENT','ACCESS_REMOVED','PROFILE_DECISION','WORKSPACE_ACTIVATED','EMPLOYMENT_ENDED',
    'INVITE_REPLACED','INVITATION_EVENT','IMPORT_APPROVED','IMPORT_ERROR','IMPORT_STATUS','SCOPED_EXPORT','AUTHORIZED_CASE')),
  request_id varchar(64) NOT NULL CHECK (request_id ~ '^[0-9a-f-]{36}$|^[0-9a-f]{64}$'),
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  schema_version smallint NOT NULL DEFAULT 1 CHECK (schema_version=1),
  changes jsonb NOT NULL CHECK (valid_audit_changes(changes)),
  source_domain varchar(20) NOT NULL CHECK (source_domain IN ('BRANCH','ROLE','PROFILE','ONBOARDING','EMPLOYEE','IMPORT','STOCK','EXPORT','SUPPORT')),
  source_id uuid NOT NULL,
  source_version int NOT NULL CHECK (source_version>0),
  source_ordinal smallint NOT NULL DEFAULT 0 CHECK (source_ordinal>=0),
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,source_domain,source_id,source_version,source_ordinal),
  FOREIGN KEY (tenant_id,branch_id) REFERENCES audit_branch_refs(tenant_id,branch_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,actor_member_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((related_kind IS NULL) = (related_id IS NULL)),
  CHECK ((actor_kind='MEMBER' AND actor_member_id IS NOT NULL AND actor_user_id IS NOT NULL AND operator_ref IS NULL AND support_case_ref IS NULL)
    OR (actor_kind='SYSTEM' AND actor_member_id IS NULL AND actor_user_id IS NULL AND operator_ref IS NULL AND support_case_ref IS NULL)
    OR (actor_kind='SUPPORT' AND actor_member_id IS NULL AND actor_user_id IS NULL AND operator_ref IS NOT NULL AND support_case_ref IS NOT NULL))
);
CREATE INDEX audit_logs_tenant_timeline_idx ON audit_logs(tenant_id,occurred_at DESC,id DESC);
CREATE INDEX audit_logs_branch_timeline_idx ON audit_logs(tenant_id,branch_id,occurred_at DESC,id DESC);
CREATE INDEX audit_logs_category_timeline_idx ON audit_logs(tenant_id,category,occurred_at DESC,id DESC);

CREATE TABLE audit_exports (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  session_id uuid NOT NULL,
  workspace_revision varchar(64) NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  filter_digest char(64) NOT NULL CHECK (filter_digest ~ '^[0-9a-f]{64}$'),
  branch_id uuid,
  row_count int NOT NULL CHECK (row_count BETWEEN 0 AND 500),
  payload bytea CHECK (octet_length(payload) <= 175000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,member_id,session_id,idempotency_key),
  FOREIGN KEY (tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (session_id,user_id) REFERENCES sessions(id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id) REFERENCES audit_branch_refs(tenant_id,branch_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (expires_at > created_at AND (redeemed_at IS NULL OR payload IS NULL))
);
CREATE INDEX audit_exports_expiry_idx ON audit_exports(tenant_id,expires_at);
REVOKE ALL ON audit_branch_refs,audit_logs,audit_exports FROM PUBLIC;

CREATE FUNCTION reject_audit_history_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit history is append-only' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER audit_logs_immutable_rows BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION reject_audit_history_edit();
CREATE TRIGGER audit_logs_immutable_truncate BEFORE TRUNCATE ON audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_history_edit();
CREATE TRIGGER audit_branch_refs_immutable_rows BEFORE UPDATE OR DELETE ON audit_branch_refs
  FOR EACH ROW EXECUTE FUNCTION reject_audit_history_edit();
CREATE TRIGGER audit_branch_refs_immutable_truncate BEFORE TRUNCATE ON audit_branch_refs
  FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_history_edit();
