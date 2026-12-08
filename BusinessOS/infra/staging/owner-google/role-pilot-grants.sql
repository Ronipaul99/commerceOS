GRANT SELECT, INSERT ON user_passkeys TO m0201_runtime;
GRANT UPDATE (signature_count) ON user_passkeys TO m0201_runtime;
GRANT UPDATE (mfa_enrolled_at) ON users TO m0201_runtime;
GRANT SELECT ON tenants, tenant_memberships TO m0201_runtime;
GRANT UPDATE (version) ON tenants, tenant_memberships TO m0201_runtime;
GRANT SELECT, INSERT, UPDATE ON session_workspace_contexts TO m0201_runtime;
GRANT INSERT ON workspace_access_audit TO m0201_runtime;
GRANT SELECT ON branches, stock_locations, cash_registers TO m0201_runtime;
GRANT UPDATE (version) ON branches TO m0201_runtime;
GRANT SELECT ON role_templates, role_template_permissions TO m0201_runtime;
GRANT SELECT, INSERT ON role_assignments, role_assignment_commands TO m0201_runtime;
GRANT UPDATE (status, version, revoked_at, revoke_reason, revoked_by_membership_id, revoked_by_user_id)
  ON role_assignments TO m0201_runtime;
GRANT INSERT ON role_assignment_audit TO m0201_runtime;
