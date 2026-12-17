BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM stock_movements WHERE upper(reference) LIKE 'COUNT/%') THEN
    RAISE EXCEPTION 'Stock reference collides with count namespace';
  END IF;
END $$;

CREATE TABLE stock_counts (
  tenant_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, location_id uuid NOT NULL,
  mode text NOT NULL CHECK(mode IN ('FULL','CYCLE')),
  state text NOT NULL CHECK(state IN ('OPEN','SECOND_COUNT','IN_REVIEW','NEEDS_RECOUNT','POSTED','CANCELLED')),
  round integer NOT NULL CHECK(round>0), version integer NOT NULL CHECK(version>0),
  policy_version integer NOT NULL CHECK(policy_version>0),
  creator_id uuid NOT NULL, creator_user uuid NOT NULL,
  counter_id uuid NOT NULL, counter_user uuid NOT NULL, verifier_id uuid, verifier_user uuid,
  created_at timestamptz(6) NOT NULL, updated_at timestamptz(6) NOT NULL, finalized_at timestamptz(6),
  PRIMARY KEY (tenant_id,id), UNIQUE (tenant_id,branch_id,location_id,id),
  CONSTRAINT count_location FOREIGN KEY (tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT count_creator FOREIGN KEY (tenant_id,creator_id,creator_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT count_counter FOREIGN KEY (tenant_id,counter_id,counter_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT count_verifier FOREIGN KEY (tenant_id,verifier_id,verifier_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((verifier_id IS NULL)=(verifier_user IS NULL) AND creator_user<>counter_user AND verifier_user IS DISTINCT FROM creator_user
    AND verifier_user IS DISTINCT FROM counter_user AND (state NOT IN ('SECOND_COUNT','NEEDS_RECOUNT') OR verifier_id IS NOT NULL)),
  CHECK ((state IN ('POSTED','CANCELLED'))=(finalized_at IS NOT NULL))
);
CREATE UNIQUE INDEX count_open_location ON stock_counts(tenant_id,location_id) WHERE finalized_at IS NULL;
CREATE INDEX count_queue ON stock_counts(tenant_id,branch_id,location_id,updated_at DESC,id DESC);
CREATE INDEX count_counter_queue ON stock_counts(tenant_id,counter_id,updated_at DESC,id DESC);
CREATE INDEX count_verifier_queue ON stock_counts(tenant_id,verifier_id,updated_at DESC,id DESC);

CREATE TABLE stock_count_lines (
  tenant_id uuid NOT NULL, id uuid NOT NULL, count_id uuid NOT NULL, round integer NOT NULL CHECK(round>0),
  branch_id uuid NOT NULL, location_id uuid NOT NULL, variant_id uuid NOT NULL,
  sku text NOT NULL, unit varchar(16) NOT NULL CHECK(unit ~ '^[A-Z][A-Z0-9_-]{0,15}$'),
  scale smallint NOT NULL CHECK(scale BETWEEN 0 AND 8), one_piece boolean NOT NULL,
  expected numeric(24,8) NOT NULL, stock_version integer NOT NULL CHECK(stock_version>=0),
  quarantine_version integer NOT NULL CHECK(quarantine_version>=0), snapshot_at timestamptz(6) NOT NULL,
  counted numeric(24,8), counted_at timestamptz(6), verified numeric(24,8), verified_at timestamptz(6),
  movement_id uuid,
  PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,count_id,round,variant_id), UNIQUE(tenant_id,movement_id),
  CONSTRAINT count_line_session FOREIGN KEY (tenant_id,branch_id,location_id,count_id)
    REFERENCES stock_counts(tenant_id,branch_id,location_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT count_line_item FOREIGN KEY (tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT count_line_movement FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,movement_id)
    REFERENCES stock_movements(tenant_id,branch_id,location_id,variant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK(expected>=0 AND expected<>'NaN' AND expected=trunc(expected,scale)),
  CHECK(counted IS NULL OR counted>=0 AND counted<>'NaN' AND counted=trunc(counted,scale)),
  CHECK(verified IS NULL OR verified>=0 AND verified<>'NaN' AND verified=trunc(verified,scale)),
  CHECK(NOT one_piece OR (scale=0 AND expected<=1 AND coalesce(counted,0)<=1 AND coalesce(verified,0)<=1)),
  CHECK((counted IS NULL)=(counted_at IS NULL) AND (verified IS NULL)=(verified_at IS NULL))
);

CREATE TABLE stock_count_commands (
  tenant_id uuid NOT NULL, count_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
  round integer NOT NULL CHECK(round>0), request_id uuid NOT NULL, event_id uuid UNIQUE,
  actor_id uuid NOT NULL, actor_user uuid NOT NULL, action text NOT NULL CHECK(action IN ('START','SAVE','SUBMIT','RECOUNT','POST','CANCEL')),
  reason text NOT NULL CHECK(reason IN ('CREATED','UPDATED','CANCELLED','STOCK_CHANGED','ROSTER_CHANGED','TALLY_MISMATCH','COUNT_ERROR','COUNT_CANCELLED','ASSIGNMENT_UNAVAILABLE')),
  key_digest text NOT NULL, fingerprint text NOT NULL, committed_at timestamptz(6) NOT NULL, receipt jsonb NOT NULL,
  PRIMARY KEY(tenant_id,count_id,version), UNIQUE(tenant_id,key_digest),
  CONSTRAINT count_command_session FOREIGN KEY(tenant_id,count_id) REFERENCES stock_counts(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT count_command_actor FOREIGN KEY(tenant_id,actor_id,actor_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK(jsonb_typeof(receipt)='object' AND (action='SAVE')=(event_id IS NULL))
);
CREATE UNIQUE INDEX count_post_once ON stock_count_commands(tenant_id,count_id) WHERE action='POST';

CREATE FUNCTION guard_count() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.state='OPEN' AND NEW.round=1 AND NEW.version=1 THEN RETURN NEW; END IF;
  ELSIF OLD.finalized_at IS NULL AND NEW.version=OLD.version+1
    AND (to_jsonb(NEW)-ARRAY['state','round','version','policy_version','updated_at','finalized_at'])=
        (to_jsonb(OLD)-ARRAY['state','round','version','policy_version','updated_at','finalized_at'])
    AND ((NEW.round=OLD.round AND NEW.policy_version=OLD.policy_version AND (
      NEW.state='CANCELLED' OR (OLD.state='OPEN' AND NEW.state IN ('OPEN','SECOND_COUNT','IN_REVIEW'))
      OR (OLD.state='SECOND_COUNT' AND NEW.state IN ('SECOND_COUNT','IN_REVIEW','NEEDS_RECOUNT'))
      OR (OLD.state='IN_REVIEW' AND NEW.state='POSTED')))
      OR (NEW.round=OLD.round+1 AND NEW.state='OPEN' AND OLD.state IN ('IN_REVIEW','NEEDS_RECOUNT')))
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Invalid count transition';
END $$;
CREATE TRIGGER count_guard BEFORE INSERT OR UPDATE ON stock_counts FOR EACH ROW EXECUTE FUNCTION guard_count();

CREATE FUNCTION guard_count_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE session_state text; session_round integer;
BEGIN
  SELECT state,round INTO session_state,session_round FROM stock_counts
    WHERE tenant_id=NEW.tenant_id AND id=NEW.count_id FOR UPDATE;
  IF NOT FOUND OR session_round<>NEW.round THEN RAISE EXCEPTION 'Inactive count round'; END IF;
  IF TG_OP='INSERT' THEN
    IF session_state='OPEN' AND NEW.counted IS NULL AND NEW.verified IS NULL AND NEW.movement_id IS NULL THEN RETURN NEW; END IF;
  ELSIF session_state='OPEN' AND (to_jsonb(NEW)-ARRAY['counted','counted_at'])=(to_jsonb(OLD)-ARRAY['counted','counted_at'])
    OR session_state='SECOND_COUNT' AND (to_jsonb(NEW)-ARRAY['verified','verified_at'])=(to_jsonb(OLD)-ARRAY['verified','verified_at'])
    OR session_state='IN_REVIEW' AND OLD.movement_id IS NULL AND NEW.movement_id IS NOT NULL
      AND (to_jsonb(NEW)-'movement_id')=(to_jsonb(OLD)-'movement_id')
  THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Immutable count line';
END $$;
CREATE TRIGGER count_line_guard BEFORE INSERT OR UPDATE ON stock_count_lines FOR EACH ROW EXECUTE FUNCTION guard_count_line();
CREATE TRIGGER count_retention BEFORE DELETE OR TRUNCATE ON stock_counts FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER count_line_retention BEFORE DELETE OR TRUNCATE ON stock_count_lines FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER count_command_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_count_commands FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_resource_kind_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_resource_kind_check CHECK(resource_kind IN
  ('BRANCH','LOCATION','REGISTER','ROLE_ASSIGNMENT','PROFILE_PROPOSAL','ONBOARDING','EMPLOYEE','IMPORT_COMMIT',
   'STOCK_MOVEMENT','AUDIT_EXPORT','SUPPORT_CASE','REPORT_JOB','PRIVACY_REQUEST','PRICE','PRICE_OVERRIDE','RESERVATION','ADJUSTMENT','STOCK_COUNT'));

ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_reason_code_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_reason_code_check CHECK (reason_code IN
  ('CREATED','UPDATED','REMOVED','DEFAULT_CHANGED','ROLE_GRANTED','ROLE_REVOKED','RESPONSIBILITY_CHANGED',
   'INCORRECT_ASSIGNMENT','ACCESS_REMOVED','PROFILE_DECISION','WORKSPACE_ACTIVATED','EMPLOYMENT_ENDED',
   'INVITE_REPLACED','INVITATION_EVENT','IMPORT_APPROVED','IMPORT_ERROR','IMPORT_STATUS','SCOPED_EXPORT','AUTHORIZED_CASE',
   'EXPORT_STATUS','EXPORT_DOWNLOAD','PRIVACY_STATUS','RETENTION_ASSESSMENT','CANCELLED','TTL_EXPIRED','PAYMENT_FAILED','CONVERTED','DAMAGED','DEFECTIVE','UNUSABLE','ENTRY_ERROR','REPORT_ERROR','INVALID_SOURCE','WITHDRAWN','STOCK_CHANGED','ROSTER_CHANGED','TALLY_MISMATCH','COUNT_ERROR','COUNT_CANCELLED','ASSIGNMENT_UNAVAILABLE'));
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
          IF value NOT IN ('"ACTIVE"','"ARCHIVED"','"SUSPENDED"','"DRAFT"','"TERMINATED"','"QUEUED"','"PENDING"','"ACCEPTED"','"POSTED"','"OPEN"','"SECOND_COUNT"','"IN_REVIEW"','"NEEDS_RECOUNT"',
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

CREATE FUNCTION count_movement_valid(tenant uuid, session uuid, round_no integer) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM stock_count_lines WHERE tenant_id=tenant AND count_id=session AND round=round_no)
    AND NOT EXISTS (SELECT 1 FROM stock_count_lines l
      JOIN stock_counts s ON s.tenant_id=l.tenant_id AND s.id=l.count_id
      LEFT JOIN stock_movements m ON m.tenant_id=l.tenant_id AND m.id=l.movement_id
      WHERE l.tenant_id=tenant AND l.count_id=session AND l.round=round_no AND (
        l.counted IS NULL OR (s.verifier_id IS NOT NULL AND l.verified IS DISTINCT FROM l.counted)
        OR (CASE WHEN l.counted=l.expected THEN l.movement_id IS NOT NULL ELSE
          m.id IS NULL OR m.version<>l.stock_version+1 OR m.unit<>l.unit OR m.scale<>l.scale
          OR m.quantity_after<>l.counted OR m.signed_quantity<>l.counted-l.expected
          OR m.source_type<>'MANUAL' OR m.operation NOT IN ('RECEIPT','ISSUE')
          OR m.reference<>'COUNT/'||upper(l.id::text) OR m.source_id<>m.reference END)
      ));
$$;

CREATE FUNCTION count_evidence_valid(tenant uuid, session uuid, revision integer) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS(SELECT 1 FROM stock_count_commands c JOIN stock_counts s ON s.tenant_id=c.tenant_id AND s.id=c.count_id
    WHERE c.tenant_id=tenant AND c.count_id=session AND c.version=revision
      AND (c.action<>'POST' OR (s.state='POSTED' AND s.round=c.round AND c.actor_user NOT IN (s.creator_user,s.counter_user)
        AND c.actor_user IS DISTINCT FROM s.verifier_user AND count_movement_valid(tenant,session,c.round)
        AND NOT EXISTS(SELECT 1 FROM stock_count_lines l JOIN stock_movements m ON m.tenant_id=l.tenant_id AND m.id=l.movement_id
          WHERE l.tenant_id=tenant AND l.count_id=session AND l.round=c.round AND
            (m.request_id<>c.request_id OR m.membership_id<>c.actor_id OR m.user_id<>c.actor_user))))
      AND (c.event_id IS NULL OR (
        EXISTS(SELECT 1 FROM audit_logs a WHERE a.tenant_id=tenant AND a.branch_id=s.branch_id AND a.resource_kind='STOCK_COUNT'
          AND a.resource_id=session AND a.source_version=revision AND a.request_id=c.request_id::text
          AND a.action='COUNT_'||c.action)
        AND EXISTS(SELECT 1 FROM outbox_events e WHERE e.tenant_id=tenant AND e.event_id=c.event_id AND e.branch_id=s.branch_id
          AND e.schema_version=1 AND e.aggregate_id=session AND e.aggregate_version=revision
          AND e.causation_id=session AND e.correlation_id=c.request_id AND e.consumer='count-verification'
          AND e.aggregate_type='STOCK_COUNT' AND e.event_type='inventory.count_'||lower(c.action)
          AND e.payload=jsonb_build_object('countId',session,'round',c.round,'state',c.receipt->>'state'))
      )));
$$;

CREATE FUNCTION enforce_count_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT count_evidence_valid(NEW.tenant_id,NEW.id,NEW.version) THEN RAISE EXCEPTION 'Missing or invalid count evidence'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER count_evidence AFTER INSERT OR UPDATE ON stock_counts
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_count_evidence();

CREATE FUNCTION enforce_count_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF upper(NEW.reference) LIKE 'COUNT/%' AND NOT EXISTS(
    SELECT 1 FROM stock_count_lines l JOIN stock_counts s ON s.tenant_id=l.tenant_id AND s.id=l.count_id AND s.round=l.round
    WHERE l.tenant_id=NEW.tenant_id AND l.movement_id=NEW.id AND s.state='POSTED'
      AND count_evidence_valid(s.tenant_id,s.id,s.version)
  ) THEN RAISE EXCEPTION 'Unlinked count movement'; END IF;
  IF NEW.reverses_id IS NOT NULL AND EXISTS(SELECT 1 FROM stock_count_lines WHERE tenant_id=NEW.tenant_id AND movement_id=NEW.reverses_id)
    THEN RAISE EXCEPTION 'Count movement requires a new count'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER count_stock_evidence AFTER INSERT ON stock_movements
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION enforce_count_movement();
COMMIT;
