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

## BC-05 supplier bill verification

24 December 2026 IST · M04.04 only · PUR-003 · PROD-034 B04/B10 · [Approved regression scope](DESIGN.md#bc-05-supplier-bill-regression) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

Local Windows workspace at 5f3c4ad with earlier uncommitted barcode work present. Node 22.22.2 and pnpm 9.4.0, temporary Docker PostgreSQL 17.9 and Redis, existing API build and production Next.js browser fixture with synthetic Tenant A/B. No changes to production billing, receipt processing, storage, contracts, UI, events, permissions, dependencies or the live tracker.

| Evidence | Observed result |
| --- | --- |
| [SB05 carton and bill API](../../../tests/supplier-bills/carton-billing.test.mjs) | Mapped supplier code 000BOX identified the ₹1,500 PO expectation. Extra query amount, altered scan, forged receipt cost or total, wrong box and carton ID in place of a GRN failed. Scanning, receiving, retry, internal rescan and preview produced zero bills, zero bill links and zero bill events. One GRN added 13 sellable units. |
| Disputed draft | From 10 small and 4 large received, 3 large accepted and 1 damaged. The synthetic invoice stated ₹1,500, with 5 large billed at ₹126 against ₹125 quoted, and ₹1 tax against zero. Entered figures totalled ₹1,631. Quantity, quality, price, tax and total flags persisted as REVIEW. Two simultaneous same-key saves produced one draft, one receipt link and one event. The outstanding draft retained the supplier-stated ₹1,500. |
| Second carton | The planned 2 small and 4 large raised stock to 19. A duplicate supplier reference was refused. A distinct ₹700 draft matched. Two GRNs, two bills, two links and two events total. No cost changes to approved PO or posted GRN. Reopening the first bill preserved the discrepancy. |
| Access and control | Rejected foreign tenant reads and writes, a revoked position, absent bill write access, missing CSRF, stale sequence, changed key payload, comparison override, paid flag and carton field injection. Rejected duplicate billing of a GRN. |
| [SB01–03](../../../tests/supplier-bills/native.test.mjs) and [migration](../../../tests/supplier-bills/migration.test.mjs) | Closed inputs, exact extension, allocation warnings, SC-05, rollback fault, lease recovery and inbox deduplication passed. Eight concurrent same-key requests took 608 ms. Journal query used an index scan in 0.086 ms. Upgrade from migration 33 to 43 preserved PO, GRN and stock evidence. Prisma drift and repeat deployment passed. |
| [SB04](../../../tests/supplier-bills/browser.test.mjs) | Manual GRN selection, combined receipts, comparison, offline protection, lost response retry, journal and PO navigation passed. Four HTTP contract tests and six security tests passed. 14/14 baseline tests passed, zero skipped. |
| [SB06 browser](../../../tests/supplier-bills/carton-browser.test.mjs) | Supplier reference carried from posted GRN, received quantities and PO prices prefilled, invoice total blank. The five discrepancies appeared before save. Reopening the bill via the GRN returned the same outstanding draft due 24 January 2027. The PO link showed 4 large received. No Mark paid action. Keyboard input, Tab focus indicator, reduced-motion mode and width assertions exercised. |
| Quality checks | Supplier bill ESLint, generated contract compatibility, preflight (21 baseline + 22 additive), SAST (320 source files) and 14 cached typecheck tasks passed. Gitleaks 8.30.1 detected the synthetic control and passed 2,106 source files. Raw pnpm audit returned 1 with one low and eight moderate advisories. No high or critical findings. Repository release audit guard passed. |

**Screens.** [GRN handoff at 768 px](screens/bc05/handoff.png) · [Review at 1366 px](screens/bc05/comparison.png) · [Narrow reflow at 320 px](screens/bc05/narrow.png) · [Outstanding draft at 390 px](screens/bc05/draft.png).

**Test history.** The new API test passed both runs. SB06 timed out twice looking for the calculated amount as standalone text and then as a bold element. The captured browser output already showed the expected values. The final assertion reads the visible amount alongside its label, independently of the element used to emphasize it. SB06 then passed. All 16 distinct tests passed across the runs with zero skips. The API sequence from scan through adverse probes and comparison took 1,983 ms on the second run. The final GRN-to-editor navigation took 970 ms. No billing behavior changed.

### Commands and limitations

The baseline ran once. The new pair ran twice. SB06 was then rerun independently. The final targeted ESLint command also ran after the assertion change.

```powershell
$env:CHECKPOINT_DISABLE='1'; $env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs tests/supplier-bills/browser.test.mjs tests/supplier-bills/migration.test.mjs tests/supplier-bills/native.test.mjs
$env:CHECKPOINT_DISABLE='1'; $env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; node --test --test-concurrency=1 tests/supplier-bills/carton-billing.test.mjs tests/supplier-bills/carton-browser.test.mjs
$env:CHECKPOINT_DISABLE='1'; $env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; node --test --test-concurrency=1 tests/supplier-bills/carton-browser.test.mjs
pnpm.cmd exec eslint tests/supplier-bills --max-warnings 0; if($LASTEXITCODE){exit $LASTEXITCODE}; node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD); if($LASTEXITCODE){exit $LASTEXITCODE}; $env:M0109_BASE_SHA=(git rev-parse origin/main); node scripts/release/preflight.mjs; if($LASTEXITCODE){exit $LASTEXITCODE}; node scripts/release/sast.mjs; if($LASTEXITCODE){exit $LASTEXITCODE}; pnpm.cmd typecheck
$report=Join-Path (Resolve-Path .turbo) ("dependency-audit-m0404-bc05-"+[Guid]::NewGuid().ToString()+".json")
$raw=pnpm.cmd audit --audit-level high --json
$status=$LASTEXITCODE
[IO.File]::WriteAllLines($report,[string[]]$raw,[Text.UTF8Encoding]::new($false))
Write-Output "pnpm audit exit $status"
(Get-Content -Raw $report | ConvertFrom-Json).metadata.vulnerabilities | ConvertTo-Json
node scripts/release/gate.mjs audit $report $status
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path; node scripts/security/scan-secrets.mjs
pnpm.cmd exec eslint tests/supplier-bills --max-warnings 0
git -c core.safecrlf=false diff --check -- docs/features/M04.04 tests/supplier-bills
```

The tests used the existing M04.03 build. No production rebuild was required for the test-only change. Timings are individual local observations. Real scanner hardware, live supplier integrations, production load, formal assistive-technology certification and hosted CI were not exercised. Provider settlement, landed-cost allocation, legal invoicing, profit and tax policy remain outside approval under P1 and G-03/G-06.

**PASS_REVIEW_REQUIRED.** Independent financial and security review, M04 RG2 domain evidence and human merge approval remain outstanding. No PR, merge, release or subsequent work item was performed.
