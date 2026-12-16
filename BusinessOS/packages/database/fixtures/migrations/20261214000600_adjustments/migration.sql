BEGIN;
CREATE TABLE adjustments (
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  id uuid NOT NULL,
  maker_membership_id uuid NOT NULL,
  maker_user_id uuid NOT NULL,
  kind text NOT NULL,
  reason_code text NOT NULL,
  source_type text NOT NULL,
  source_ref text NOT NULL,
  reference text NOT NULL,
  status text NOT NULL,
  unit varchar(16) NOT NULL,
  scale smallint NOT NULL,
  quantity numeric(24,8) NOT NULL,
  policy_version integer NOT NULL,
  expected_stock_version integer NOT NULL,
  expected_quarantine_version integer NOT NULL,
  version integer NOT NULL,
  requires_review boolean NOT NULL,
  submitted_at timestamptz(6) NOT NULL,
  resolved_at timestamptz(6),
  original_movement_id uuid,
  original_adjustment_id uuid,
  quarantine_id uuid,
  replaces_id uuid,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,branch_id,location_id,variant_id,id),
  CHECK (scale BETWEEN 0 AND 8 AND quantity>0 AND quantity<>'NaN' AND quantity=trunc(quantity,scale)),
  CHECK (policy_version>0 AND expected_stock_version>=0 AND expected_quarantine_version>=0),
  CHECK ((kind='QUARANTINE' AND source_type='INCIDENT' AND reason_code IN ('DAMAGED','DEFECTIVE'))
    OR (kind='DAMAGED_INBOUND' AND source_type='INSPECTED_LINE' AND reason_code IN ('DAMAGED','DEFECTIVE'))
    OR (kind='WRITE_OFF' AND source_type='QUARANTINE' AND reason_code='UNUSABLE')
    OR (kind='CORRECTION' AND source_type IN ('MOVEMENT','DISPOSITION') AND reason_code='ENTRY_ERROR')),
  CHECK ((original_movement_id IS NOT NULL)=(source_type='MOVEMENT') AND
    (original_adjustment_id IS NOT NULL)=(source_type='DISPOSITION') AND (quarantine_id IS NOT NULL)=(kind='WRITE_OFF')),
  CHECK ((status='PENDING' AND requires_review AND version=1 AND resolved_at IS NULL) OR
    (resolved_at>=submitted_at AND resolved_at IS NOT NULL AND (
      (version=2 AND requires_review AND status IN ('REJECTED','POSTED','CANCELLED') AND (kind<>'QUARANTINE' OR status<>'CANCELLED'))
      OR (version=1 AND NOT requires_review AND kind='WRITE_OFF' AND status='POSTED'))))
);
CREATE TABLE adjustment_commands (
  tenant_id uuid NOT NULL,
  adjustment_id uuid NOT NULL,
  request_id uuid NOT NULL,
  event_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  action text NOT NULL,
  decision_reason text NOT NULL,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  resulting_version integer NOT NULL,
  committed_at timestamptz(6) NOT NULL,
  receipt jsonb NOT NULL,
  policy_version integer NOT NULL,
  maximum numeric(24,8),
  unit varchar(16) NOT NULL,
  PRIMARY KEY (tenant_id,adjustment_id,resulting_version),
  UNIQUE (tenant_id,key_digest),
  UNIQUE (event_id),
  CHECK (jsonb_typeof(receipt)='object' AND resulting_version IN (1,2)),
  CHECK (action IN ('SUBMIT','DIRECT','APPROVE','REJECT','CANCEL'))
);
CREATE TABLE quarantine_lots (
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  id uuid NOT NULL,
  intake_adjustment_id uuid NOT NULL,
  condition text NOT NULL,
  unit varchar(16) NOT NULL,
  scale smallint NOT NULL,
  received_at timestamptz(6) NOT NULL,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,branch_id,location_id,variant_id,id),
  UNIQUE (tenant_id,intake_adjustment_id),
  CHECK (condition IN ('DAMAGED','DEFECTIVE') AND scale BETWEEN 0 AND 8)
);
CREATE TABLE adjustment_entries (
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  id uuid NOT NULL,
  adjustment_id uuid NOT NULL,
  stock_movement_id uuid,
  quarantine_id uuid,
  reverses_entry_id uuid,
  disposition text NOT NULL,
  unit varchar(16) NOT NULL,
  scale smallint NOT NULL,
  signed_sellable numeric(24,8) NOT NULL,
  signed_quarantine numeric(24,8) NOT NULL,
  posted_at timestamptz(6) NOT NULL,
  occurred_at timestamptz(6) NOT NULL,
  position_sequence bigint NOT NULL,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,branch_id,location_id,variant_id,id),
  UNIQUE (tenant_id,adjustment_id),
  UNIQUE (tenant_id,variant_id,location_id,position_sequence),
  CHECK (position_sequence>0 AND scale BETWEEN 0 AND 8 AND signed_sellable<>'NaN' AND signed_quarantine<>'NaN'
    AND signed_sellable=trunc(signed_sellable,scale) AND signed_quarantine=trunc(signed_quarantine,scale)),
  CHECK ((stock_movement_id IS NOT NULL)=(signed_sellable<>0) AND (quarantine_id IS NOT NULL)=(signed_quarantine<>0)
    AND (signed_sellable<>0 OR signed_quarantine<>0))
);
CREATE INDEX adjustment_queue ON adjustments(tenant_id,branch_id,location_id,status,submitted_at DESC,id DESC);
CREATE INDEX adjustment_lot_replay ON adjustment_entries(tenant_id,quarantine_id,position_sequence);
CREATE INDEX adjustment_history ON adjustment_entries(tenant_id,branch_id,location_id,posted_at DESC,id DESC);
ALTER TABLE adjustments ADD CONSTRAINT adj_location FOREIGN KEY (tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustments ADD CONSTRAINT adj_item FOREIGN KEY (tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustments ADD CONSTRAINT adj_maker FOREIGN KEY (tenant_id,maker_membership_id,maker_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustment_commands ADD CONSTRAINT adj_actor FOREIGN KEY (tenant_id,actor_membership_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustment_commands ADD CONSTRAINT adj_request FOREIGN KEY (tenant_id,adjustment_id) REFERENCES adjustments(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustments ADD CONSTRAINT adj_prior FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,replaces_id) REFERENCES adjustments(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustments ADD CONSTRAINT adj_original FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,original_adjustment_id) REFERENCES adjustments(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustments ADD CONSTRAINT adj_manual FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,original_movement_id) REFERENCES stock_movements(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustments ADD CONSTRAINT adj_lot FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,quarantine_id) REFERENCES quarantine_lots(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE quarantine_lots ADD CONSTRAINT adj_intake FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,intake_adjustment_id) REFERENCES adjustments(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustment_entries ADD CONSTRAINT adj_posting FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,adjustment_id) REFERENCES adjustments(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustment_entries ADD CONSTRAINT adj_movement FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,stock_movement_id) REFERENCES stock_movements(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustment_entries ADD CONSTRAINT adj_quarantine FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,quarantine_id) REFERENCES quarantine_lots(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
ALTER TABLE adjustment_entries ADD CONSTRAINT adj_inverse FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,reverses_entry_id) REFERENCES adjustment_entries(tenant_id,branch_id,location_id,variant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT;
CREATE UNIQUE INDEX adjustment_active_source ON adjustments(tenant_id,source_type,source_ref) WHERE status IN ('PENDING','POSTED');
CREATE INDEX pending_damage ON adjustments(tenant_id,variant_id,location_id) WHERE status='PENDING' AND kind='QUARANTINE';
CREATE UNIQUE INDEX adjustment_leg ON adjustment_entries(tenant_id,stock_movement_id) WHERE stock_movement_id IS NOT NULL;
CREATE UNIQUE INDEX adjustment_inverse ON adjustment_entries(tenant_id,reverses_entry_id) WHERE reverses_entry_id IS NOT NULL;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM stock_movements WHERE reference LIKE 'ADJ/%') THEN
    RAISE EXCEPTION 'Review reserved adjustment references before migration';
  END IF;
END $$;

CREATE TRIGGER immutable_commands BEFORE UPDATE OR DELETE OR TRUNCATE ON adjustment_commands FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER immutable_entries BEFORE UPDATE OR DELETE OR TRUNCATE ON adjustment_entries FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER immutable_quarantine BEFORE UPDATE OR DELETE OR TRUNCATE ON quarantine_lots FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER retain_adjustments BEFORE DELETE OR TRUNCATE ON adjustments FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE FUNCTION guard_adjustment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND (OLD.status<>'PENDING' OR NEW.version<>2 OR
    (to_jsonb(NEW)-ARRAY['status','version','resolved_at']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['status','version','resolved_at'])) THEN RAISE EXCEPTION 'Immutable adjustment'; END IF;
  IF TG_OP='INSERT' AND (NEW.version<>1 OR EXISTS (
    SELECT 1 FROM catalog_variants WHERE tenant_id=NEW.tenant_id AND id=NEW.variant_id AND one_piece AND (NEW.quantity<>1 OR NEW.scale<>0)
  )) THEN RAISE EXCEPTION 'Invalid adjustment'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER adjustment_guard BEFORE INSERT OR UPDATE ON adjustments FOR EACH ROW EXECUTE FUNCTION guard_adjustment();

CREATE FUNCTION verify_adjustment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  a adjustments%ROWTYPE;
  c adjustment_commands%ROWTYPE;
  e adjustment_entries%ROWTYPE;
  target uuid;
BEGIN
  IF TG_TABLE_NAME='adjustments' THEN target:=NEW.id;
  ELSIF TG_TABLE_NAME='quarantine_lots' THEN target:=NEW.intake_adjustment_id;
  ELSE target:=NEW.adjustment_id; END IF;
  SELECT * INTO STRICT a FROM adjustments WHERE tenant_id=NEW.tenant_id AND id=target;
  SELECT * INTO STRICT c FROM adjustment_commands WHERE tenant_id=a.tenant_id AND adjustment_id=a.id AND resulting_version=a.version;
  IF c.action<>(CASE a.status WHEN 'PENDING' THEN 'SUBMIT' WHEN 'REJECTED' THEN 'REJECT' WHEN 'CANCELLED' THEN 'CANCEL'
       ELSE CASE WHEN a.requires_review THEN 'APPROVE' ELSE 'DIRECT' END END)
    OR c.unit<>a.unit OR (c.action IN ('APPROVE','REJECT') AND
      (c.actor_user_id=a.maker_user_id OR c.actor_membership_id=a.maker_membership_id OR c.maximum IS NULL OR c.maximum<a.quantity))
    OR (c.action IN ('SUBMIT','CANCEL','DIRECT') AND c.actor_user_id<>a.maker_user_id)
    OR (a.kind='QUARANTINE' AND a.status='REJECTED' AND c.decision_reason<>'REPORT_ERROR')
    OR NOT EXISTS (SELECT 1 FROM outbox_events WHERE event_id=c.event_id AND tenant_id=a.tenant_id AND aggregate_id=a.id AND aggregate_version=a.version)
    OR NOT EXISTS (SELECT 1 FROM audit_logs WHERE tenant_id=a.tenant_id AND resource_id=a.id AND source_version=a.version)
  THEN RAISE EXCEPTION 'Missing adjustment evidence'; END IF;
  SELECT * INTO e FROM adjustment_entries WHERE tenant_id=a.tenant_id AND adjustment_id=a.id;
  IF (a.status='POSTED')<>(e.id IS NOT NULL) OR (TG_TABLE_NAME='quarantine_lots' AND (a.kind NOT IN ('QUARANTINE','DAMAGED_INBOUND') OR e.quarantine_id IS NULL))
    THEN RAISE EXCEPTION 'Invalid adjustment posting'; END IF;
  IF e.id IS NULL THEN RETURN NULL; END IF;
  IF e.disposition<>a.kind OR e.unit<>a.unit OR e.scale<>a.scale
    OR (e.stock_movement_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE
      m.tenant_id=a.tenant_id AND m.id=e.stock_movement_id AND m.signed_quantity=e.signed_sellable AND m.unit=e.unit
      AND m.reference='ADJ/'||upper(a.id::text) AND m.user_id=c.actor_user_id))
    OR (a.kind IN ('QUARANTINE','DAMAGED_INBOUND') AND
      (e.signed_quarantine<>a.quantity OR e.signed_sellable<>(CASE WHEN a.kind='QUARANTINE' THEN -a.quantity ELSE 0 END)
      OR NOT EXISTS (SELECT 1 FROM quarantine_lots l WHERE l.tenant_id=a.tenant_id AND l.id=e.quarantine_id
        AND l.intake_adjustment_id=a.id AND l.condition=a.reason_code AND l.unit=a.unit)))
    OR (a.kind='WRITE_OFF' AND (e.signed_quarantine<>-a.quantity OR e.signed_sellable<>0 OR e.quarantine_id IS DISTINCT FROM a.quarantine_id))
    OR (a.source_type='DISPOSITION' AND NOT EXISTS (SELECT 1 FROM adjustment_entries o WHERE o.tenant_id=a.tenant_id
      AND o.id=e.reverses_entry_id AND o.adjustment_id=a.original_adjustment_id AND o.disposition<>'CORRECTION'
      AND o.quarantine_id=e.quarantine_id AND o.signed_sellable=-e.signed_sellable AND o.signed_quarantine=-e.signed_quarantine))
    OR (a.source_type='MOVEMENT' AND (e.signed_quarantine<>0 OR NOT EXISTS (SELECT 1 FROM stock_movements m WHERE
      m.tenant_id=a.tenant_id AND m.id=e.stock_movement_id AND m.reverses_id=a.original_movement_id AND abs(m.signed_quantity)=a.quantity)))
    OR (e.quarantine_id IS NOT NULL AND (SELECT sum(signed_quarantine) FROM adjustment_entries WHERE tenant_id=a.tenant_id AND quarantine_id=e.quarantine_id)<0)
    THEN RAISE EXCEPTION 'Invalid disposition legs'; END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER complete_request AFTER INSERT OR UPDATE ON adjustments DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_adjustment();
CREATE CONSTRAINT TRIGGER complete_entry AFTER INSERT ON adjustment_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_adjustment();
CREATE CONSTRAINT TRIGGER complete_lot AFTER INSERT ON quarantine_lots DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_adjustment();
CREATE CONSTRAINT TRIGGER complete_command AFTER INSERT ON adjustment_commands DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION verify_adjustment();

CREATE FUNCTION protect_adjusted_variant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.one_piece<>OLD.one_piece AND EXISTS (SELECT 1 FROM adjustments WHERE tenant_id=OLD.tenant_id AND variant_id=OLD.id))
    OR (NEW.status='ARCHIVED' AND NEW.status<>OLD.status AND
      (EXISTS (SELECT 1 FROM adjustments WHERE tenant_id=OLD.tenant_id AND variant_id=OLD.id AND status='PENDING')
      OR (SELECT sum(signed_quarantine) FROM adjustment_entries WHERE tenant_id=OLD.tenant_id AND variant_id=OLD.id)>0))
    THEN RAISE EXCEPTION 'Stock history exists' USING ERRCODE='P0305'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER adjusted_variant_guard BEFORE UPDATE ON catalog_variants FOR EACH ROW EXECUTE FUNCTION protect_adjusted_variant();
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_resource_kind_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_resource_kind_check CHECK (resource_kind IN
  ('BRANCH','LOCATION','REGISTER','ROLE_ASSIGNMENT','PROFILE_PROPOSAL','ONBOARDING','EMPLOYEE','IMPORT_COMMIT',
   'STOCK_MOVEMENT','AUDIT_EXPORT','SUPPORT_CASE','REPORT_JOB','PRIVACY_REQUEST','PRICE','PRICE_OVERRIDE','RESERVATION','ADJUSTMENT'));
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_reason_code_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_reason_code_check CHECK (reason_code IN
  ('CREATED','UPDATED','REMOVED','DEFAULT_CHANGED','ROLE_GRANTED','ROLE_REVOKED','RESPONSIBILITY_CHANGED',
   'INCORRECT_ASSIGNMENT','ACCESS_REMOVED','PROFILE_DECISION','WORKSPACE_ACTIVATED','EMPLOYMENT_ENDED',
   'INVITE_REPLACED','INVITATION_EVENT','IMPORT_APPROVED','IMPORT_ERROR','IMPORT_STATUS','SCOPED_EXPORT','AUTHORIZED_CASE',
   'EXPORT_STATUS','EXPORT_DOWNLOAD','PRIVACY_STATUS','RETENTION_ASSESSMENT','CANCELLED','TTL_EXPIRED','PAYMENT_FAILED','CONVERTED','DAMAGED','DEFECTIVE','UNUSABLE','ENTRY_ERROR','REPORT_ERROR','INVALID_SOURCE','WITHDRAWN'));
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
          IF value NOT IN ('"ACTIVE"','"ARCHIVED"','"SUSPENDED"','"DRAFT"','"TERMINATED"','"QUEUED"','"PENDING"','"ACCEPTED"','"POSTED"',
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
