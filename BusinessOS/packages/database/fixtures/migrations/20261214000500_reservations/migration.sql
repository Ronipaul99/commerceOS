BEGIN;
CREATE TABLE reservations (
  tenant_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, location_id uuid NOT NULL,
  variant_id uuid NOT NULL, maker_membership_id uuid NOT NULL, maker_user_id uuid NOT NULL,
  source_type text NOT NULL CHECK (source_type IN ('SOCIAL','ORDER','POS','API')), source_id uuid NOT NULL,
  unit varchar(16) NOT NULL CHECK (unit ~ '^[A-Z][A-Z0-9_-]{0,15}$'),
  scale smallint NOT NULL CHECK (scale BETWEEN 0 AND 8),
  quantity numeric(24,8) NOT NULL CHECK (quantity>0 AND quantity<>'NaN' AND quantity=trunc(quantity,scale)),
  state text NOT NULL CHECK (state IN ('ACTIVE','RELEASED','EXPIRED','CONSUMED')),
  version integer NOT NULL, policy_version integer NOT NULL CHECK (policy_version>0),
  ttl_seconds integer NOT NULL CHECK (ttl_seconds>0),
  created_at timestamptz(6) NOT NULL, expires_at timestamptz(6) NOT NULL, updated_at timestamptz(6) NOT NULL,
  terminal_at timestamptz(6), terminal_reason text, allocation_line_id uuid,
  expiry_attempts integer NOT NULL DEFAULT 0 CHECK (expiry_attempts BETWEEN 0 AND 5),
  expiry_generation integer NOT NULL DEFAULT 0 CHECK (expiry_generation>=0),
  next_attempt_at timestamptz(6) NOT NULL, exhausted_at timestamptz(6),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,source_type,source_id),
  FOREIGN KEY (tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,variant_id,location_id) REFERENCES stock_balances(tenant_id,variant_id,location_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,maker_membership_id,maker_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (expires_at=created_at+ttl_seconds*interval '1 second' AND expires_at>created_at),
  CHECK ((state='CONSUMED')=(allocation_line_id IS NOT NULL)),
  CHECK ((state='ACTIVE' AND version=1 AND terminal_at IS NULL AND terminal_reason IS NULL AND updated_at=created_at)
    OR (version=2 AND terminal_at IS NOT NULL AND terminal_reason IS NOT NULL AND updated_at=terminal_at AND terminal_at>=created_at AND (
      (state='EXPIRED' AND terminal_reason='TTL_EXPIRED' AND terminal_at>=expires_at)
      OR (state='RELEASED' AND terminal_reason IN ('CANCELLED','PAYMENT_FAILED') AND terminal_at<expires_at)
      OR (state='CONSUMED' AND terminal_reason='CONVERTED' AND terminal_at<expires_at))))
);
CREATE UNIQUE INDEX reservation_allocation ON reservations(tenant_id,allocation_line_id) WHERE allocation_line_id IS NOT NULL;
CREATE INDEX reservation_position ON reservations(tenant_id,variant_id,location_id,state,expires_at);
CREATE INDEX reservation_due ON reservations(expires_at,tenant_id,id) WHERE state='ACTIVE' AND exhausted_at IS NULL;
CREATE INDEX reservation_history ON reservations(tenant_id,branch_id,location_id,created_at DESC,id DESC);

