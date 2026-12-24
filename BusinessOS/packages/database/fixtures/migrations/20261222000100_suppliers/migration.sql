BEGIN;
CREATE TABLE suppliers (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  id uuid NOT NULL,
  code varchar(32) NOT NULL CHECK (code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'),
  name varchar(120) NOT NULL CHECK (length(btrim(name)) > 0),
  name_key text NOT NULL,
  payment_terms varchar(160) NOT NULL,
  lead_time_days integer CHECK (lead_time_days BETWEEN 0 AND 3650),
  private_data bytea NOT NULL,
  status text NOT NULL CHECK (status IN ('ACTIVE','ARCHIVED')),
  version integer NOT NULL CHECK (version > 0),
  PRIMARY KEY(tenant_id,id),
  UNIQUE(tenant_id,code)
);
CREATE INDEX suppliers_name_idx ON suppliers(tenant_id,name_key,id);
CREATE INDEX suppliers_status_idx ON suppliers(tenant_id,status,id);

CREATE TABLE supplier_branches (
  tenant_id uuid NOT NULL, supplier_id uuid NOT NULL, branch_id uuid NOT NULL,
  PRIMARY KEY(tenant_id,supplier_id,branch_id),
  FOREIGN KEY(tenant_id,supplier_id) REFERENCES suppliers(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,branch_id) REFERENCES branches(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX supplier_branches_lookup_idx ON supplier_branches(tenant_id,branch_id,supplier_id);

CREATE TABLE supplier_events (
  tenant_id uuid NOT NULL, member_id uuid NOT NULL, user_id uuid NOT NULL,
  command_key text NOT NULL, fingerprint text NOT NULL, request_id text NOT NULL,
  supplier_id uuid NOT NULL, version integer NOT NULL CHECK (version > 0),
  status text NOT NULL CHECK (status IN ('ACTIVE','ARCHIVED')),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(tenant_id,member_id,command_key),
  UNIQUE(tenant_id,supplier_id,version),
  FOREIGN KEY(tenant_id,supplier_id) REFERENCES suppliers(tenant_id,id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY(tenant_id,member_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
COMMIT;
