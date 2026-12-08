CREATE TABLE tenants (
  id uuid PRIMARY KEY,
  display_name varchar(120) NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'SUSPENDED')),
  version bigint NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 9007199254740991),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE tenant_memberships (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('OWNER', 'MEMBER')),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
  verified_at timestamptz NOT NULL,
  version bigint NOT NULL DEFAULT 1 CHECK (version BETWEEN 1 AND 9007199254740991),
  UNIQUE (tenant_id, user_id),
  UNIQUE (tenant_id, id, user_id)
);
CREATE INDEX tenant_memberships_user_id_id_idx ON tenant_memberships (user_id, id);

CREATE TABLE session_workspace_contexts (
  session_id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  context_version bigint NOT NULL CHECK (context_version BETWEEN 2 AND 9007199254740991),
  selected_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, user_id) REFERENCES sessions(id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id, id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE tenant_creation_requests (
  user_id uuid NOT NULL,
  idempotency_key varchar(128) NOT NULL,
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  fingerprint bytea NOT NULL CHECK (octet_length(fingerprint) = 32),
  response jsonb NOT NULL CHECK (jsonb_typeof(response) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key),
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id, id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE workspace_access_audit (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  session_id uuid NOT NULL,
  tenant_id uuid NOT NULL,
  membership_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('DRAFT_CREATED', 'WORKSPACE_SELECTED')),
  correlation_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (session_id, user_id) REFERENCES sessions(id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  FOREIGN KEY (tenant_id, membership_id, user_id) REFERENCES tenant_memberships(tenant_id, id, user_id)
    ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX workspace_access_audit_tenant_id_occurred_at_id_idx
  ON workspace_access_audit (tenant_id, occurred_at, id);
