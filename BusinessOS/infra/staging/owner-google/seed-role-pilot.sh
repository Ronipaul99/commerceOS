#!/usr/bin/env bash
set -euo pipefail

here=$(cd -- "$(dirname -- "$0")" && pwd)
runtime="${OWNER_STAGE_PRIVATE:?required}/runtime"
db=(docker compose --project-name businessos-m0201-google --file "$here/compose.yaml" exec -T auth-postgres
  psql -X -q -v ON_ERROR_STOP=1 -U m0201_owner -d businessos_owner_stage)

[[ $("${db[@]}" -Atc "SELECT current_database() || '/' || current_user") == businessos_owner_stage/m0201_owner ]]
[[ $("${db[@]}" -Atc "SELECT obj_description(to_regclass('public.role_templates'),'pg_class')") == m0204-role-pilot:* ]]

{
  python3 - "$runtime" <<'PY'
import base64
import hashlib
import hmac
import json
import pathlib
import re
import sys

runtime = pathlib.Path(sys.argv[1])
pilot = json.loads((runtime / 'role-pilot.json').read_text())
lookup = json.loads((runtime / 'keys.json').read_text())['lookup']
if not re.fullmatch(r'[A-Za-z0-9_-]{43}', lookup):
    raise SystemExit('Invalid staging lookup key')
key = base64.urlsafe_b64decode(lookup + '=')
if set(pilot) != {'owner', 'staff', 'tenantA', 'tenantB'}:
    raise SystemExit('Invalid staging role file')
if any(not re.fullmatch(r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}', pilot[name]) for name in ('tenantA', 'tenantB')) or pilot['tenantA'] == pilot['tenantB']:
    raise SystemExit('Invalid pilot tenant IDs')

digests = []
for name in ('owner', 'staff'):
    address = pilot[name].strip()
    if not re.fullmatch(r"[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@[A-Za-z0-9.-]{3,253}", address):
        raise SystemExit('Invalid staging account')
    local, domain = address.split('@')
    address = local + '@' + domain.lower()
    digest = hmac.new(key, json.dumps([address], separators=(',', ':')).encode(), hashlib.sha256).hexdigest()
    digests.append(digest)
    print(f'\\set {name}_digest {digest}')
if digests[0] == digests[1]:
    raise SystemExit('The pilot requires distinct accounts')
print(f"\\set tenant_a {pilot['tenantA']}")
print(f"\\set tenant_b {pilot['tenantB']}")
PY
  cat "$here/role-pilot-seed.sql"
} | "${db[@]}" --single-transaction -f - >/dev/null

printf 'M02.04 verified two isolated test tenants, three memberships and three branches.\n'
