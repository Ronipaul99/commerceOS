# M03.08 implementation evidence

[Design](DESIGN.md) / [Approval](APPROVAL.md) / [Verification](VERIFICATION.md)

Physical counts and cycle counts trace to INV-004. Stock counts use the existing sellable journal, workspace authority, reservation calculation and quarantine rules. Testing uses synthetic organizations and loopback services. The candidate is the working tree based on 709a934d98441dfc532540bb0e88dab48315935e, which includes the earlier M03 items already under review. The second contract baseline was origin/main edef3262cdc5ba85b34178929670c2eec57e948c.

| Surface | Implementation |
| --- | --- |
| Domain and authorization | [Count commands](../../../apps/api/src/inventory/stock-counts.ts), [read projections](../../../apps/api/src/inventory/count-read.ts), [access](../../../apps/api/src/inventory/count-access.ts), [model](../../../apps/api/src/inventory/count-model.ts), [synthetic policy](../../../apps/api/src/inventory/count-policy.ts) |
| Persistence and ledger | [Migration 28](../../../packages/database/fixtures/migrations/20261214000700_stock_counts/migration.sql), [Prisma](../../../packages/database/fixtures/schema.prisma), [ledger](../../../apps/api/src/inventory/ledger.ts), [existing correction eligibility](../../../apps/api/src/inventory/adjustment-sources.ts) |
| HTTP | [Count controller](../../../apps/api/src/inventory/count-controller.ts), [OpenAPI](../../../packages/api-contracts/openapi.json), [typed client](../../../packages/api-client/src/index.ts) |
| Coordination and evidence | [Workspace composition](../../../apps/api/src/workspaces/feature.ts), [audit capture](../../../apps/api/src/audit-history/capture.ts), [outbox verification](../../../apps/api/src/inventory/verification.ts), [queue purpose](../../../apps/api/src/imports/worker.ts) |
| UI | Stock counts at /workspaces/inventory/counts, with Owner assignment, blind counter entry, supervisor discrepancy review and linked count corrections in Inventory. The touch layout follows the existing workspace style and checks fixture authority at the API. |
| Automated checks | [Count fixtures and tests](../../../tests/counts/) |

## Reproduction

Run from BusinessOS with Node 22, pnpm 9, PostgreSQL 17.9 and Redis 7.4.8 in disposable repository fixtures. Use the installed Chromium Playwright package and OpenSSL for the HTTPS browser harness. No merchant or hosted data is needed.

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd lint
pnpm.cmd exec eslint tests/counts --max-warnings 0
pnpm.cmd typecheck
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node --test --test-concurrency=2 tests/counts/arithmetic.test.mjs tests/counts/native.test.mjs tests/counts/security.test.mjs
node --test tests/counts/concurrency.test.mjs
node --test tests/inventory/native.test.mjs
node --test tests/counts/recovery.test.mjs
node --test --test-concurrency=2 tests/counts/load.test.mjs tests/counts/recovery.test.mjs tests/counts/migration.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
$env:M0308_EVIDENCE_DIR=(Resolve-Path docs/features/M03.08).Path
node --test tests/counts/browser.test.mjs
node --test --test-concurrency=2 tests/inventory/native.test.mjs tests/inventory/imports.test.mjs tests/reservations/transitions.test.mjs tests/adjustments/native.test.mjs tests/adjustments/quarantine.test.mjs tests/role-administration/native.test.mjs tests/contracts/http.test.mjs
$env:M0109_BASE_SHA=(git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
node scripts/release/preflight.mjs
node scripts/release/sast.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
git -c core.safecrlf=false diff --check
```

## Recovery and rollback

Enable the synthetic count policy only for explicitly configured locations and actors. The flag BUSINESSOS_COUNTS_FIXTURE_UI enables the workbench when the existing workspace and inventory fixture UI flags are on. The server checks access independently of the UI flag. Apply the additive migration before serving count-aware binaries. The migration checks for existing COUNT/ references.

Pause through the count accepting policy. Let in-flight transactions finish. Review open sessions and preserve their tallies and snapshots. Existing holds, allocations and quarantine continue through their current owners. Reconcile count receipts to movement versions, signed variance, count audit facts and outbox references by tenant and position. An approved count posts its movements and evidence in one transaction. Retry delivery using original event references. Correct a posted physical-count mistake through a new authorized count against fresh evidence.

Retain compatible ledger guards and additive tables. Use an isolated restore and verify stock conservation, command uniqueness, and evidence linkage before resuming. A downgrade that drops linkage or accepts reserved references requires an isolated rollback plan. Independent inventory concurrency and security approval and RG2 remain release decisions.

## BC-03 blind count lookup and tally

23 December 2026 IST · [Approved scope](APPROVAL.md#bc-03-blind-count-approval--23-december-2026-ist) · [Design](DESIGN.md#bc-03-blind-count-barcode-workflow) · [Verification](VERIFICATION.md#bc-03-verification) · B03 / INV-004 / PROD-034

| Area | Implementation |
| --- | --- |
| [Catalog identity](../../../apps/api/src/catalog-products/service.ts) | Extracted the indexed tenant lookup for active primary and alternate codes into an internal catalog method. The existing Owner lookup retains its original response. The new count route needs no Owner catalog permission. |
| [Controller](../../../apps/api/src/inventory/count-controller.ts) and [read model](../../../apps/api/src/inventory/count-read.ts) | GET /api/v1/inventory/counts/{id}/lookup/barcode uses cookie authentication and the workspace revision. Resolve an exact label only for the assigned counter in OPEN or the verifier in SECOND_COUNT. Validate the active branch, location, policy and current roster line. Responses contain only lineId, round, version and canTally. Unknown and out-of-roster labels disclose no alternative location. |
| [OpenAPI](../../../packages/api-contracts/openapi.json), [contract](../../../packages/api-contracts/src/index.ts) and [client](../../../packages/api-client/src/index.ts) | Added lookupCountBarcode and CountBarcodeMatch. No public catalog contract changes. No new write endpoint, migration, entitlement, secret, event, worker or dependency. |
| [Count scanner](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/counts/count-scanner.tsx), [desk](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/counts/desk.tsx) and [styles](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/counts/counts.module.css) | Find item shows the operator’s own observation and links to manual entry. Count units explicitly opts into increments for EA with zero decimal places. One-piece eligibility stops after one. Other units require manual entry. [Shared field](../../../packages/ui-web/src/barcode-lookup.tsx) supports a task label and clearing a submitted tally to prevent stray Enter from repeating it. Existing callers retain their defaults. |
| Save and recovery | Each scan has a fresh ID. Process accepted events in order. Use exact integer addition and the current blind version for the existing line PUT. Require a fresh read of the same session, actor role, round, next version and quantity before continuing. An uncertain save keeps the same original request for retry. Errors stop pending processing and prompt a check. No background offline work. Manual Save and separate Submit remain available. Only supervisor approval can post a correction. |

### Delta rollback

Stop scan input and verify any uncertain receipt against the saved line before re-entering physical units. Restore the preceding manual count UI. Retire the additive read endpoint and generated client only after consumers roll back. Keep earlier barcode changes, observations, stock_count_commands, assignments, stock history and supervisor controls intact. Use the existing recount and authorized correction process for discrepancies. No production change or rollback performed.
