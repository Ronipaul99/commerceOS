# M04.06 · PASS_REVIEW_REQUIRED

23 December 2026 · HIGH · CRM-001 / CRM-AC2 / SEC-004 · B12 / PROD-034 · IN_REVIEW

[Design and approval](DESIGN.md) · [Files, implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

The requester approved the design before implementation. Independent review and human authorization are pending before merge. No new PR or release. Tested the shared Windows checkout at base c2a68f8 plus working tree changes. Node 22, disposable PostgreSQL 17.9 and Redis, signed BullMQ worker, Supertest, production Next build, HTTPS Chromium and fictional Tenant A/B.

## Recorded results

| Case | Actual result |
|---|---|
| CM01 | PASS. Full normalized digits and case-insensitive email comparison. Distinct country prefixes and email aliases preserved. |
| CM02 | PASS. 35 → 36 migrations on PostgreSQL 17.9 with existing workspace, repeat deploy and schema drift check. Prior 34 → 36 rehearsal also passed. Direct invalid link attempts across tenants and branches, self, repeated source and opposite direction failed with SQLSTATE 23514. Deleting audit links rejected. |
| CM03 and CM07 | PASS for synthetic scope. Verified phone, email and both channels yielded three confidence categories. Revocation and profile replacement invalidated proof. Original customer, address, contact, event, synthetic order/invoice/payment/return FK rows and stock rows compared equal before and after. Two purchases retained, combined permission conflict visible, old search and selection resolved to active customer. Anonymous selection stayed null. Multi-hop group, late purchase, signed paging and original references checked. |
| CM04 | PASS. Registered routes rejected other tenant/branch targets, non-elevated owner and staff actions, bad CSRF, missing idempotency key, injected confidence, mismatched direction, missing corroboration, stale approval and altered/expired token. Masked comparison and event payload checked. The original disabled-policy 404 regression also passed. |
| CM05 | PASS. Concurrent exact commands returned one receipt. Opposite directions and two competing targets each yielded one 201 and one 409. Modified same-key payload failed. Forced SQL 40001 returned expected 503 with zero merge outbox rows. Expired leases recovered, wrong generation and replay did not duplicate processing. 49 verified inbox deliveries including three merge events. |
| CM06 | PASS on rerun. Keyboard entry, heading focus, disabled confirmation, cancel with zero links, swap twice, reason and independent corroboration, dropped successful 201 and same-key recovery with exactly one link, both original visits, conflicting permissions, audit filter, read-only alias, private reveal, active profile return and one directory result. |
| CM08 | Final synthetic run took 2,109 ms for 20 sequential shared-phone profile creates with fixture proofs and two candidate pages (20 and 1). EXPLAIN ANALYZE probes of tenant-scoped link, event and proof lookup used index scans at 0.041, 0.049 and 0.047 ms respectively. Small fixture, no sustained load or production SLA claim. |
| M04.05 regressions | CRM1–CRM4 passed. Includes concurrent updates, onboarding authority, archived branch, masked history, private access audit, UI retry, walk-in and export. |
| Engineering checks | PASS. API and web builds, Prisma validation, lint including 342 modules and 1,575 dependencies, targeted ESLint, 14/14 typechecks, OpenAPI regeneration and compatibility against HEAD and origin/main, static analysis of 282 sources, Gitleaks 8.30.1 positive control and 1,938 source files, preflight 21 baseline + 15 additive, diff check. |
| Self-closing local check | PASS. Clean 36-migration fixture, 26 web routes, inbox, signed-out session, password login, JWT refresh, password recovery with old-session revocation, workspace creation and INR pricing. |
| Dependency audit | OPEN. pnpm audit exited 1 with 11 findings including high advisories plist GHSA-rwwr-mcmf-whxp and mysql2 GHSA-f763-mv98-7rv9. Previously recorded in M04.05. No package upgrades or new dependencies in this scope. Resolve or disposition before release. |

Final test runs comprised 1/1 merge migration, 5/5 native and prior migration cases, 2/2 browser cases, zero skipped. The initial lint run reported a circular type import. Extracted customer access types into access.ts and reran lint. The first merge browser run timed out on the reason selector after a swap. Made the label explicit, retained comparison while swapping and waited for the actual direction before screenshots. Rebuilt and reran both browser tests.

## UI evidence

[Desktop comparison](screens/desktop.png) · [Tablet comparison](screens/tablet.png) · [Mobile comparison](screens/mobile.png) · [Combined timeline](screens/timeline.png) · [Audit](screens/audit.png)

Visually inspected the five final captures. Comparison columns stack at 320 px. At 820 and 1366 px both roles and the direction remain visible. Tested reduced motion, keyboard activation, focus, and document width at captured sizes. Shared-phone confirmation required selecting a reason and two separate confirmations. No merchant timing, production contact authority, independent accessibility certification, screen reader audit or instrumented contrast audit. Native downstream sales, invoice, return and payment tests NOT_RUN pending their owning modules. External reference preservation is synthetic. There is no user-facing undo.

## Commands

```powershell
pnpm.cmd --filter @businessos/database db:validate
node --test tests/customers/merge-migration.test.mjs
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
node --test tests/customers/merge.test.mjs
node --test --test-concurrency=1 tests/customers/merge.test.mjs tests/customers/native.test.mjs tests/customers/migration.test.mjs
pnpm.cmd --filter @businessos/business-web build
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test tests/customers/merge-browser.test.mjs
node --test --test-concurrency=1 tests/customers/browser.test.mjs tests/customers/merge-browser.test.mjs
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/customers tests/workspaces/fixture.mjs scripts/local/session.mjs --max-warnings 0
pnpm.cmd exec eslint tests/customers --max-warnings 0
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node scripts/release/sast.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
$env:M0109_BASE_SHA=(git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
node scripts/release/preflight.mjs
pnpm.cmd audit --audit-level high
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
git -c core.safecrlf=false diff --check
```

## Stop and review

Mandatory independent security and data-integrity review before merge. Review the transactional root guard, proof lifetime, combined view permissions, retry scope, historical custody and signed delivery. Use the [rollback steps](IMPLEMENTATION_EVIDENCE.md#operations-review-and-rollback) to stop new confirmations without reactivating retired profiles. M04.07 has not started.
