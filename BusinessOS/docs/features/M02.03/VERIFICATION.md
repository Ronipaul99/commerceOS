# M02.03 verification

**Result** `PASS_REVIEW_REQUIRED` for the isolated synthetic slice.

**Manual signoff** Roni paul confirmed testing and review and signed off on the local synthetic implementation on 3 December 2026 IST. [Approval record](APPROVAL.md)

**Environment** Windows, Node.js 22.22.2, pnpm 9.4.0, Docker 29.9.3, disposable PostgreSQL 17.9 and fictional Tenant A/B. Checked on 3 December 2026 IST on `businessos/m02-01` from `b2350126ef63378f0f9d24022b9072b3432de67a` with working-tree changes. [Design](DESIGN.md) · [Implementation evidence](IMPLEMENTATION_EVIDENCE.md)

## Prerequisites and source

The v3.3 master, scope/evidence policy, AGENTS, roadmap, M02.03 work-item row, milestone gates and ADR-024 established §3 and OWN-003 step 3 with M02.02 as predecessor and RG1 at M02 exit. M02.02 has recorded local synthetic signoff. Its hosted and independent review status was retained. [M02.02 approval](../M02.02/APPROVAL.md) · [M02.02 verification](../M02.02/VERIFICATION.md)

The active checkout could not resolve the signoff cited by M02.01. The existing saved closeout checkout did. `git -C .turbo/m01-closeout/repo rev-parse HEAD` returned `7d061738b886db1a908284955f1b15a8e006d5e1`. Its `BusinessOS/docs/M01_CLOSEOUT.md` records M01 as `SIGNED_OFF` by Roni paul as Product, QA and Internal Operations, and records the confirmed independent review coverage. `git merge-base --is-ancestor b1db40a HEAD` exited 0. The active branch's older M01 rows were outside this work item.

## Executed checks

| Check | Command and actual result |
|---|---|
| TypeScript and builds | `pnpm.cmd typecheck` passed 14 tasks. `pnpm.cmd --filter @businessos/api build` and `pnpm.cmd --filter @businessos/business-web build --webpack` passed. The web build exposed the new fixture route with the flags below. The first API build failed before the telemetry operation names were registered. |
| Lint and boundaries | `pnpm.cmd lint` passed with 122 modules and 350 dependencies inspected. `node node_modules/eslint/bin/eslint.js tests/branch-settings tests/workspaces/fixture.mjs --max-warnings 0` passed. Earlier lint runs found an unnecessary regex escape and a missing Node URL import. |
| Schema and migration | `pnpm.cmd --filter @businessos/database db:validate` passed after single-line Prisma relation attributes were used. `pnpm.cmd --filter @businessos/database test:postgres` passed 6 of 6. The M02.03 native suite separately ran the final migration and verified Prisma drift. |
| Contract compatibility | `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)` passed. Generated clients now require the combined workspace-context, idempotency and version headers for operations that declare them. |
| Native HTTP and isolation | `node --test --test-concurrency=1 tests/branch-settings/native.test.mjs tests/branch-settings/browser.test.mjs` passed the native test. It configured two branches, selected a warehouse as primary and fulfillment origin, and attached a cashier register. Denials covered another tenant's location, another branch's location, cashier write, CSRF, stale selection/write, mismatched idempotency input and references preventing deletion. Concurrent identical commands left one branch and one audit entry. Current entitlement was checked before replay. The database FK independently rejected a cross-tenant register link. |
| Connected browser | `node --test tests/branch-settings/browser.test.mjs` passed 1 of 1 in 42.2 seconds for the test body. Local Next.js, Chromium, loopback HTTPS and the actual PostgreSQL-backed API covered keyboard branch creation, register mapping, 390 and 1280 px layouts, and an assigned cashier's read-only view. The first run failed the stock-location label lookup. The final screen uses an explicit label association. |
| Existing HTTP and security | `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs` passed 10 of 10 in the isolated rerun. The concurrent run passed 9 of 10 after the existing AUTH-06 child process timed out. |
| Secret scan | `node scripts/security/scan-secrets.mjs` passed for 885 files with Gitleaks 8.30.1. The synthetic positive control was detected and findings were redacted. |
| Scope | `git diff --check` passed. Only the M02.03 tracker row is changed. Existing M02.01 signup/reset UI changes are outside this slice. |

Eight concurrent authenticated directory reads took **433.4 ms total** in the final native run. This includes the loopback HTTP harness and does not establish an SLA. Sustained load, query-plan qualification, hosted smoke, hosted rollback and external validation were `NOT_RUN`. This slice owns no stock or cash command, worker replay or external integration.

## Reproduction

Use disposable fixtures, not a shared or hosted database. Clear `M0104_ADMIN_URL` in the test process. For the connected browser command, set `M0202_PLAYWRIGHT_MODULE` to the installed Playwright `index.mjs` and `M0202_OPENSSL` to the approved local OpenSSL binary. On this runner the latter was `C:/Program Files/Git/usr/bin/openssl.exe`. Build the web app with the three fixture flags before starting the browser suite.

```powershell
$env:BUSINESSOS_OWNER_AUTH_FIXTURE_UI = '1'
$env:BUSINESSOS_WORKSPACES_FIXTURE_UI = '1'
$env:BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI = '1'
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build --webpack
Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
node --test --test-concurrency=1 tests/branch-settings/native.test.mjs tests/branch-settings/browser.test.mjs
```

Independent review and PR evidence are pending. Hosted RG1 and live entitlement authority under G-07 remain open. Rollback disables the fixture API composition and UI and preserves the additive tables. [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)
