# M04.04 · PASS_REVIEW_REQUIRED

**23 December 2026 · India currency recheck.** The requester selected INR for the India market. The current flow records INR 25.00 due against an entered line calculation of INR 28.70. The original USD observations and screenshots below remain historical. See [entry](screens/inr/entry.png), [comparison](screens/inr/comparison.png), [mobile](screens/inr/comparison-phone.png), [draft](screens/inr/draft.png) and [journal](screens/inr/journal.png).

The API build, targeted ESLint, launcher check (new workspace INR, exponent 2, 25 routes), five unit and fourteen integration/browser cases passed with zero skipped. Checked INR on pricing, imports, [PO approval](../M04.02/VERIFICATION.md), GRN and bill snapshots. Explicit foreign currency and incorrect exponent checks failed closed. Historical amounts were not converted. The previous approval and release gates still apply.

```powershell
pnpm.cmd --filter @businessos/api build
node --test tests/imports/format.test.mjs tests/pricing/evaluator.test.mjs
# Use the Playwright and OpenSSL environment variables from the command section below.
node --test --test-concurrency=1 tests/pricing/native.test.mjs tests/purchase-orders/native.test.mjs tests/supplier-bills/browser.test.mjs tests/supplier-bills/native.test.mjs tests/import-commit/native.test.mjs tests/inventory/imports.test.mjs tests/reservations/opening.test.mjs tests/pricing/browser.test.mjs tests/purchase-orders/browser.test.mjs tests/goods-receipts/native.test.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
```

23 December 2026 · PUR-003 · G-03/G-06 defaults · PROD-034 B04/B10 · IN_REVIEW

[Design](DESIGN.md) · [Implementation, changed files and rollback](IMPLEMENTATION_EVIDENCE.md) · [Execution prompt](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.04.md)

Author verification on Windows, Node 22.22.2, pnpm 9.4.0, Next.js 16.4.6, local Chromium and disposable Docker PostgreSQL 17.9 and Redis. Base HEAD c2a68f8, local origin/main edef326. Existing uncommitted authentication, supplier, PO and GRN work retained. Only synthetic Tenant A/B exercised. No new PR, commit, live release or reviewer approval.

## Acceptance evidence

| ID | Observation | Result |
| --- | --- | --- |
| SB01 | Rejected extra tenant or paid fields, invalid dates, money and duplicate lines/receipts. Exact half-even extension of 0.5 × 5 minor units yielded 2. Exercised exponents 0, 2 and 3 in synthetic comparisons and flagged ambiguous quote allocation. | PASS |
| SB02 / SC-05 | PO 10, delivered 6 including 1 damaged, manager confirmed 1 quarantined, then delivered 4. Both receipts linked once. Stock remained 9 sellable, 1 quarantined. Tenant B independently matched a clean single delivery with the same reference. | PASS |
| PUR-003 variance | Billed 11 vs 10 delivered and 9 accepted, USD 2.60 vs 2.50 PO price, USD 0.10 vs zero quoted tax. The view flagged all three differences, isolated stock and a total mismatch. USD 28.70 computed from entered lines vs USD 25.00 stated. The journal preserved USD 25.00 as a draft due 2027-01-21 with Review needed. No paid field, payment action or cost posting. | PASS |
| SB02 access and replay | Foreign receipt, cross-tenant mixed selection, foreign bill, transferred cursor, stock checker, missing CSRF, revoked write, revoked position, stale tag and mass-assignment attempts denied. Revoking position access hid the draft and prevented replay. Same supplier normalized reference blocked on another order. Different keys racing for a receipt produced 201 and 409. Same-key requests returned one identity. | PASS |
| SB03 consistency | Forced link insertion failure returned 503 and left zero drafts or bill outbox rows. Retried successfully. DELETE failed with SQLSTATE 23514. Private reference and note excluded from comparison JSON. Journal omitted note and sealed bytes. Delayed dispatch, stale generation and expired lease reclaim tested. Signed worker and duplicate processing left two inbox records for two bills. | PASS |
| SB03 migration | Populated 33 → 34 upgrade preserved workspace, catalog, PO versions, stock balances, reservations and an existing GRN with its linked stock movement. Prisma drift check and second deploy passed. No pre-existing bill was fabricated. LF-normalized SHA-256 92c25e8ad9006efcb3c212daba11835a8b84d001308c7fb5d8d4432d8d76f476. | PASS |
| SB04 browser | Owner followed GRN-1 to the bill, selected GRN-2, checked prefill, date validation, comparison, edit preservation, offline block and lost response after commit. Retry recovered one draft. GRN-2 reopened that draft. The journal linked back to PO-1. Visible keyboard focus, reduced motion and no horizontal document overflow at seven widths. | PASS |

