BEGIN;

CREATE TABLE customers (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  branch_id uuid NOT NULL,
  version integer NOT NULL,
  private_data bytea NOT NULL,
  prefixes text[] NOT NULL,
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,branch_id) REFERENCES branches(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (version>0),
  CHECK (cardinality(prefixes)>0)
);
CREATE INDEX customer_directory ON customers(tenant_id,branch_id,id);
CREATE INDEX customer_names ON customers USING gin(prefixes);

CREATE TABLE customer_contacts (
  tenant_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  ordinal integer NOT NULL,
  private_data bytea NOT NULL,
  lookup text NOT NULL,
  PRIMARY KEY(tenant_id,customer_id,ordinal),
  UNIQUE(tenant_id,customer_id,lookup),
  FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (ordinal BETWEEN 1 AND 6)
);
CREATE INDEX customer_lookup ON customer_contacts(tenant_id,lookup,customer_id);

CREATE TABLE customer_addresses (
  tenant_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  ordinal integer NOT NULL,
  private_data bytea NOT NULL,
  PRIMARY KEY(tenant_id,customer_id,ordinal),
  FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (ordinal BETWEEN 1 AND 6)
);

CREATE TABLE customer_events (
  tenant_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL,
  action text NOT NULL,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  event_id uuid NOT NULL,
  purchase_id uuid,
  evidence bytea NOT NULL,
  PRIMARY KEY(tenant_id,customer_id,version),
  UNIQUE(tenant_id,member_id,key_digest),
  UNIQUE(tenant_id,event_id),
  UNIQUE(tenant_id,purchase_id),
  FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (version>0),
  CHECK (action IN ('CREATE','UPDATE','PURCHASE')),
  CHECK ((action='PURCHASE')=(purchase_id IS NOT NULL)),
  CHECK ((version=1)=(action='CREATE'))
);

CREATE TABLE customer_access (
  tenant_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  id uuid NOT NULL,
  action text NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY(tenant_id,id),
  FOREIGN KEY(tenant_id,customer_id) REFERENCES customers(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (action IN ('REVEAL','EXPORT')),
  CHECK (version>0)
);
CREATE INDEX customer_audit ON customer_access(tenant_id,customer_id,created_at);

CREATE FUNCTION customer_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Customer evidence is append-only';
END $$;
CREATE TRIGGER immutable_customer_events BEFORE UPDATE OR DELETE ON customer_events FOR EACH ROW EXECUTE FUNCTION customer_immutable();
CREATE TRIGGER immutable_customer_access BEFORE UPDATE OR DELETE ON customer_access FOR EACH ROW EXECUTE FUNCTION customer_immutable();

COMMIT;