CREATE TABLE reservation_commands (
  tenant_id uuid NOT NULL, reservation_id uuid NOT NULL, request_id uuid NOT NULL, event_id uuid NOT NULL UNIQUE,
  actor_kind text NOT NULL CHECK (actor_kind IN ('MEMBER','SYSTEM')), membership_id uuid, user_id uuid,
  operation text NOT NULL, version integer NOT NULL, key_digest text NOT NULL, fingerprint text NOT NULL,
  committed_at timestamptz(6) NOT NULL, receipt jsonb NOT NULL CHECK (jsonb_typeof(receipt)='object'),
  PRIMARY KEY (tenant_id,reservation_id,version), UNIQUE (tenant_id,key_digest),
  FOREIGN KEY (tenant_id,reservation_id) REFERENCES reservations(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,membership_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((actor_kind='MEMBER')=(membership_id IS NOT NULL) AND (user_id IS NULL)=(membership_id IS NULL)),
  CHECK ((version=1 AND operation='ACTIVE') OR (version=2 AND operation IN ('RELEASED','EXPIRED','CONSUMED')))
);
CREATE FUNCTION guard_reservation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NOT EXISTS (
      SELECT 1 FROM stock_balances b JOIN catalog_variants v ON v.tenant_id=b.tenant_id AND v.id=b.variant_id
      WHERE b.tenant_id=NEW.tenant_id AND b.branch_id=NEW.branch_id AND b.location_id=NEW.location_id
        AND b.variant_id=NEW.variant_id AND b.unit=NEW.unit AND b.scale=NEW.scale
        AND (NOT v.one_piece OR (NEW.scale=0 AND NEW.quantity=1))
      FOR UPDATE OF b
    ) THEN RAISE EXCEPTION 'Incompatible stock position'; END IF;
    IF NEW.state<>'ACTIVE' THEN RAISE EXCEPTION 'Invalid initial reservation'; END IF;
  ELSIF OLD.state<>'ACTIVE' OR
    (to_jsonb(NEW)-ARRAY['state','version','updated_at','terminal_at','terminal_reason','allocation_line_id',
      'expiry_attempts','expiry_generation','next_attempt_at','exhausted_at']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['state','version','updated_at','terminal_at','terminal_reason','allocation_line_id',
      'expiry_attempts','expiry_generation','next_attempt_at','exhausted_at'])
  THEN RAISE EXCEPTION 'Immutable reservation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_guard BEFORE INSERT OR UPDATE ON reservations FOR EACH ROW EXECUTE FUNCTION guard_reservation();
CREATE TRIGGER reservation_retention BEFORE DELETE OR TRUNCATE ON reservations FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER immutable_reservation_commands BEFORE UPDATE OR DELETE OR TRUNCATE ON reservation_commands FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_resource_kind_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_resource_kind_check CHECK (resource_kind IN
  ('BRANCH','LOCATION','REGISTER','ROLE_ASSIGNMENT','PROFILE_PROPOSAL','ONBOARDING','EMPLOYEE','IMPORT_COMMIT',
   'STOCK_MOVEMENT','AUDIT_EXPORT','SUPPORT_CASE','REPORT_JOB','PRIVACY_REQUEST','PRICE','PRICE_OVERRIDE','RESERVATION'));
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_reason_code_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_reason_code_check CHECK (reason_code IN
  ('CREATED','UPDATED','REMOVED','DEFAULT_CHANGED','ROLE_GRANTED','ROLE_REVOKED','RESPONSIBILITY_CHANGED',
   'INCORRECT_ASSIGNMENT','ACCESS_REMOVED','PROFILE_DECISION','WORKSPACE_ACTIVATED','EMPLOYMENT_ENDED',
   'INVITE_REPLACED','INVITATION_EVENT','IMPORT_APPROVED','IMPORT_ERROR','IMPORT_STATUS','SCOPED_EXPORT','AUTHORIZED_CASE',
   'EXPORT_STATUS','EXPORT_DOWNLOAD','PRIVACY_STATUS','RETENTION_ASSESSMENT','CANCELLED','TTL_EXPIRED','PAYMENT_FAILED','CONVERTED'));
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
          IF value NOT IN ('"OPENING"','"REVERSAL"','"RECEIPT"','"ISSUE"','"ADJUSTMENT"') THEN RETURN false; END IF;
        WHEN 'deadline' THEN
          IF jsonb_typeof(value)<>'string' OR (value #>> '{}') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$' THEN RETURN false; END IF;
        WHEN 'holdState' THEN
          IF value NOT IN ('"ACTIVE"','"RELEASED"','"EXPIRED"','"CONSUMED"') THEN RETURN false; END IF;
        WHEN 'reservationSource','primaryLocation', 'fulfillmentLocation', 'stockLocation' THEN
          IF jsonb_typeof(value)<>'string' OR (value #>> '{}') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$' THEN RETURN false; END IF;
        ELSE RETURN false;
      END CASE;
    END LOOP;
    IF field NOT IN ('version','status','isDefault','hoursConfigured','labelChanged','expiresConfigured','locationKind','role',
      'quantity','unit','movementKind','reservationSource','deadline','holdState','primaryLocation','fulfillmentLocation','stockLocation') THEN RETURN false; END IF;
  END LOOP;
  RETURN true;
END;
$$;
COMMIT;
