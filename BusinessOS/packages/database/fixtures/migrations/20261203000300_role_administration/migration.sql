CREATE TABLE role_templates (
  code varchar(40) NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  display_name varchar(120) NOT NULL,
  limit_kind text NOT NULL CHECK (limit_kind IN ('NONE', 'STOCK_QUANTITY')),
  PRIMARY KEY (code, revision)
);

CREATE TABLE role_template_permissions (
  template_code varchar(40) NOT NULL,
  template_revision integer NOT NULL,
  resource varchar(40) NOT NULL,
  action varchar(40) NOT NULL,
  scope text NOT NULL CHECK (scope IN ('SELF', 'BRANCH', 'TENANT')),
  field_profile varchar(40) NOT NULL,
  conditions text[] NOT NULL,
  limit_kind text NOT NULL CHECK (limit_kind IN ('NONE', 'STOCK_QUANTITY')),
  PRIMARY KEY (template_code, template_revision, resource, action, scope),
  FOREIGN KEY (template_code, template_revision) REFERENCES role_templates(code, revision) ON DELETE RESTRICT ON UPDATE RESTRICT
);

INSERT INTO role_templates (code, revision, display_name, limit_kind) VALUES
  ('CASHIER_SALES', 1, 'Cashier — sales only', 'NONE'),
  ('BRANCH_MANAGER_STOCK', 1, 'Branch manager — stock approval', 'STOCK_QUANTITY');

INSERT INTO role_template_permissions
  (template_code, template_revision, resource, action, scope, field_profile, conditions, limit_kind) VALUES
  ('CASHIER_SALES', 1, 'branch', 'read', 'BRANCH', 'BRANCH_DIRECTORY', '{}', 'NONE'),
  ('CASHIER_SALES', 1, 'register', 'read', 'BRANCH', 'REGISTER_SUMMARY', '{}', 'NONE'),
  ('CASHIER_SALES', 1, 'sale', 'read', 'BRANCH', 'SALES_SUMMARY', '{ACTIVE_REGISTER}', 'NONE'),
  ('CASHIER_SALES', 1, 'sale', 'create', 'BRANCH', 'SALE_INPUT', '{ACTIVE_REGISTER,ASSIGNED_SHIFT}', 'NONE'),
  ('BRANCH_MANAGER_STOCK', 1, 'branch', 'read', 'BRANCH', 'BRANCH_DIRECTORY', '{}', 'NONE'),
  ('BRANCH_MANAGER_STOCK', 1, 'stock', 'read', 'BRANCH', 'STOCK_SUMMARY', '{}', 'NONE'),
  ('BRANCH_MANAGER_STOCK', 1, 'stock', 'approve', 'BRANCH', 'STOCK_APPROVAL_INPUT', '{DISTINCT_MAKER,APPROVAL_LIMIT}', 'STOCK_QUANTITY');

CREATE TABLE role_assignments (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  user_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  role_code varchar(40) NOT NULL CHECK (role_code IN ('CASHIER_SALES', 'BRANCH_MANAGER_STOCK')),
  role_revision integer NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  max_approval_quantity numeric(20,6),
  approval_unit_code varchar(32),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by_membership_id uuid NOT NULL,
  created_by_user_id uuid NOT NULL,
  revoked_by_membership_id uuid,
  revoked_by_user_id uuid,
  revoke_reason text CHECK (revoke_reason IN ('RESPONSIBILITY_CHANGED', 'INCORRECT_ASSIGNMENT', 'ACCESS_REMOVED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, created_by_membership_id, created_by_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, revoked_by_membership_id, revoked_by_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, branch_id) REFERENCES branches(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (role_code, role_revision) REFERENCES role_templates(code, revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (user_id <> created_by_user_id AND (revoked_by_user_id IS NULL OR user_id <> revoked_by_user_id)),
  CHECK ((status = 'ACTIVE' AND revoked_at IS NULL AND revoke_reason IS NULL AND revoked_by_membership_id IS NULL AND revoked_by_user_id IS NULL)
    OR (status = 'REVOKED' AND revoked_at IS NOT NULL AND revoke_reason IS NOT NULL AND revoked_by_membership_id IS NOT NULL AND revoked_by_user_id IS NOT NULL)),
  CHECK ((role_code = 'CASHIER_SALES' AND max_approval_quantity IS NULL AND approval_unit_code IS NULL)
    OR (role_code = 'BRANCH_MANAGER_STOCK' AND max_approval_quantity IS NOT NULL AND max_approval_quantity > 0
      AND max_approval_quantity <> 'NaN'::numeric AND approval_unit_code IS NOT NULL AND approval_unit_code ~ '^[A-Z0-9][A-Z0-9_-]{0,31}$'))
);
CREATE UNIQUE INDEX role_assignments_active_idx ON role_assignments(tenant_id, membership_id, branch_id, role_code) WHERE status='ACTIVE';
CREATE INDEX role_assignments_history_idx ON role_assignments(tenant_id, membership_id, id);

CREATE TABLE role_assignment_commands (
  tenant_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  assignment_id uuid NOT NULL,
  fingerprint bytea NOT NULL CHECK (octet_length(fingerprint) = 32),
  response jsonb NOT NULL CHECK (jsonb_typeof(response) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, actor_membership_id, idempotency_key),
  FOREIGN KEY (tenant_id, actor_membership_id, actor_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES role_assignments(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE role_assignment_audit (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  target_membership_id uuid,
  assignment_id uuid,
  branch_id uuid,
  action text NOT NULL CHECK (action IN ('GRANTED', 'REVOKED', 'SELF_ELEVATION_DENIED')),
  before_version integer CHECK (before_version > 0),
  after_version integer CHECK (after_version > 0),
  reason_code varchar(40),
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, actor_membership_id, actor_user_id) REFERENCES tenant_memberships(tenant_id, id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, assignment_id) REFERENCES role_assignments(tenant_id, id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX role_assignment_audit_timeline_idx ON role_assignment_audit(tenant_id, occurred_at, id);
