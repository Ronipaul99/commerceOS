#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "$0")" && pwd)
sql="$here/../../../packages/database/fixtures/migrations/20261202000300_owner_password/migration.sql"
compose=(docker compose --project-name businessos-m0201-google --file "$here/compose.yaml")
db=("${compose[@]}" exec -T auth-postgres psql -X -q -v ON_ERROR_STOP=1 -U m0201_owner -d businessos_owner_stage)

[[ $("${db[@]}" -Atc "SELECT current_database() || '/' || current_user") == businessos_owner_stage/m0201_owner ]]
hash=$(sha256sum "$sql" | cut -d ' ' -f 1)
marker="m0201-owner-password:$hash"
previous=$("${db[@]}" -Atc "SELECT coalesce(obj_description(to_regclass('public.owner_password_credentials'),'pg_class'),'')")
if [[ -z "$previous" ]]; then
  [[ $("${db[@]}" -Atc "SELECT obj_description('public'::regnamespace,'pg_namespace')") == m0201-owner-identity:* ]]
  [[ $("${db[@]}" -Atc "SELECT to_regclass('public.owner_password_credentials') IS NULL") == t ]]
elif [[ $previous != "$marker" ]]; then
  printf 'Refusing to modify an unexpected password schema.\n' >&2
  exit 1
fi

{
  if [[ -z "$previous" ]]; then cat "$sql"; fi
  cat <<'SQL'
GRANT SELECT, INSERT, UPDATE (verifier) ON owner_password_credentials TO m0201_runtime;
GRANT SELECT, INSERT, UPDATE ON identity_email_deliveries TO m0201_runtime;
GRANT UPDATE (security_version, security_changed_at) ON users TO m0201_runtime;
SQL
  printf "COMMENT ON TABLE owner_password_credentials IS '%s';\n" "$marker"
} | "${db[@]}" --single-transaction
printf 'M02.01 password migration and grants verified. SHA-256 %s\n' "$hash"
