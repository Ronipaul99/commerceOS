#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "$0")" && pwd)
sql="$here/../../../packages/database/fixtures/migrations/20261202000100_owner_identity/migration.sql"
compose=(docker compose --project-name businessos-m0201-google --file "$here/compose.yaml")
database=("${compose[@]}" exec -T auth-postgres psql -X -q -v ON_ERROR_STOP=1 -U m0201_owner -d businessos_owner_stage)

target=$("${database[@]}" -Atc "SELECT current_database() || '/' || current_user")
[[ $target == 'businessos_owner_stage/m0201_owner' ]]
hash=$(sha256sum "$sql" | cut -d ' ' -f 1)
marker="m0201-owner-identity:$hash"
previous=$("${database[@]}" -Atc "SELECT coalesce(obj_description('public'::regnamespace,'pg_namespace'),'')")
if [[ $previous == 'standard public schema' || -z $previous ]]; then
  [[ $("${database[@]}" -Atc "SELECT count(*) FROM pg_tables WHERE schemaname='public'") == 0 ]]
elif [[ $previous != "$marker" ]]; then
  printf 'Refusing to migrate an unexpected auth schema.\n' >&2
  exit 1
fi

password=$(<"${OWNER_STAGE_PRIVATE:?required}/runtime/database-password")
[[ $password =~ ^[0-9a-f]{64}$ ]]
{
  if [[ $previous != "$marker" ]]; then cat "$sql"; fi
  printf '\\set runtime_password %s\n' "$password"
  cat <<'SQL'
SELECT format('CREATE ROLE m0201_runtime LOGIN PASSWORD %L NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE', :'runtime_password')
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'm0201_runtime') \gexec
REVOKE ALL ON DATABASE businessos_owner_stage FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE businessos_owner_stage TO m0201_runtime;
GRANT USAGE ON SCHEMA public TO m0201_runtime;
GRANT SELECT, INSERT ON users, user_verified_emails, user_identities TO m0201_runtime;
GRANT UPDATE (updated_at) ON users TO m0201_runtime;
GRANT SELECT, INSERT, UPDATE ON sessions, session_refresh_credentials, identity_flows TO m0201_runtime;
GRANT INSERT ON identity_audit TO m0201_runtime;
SQL
  printf "COMMENT ON SCHEMA public IS '%s';\n" "$marker"
} | "${database[@]}" --single-transaction

printf 'M02.01 isolated schema and runtime role verified. Migration SHA-256 %s\n' "$hash"
