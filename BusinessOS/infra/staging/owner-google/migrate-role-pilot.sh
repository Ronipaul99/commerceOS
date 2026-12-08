#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "$0")" && pwd)
sql="$here/../../../packages/database/fixtures/migrations"
compose=(docker compose --project-name businessos-m0201-google --file "$here/compose.yaml")
db=("${compose[@]}" exec -T auth-postgres psql -X -q -v ON_ERROR_STOP=1 -U m0201_owner -d businessos_owner_stage)

[[ $("${db[@]}" -Atc "SELECT current_database() || '/' || current_user") == businessos_owner_stage/m0201_owner ]]
[[ $("${db[@]}" -Atc "SELECT obj_description('public'::regnamespace,'pg_namespace')") == m0201-owner-identity:* ]]
[[ $("${db[@]}" -Atc "SELECT obj_description(to_regclass('public.owner_password_credentials'),'pg_class')") == m0201-owner-password:* ]]

apply_step() {
  local relation=$1 file="$sql/$2/migration.sql" hash
  hash=$(sha256sum "$file" | cut -d ' ' -f 1)
  printf "SELECT to_regclass('public.%s') IS NULL AS needs_migration,\n" "$relation"
  printf "  coalesce(obj_description(to_regclass('public.%s'),'pg_class')='m0204-role-pilot:%s',false) AS matches_migration \\gset\n" "$relation" "$hash"
  printf '\\if :needs_migration\n'
  cat "$file"
  printf "\nCOMMENT ON TABLE public.%s IS 'm0204-role-pilot:%s';\n" "$relation" "$hash"
  printf '\\elif :matches_migration\n\\else\n'
  printf "DO \$\$ BEGIN RAISE EXCEPTION 'Unexpected existing role pilot migration state'; END \$\$;\n"
  printf '\\endif\n'
}

{
  cat <<'SQL'
SELECT pg_advisory_xact_lock(20261203000401);
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='m0201_runtime' AND rolcanlogin
    AND NOT rolsuper AND NOT rolbypassrls AND NOT rolcreatedb AND NOT rolcreaterole) THEN
    RAISE EXCEPTION 'Unsafe runtime role for the role pilot';
  END IF;
END $$;
SQL
  apply_step tenants 20261202000200_workspace_context
  apply_step branches 20261203000200_branch_configuration
  apply_step role_templates 20261203000300_role_administration
  cat "$here/role-pilot-grants.sql"
} | "${db[@]}" --single-transaction -f - >/dev/null

printf 'M02.04 isolated workspace, branch and role migrations verified.\n'
