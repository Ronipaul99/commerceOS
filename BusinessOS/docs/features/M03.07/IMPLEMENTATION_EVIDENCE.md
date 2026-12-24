# M03.07 implementation evidence

14 December 2026 IST / Synthetic workspaces only / [Design](DESIGN.md) / [Approval](APPROVAL.md) / [Verification](VERIFICATION.md)

The requester approved M03.07-A v1.0.0 in this session. The original proposal retains its Phase A state for comparison. The implementation sits on a working tree with earlier M03 changes, based on 709a934d98441dfc532540bb0e88dab48315935e. The second contract baseline was local origin/main edef3262cdc5ba85b34178929670c2eec57e948c. No isolated implementation commit, PR, deployment, production data or named independent signoff.

## Implementation map

| Trace | Review surface | Behavior and boundary |
| --- | --- | --- |
| INV-002/004, INV-AC5 | [Migration 27](../../../packages/database/fixtures/migrations/20261214000600_adjustments/migration.sql), [Prisma](../../../packages/database/fixtures/schema.prisma), [rehearsal digest](../../../infra/release/m02-migration-rehearsal.json) | Adds tenant and position keyed requests, quarantine lots, journal entries and command receipts. Includes constraints, retention and posting checks, audit vocabulary and archive guards. No projection backfill. |
| INV-001/002/003 | [Ledger](../../../apps/api/src/inventory/ledger.ts), [opening adapter](../../../apps/api/src/inventory/openings.ts), [replay](../../../apps/api/src/inventory/queries.ts), [inventory model](../../../apps/api/src/inventory/model.ts) | Existing sellable movement types and exact quantity math remain authoritative. Available equals on hand less live holds, converted commitments and pending shelf damage. The existing allocated field includes pending restrictions. The adjustment view separates both components. Quarantine counts toward one-piece physical limits across locations and never contributes to availability. |
| INV-002/004 | [Commands](../../../apps/api/src/inventory/adjustments.ts), [posting](../../../apps/api/src/inventory/adjustment-posting.ts), [sources](../../../apps/api/src/inventory/adjustment-sources.ts), [domain](../../../apps/api/src/inventory/adjustment-model.ts) | Capture an incident or a trusted inspected line. Only an authorized elevated maker may directly confirm a whole line below its configured write-off threshold. Other postings need a different authorized manager. A proven erroneous shelf disposition can be compensated only through a separately reviewed inverse. Keep the original and append both effects. |
| SEC-005 | [Policy](../../../apps/api/src/inventory/adjustment-policy.ts), [access](../../../apps/api/src/inventory/adjustment-access.ts), [roles](../../../apps/api/src/role-administration/service.ts), [reads](../../../apps/api/src/inventory/adjustment-read.ts) | Scope every read and retry to live workspace, actor, branch, location and SKU. Manager context requires an explicit synthetic grant. Enforce maker separation, approval unit and cap. Current rights precede replay. Decision validators bind the actor and reviewed state. Reuse locked position replay within a request page. |
| B03 | [Controller](../../../apps/api/src/inventory/adjustment-controller.ts), [transport](../../../apps/api/src/http/transport.ts), [OpenAPI](../../../packages/api-contracts/openapi.json), [types](../../../packages/api-contracts/src/index.ts), [client](../../../packages/api-client/src/index.ts) | Six GET operations for positions, eligible sources, request list/detail, quarantine and adjustment journal. Four POST operations for submission, approval, rejection and withdrawal. Mutations use CSRF, workspace version and idempotency key. Review decisions also require If-Match and version. |
| INV-004, AUT-004 | [Audit capture](../../../apps/api/src/audit-history/capture.ts), [Composition](../../../apps/api/src/workspaces/feature.ts), [verifier](../../../apps/api/src/inventory/verification.ts), [worker](../../../apps/api/src/imports/worker.ts) | Commit adjustment command, audit, journal effects and outbox together. Requested, posted, rejected and cancelled events use adjustment-verification. Recheck tenant, generation, lease and command data before inbox completion. Verification never reposts inventory. |
| PROD-034 | [Workspace](../../../apps/business-web/app/(owner-auth)/workspaces/page.tsx), [Navigation](../../../apps/business-web/app/(owner-auth)/workspaces/workspaces.tsx), [Inventory](../../../apps/business-web/app/(owner-auth)/workspaces/inventory/), [desk](../../../apps/business-web/app/(owner-auth)/workspaces/inventory/adjustments/desk.tsx), [styles](../../../apps/business-web/app/(owner-auth)/workspaces/inventory/adjustments/desk.module.css), [holds](../../../apps/business-web/app/(owner-auth)/workspaces/inventory/reservations/stock-holds.tsx) | Fixture-only route /workspaces/inventory/adjustments. Inventory links into review and correction. The hold summary labels combined restrictions as unavailable when enabled. Owners see stock, journal and quarantine. Managers see scoped requests and signed effects. Confirmation, uncertain-delivery retry, refresh and access loss are explicit. |
| ADJ07-01 to 09 | [Synthetic fixtures and tests](../../../tests/adjustments/) | Fictional Tenant A and Tenant B. KG scale 3, EA scale 0, example 2 KG review threshold and 10 KG manager maximum are test inputs only. No live threshold or entitlement. |

