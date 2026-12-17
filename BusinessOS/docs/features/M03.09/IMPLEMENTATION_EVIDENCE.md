# M03.09 implementation evidence

[Approved design](DESIGN.md) / [Approval](APPROVAL.md) / [Verification](VERIFICATION.md)

16 December 2026. INV-004, INV-AC4 and PROD-034. Synthetic worktree based on 709a934d98441dfc532540bb0e88dab48315935e with prior M03 changes present. Contract baselines were HEAD and origin/main edef3262cdc5ba85b34178929670c2eec57e948c. No commit, PR, hosted deployment or external data.

| Area | Implementation and review pointers |
| --- | --- |
| Ownership and workflow | [Transfer policy](../../../apps/api/src/inventory/transfer-policy.ts), [state and exact quantities](../../../apps/api/src/inventory/transfer-model.ts), [authorized reads](../../../apps/api/src/inventory/transfer-read.ts), [commands](../../../apps/api/src/inventory/stock-transfers.ts). Require both endpoints and separate maker, manager and custody duties. Check manager caps in both branches. |
| Persistence | [Migration 29](../../../packages/database/fixtures/migrations/20261216000100_stock_transfers/migration.sql), [Prisma](../../../packages/database/fixtures/schema.prisma), [manifest](../../../infra/release/m02-migration-rehearsal.json). New headers, frozen lines, immutable commands and custody entries. Composite references, legal transitions, deferred evidence checks and reserved TRF/ references. |
| Ledger | [Availability](../../../apps/api/src/inventory/queries.ts), [posting](../../../apps/api/src/inventory/ledger.ts), [correction exclusions](../../../apps/api/src/inventory/adjustment-sources.ts). Pick consumes available units. Dispatch exchanges allocation for an ISSUE. Only accepted receipts post a RECEIPT. Outbound minus accepted stays in one-piece custody including segregated damage. Missing observations never debit twice. |
| Interface | [Controller](../../../apps/api/src/inventory/transfer-controller.ts), [contract](../../../packages/api-contracts/openapi.json), [generated types](../../../packages/api-contracts/src/index.ts), [client](../../../packages/api-client/src/index.ts). Four internal reads and eight commands under /api/v1/stock-transfers. No public API. |
| Coordination | [Composition](../../../apps/api/src/workspaces/feature.ts), [audit](../../../apps/api/src/audit-history/capture.ts), [verification](../../../apps/api/src/inventory/verification.ts), [queue](../../../apps/api/src/imports/worker.ts), [telemetry](../../../packages/telemetry/src/index.ts). Audit records the branch and version. Sensitive detail stays within the transfer. The worker verifies committed command evidence and deduplicates delivery. |
| Business Web | [Workbench](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/transfers/desk.tsx), [role-aware entry](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/transfers/link.tsx), [inventory drill-through](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/page.tsx). Workspace and Inventory entry points, server-authorized options, progress, scoped snapshots, approvals, delivery and exception forms, refresh and exact retry. |

## Reproduce the synthetic checks

Windows PowerShell, Node 22.22.2, pnpm 9.4.0, PostgreSQL 17.9, Redis/BullMQ and headless Chromium. The [fixture](../../../tests/transfers/fixture.mjs) configures two directed endpoints and grants to named fictional actors. The [browser test](../../../tests/transfers/browser.test.mjs) sets the workspace, inventory and transfer fixture flags and uses the compiled Next.js app on loopback. The flags alone cannot grant access. The default application has no live transfer policy.

Commands run from BusinessOS, grouped by purpose. The test runner sorts file arguments. Repeated runs during repairs are summarized in verification.

```powershell
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
$env:M0109_BASE_SHA = (git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
pnpm.cmd lint
pnpm.cmd exec eslint tests/transfers --max-warnings 0
pnpm.cmd typecheck
node scripts/release/preflight.mjs
$env:GITLEAKS_BIN = (Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
node scripts/release/sast.mjs
git -c core.safecrlf=false diff --check
node --test tests/transfers/migration.test.mjs
node --test tests/transfers/native.test.mjs
node --test --test-concurrency=1 tests/transfers/arithmetic.test.mjs tests/transfers/security.test.mjs tests/transfers/recovery.test.mjs tests/transfers/concurrency.test.mjs
node --test tests/transfers/load.test.mjs
node --test --test-concurrency=1 tests/transfers/native.test.mjs tests/transfers/migration.test.mjs tests/transfers/recovery.test.mjs tests/transfers/security.test.mjs tests/transfers/load.test.mjs
node --test --test-concurrency=1 tests/transfers/arithmetic.test.mjs tests/transfers/concurrency.test.mjs tests/transfers/load.test.mjs tests/transfers/recovery.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; $env:M0309_EVIDENCE_DIR=(Resolve-Path docs/features/M03.09).Path; node --test tests/transfers/browser.test.mjs
node --test --test-concurrency=1 tests/inventory/native.test.mjs tests/inventory/imports.test.mjs tests/reservations/transitions.test.mjs tests/adjustments/native.test.mjs tests/adjustments/quarantine.test.mjs tests/counts/concurrency.test.mjs tests/role-administration/native.test.mjs tests/contracts/http.test.mjs
```

## Operations and rollback

Keep all services on compatible stock readers and writers before enabling a route. Check for namespace collisions, deployment drift, authorized reviewer coverage for each unit and safe data recovery. Monitor stock mismatch, transfer command/replay signals, request errors, queue lease age and dead letters. Commands are authoritative at PostgreSQL commit. An operator should compare header, commands, delivery reference, custody entries, ledger, audit and outbox before replaying a failed verification job. Reuse the original idempotency key on lost responses.

Pause the transfer policy's accepting switch on integrity incidents. Reads and existing allocations remain protected. Disable UI exposure separately. Before use, the empty additive schema can remain installed. Once stock is committed, retain compatible guards, reconcile both sides and correct forward under review. Never downgrade to a writer unaware of open picks or in-transit custody. Preserve command history, original movement evidence and backups. Restore to an isolated environment and compare all affected positions before any cutover. Escalate unresolved loss or disposal for separate authorization.
