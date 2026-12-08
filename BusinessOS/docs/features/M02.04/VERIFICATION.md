# M02.04 verification

## Phase B local verification

**Result** `PASS_REVIEW_REQUIRED`. The M02.04 tracker is `IN_REVIEW`.

Roni paul accepted the local synthetic implementation on 3 December 2026 IST. Independent review and hosted qualification remain pending. [Acceptance](APPROVAL.md#local-implementation-acceptance)

Public staging returned `200` for sign-in and `404` for workspace, role and branch paths. The staging API composition and its step-up dependency remain unqualified. [Staging readiness](STAGING_READINESS.md)

During staging readiness, `node --test --test-concurrency=1 tests/role-administration/policy.test.mjs tests/role-administration/native.test.mjs` passed all four tests on Docker PostgreSQL 17.9. The connected `tests/role-administration/browser.test.mjs` rerun passed with the shared browser fixture and the additive M02.05 schema. These checks were local.

## Approved staging pilot preparation

| Check | Actual result |
|---|---|
| Staging approval and accounts | The Owner and Staff addresses were supplied privately. Read-only verification against the current staged auth database confirmed the Owner account is active and email-verified. The Staff email has no active verified account. The real staging seeder requires both accounts. [Approval](APPROVAL.md#staging-passkeys-and-migration-approval) |
| Isolated target and rollback | The current Compose database returned `businessos_owner_stage` and `m0201_owner`. Confirmed both auth migration markers, absence of tenant and role relations, and least-privilege runtime role flags. Captured the existing BusinessOS API/web rollback images. [Staging readiness](STAGING_READINESS.md#approved-pilot-preparation) |
| Native pilot rehearsal | `node --test --test-concurrency=1 tests/role-administration/staging.test.mjs tests/owner-auth/google-stage-http.test.mjs tests/role-administration/native.test.mjs` passed all four entries on disposable local PostgreSQL. The stage composition accepted the verified contact code and a browser-shaped ES256 registration and signed assertion using `@simplewebauthn/server` 14.1.0. It rejected foreign-origin, replayed and expired assurance, then exercised assignment and revocation with the staging role privileges. The test uses an in-process email sink. |
| Migration correction | In the combined local run, `tests/owner-auth/google-stage-http.test.mjs` and both `tests/role-administration/native.test.mjs` tests passed. The first pilot run failed because a seed connection retained temporary tables across transactions. The targeted rerun passed with both temporary tables set to `ON COMMIT DROP`. |
| Dependency gate | `pnpm.cmd --filter @businessos/api add @simplewebauthn/server@14.1.0 --save-exact --ignore-scripts` used pnpm 9.4.0. Lockfile additions preserved existing package versions. `pnpm.cmd audit --audit-level high --json` and `node scripts/release/gate.mjs audit .turbo/m0204-stage/dependency-audit.json <exit>` passed with zero high and critical findings. The audit reported six moderate findings in `glob` and `minimatch`. |
| Static verification | API build, staging-flag web build, source lint and dependency boundaries, scoped test lint, exact OpenAPI compatibility, `git diff --check` and `bash -n` for both staging scripts passed. The earlier redacted source scan passed for 926 files with Gitleaks 8.30.1. |
| Migration rehearsal | `bash infra/staging/owner-google/migrate-role-pilot.sh` applied twice against a disposable staged-baseline PostgreSQL 17.9 container. The operator script preserved the existing auth row, seeded two templates, kept the next feature schema absent and denied runtime tenant insertion and catalog updates. |
| Hosted migration | The same operator script applied in the isolated `businessos_owner_stage` database as `m0201_owner`, using an allowlisted bundle verified by SHA-256. The role template marker was `m0204-role-pilot:afd08a5ddc941ba3659df7c33d9cdcae1c6ac10e716f696d508fec83ddc3f6e8`. A follow-up query found two role templates, zero pilot tenants, no M02.05 profile schema and the expected limited runtime privileges. API, web, PostgreSQL and Redis retained their image IDs and start times. |
| After-migration smoke | Before activation, `/sign-in` returned HTTP 200 after migration. `/workspaces/roles` and `/api/v1/roles` returned 404. The verified replacement Staff account cleared the seed prerequisite. |

## Hosted staging rollout

| Check | Actual outcome |
|---|---|
| Candidate build | `docker build --pull=false` completed for both ARM64 images using `infra/local/api.Dockerfile` and `infra/staging/owner-google/web.Dockerfile`. The API image imported the passkey verifier in a container with networking disabled. Both images were labeled with source-bundle SHA-256 `ef2653d7429b883ec6323097598a3ee82ca85baa2b24fde3fb7ca78713e4526f`. |
| Cohort setup | `bash infra/staging/owner-google/seed-role-pilot.sh` verified two isolated test tenants, three memberships and three branches. The previous Staff address is outside the cohort. The profile schema remains absent. |
| Proxy and rollback protection | Initial validation in a disposable Nginx container refused the mode-0600 candidate configuration. The live gateway had yet to change. Validation passed after granting read permission on the candidate file inside the private release directory. Saved the exact gateway backup, validated the staged and mounted files, and reloaded Nginx. Only the two BusinessOS application containers were recreated. PostgreSQL, Redis, and WBS container IDs and start times matched preflight. The first role-page poll during the reload returned 404 and the following poll returned 200. |
| HTTPS smoke | Sign-in, signup, account, workspaces and roles pages returned 200. Anonymous role, permission, workspace and branch API requests returned 401. The passkey options endpoint returned 401 for an anonymous same-origin request and 403 for a foreign origin. Profile web/API both returned 404. The WBS homepage returned 200. |
| Post-rollout checks | `docker inspect` confirmed the running `m0204-ef2653d7429b` API and web images. Aggregate staging queries confirmed the seed. The guarded rollback was prepared. The separate hosted rollback rehearsal and independent review remain pending. |
| Initial signoff evidence check | Roni paul gave staging approval on 3 December 2026 IST. Rechecked the running candidate via `docker inspect` and used `psql` in a read-only transaction to check aggregate audit events. The Staff account selected Test Tenant A once. At that point the database had zero enrolled passkeys and zero role audit events. It also had no passkey enrollment or step-up challenges. [Signoff response](APPROVAL.md#staging-signoff-response) |
| Follow-up after manual testing | On 3 December 2026 IST, Roni reported successful manual testing. Rechecked `identity_audit`, `role_assignment_audit` and `role_assignments` on the Oracle staging host with `docker exec -i businessos-m0201-google-auth-postgres-1 psql -X -At -v ON_ERROR_STOP=1 -U m0201_owner -d businessos_owner_stage` and `BEGIN READ ONLY`. Test Tenant A had one Owner `ENROLL_PASSKEY` event, one `STEP_UP` event and one `BRANCH_MANAGER_STOCK` grant with status `ACTIVE` in A1. The grouped audit contained no A1 Cashier grant or revocation. Zero revoked A1 `CASHIER_SALES` member assignments had both `GRANTED` and `REVOKED` audit events. Hosted Cashier grant and revoke verification remains pending. |

The 3 December 2026 IST candidate was the local `businessos/m02-01` worktree over `b2350126ef63378f0f9d24022b9072b3432de67a`, including the staged prerequisite changes. Tests used Windows, Node 22.22.2, pnpm 9.4.0, Prisma 7.10.1, Docker Engine 29.9.3 Linux and disposable PostgreSQL 17.9 fixtures. The browser used Chromium via the locally installed Playwright package and loopback HTTPS. [Approval](APPROVAL.md) · [Implementation](IMPLEMENTATION_EVIDENCE.md)

| Check | Exact command | Actual outcome |
|---|---|---|
| Build | `pnpm.cmd --filter @businessos/api build` and `pnpm.cmd --filter @businessos/business-web build --webpack` with the fixture UI flags below | Both exited 0. The web build included `/workspaces/roles`. An earlier API build caught an incorrectly mapped grants result. The corrected projection compiled. |
| TypeScript and lint | `pnpm.cmd typecheck`, `pnpm.cmd lint`, and `node node_modules/eslint/bin/eslint.js tests/role-administration tests/workspaces/fixture.mjs --max-warnings 0` | Exited 0. Turbo reported 14 successful typecheck tasks, all cached. No dependency violations in 128 modules and 376 dependencies. |
| Contracts and HTTP security regression | `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)` and `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs` | Contract compatibility and generation passed. All 10 HTTP tests passed, including transport authority, revoked sessions, CSRF, and redacted failures. |
| Secret scan | `$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path` then `node scripts/security/scan-secrets.mjs` | Gitleaks 8.30.1 passed across 900 source files. The positive control fired and its finding was redacted. |
| Prisma and database unit regression | `pnpm.cmd --filter @businessos/database db:validate`, `pnpm.cmd --filter @businessos/database db:generate`, and `pnpm.cmd --filter @businessos/database test:unit` | Schema validation and client generation passed. All 6 database unit tests passed. |

```powershell
$env:BUSINESSOS_OWNER_AUTH_FIXTURE_UI='1'
$env:BUSINESSOS_WORKSPACES_FIXTURE_UI='1'
$env:BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI='1'
$env:BUSINESSOS_ROLE_ADMIN_FIXTURE_UI='1'
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
node --test --test-concurrency=1 tests/role-administration/policy.test.mjs tests/role-administration/native.test.mjs tests/role-administration/browser.test.mjs tests/branch-settings/native.test.mjs
```

The first combined fixture run passed both permission-policy tests and failed four integration/browser entries at Testcontainers setup. The standalone `pnpm.cmd --filter @businessos/database test:postgres` had the same startup error. `docker version --format '{{.Server.Version}}'` confirmed Docker Desktop's Linux engine named pipe was absent. Both suites were rerun after starting the installed Docker Desktop engine. The tests use only disposable local databases with synthetic identities.

| Evidence | Actual result |
|---|---|
| M024-01 to M024-05, native HTTP and PostgreSQL | Passed. The elevated owner granted the A1 cashier and A2 manager roles. Tests exercised Tenant A/B, A1/A2/B1 action checks, cross-tenant foreign key rejection, forbidden fields and nested references, protected roles, denied self-grant audit, current entitlement, exact decimal limits and units, and independent maker requirements. Concurrent replay returned the same result with one committed effect. A request admitted under an old revision received 409 when revocation committed before its transactional recheck. Subsequent requests from that same session had no revoked grant. The unavailable-authority case returned 503. The fixture consumer performs authorization checks without posting stock or money. |
| M024-04, policy unit | Both cases passed. Tests asserted the upper decimal boundary and that catalog tampering cannot expand the reviewed policy. |
| M024-06, incremental schema | Passed. The test upgraded an existing M02.03 workspace, reapplied the migration, checked Prisma drift, kept the branch and membership revision, and confirmed two templates with zero implicit assignments. |
| M024-06, connected browser | Passed. The owner exercised review and keyboard cancellation, both grants, and revocation. The signed-in cashier saw a restricted read-only view, then an empty view on reload after revocation. The role UI fit 390 px and 1,280 px without horizontal page overflow. |
| Predecessor regression | The M02.03 native branch suite passed in the same run. Combined result was 6 passed, 0 failed, 0 skipped, in 156.9 seconds. The standalone `pnpm.cmd --filter @businessos/database test:postgres` rerun passed all 6 reported test entries on PostgreSQL 17.9, including the staged upgrade and restore, clean migration and drift, privilege separation, locking, and rollback. |
| M024-07, local observation | Eight concurrent effective-permission reads finished in 262.0 ms. The fixture `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` on the active assignment lookup returned one row with an Index Scan and 0.065 ms execution time. These are individual local measurements. |

**Pending before merge or release.** Independent engineering/security review, hosted RG1, sustained load testing and hosted audit controls are `NOT_RUN`. There is no M02.04 candidate SHA, PR or reviewer approval. Browser automation covered the connected flow and keyboard cancellation. It did not run a dedicated accessibility audit or exercise conflict and network-failure rendering. The stale-admission test uses the fixture HTTP consumer. Worker routing is outside this work item's runtime scope. Live policy gates remain as recorded in the design. [Design decision log](DESIGN.md#10-decision-log)

## Historical Phase A preflight

Phase A ended `BLOCKED` pending explicit human design approval. Preflight performed on 3 December 2026 IST in `businessos/m02-01` at `b2350126ef63378f0f9d24022b9072b3432de67a` with pre-existing M02.01/M02.03 working-tree changes. [Design](DESIGN.md) · [Planning evidence](PLANNING_EVIDENCE.md)

| Check | Actual outcome |
|---|---|
| Binding sources | Read the M02.04 prompt, matching work-item and roadmap rows, authority and scoped master requirements, scope policy, agent rules, milestone gates, technology decisions and ADR-024. Checked §§3, 16.2 and 20 for actor, branch, field, scope and approval-limit requirements. The master and work-item row agree. |
| Milestone and predecessor | `git -C .turbo/m01-closeout/repo rev-parse HEAD` returned `7d061738b886db1a908284955f1b15a8e006d5e1`. The recorded closeout has `SIGNED_OFF`. `git merge-base --is-ancestor b1db40a HEAD` exited 0. M02.03 has local synthetic signoff and recorded native and browser results. These are previous verification results, scoped to M02.03; hosted RG1 remains open. [M02.03 approval](../M02.03/APPROVAL.md) · [M02.03 verification](../M02.03/VERIFICATION.md) |
| Inspect working tree | `git status --short --branch` confirmed existing M02.01/M02.03 edits. Reviewed the workspace authority resolver and transaction lock, the branch-policy adapter and tenant/branch foreign keys, the permission workbook, the execution-context grant shape and `authorizeWrite`, and OpenAPI. No M02.04 role assignment schema or endpoint was present before Phase A. |
| Document checks | An inline `python.exe -` check passed for ten ordered design sections, the requirement and RG1 trace, relative links, new-file whitespace, and the tracker values. The first run failed because Windows PowerShell replaced the section symbols when piping the checker. The rerun used ASCII Unicode escapes. `git diff --check` exited 0. The only new tracker change in this turn is M02.04. |
| Runtime checks and measurements | `NOT_RUN` for M02.04 migration/schema drift, typecheck, unit, native PostgreSQL/HTTP, browser, field/branch matrix, fault/replay, load and hosted tests. No runtime code, migration, review or release was produced. |

The M02.04 prompt classifies the work item as high risk. Roni paul supplied the required design approval before Phase B implementation. Independent review remains required before merge. [M02.04 high-risk control](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M02/M02.04.md#2-phase-a--design-the-complete-vertical-behavior)
