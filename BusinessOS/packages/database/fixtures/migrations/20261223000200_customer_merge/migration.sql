BEGIN;
CREATE UNIQUE INDEX customers_tenant_id_branch_id_id_key ON customers(tenant_id,branch_id,id);

CREATE TABLE customer_contact_proofs (
  tenant_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  proof_id uuid NOT NULL,
  profile_version integer NOT NULL,
  kind text NOT NULL,
  lookup text NOT NULL,
  verified_at timestamptz NOT NULL,
  revoked_at timestamptz,
  FOREIGN KEY(tenant_id,customer_id,profile_version) REFERENCES customer_events(tenant_id,customer_id,version) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,proof_id),
  CHECK (profile_version>0),
  CHECK (kind IN ('PHONE','EMAIL')),
  CHECK (revoked_at IS NULL OR revoked_at>=verified_at)
);
CREATE INDEX customer_proof_lookup ON customer_contact_proofs(tenant_id,kind,lookup,customer_id,profile_version);

CREATE TABLE customer_merge_links (
  tenant_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  id uuid NOT NULL,
  source_id uuid NOT NULL,
  target_id uuid NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  event_id uuid NOT NULL,
  source_version integer NOT NULL,
  target_version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  confidence text NOT NULL,
  reason_code text NOT NULL,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  preview_digest text NOT NULL,
  match_kinds text[] NOT NULL,
  corroborated boolean NOT NULL,
  FOREIGN KEY(tenant_id,branch_id,source_id) REFERENCES customers(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,branch_id,target_id) REFERENCES customers(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,source_id),
  UNIQUE(tenant_id,member_id,key_digest),
  UNIQUE(tenant_id,event_id),
  CHECK (source_id<>target_id AND source_version>0 AND target_version>0),
  CHECK (reason_code IN ('DUPLICATE_ENTRY','CUSTOMER_CONFIRMED')),
  CHECK ((confidence='LIMITED' AND match_kinds=ARRAY['PHONE'] AND corroborated)
    OR (confidence='SINGLE_CHANNEL' AND match_kinds=ARRAY['EMAIL'])
    OR (confidence='MULTI_CHANNEL' AND match_kinds=ARRAY['EMAIL','PHONE']))
);
CREATE INDEX customer_merge_reverse ON customer_merge_links(tenant_id,branch_id,target_id,created_at,id);

-- With two roots and a single outgoing edge a new link cannot close a cycle.
CREATE FUNCTION customer_merge_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM tenants WHERE id=NEW.tenant_id FOR UPDATE;
  PERFORM 1 FROM customers WHERE tenant_id=NEW.tenant_id AND branch_id=NEW.branch_id
    AND id IN (NEW.source_id,NEW.target_id) ORDER BY id FOR UPDATE;
  IF EXISTS (SELECT FROM customer_merge_links WHERE tenant_id=NEW.tenant_id
             AND source_id IN (NEW.source_id,NEW.target_id))
    OR NOT EXISTS (SELECT FROM customers WHERE tenant_id=NEW.tenant_id AND id=NEW.source_id
                   AND branch_id=NEW.branch_id AND version=NEW.source_version)
    OR NOT EXISTS (SELECT FROM customers WHERE tenant_id=NEW.tenant_id AND id=NEW.target_id
                   AND branch_id=NEW.branch_id AND version=NEW.target_version)
    OR NOT EXISTS (SELECT FROM outbox_events WHERE tenant_id=NEW.tenant_id AND branch_id=NEW.branch_id
                   AND event_id=NEW.event_id AND aggregate_id=NEW.id AND aggregate_type='CUSTOMER_MERGE'
                   AND aggregate_version=1 AND event_type='crm.customer_merged' AND schema_version=1
                   AND consumer='customer-verification' AND causation_id=NEW.source_id AND correlation_id=NEW.request_id
                   AND payload=jsonb_build_object('mergeId',NEW.id,'sourceId',NEW.source_id,'targetId',NEW.target_id)) THEN
    RAISE EXCEPTION 'Invalid customer merge' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_customer_merge BEFORE INSERT ON customer_merge_links FOR EACH ROW EXECUTE FUNCTION customer_merge_guard();
CREATE TRIGGER immutable_customer_merges BEFORE UPDATE OR DELETE ON customer_merge_links FOR EACH ROW EXECUTE FUNCTION customer_immutable();

CREATE FUNCTION customer_root(t uuid,b uuid,start_id uuid) RETURNS uuid LANGUAGE plpgsql STABLE AS $$
DECLARE
  current_id uuid := start_id;
  next_id uuid;
  visited uuid[] := '{}';
BEGIN
  LOOP
    IF current_id=ANY(visited) THEN RAISE EXCEPTION 'Customer link cycle'; END IF;
    SELECT target_id INTO next_id FROM customer_merge_links
      WHERE tenant_id=t AND branch_id=b AND source_id=current_id;
    IF NOT FOUND THEN RETURN current_id; END IF;
    visited := array_append(visited,current_id);
    current_id := next_id;
  END LOOP;
END $$;
COMMIT;
