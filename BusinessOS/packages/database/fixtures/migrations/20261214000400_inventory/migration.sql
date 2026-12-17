BEGIN;
CREATE TABLE stock_movements (
  tenant_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, location_id uuid NOT NULL,
  variant_id uuid NOT NULL, sku_snapshot varchar(48) NOT NULL,
  unit varchar(16) NOT NULL CHECK (unit ~ '^[A-Z][A-Z0-9_-]{0,15}$'),
  scale smallint NOT NULL CHECK (scale BETWEEN 0 AND 8), one_piece boolean NOT NULL,
  operation text NOT NULL CHECK (operation IN ('OPENING','RECEIPT','ISSUE','ADJUSTMENT')),
  signed_quantity numeric(24,8) NOT NULL, quantity_after numeric(24,8) NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  source_type text NOT NULL CHECK (source_type IN ('MANUAL','IMPORT')),
  source_id text NOT NULL, reference text NOT NULL, reason_code text NOT NULL,
  occurred_at timestamptz(6) NOT NULL, posted_at timestamptz(6) NOT NULL DEFAULT clock_timestamp(),
  membership_id uuid NOT NULL, user_id uuid NOT NULL, request_id uuid NOT NULL,
  key_digest text NOT NULL, fingerprint text NOT NULL, reverses_id uuid,
  import_id uuid, cost_minor bigint, currency text,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,branch_id,location_id,variant_id,id),
  UNIQUE (tenant_id,source_type,source_id,operation),
  UNIQUE (tenant_id,key_digest),
  UNIQUE (tenant_id,variant_id,location_id,version),
  FOREIGN KEY (tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,membership_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,reverses_id) REFERENCES stock_movements(tenant_id,branch_id,location_id,variant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (signed_quantity <> 'NaN' AND quantity_after <> 'NaN' AND signed_quantity <> 0 AND quantity_after >= 0),
  CHECK (signed_quantity=trunc(signed_quantity,scale) AND quantity_after=trunc(quantity_after,scale)),
  CHECK (NOT one_piece OR (scale=0 AND quantity_after<=1 AND abs(signed_quantity)=1)),
  CHECK (operation<>'OPENING' OR version=1),
  CHECK (operation='ADJUSTMENT' OR (operation='ISSUE')=(signed_quantity<0)),
  CHECK ((operation='ADJUSTMENT')=(reverses_id IS NOT NULL)),
  CHECK (reason_code=CASE WHEN operation='ADJUSTMENT' THEN 'ENTRY_ERROR' ELSE operation END),
  CHECK ((source_type='IMPORT')=(import_id IS NOT NULL)),
  CHECK (source_type='MANUAL' OR operation IN ('OPENING','ADJUSTMENT')),
  CHECK (cost_minor IS NULL OR (cost_minor>=0 AND currency IS NOT NULL AND import_id IS NOT NULL))
);
CREATE UNIQUE INDEX stock_single_open ON stock_movements(tenant_id,variant_id,location_id) WHERE operation='OPENING';
CREATE UNIQUE INDEX stock_single_inverse ON stock_movements(tenant_id,reverses_id) WHERE reverses_id IS NOT NULL;
CREATE INDEX stock_history ON stock_movements(tenant_id,branch_id,location_id,posted_at DESC,id DESC);
CREATE INDEX stock_by_variant ON stock_movements(tenant_id,branch_id,location_id,variant_id,posted_at DESC,id DESC);
CREATE INDEX stock_by_import ON stock_movements(tenant_id,import_id);

CREATE TABLE stock_balances (
  tenant_id uuid NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), branch_id uuid NOT NULL,
  location_id uuid NOT NULL, variant_id uuid NOT NULL, unit varchar(16) NOT NULL, scale smallint NOT NULL,
  on_hand numeric(24,8) NOT NULL CHECK (on_hand>=0 AND on_hand<>'NaN' AND on_hand=trunc(on_hand,scale)),
  version integer NOT NULL CHECK (version>0), last_movement_id uuid NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now(), updated_at timestamptz(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id), UNIQUE (tenant_id,variant_id,location_id),
  FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,last_movement_id)
    REFERENCES stock_movements(tenant_id,branch_id,location_id,variant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX stock_grid ON stock_balances(tenant_id,branch_id,location_id,variant_id);

CREATE FUNCTION protect_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Stock records require append-only posting';
END $$;
CREATE TRIGGER immutable_stock BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_movements
  FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER protected_balance BEFORE INSERT OR UPDATE OR DELETE OR TRUNCATE ON stock_balances
  FOR EACH STATEMENT WHEN (pg_trigger_depth()=0) EXECUTE FUNCTION protect_stock();

CREATE FUNCTION project_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reverses_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM stock_movements WHERE tenant_id=NEW.tenant_id AND id=NEW.reverses_id
      AND operation<>'ADJUSTMENT' AND source_type=NEW.source_type AND signed_quantity=-NEW.signed_quantity
  ) THEN RAISE EXCEPTION 'Invalid compensation'; END IF;
  IF NEW.version=1 AND NEW.quantity_after=NEW.signed_quantity THEN
    INSERT INTO stock_balances(tenant_id,branch_id,location_id,variant_id,unit,scale,on_hand,version,last_movement_id)
      VALUES(NEW.tenant_id,NEW.branch_id,NEW.location_id,NEW.variant_id,NEW.unit,NEW.scale,NEW.quantity_after,1,NEW.id);
  ELSE
    UPDATE stock_balances SET on_hand=NEW.quantity_after,version=NEW.version,last_movement_id=NEW.id,updated_at=NEW.posted_at
      WHERE tenant_id=NEW.tenant_id AND branch_id=NEW.branch_id AND location_id=NEW.location_id AND variant_id=NEW.variant_id
        AND version=NEW.version-1 AND unit=NEW.unit AND scale=NEW.scale AND on_hand+NEW.signed_quantity=NEW.quantity_after;
    IF NOT FOUND THEN RAISE EXCEPTION 'Stock projection conflict'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER post_stock AFTER INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION project_stock();

CREATE FUNCTION guard_stock_variant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.one_piece<>NEW.one_piece AND EXISTS (SELECT 1 FROM stock_movements WHERE tenant_id=OLD.tenant_id AND variant_id=OLD.id))
     OR (NEW.status='ARCHIVED' AND OLD.status<>NEW.status AND EXISTS (
       SELECT 1 FROM stock_balances WHERE tenant_id=OLD.tenant_id AND variant_id=OLD.id AND on_hand<>0))
  THEN RAISE EXCEPTION 'Stock history conflict' USING ERRCODE='P0305'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER catalog_stock_guard BEFORE UPDATE ON catalog_variants FOR EACH ROW EXECUTE FUNCTION guard_stock_variant();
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
COMMIT;