**24 distinct automated tests passed** across the 22-case serial integration/regression run, one Chromium scenario and one migration rehearsal. Zero skipped in these passing runs. The 22-case run covered supplier bills, GRNs, purchase orders, suppliers, inventory, quarantine, stock monitor, contracts and security. It took 390.59 s. Chromium took 57.64 s and the expanded migration run took 54.15 s including fixture overhead.

Eight concurrent same-key saves completed in 1,865 ms during the combined run. The isolated first run measured 442 ms. A small tenant/number history lookup used an Index Scan and took 0.161 ms in the combined fixture. This was a simplified query, not the full permissions-filtered page. No hosted SLA, p95, external merchant timing or production throughput measured.

### Captured UI

[Entry 1440](screens/entry.png) · [Tablet 768](screens/entry-tablet.png) · [Mobile 390](screens/entry-phone.png) · [Narrow 320](screens/entry-narrow.png) · [Comparison 1280](screens/comparison.png) · [Comparison 430](screens/comparison-phone.png) · [Draft 1920](screens/draft.png) · [Journal 1280](screens/journal.png)

### Quality gates and residual risks

| Check | Actual outcome |
| --- | --- |
| API and web build, Prisma validation | PASS. New private supplier-bills route included. |
| Lint, targeted ESLint and TypeScript | PASS. 330 modules and 1,513 dependencies checked for boundaries. 14/14 typecheck tasks passed. |
| OpenAPI generation and compatibility | PASS against HEAD and local origin/main. Release preflight baseline 21, additive 13, flag revision 1. |
| Static analysis and secrets | PASS. 271 source files in targeted analysis. Gitleaks 8.30.1 detected its positive control and passed the 1,891-file source scan before final evidence. Git diff whitespace check passed. |
| Local launcher check | PASS. Clean 34-migration fixture, zero accounts and workspaces initially, password sign-in, JWT refresh, workspace creation, recovery and revocation, 25 web routes, local inbox and signed-out session. Process exited. |
| Dependency audit | FAIL. 11 advisories including two existing high-severity transitive findings, plist (GHSA-rwwr-mcmf-whxp) and mysql2 (GHSA-f763-mv98-7rv9). Release remains blocked. No dependency changes. |

The first browser run looked for an isolated total string although the value shared a container with the label. Scoping the assertion to that field passed on rerun. The first expanded migration test reached repeat deployment and reported Prisma migrate deploy failed (null). No specific database error was returned. The unchanged expanded test passed when repeated alone. No shared timeouts changed.

Manual screen reader, physical-device and exhaustive contrast/zoom validation, production-scale load, live external validation, hard Redis crash and bill-specific dead-letter exhaustion remain NOT_RUN. The shared worker regression tested exhaustion. The isolated draft journal supports whole receipts for one PO. Corrections, settlement and partial payment, landed-cost allocation and statutory tax calculations stay gated. No P1 settlement portion of SC-05 was executed.

## Reproducible commands

PowerShell from BusinessOS. Output-only filters and repeated runs omitted.

```powershell
pnpm.cmd --filter @businessos/database db:validate
node --test tests/supplier-bills/migration.test.mjs
pnpm.cmd --filter @businessos/api build
node --test tests/supplier-bills/native.test.mjs
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
pnpm.cmd --filter @businessos/business-web build
node --test --test-concurrency=1 tests/supplier-bills/native.test.mjs tests/goods-receipts/native.test.mjs tests/purchase-orders/native.test.mjs tests/suppliers/native.test.mjs tests/inventory/native.test.mjs tests/adjustments/quarantine.test.mjs tests/stock-monitor/worker.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test tests/supplier-bills/browser.test.mjs
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/supplier-bills tests/workspaces/fixture.mjs scripts/local/session.mjs --max-warnings 0
pnpm.cmd exec eslint tests/supplier-bills --max-warnings 0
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

**Review required.** Independent financial and security review and human merge authorization are pending. M04 RG2 domain evidence remains open. No M04.05 work started.
