#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "$0")" && pwd)
sql="$here/../../../packages/database/fixtures/migrations/20261203000100_owner_password_link/migration.sql"
db=(docker compose --project-name businessos-m0201-google --file "$here/compose.yaml" exec -T auth-postgres
  psql -X -q -v ON_ERROR_STOP=1 -U m0201_owner -d businessos_owner_stage)

[[ $("${db[@]}" -Atc "SELECT current_database() || '/' || current_user") == businessos_owner_stage/m0201_owner ]]
[[ $("${db[@]}" -Atc "SELECT obj_description(to_regclass('public.owner_password_credentials'),'pg_class')") == m0201-owner-password:* ]]
hash=$(sha256sum "$sql" | cut -d ' ' -f 1)
marker="m0201-owner-password-link:$hash"
previous=$("${db[@]}" -Atc "SELECT coalesce(obj_description(oid,'pg_constraint'),'') FROM pg_constraint
  WHERE conrelid='public.identity_flows'::regclass AND conname='identity_flows_password_link_binding_check'")

if [[ $previous == "$marker" ]]; then
  printf 'M02.01 password-link migration already applied. SHA-256 %s\n' "$hash"
  exit 0
fi
if [[ -n "$previous" ]]; then
  printf 'Refusing to modify an unexpected password-link schema.\n' >&2
  exit 1
fi

{
  cat "$sql"
  printf "COMMENT ON CONSTRAINT identity_flows_password_link_binding_check ON identity_flows IS '%s';\n" "$marker"
} | "${db[@]}" --single-transaction
printf 'M02.01 password-link migration applied. SHA-256 %s\n' "$hash"
