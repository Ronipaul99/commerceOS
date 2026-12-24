BEGIN;
DO $$ BEGIN
 IF EXISTS(SELECT FROM stock_movements WHERE upper(reference) LIKE 'TRF/%') THEN RAISE EXCEPTION 'Transfer reference collision'; END IF;
END $$;
CREATE TABLE stock_transfers (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  route_id uuid NOT NULL,
  source_branch_id uuid NOT NULL,
  destination_branch_id uuid NOT NULL,
  source_location_id uuid NOT NULL,
  destination_location_id uuid NOT NULL,
  requester_id uuid NOT NULL,
  requester_user uuid NOT NULL,
  state text NOT NULL,
  policy_version integer NOT NULL,
  version integer NOT NULL,
  created_at timestamptz(6) NOT NULL,
  updated_at timestamptz(6) NOT NULL,
  finalized_at timestamptz(6),
  CONSTRAINT transfer_source FOREIGN KEY (tenant_id,source_branch_id,source_location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT transfer_destination FOREIGN KEY (tenant_id,destination_branch_id,destination_location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT transfer_maker FOREIGN KEY (tenant_id,requester_id,requester_user) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,id),
  CHECK(source_branch_id<>destination_branch_id),
  CHECK(version>0 AND policy_version>0),
  CHECK(state IN ('REQUESTED','APPROVED','PICKED','IN_TRANSIT','EXCEPTION','RECEIVED','CANCELLED')),
  CHECK((state IN ('RECEIVED','CANCELLED'))=(finalized_at IS NOT NULL))
);
CREATE INDEX transfer_from ON stock_transfers(tenant_id,source_branch_id,state,updated_at,id);
CREATE INDEX transfer_to ON stock_transfers(tenant_id,destination_branch_id,state,updated_at,id);
CREATE INDEX transfer_queue ON stock_transfers(tenant_id,route_id,updated_at,id);
CREATE TABLE transfer_lines (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  sku_snapshot text NOT NULL,
  unit text NOT NULL,
  scale smallint NOT NULL,
  one_piece boolean NOT NULL,
  requested numeric(24,8) NOT NULL,
  CONSTRAINT transfer_doc FOREIGN KEY (tenant_id,transfer_id) REFERENCES stock_transfers(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT transfer_item FOREIGN KEY (tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,transfer_id,variant_id),
  UNIQUE(tenant_id,transfer_id,id,variant_id),
  CHECK(requested>0 AND requested<>'NaN' AND scale BETWEEN 0 AND 8 AND requested=trunc(requested,scale)),
  CHECK(NOT one_piece OR (scale=0 AND requested=1))
);
CREATE INDEX transfer_sku ON transfer_lines(tenant_id,variant_id,transfer_id);
CREATE TABLE transfer_commands (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  event_id uuid NOT NULL,
  action text NOT NULL,
  reason text NOT NULL,
  delivery_ref text,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  prior_version integer NOT NULL,
  resulting_version integer NOT NULL,
  receipt jsonb NOT NULL,
  occurred_at timestamptz(6) NOT NULL,
  CONSTRAINT transfer_parent FOREIGN KEY (tenant_id,transfer_id) REFERENCES stock_transfers(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT transfer_actor FOREIGN KEY (tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,transfer_id,id),
  UNIQUE(tenant_id,key_digest),
  UNIQUE(tenant_id,event_id),
  UNIQUE(tenant_id,transfer_id,resulting_version),
  UNIQUE(tenant_id,transfer_id,delivery_ref),
  CHECK(prior_version>=0 AND resulting_version=prior_version+1),
  CHECK(action IN ('REQUEST','APPROVE','PICK','DISPATCH','RECEIVE','CANCEL','EXCEPTION','RESOLVE')),
  CHECK((action='RECEIVE')=(delivery_ref IS NOT NULL) AND delivery_ref IS DISTINCT FROM '')
);
CREATE TABLE transfer_entries (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  transfer_id uuid NOT NULL,
  line_id uuid NOT NULL,
  command_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  variant_id uuid NOT NULL,
  movement_id uuid,
  kind text NOT NULL,
  quantity numeric(24,8) NOT NULL,
  CONSTRAINT transfer_line FOREIGN KEY (tenant_id,transfer_id,line_id,variant_id) REFERENCES transfer_lines(tenant_id,transfer_id,id,variant_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT transfer_cmd FOREIGN KEY (tenant_id,transfer_id,command_id) REFERENCES transfer_commands(tenant_id,transfer_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT transfer_leg FOREIGN KEY (tenant_id,branch_id,location_id,variant_id,movement_id) REFERENCES stock_movements(tenant_id,branch_id,location_id,variant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT transfer_position FOREIGN KEY (tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,command_id,line_id,kind),
  UNIQUE(tenant_id,movement_id),
  CHECK(quantity>0 AND quantity<>'NaN'),
  CHECK(kind IN ('OUT','ACCEPTED','DAMAGED','MISSING') AND (kind IN ('OUT','ACCEPTED'))=(movement_id IS NOT NULL))
);
CREATE INDEX transfer_custody ON transfer_entries(tenant_id,line_id,kind);
CREATE INDEX transfer_by_item ON transfer_entries(tenant_id,variant_id,transfer_id);
ALTER TABLE audit_logs DROP CONSTRAINT audit_logs_resource_kind_check;
ALTER TABLE audit_logs ADD CONSTRAINT audit_logs_resource_kind_check CHECK(resource_kind IN
  ('BRANCH','LOCATION','REGISTER','ROLE_ASSIGNMENT','PROFILE_PROPOSAL','ONBOARDING','EMPLOYEE','IMPORT_COMMIT',
   'STOCK_MOVEMENT','AUDIT_EXPORT','SUPPORT_CASE','REPORT_JOB','PRIVACY_REQUEST','PRICE','PRICE_OVERRIDE','RESERVATION','ADJUSTMENT','STOCK_COUNT','STOCK_TRANSFER'));

CREATE UNIQUE INDEX transfer_single_entry ON transfer_entries(tenant_id,line_id,kind) WHERE kind IN ('OUT','MISSING');
CREATE TRIGGER transfer_immutable BEFORE DELETE OR TRUNCATE ON stock_transfers FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER line_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON transfer_lines FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER entry_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON transfer_entries FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();
CREATE TRIGGER command_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON transfer_commands FOR EACH STATEMENT EXECUTE FUNCTION protect_stock();

CREATE FUNCTION transfer_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.state='REQUESTED' AND NEW.version=1 THEN RETURN NEW; END IF;
 ELSIF OLD.finalized_at IS NULL AND NEW.version=OLD.version+1 AND
   to_jsonb(OLD)-ARRAY['state','version','updated_at','finalized_at']=to_jsonb(NEW)-ARRAY['state','version','updated_at','finalized_at'] AND
   (CASE OLD.state WHEN 'REQUESTED' THEN NEW.state IN ('CANCELLED','APPROVED')
    WHEN 'APPROVED' THEN NEW.state IN ('CANCELLED','PICKED')
    WHEN 'PICKED' THEN NEW.state IN ('CANCELLED','IN_TRANSIT')
    WHEN 'IN_TRANSIT' THEN NEW.state IN ('IN_TRANSIT','EXCEPTION','RECEIVED')
    WHEN 'EXCEPTION' THEN NEW.state IN ('EXCEPTION','RECEIVED') ELSE false END)
 THEN RETURN NEW; END IF;
 RAISE EXCEPTION 'Invalid transfer transition';
END $$;
CREATE TRIGGER transfer_transition BEFORE INSERT OR UPDATE ON stock_transfers FOR EACH ROW EXECUTE FUNCTION transfer_transition();

CREATE FUNCTION transfer_evidence(t uuid, k uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT FROM transfer_commands c JOIN stock_transfers h ON h.tenant_id=t AND h.id=c.transfer_id
  JOIN outbox_events o ON o.tenant_id=t AND o.event_id=c.event_id
  JOIN audit_logs a ON a.tenant_id=t AND a.resource_id=h.id AND a.resource_kind='STOCK_TRANSFER'
   AND a.source_version=c.resulting_version AND a.action='TRANSFER_'||c.action AND a.request_id=c.request_id::text
  WHERE c.tenant_id=t AND c.id=k AND o.aggregate_type='STOCK_TRANSFER' AND o.aggregate_id=h.id
    AND o.causation_id=c.id AND o.correlation_id=c.request_id AND o.consumer='transfer-verification'
    AND o.branch_id=a.branch_id AND o.branch_id=CASE WHEN c.action IN ('RECEIVE','EXCEPTION','RESOLVE') THEN h.destination_branch_id ELSE h.source_branch_id END
    AND o.aggregate_version=c.resulting_version AND o.schema_version=1
    AND o.event_type='inventory.transfer_'||CASE c.action WHEN 'REQUEST' THEN 'requested' WHEN 'APPROVE' THEN 'approved'
      WHEN 'PICK' THEN 'picked' WHEN 'DISPATCH' THEN 'dispatched' WHEN 'CANCEL' THEN 'cancelled'
      WHEN 'RECEIVE' THEN 'received' WHEN 'RESOLVE' THEN 'resolved' ELSE 'exception' END
    AND o.payload=jsonb_build_object('transferId',h.id,'action',c.action,'state',c.receipt->>'state','version',c.resulting_version)
    AND c.receipt @> jsonb_build_object('transferId',h.id,'commandId',c.id,'version',c.resulting_version));
$$;

CREATE FUNCTION transfer_valid() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c transfer_commands; done boolean; damage boolean;
BEGIN
 SELECT * INTO STRICT c FROM transfer_commands WHERE tenant_id=NEW.tenant_id AND transfer_id=NEW.id AND resulting_version=NEW.version;
 IF c.action IN ('RECEIVE','EXCEPTION') AND EXISTS(SELECT FROM transfer_commands prior
   WHERE prior.tenant_id=c.tenant_id AND prior.transfer_id=c.transfer_id AND prior.action='DISPATCH' AND prior.user_id=c.user_id)
 OR c.action='RESOLVE' AND EXISTS(SELECT FROM transfer_commands prior
   WHERE prior.tenant_id=c.tenant_id AND prior.transfer_id=c.transfer_id AND prior.action IN ('RECEIVE','EXCEPTION') AND prior.user_id=c.user_id)
 THEN RAISE EXCEPTION 'Custody separation required'; END IF;
 IF NOT transfer_evidence(NEW.tenant_id,c.id) OR (c.receipt->>'state') IS DISTINCT FROM NEW.state OR
   NOT (CASE c.action
    WHEN 'REQUEST' THEN NEW.version=1 AND NEW.requester_user=c.user_id
    WHEN 'APPROVE' THEN NEW.state='APPROVED' AND NEW.requester_user<>c.user_id
    WHEN 'PICK' THEN NEW.state='PICKED'
    WHEN 'DISPATCH' THEN OLD.state='PICKED' AND NEW.state='IN_TRANSIT'
    WHEN 'CANCEL' THEN NEW.state='CANCELLED'
    WHEN 'EXCEPTION' THEN NEW.state='EXCEPTION'
    WHEN 'RESOLVE' THEN OLD.state='EXCEPTION' AND NEW.state='RECEIVED' AND NEW.requester_user<>c.user_id
    ELSE OLD.state IN ('IN_TRANSIT','EXCEPTION') AND (OLD.state<>'EXCEPTION' OR NEW.state='EXCEPTION') END)
 THEN RAISE EXCEPTION 'Transfer evidence mismatch'; END IF;
 IF (c.action IN ('DISPATCH','RECEIVE','EXCEPTION'))<>EXISTS(SELECT FROM transfer_entries WHERE tenant_id=c.tenant_id AND command_id=c.id)
 THEN RAISE EXCEPTION 'Missing transfer entries'; END IF;
 SELECT bool_and(l.requested=coalesce(e.arrived,0)),bool_or(e.damaged) INTO done,damage
 FROM transfer_lines l LEFT JOIN LATERAL (
   SELECT sum(quantity) FILTER(WHERE kind IN ('ACCEPTED','DAMAGED')) arrived,bool_or(kind='DAMAGED') damaged
   FROM transfer_entries WHERE tenant_id=l.tenant_id AND line_id=l.id) e ON true
 WHERE l.tenant_id=c.tenant_id AND l.transfer_id=NEW.id;
 IF done IS NULL OR (NEW.state='RECEIVED' AND NOT done) OR (NEW.state='IN_TRANSIT' AND (done OR damage))
   OR EXISTS(SELECT FROM transfer_lines l LEFT JOIN transfer_entries e ON e.tenant_id=l.tenant_id AND e.line_id=l.id
     WHERE l.tenant_id=c.tenant_id AND l.transfer_id=NEW.id GROUP BY l.tenant_id,l.id
     HAVING sum(e.quantity) FILTER(WHERE kind IN ('ACCEPTED','DAMAGED'))>l.requested
       OR (NEW.state IN ('IN_TRANSIT','RECEIVED','EXCEPTION') AND count(*) FILTER(WHERE kind='OUT')<>1))
 THEN RAISE EXCEPTION 'Invalid transfer totals'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER transfer_valid AFTER INSERT OR UPDATE ON stock_transfers DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION transfer_valid();

CREATE FUNCTION transfer_link() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE h stock_transfers; c transfer_commands; l transfer_lines;
BEGIN
 SELECT * INTO STRICT h FROM stock_transfers WHERE tenant_id=NEW.tenant_id AND id=NEW.transfer_id FOR UPDATE;
 IF TG_TABLE_NAME='transfer_lines' THEN
   IF h.version<>1 OR EXISTS(SELECT FROM transfer_commands WHERE tenant_id=h.tenant_id AND transfer_id=h.id)
   THEN RAISE EXCEPTION 'Frozen transfer'; END IF;
 ELSIF TG_TABLE_NAME='transfer_commands' THEN
   IF NEW.resulting_version<>h.version THEN RAISE EXCEPTION 'Invalid command version'; END IF;
 ELSE
   SELECT * INTO STRICT c FROM transfer_commands WHERE tenant_id=h.tenant_id AND id=NEW.command_id AND transfer_id=h.id AND xmin=pg_current_xact_id()::xid;
   SELECT * INTO STRICT l FROM transfer_lines WHERE tenant_id=h.tenant_id AND id=NEW.line_id AND transfer_id=h.id;
   IF c.resulting_version<>h.version OR NEW.quantity<>trunc(NEW.quantity,l.scale) OR NEW.quantity>l.requested
    OR (NEW.kind='MISSING' AND NEW.quantity>l.requested-coalesce((SELECT sum(quantity) FROM transfer_entries
       WHERE tenant_id=h.tenant_id AND line_id=l.id AND kind IN ('ACCEPTED','DAMAGED')),0))
    OR (NEW.kind='OUT' AND (NEW.quantity<>l.requested OR NEW.location_id<>h.source_location_id OR c.action<>'DISPATCH'))
    OR (NEW.kind<>'OUT' AND (NEW.location_id<>h.destination_location_id OR c.action<>CASE WHEN NEW.kind='MISSING' THEN 'EXCEPTION' ELSE 'RECEIVE' END))
    OR (NEW.movement_id IS NOT NULL AND NOT EXISTS(SELECT FROM stock_movements m WHERE m.tenant_id=h.tenant_id AND m.id=NEW.movement_id
      AND m.reference='TRF/'||upper(NEW.id::text) AND m.unit=l.unit AND m.scale=l.scale AND m.sku_snapshot=l.sku_snapshot
      AND m.one_piece=l.one_piece AND m.request_id=c.request_id AND m.user_id=c.user_id AND m.membership_id=c.member_id
      AND m.operation=CASE WHEN NEW.kind='OUT' THEN 'ISSUE' ELSE 'RECEIPT' END
      AND m.signed_quantity=CASE WHEN NEW.kind='OUT' THEN -NEW.quantity ELSE NEW.quantity END))
   THEN RAISE EXCEPTION 'Invalid transfer entry'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transfer_line_lock BEFORE INSERT ON transfer_lines FOR EACH ROW EXECUTE FUNCTION transfer_link();
CREATE TRIGGER transfer_command_lock BEFORE INSERT ON transfer_commands FOR EACH ROW EXECUTE FUNCTION transfer_link();
CREATE TRIGGER transfer_entry_lock BEFORE INSERT ON transfer_entries FOR EACH ROW EXECUTE FUNCTION transfer_link();
CREATE FUNCTION transfer_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF (upper(NEW.reference) LIKE 'TRF/%' AND NOT EXISTS(SELECT FROM transfer_entries WHERE tenant_id=NEW.tenant_id AND movement_id=NEW.id))
 OR (NEW.reverses_id IS NOT NULL AND EXISTS(SELECT FROM transfer_entries WHERE tenant_id=NEW.tenant_id AND movement_id=NEW.reverses_id))
 THEN RAISE EXCEPTION 'Invalid transfer movement'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER transfer_guard AFTER INSERT ON stock_movements DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION transfer_guard();
CREATE FUNCTION protect_transfer_route() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT FROM stock_transfers h JOIN transfer_lines l ON l.tenant_id=h.tenant_id AND l.transfer_id=h.id
  JOIN catalog_variants v ON v.tenant_id=l.tenant_id AND v.id=l.variant_id
  WHERE h.tenant_id=OLD.tenant_id AND h.state IN ('PICKED','IN_TRANSIT','EXCEPTION')
  AND CASE TG_TABLE_NAME WHEN 'branches' THEN OLD.id IN(h.source_branch_id,h.destination_branch_id)
   WHEN 'catalog_variants' THEN OLD.id=v.id ELSE OLD.id=v.product_id END)
 THEN RAISE EXCEPTION 'Transfer custody active'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER transfer_branch_guard BEFORE UPDATE OF status ON branches FOR EACH ROW WHEN(NEW.status<>OLD.status) EXECUTE FUNCTION protect_transfer_route();
CREATE TRIGGER transfer_item_guard BEFORE UPDATE ON catalog_variants FOR EACH ROW WHEN(NEW.status<>OLD.status OR NEW.normalized_sku<>OLD.normalized_sku OR NEW.one_piece<>OLD.one_piece) EXECUTE FUNCTION protect_transfer_route();
CREATE TRIGGER transfer_product_guard BEFORE UPDATE OF status ON catalog_products FOR EACH ROW WHEN(NEW.status<>OLD.status) EXECUTE FUNCTION protect_transfer_route();
COMMIT;