## Reproduction

Run from BusinessOS in Windows PowerShell with installed dependencies, disposable Docker services, Chromium and local TLS tooling. Node v22.22.2, pnpm 9.4.0, PostgreSQL 17.9. Playwright uses the existing repository harness, production-mode local Next build and synthetic HTTPS proxy. Configure the same installed Playwright path or its local equivalent. Commands below omit output-only filters. Results, including reruns, are in [Verification](VERIFICATION.md).

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
$env:M0109_BASE_SHA = (git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
node scripts/release/preflight.mjs
$env:GITLEAKS_BIN = (Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
node scripts/release/sast.mjs
git -c core.safecrlf=false diff --check
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd exec eslint tests/adjustments --max-warnings 0
pnpm.cmd lint
pnpm.cmd typecheck
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
$env:M0307_EVIDENCE_DIR=(Resolve-Path docs/features/M03.07).Path
node --test tests/adjustments/browser.test.mjs
node --test --test-concurrency=2 tests/adjustments/migration.test.mjs tests/adjustments/load.test.mjs
node --test --test-concurrency=1 tests/adjustments/arithmetic.test.mjs tests/adjustments/native.test.mjs tests/adjustments/quarantine.test.mjs tests/adjustments/security.test.mjs tests/adjustments/migration.test.mjs tests/adjustments/recovery.test.mjs
node --test --test-concurrency=2 tests/inventory/native.test.mjs tests/inventory/contract.test.mjs tests/inventory/imports.test.mjs tests/inventory/recovery.test.mjs tests/inventory/browser.test.mjs tests/reservations/native.test.mjs tests/reservations/concurrency.test.mjs tests/reservations/transitions.test.mjs tests/reservations/worker.test.mjs tests/reservations/browser.test.mjs tests/role-administration/policy.test.mjs tests/role-administration/native.test.mjs tests/audit-history/native.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs
node --test tests/security/http.test.mjs
node --test --test-concurrency=1 tests/adjustments/concurrency.test.mjs
node --test --test-concurrency=2 tests/adjustments/native.test.mjs tests/adjustments/quarantine.test.mjs tests/adjustments/security.test.mjs tests/adjustments/load.test.mjs tests/inventory/browser.test.mjs tests/reservations/browser.test.mjs
```

## Operational safety

- Apply the additive migration before any readers or writers that use the new tables. Keep the feature disabled outside explicit synthetic composition. UI flags alone grant no server authority.
- To pause, stop submissions and approvals through the accepting policy. Retain reads, restrictions, quarantine, command keys and evidence. If balances or pairing are suspect, freeze all affected decisions, stock changes, holds and opening reversals at the operational boundary. Drain in-flight work and isolate failed deliveries.
- Reconcile sellable prefixes and projected balances, each lot, pending damage, holds, converted allocations, decisions, immutable receipts, audit, outbox and inbox by tenant and position. Redeliver only the original references. Correct a posted mistake with a separately approved inverse.
- Preserve the additive schema and compatible readers. Reverting to a reader that ignores pending restrictions or quarantine risks overselling. Restore into isolation and verify conservation and uniqueness before resuming under review. No destructive downgrade or live restore was run.

## BC-03 adjustment position selection · 23 December 2026 IST

[Approved design](DESIGN.md#bc-03-adjustment-position-selection) · [Decision](APPROVAL.md#bc-03-adjustment-position-selection--23-december-2026-ist) · [Verification](VERIFICATION.md#bc-03-verification) · B03 / INV-002/004 / PROD-034

| Area | Scope and impact |
| --- | --- |
| [Adjustment desk](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/adjustments/desk.tsx) | Added the shared standalone BarcodeLookup beside Item and location for an Owner with a permitted stock position. Manual selection remains available. No scanner listener outside the field. No lookup form in a report or review dialog. |
| Identity and scope | GET /api/v1/catalog/products/lookup/barcode resolves the active product and variant. GET /api/v1/inventory/adjustment-positions refreshes the authorized list with pagination. Require one match for variant ID, SKU, branch ID and location ID. The regular initial selection fallback is excluded for scans. Subsequent scoped reads populate requests, sources, journal and quarantine before displaying a selection. |
| [Interaction](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/adjustments/desk.module.css) | Use existing ADS tokens and a wrapping input row. Announce the selected SKU, site and current available quantity or stock discrepancy. Editing, manual selection, disconnect and context changes cancel superseded lookups. Failed matches keep the existing selection. Loss of the current grant clears the view. Switching items with a draft requires explicit discard confirmation. |
| Stock and approvals | The scanner has no write path. The existing New adjustment dialog, source rules, reason codes, threshold, explicit confirmation, request ID, version and maker/checker rules remain in force. The [shared field](../../../packages/ui-web/src/barcode-lookup.tsx) accepts an optional location hint. Only Adjustments supplies it. Other callers retain their original text. No DB, REST, events, entitlements, policy, tracker or dependency changes. |
| Risk and rollback | A stale response could misdirect an adjustment. Restore the preceding adjustment desk and scoped CSS if needed. Verify the manual selector, request review and journal at the same site. Preserve all database records and existing restrictions. Investigate any separately posted mistake through the existing compensating workflow. No production rollback, deployment or data conversion was performed. |
