BEGIN;
CREATE TABLE stock_monitors (
 tenant_id uuid NOT NULL, id uuid NOT NULL, branch_id uuid NOT NULL, location_id uuid NOT NULL, variant_id uuid NOT NULL,
 unit text NOT NULL, scale smallint NOT NULL CHECK(scale BETWEEN 0 AND 8),
 threshold numeric(24,8) CHECK(threshold>=0 AND threshold<>'NaN' AND threshold=trunc(threshold,scale)),
 state text NOT NULL CHECK(state IN ('OK','LOW','OPEN','INVESTIGATING')),
 version integer NOT NULL CHECK(version>0), snapshot jsonb NOT NULL, checked_at timestamptz(6) NOT NULL,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,location_id,variant_id),
 CONSTRAINT monitor_location FOREIGN KEY(tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CONSTRAINT monitor_item FOREIGN KEY(tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 CHECK(state<>'LOW' OR threshold IS NOT NULL),
 CHECK(jsonb_typeof(snapshot)='object' AND snapshot ?& ARRAY['reason','journal','onHand','reserved','allocated','available'])
);
CREATE INDEX monitor_filter ON stock_monitors(tenant_id,branch_id,location_id,state,variant_id);
CREATE INDEX monitor_hold ON stock_monitors(tenant_id,variant_id,state);
CREATE TABLE stock_monitor_facts (
 tenant_id uuid NOT NULL, monitor_id uuid NOT NULL, version integer NOT NULL,
 event_id uuid NOT NULL, request_id uuid NOT NULL, actor_id uuid, actor_user uuid, key_digest text, fingerprint text,
 action text NOT NULL CHECK(action IN ('SET','CLEAR','LOW','NORMAL','DRIFT','ACKNOWLEDGE','RECHECK')),
 receipt jsonb NOT NULL, occurred_at timestamptz(6) NOT NULL,
 PRIMARY KEY(tenant_id,monitor_id,version), UNIQUE(tenant_id,event_id), UNIQUE(tenant_id,key_digest),
 CONSTRAINT monitor_parent FOREIGN KEY(tenant_id,monitor_id) REFERENCES stock_monitors(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 CONSTRAINT monitor_actor FOREIGN KEY(tenant_id,actor_id,actor_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 CHECK((actor_id IS NULL)=(actor_user IS NULL) AND (actor_id IS NULL)=(key_digest IS NULL)
   AND (actor_id IS NULL)=(fingerprint IS NULL) AND (actor_id IS NULL)=(action IN ('LOW','NORMAL','DRIFT')))
);
CREATE TABLE stock_sweeps (
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
 id uuid NOT NULL UNIQUE, location_cursor uuid, variant_cursor uuid,
 generation integer NOT NULL DEFAULT 0, attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 due_at timestamptz(6) NOT NULL DEFAULT now(), completed_at timestamptz(6), exhausted_at timestamptz(6)
);
CREATE INDEX sweep_due ON stock_sweeps(exhausted_at,due_at,tenant_id);

CREATE TRIGGER monitor_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON stock_monitor_facts FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER monitor_retention BEFORE DELETE OR TRUNCATE ON stock_monitors FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE FUNCTION guard_monitor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF (NEW.tenant_id,NEW.id,NEW.branch_id,NEW.location_id,NEW.variant_id,NEW.unit,NEW.scale)
     IS DISTINCT FROM (OLD.tenant_id,OLD.id,OLD.branch_id,OLD.location_id,OLD.variant_id,OLD.unit,OLD.scale)
     OR NEW.version NOT IN (OLD.version,OLD.version+1) THEN RAISE EXCEPTION 'Invalid stock monitor change'; END IF;
   IF NEW.version=OLD.version THEN
     IF NEW.state<>OLD.state OR NEW.threshold IS DISTINCT FROM OLD.threshold THEN RAISE EXCEPTION 'Unversioned monitor transition'; END IF;
     RETURN NULL;
   END IF;
 ELSIF NEW.version<>1 THEN RAISE EXCEPTION 'Invalid stock monitor version'; END IF;
 IF NOT EXISTS(SELECT FROM stock_monitor_facts f JOIN outbox_events o ON o.event_id=f.event_id AND o.tenant_id=f.tenant_id
   JOIN audit_logs a ON a.tenant_id=f.tenant_id AND a.source_id=f.monitor_id AND a.source_version=f.version AND a.source_domain='STOCK'
   WHERE f.tenant_id=NEW.tenant_id AND f.monitor_id=NEW.id AND f.version=NEW.version
    AND a.resource_kind='STOCK_MONITOR' AND a.branch_id=NEW.branch_id AND a.request_id=f.request_id::text
    AND a.action='MONITOR_'||f.action AND o.consumer='monitor-verification' AND o.aggregate_type='STOCK_MONITOR'
    AND o.aggregate_version=f.version AND o.aggregate_id=NEW.id AND o.branch_id=NEW.branch_id
    AND f.receipt->>'state'=NEW.state AND o.correlation_id=f.request_id
    AND (TG_OP='INSERT' OR OLD.state NOT IN ('OPEN','INVESTIGATING') OR NEW.state IN ('OPEN','INVESTIGATING') OR f.action='RECHECK'))
 THEN RAISE EXCEPTION 'Missing monitor evidence'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER monitor_guard AFTER INSERT OR UPDATE ON stock_monitors
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION guard_monitor();
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_resource_kind_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_resource_kind_check CHECK(resource_kind IN
  ('BRANCH','LOCATION','REGISTER','ROLE_ASSIGNMENT','PROFILE_PROPOSAL','ONBOARDING','EMPLOYEE','IMPORT_COMMIT',
   'STOCK_MOVEMENT','AUDIT_EXPORT','SUPPORT_CASE','REPORT_JOB','PRIVACY_REQUEST','PRICE','PRICE_OVERRIDE','RESERVATION','ADJUSTMENT','STOCK_COUNT','STOCK_TRANSFER','STOCK_MONITOR'));

COMMIT;
