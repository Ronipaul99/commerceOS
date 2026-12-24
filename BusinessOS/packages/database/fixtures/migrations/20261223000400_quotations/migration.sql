BEGIN;

CREATE TABLE quotations (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  branch_id uuid NOT NULL,
  location_id uuid NOT NULL,
  customer_id uuid NOT NULL,
  state text NOT NULL,
  revision integer NOT NULL,
  version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(tenant_id,branch_id,location_id) REFERENCES stock_locations(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,branch_id,customer_id) REFERENCES customers(tenant_id,branch_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,id),
  CHECK (state IN ('DRAFT','ACCEPTED','HANDOFF')),
  CHECK (version>=revision AND revision>0)
);

CREATE INDEX quotation_directory ON quotations(tenant_id,branch_id,id);

CREATE TABLE quotation_versions (
  tenant_id uuid NOT NULL,
  quotation_id uuid NOT NULL,
  revision integer NOT NULL,
  valid_until timestamptz NOT NULL,
  snapshot jsonb NOT NULL,
  FOREIGN KEY(tenant_id,quotation_id) REFERENCES quotations(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,quotation_id,revision),
  CHECK (revision>0),
  CHECK (jsonb_typeof(snapshot)='object')
);

CREATE TABLE quote_lines (
  tenant_id uuid NOT NULL,
  quotation_id uuid NOT NULL,
  revision integer NOT NULL,
  position integer NOT NULL,
  variant_id uuid NOT NULL,
  price_id uuid NOT NULL,
  sku text NOT NULL,
  unit text NOT NULL,
  quantity numeric(22,6) NOT NULL,
  unit_minor text NOT NULL,
  FOREIGN KEY(tenant_id,quotation_id,revision) REFERENCES quotation_versions(tenant_id,quotation_id,revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,variant_id) REFERENCES catalog_variants(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,price_id) REFERENCES prices(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,quotation_id,revision,position),
  UNIQUE(tenant_id,quotation_id,revision,variant_id),
  CHECK (quantity>0 AND position>0),
  CHECK (unit_minor ~ '^[0-9]{1,19}$')
);

CREATE TABLE quotation_actions (
  tenant_id uuid NOT NULL,
  quotation_id uuid NOT NULL,
  revision integer NOT NULL,
  version integer NOT NULL,
  action text NOT NULL,
  member_id uuid NOT NULL,
  user_id uuid NOT NULL,
  request_id uuid NOT NULL,
  event_id uuid NOT NULL,
  key_digest text NOT NULL,
  fingerprint text NOT NULL,
  command_id uuid,
  order_command jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(tenant_id,quotation_id,revision) REFERENCES quotation_versions(tenant_id,quotation_id,revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY(tenant_id,event_id) REFERENCES outbox_events(tenant_id,event_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  PRIMARY KEY(tenant_id,quotation_id,version),
  UNIQUE(tenant_id,member_id,key_digest),
  UNIQUE(tenant_id,event_id),
  UNIQUE(tenant_id,command_id),
  UNIQUE(tenant_id,quotation_id,revision,action),
  CHECK (version>0 AND action IN ('CREATE','REVISE','ACCEPT','CONVERT')),
  CHECK ((action='CONVERT')=(command_id IS NOT NULL)),
  CHECK ((action='CONVERT')=(order_command IS NOT NULL))
);

CREATE FUNCTION protect_quotation_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Quotation history is append-only' USING ERRCODE='23514';
END $$;

CREATE TRIGGER immutable_quote_lines BEFORE UPDATE OR DELETE ON quote_lines
  FOR EACH ROW EXECUTE FUNCTION protect_quotation_history();

CREATE TRIGGER immutable_quotation_versions BEFORE UPDATE OR DELETE ON quotation_versions
  FOR EACH ROW EXECUTE FUNCTION protect_quotation_history();

CREATE TRIGGER immutable_quotation_actions BEFORE UPDATE OR DELETE ON quotation_actions
  FOR EACH ROW EXECUTE FUNCTION protect_quotation_history();

COMMIT;
