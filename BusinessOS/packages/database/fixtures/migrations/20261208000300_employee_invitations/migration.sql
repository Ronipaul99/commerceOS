ALTER TABLE role_assignments ADD COLUMN expires_at timestamptz,
  ADD CHECK (expires_at IS NULL OR expires_at > created_at);

CREATE TABLE employees (
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  id uuid NOT NULL,
  display_name varchar(120) NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 120),
  employment_status varchar(10) NOT NULL DEFAULT 'ACTIVE' CHECK (employment_status IN ('ACTIVE','TERMINATED')),
  membership_id uuid,
  user_id uuid,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  terminated_at timestamptz,
  termination_reason varchar(20) CHECK (termination_reason IN ('EMPLOYMENT_ENDED','ACCESS_REMOVED')),
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,membership_id),
  FOREIGN KEY (tenant_id,membership_id,user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((membership_id IS NULL) = (user_id IS NULL)),
  CHECK ((employment_status='TERMINATED') = (terminated_at IS NOT NULL AND termination_reason IS NOT NULL))
);

CREATE TABLE employee_invitations (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  employee_id uuid NOT NULL,
  issuer_member_id uuid NOT NULL,
  issuer_user_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  role_code text NOT NULL CHECK (role_code IN ('CASHIER_SALES','BRANCH_MANAGER_STOCK')),
  role_revision integer NOT NULL CHECK (role_revision=1),
  max_approval_quantity numeric(20,6),
  approval_unit_code varchar(32),
  recipient_digest bytea NOT NULL CHECK (octet_length(recipient_digest)=32),
  proof_digest bytea NOT NULL CHECK (octet_length(proof_digest)=32),
  status varchar(8) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REVOKED','EXPIRED')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  assignment_expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_member_id uuid,
  accepted_user_id uuid,
  accept_key bytea,
  PRIMARY KEY (tenant_id,id),
  UNIQUE (tenant_id,proof_digest),
  FOREIGN KEY (tenant_id,employee_id) REFERENCES employees(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,issuer_member_id,issuer_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,accepted_member_id,accepted_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,branch_id) REFERENCES branches(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (role_code,role_revision) REFERENCES role_templates(code,revision) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK (expires_at > created_at AND assignment_expires_at > expires_at),
  CHECK ((role_code='CASHIER_SALES' AND max_approval_quantity IS NULL AND approval_unit_code IS NULL) OR
    (role_code='BRANCH_MANAGER_STOCK' AND max_approval_quantity > 0 AND max_approval_quantity <> 'NaN'::numeric AND approval_unit_code IS NOT NULL)),
  CHECK ((status='ACCEPTED') = (accepted_at IS NOT NULL AND accepted_member_id IS NOT NULL
    AND accepted_user_id IS NOT NULL AND accept_key IS NOT NULL)),
  CHECK (accept_key IS NULL OR octet_length(accept_key)=32)
);
CREATE UNIQUE INDEX employee_invitations_pending_key ON employee_invitations(tenant_id,employee_id) WHERE status='PENDING';
CREATE INDEX employee_invitations_history_idx ON employee_invitations(tenant_id,employee_id,created_at DESC,id DESC);
CREATE INDEX employee_invitations_expiry_idx ON employee_invitations(tenant_id,status,expires_at);

CREATE TABLE employee_invite_delivery (
  tenant_id uuid NOT NULL,
  invite_id uuid NOT NULL,
  payload bytea,
  status varchar(12) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENDING','DELAYED','DELIVERED','FAILED','CANCELLED')),
  generation integer NOT NULL DEFAULT 0 CHECK (generation>=0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  due_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  PRIMARY KEY (tenant_id,invite_id),
  FOREIGN KEY (tenant_id,invite_id) REFERENCES employee_invitations(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CHECK ((status IN ('QUEUED','SENDING','DELAYED')) = (payload IS NOT NULL)),
  CHECK ((status='SENDING') = (lease_until IS NOT NULL))
);
CREATE INDEX employee_invite_delivery_due_idx ON employee_invite_delivery(status,due_at,tenant_id,invite_id);

CREATE TABLE employee_commands (
  tenant_id uuid NOT NULL,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  fingerprint char(64) NOT NULL CHECK (fingerprint ~ '^[0-9a-f]{64}$'),
  employee_id uuid NOT NULL,
  invitation_id uuid,
  PRIMARY KEY (tenant_id,actor_membership_id,idempotency_key),
  FOREIGN KEY (tenant_id,actor_membership_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,employee_id) REFERENCES employees(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,invitation_id) REFERENCES employee_invitations(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE employee_access_audit (
  tenant_id uuid NOT NULL,
  id uuid NOT NULL,
  employee_id uuid NOT NULL,
  invitation_id uuid,
  actor_membership_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  action varchar(18) NOT NULL CHECK (action IN ('CREATED','INVITED','INVITATION_REVOKED','ACCEPTED','OFFBOARDED')),
  reason varchar(20),
  request_id varchar(64) NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,employee_id) REFERENCES employees(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,invitation_id) REFERENCES employee_invitations(tenant_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id,actor_membership_id,actor_user_id) REFERENCES tenant_memberships(tenant_id,id,user_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX employee_access_audit_timeline_idx ON employee_access_audit(tenant_id,employee_id,occurred_at,id);

CREATE FUNCTION reject_employee_audit_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Employee access audit is append-only' USING ERRCODE='55000';
END;
$$;
CREATE TRIGGER employee_access_audit_immutable BEFORE UPDATE OR DELETE ON employee_access_audit
  FOR EACH ROW EXECUTE FUNCTION reject_employee_audit_edit();
