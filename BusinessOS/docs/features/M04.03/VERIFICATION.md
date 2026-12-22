# M04.03 · PASS_REVIEW_REQUIRED

22 December 2026 · HIGH · PUR-002, INV-AC3, SC-05, PROD-034 B04/B10 · Live tracker **IN_REVIEW**

The requester approved the [synthetic design](DESIGN.md). [Implementation, file trace and rollback](IMPLEMENTATION_EVIDENCE.md) describe the resulting local changes. This is author verification on c2a68f8 plus the existing working tree including M04.01 and M04.02. Local origin/main was edef326. No new commit, PR, reviewer signoff, production deployment or external validation. Independent security and inventory concurrency review and human merge approval remain mandatory.

## Observations

| Probe | Actual outcome |
| --- | --- |
| GR03-01, exact units | PASS. Eight-place split parsed exactly. Rejected negative and zero delivered, bad precision, incorrect splits, nonnumeric input, injected cost, duplicate variant, missing evidence and invalid lot reference. Approved unit cost 250 minor units preserved. |
| GR03-02, SC-05 | PASS. PO for 10 KG, on hand and available 0. Receive 6 including 1 damaged. On hand and available both 5, quarantine 0 and open 4. Independent manager posts 1 to quarantine. Receive 4 intact. On hand and available both 9, quarantine 1, open 0. A separate tenant received an entirely defective line with no sellable movement, received another shipment before review, then closed only the remaining 4. |
| GR03-03, concurrent writes | PASS. Two same-key requests returned the same result. Replay after commit was stable. Changed intent and normalized duplicate delivery rejected. Fifty competing final deliveries yielded one 201 and 49 conflicts. Cancellation and receipt raced with one successful command. Revisions, cancellation after receipt, overreceipt, redundant closure, manual GRN creation and reversal were blocked. |
| GR03-04, isolation | PASS. Tenant B could use the same supplier delivery reference independently. Foreign PO, GRN, location, wrong branch, injected tenant, transferred cursor, missing CSRF and checker GRN reads denied. Removing owner position access hid history, detail and replay. Missing checker and wrong approval unit blocked posting. An isolated unique piece prevented a second stock intake. |
| GR03-05, atomicity and recovery | PASS for exercised faults. Forced SQL failures on receipt line, adjustment and purchasing outbox inserts returned 503 and left stock unchanged. Response loss after commit recovered one GRN with the original key. Delayed Redis worker startup, stale generation, expired lease reclaim and repeated processing produced four inbox records for four events. Five exhausted attempts produced DEAD_LETTER and stale processing added no inbox row. Expected fault observations were redacted. |
| GR03-06, migration and performance | PASS. Populated PostgreSQL 17.9 fixture upgraded 32 → 33. Prior PO versions, workspace, catalog, stock and holds survived. Prisma drift check and second deploy passed. SHA-256 924fe78cbfd1322ae0d0871b8d802ffd6369b0a7aab7d91f265a36539bd0bfb2. A deletion attempt failed with SQLSTATE 23514. |
| GR03-07, browser | PASS. Opened from PO, checked no-match and repeated keyboard scans, unchanged quantity, visible keyboard focus, explicit inspection, offline block, lost-response recovery, print privacy, manager decision in Stock adjustments, refreshed receipt history, manual second delivery, completed PO and checker restriction. No horizontal document overflow at 320, 390, 430, 768, 1280, 1440 and 1920 px with reduced motion enabled. |

### Measured local performance

Windows, Node 22.22.2, pnpm 9.4.0, Docker PostgreSQL and Redis, local Chromium, Next.js 16.4.6. Final serial browser and HTTP run took 116.04 s with 4 passed, 0 skipped. One batch of 50 requests to the same PO completed in 3,001 ms. One 50-line clean receipt posted 50 distinct movements in 3,834 ms. The tenant/order/variant sum used an Index Scan in 0.074 ms on the tiny fixture. The test also ran a tenant read alongside a different tenant’s posting. These are single local observations. No p95, merchant timing or hosted capacity claim. Review the 5-second transaction ceiling under contention and for exception-heavy deliveries.

### Synthetic screenshots

[PO handoff](screens/order.png) · [Desktop inspection](screens/inspection.png) · [Tablet](screens/tablet.png) · [Mobile](screens/mobile.png) · [320 px](screens/narrow.png) · [Review](screens/review.png) · [Posted GRN](screens/posted.png) · [Print media](screens/print.png) · [Manager decision](screens/checker.png)

The print-media check showed the GRN and hid the private inspection note. The checker saw the stock effect of 0 KG sellable and 1 KG quarantined. Keyboard scanner simulation uses exact SKU entry. Physical scanner hardware, paper output, real-device screen readers, exhaustive contrast/zoom and merchant usability timing remain NOT_RUN. No WCAG certification.

## Checks and issues

| Command group | Result |
| --- | --- |
| Database validation and migration | PASS, 1 migration test passed. |
| API and business-web builds, lint and typecheck | PASS, 14/14 typecheck tasks. Dependency rules passed across 322 modules. Targeted ESLint clean. |
| OpenAPI and generated code | PASS against HEAD and local origin/main. Release preflight returned baseline 21, additive 12 and flag revision 1. |
| Native, browser and regression tests | PASS. 3 native and 1 Chromium case in the final run. 17/17 regression tests passed during implementation before final receipt-specific refinements. Together with migration, 22 distinct passed tests. |
| Local launcher | PASS. Clean 33-migration fixture, no existing accounts or workspaces, password login, JWT refresh, workspace creation, password recovery and revocation, 24 routes, local inbox and signed-out session. Check exited. |
| SAST, secrets and whitespace | PASS. Targeted static analysis on 263 source files, Gitleaks 8.30.1 positive control detected and source scan passed on 1,867 files before final evidence. Git diff check clean. |
| Dependency audit | **FAIL, release blocked.** 11 advisories, 1 low, 8 moderate and 2 high. Existing transitive plist 3.1.1 (GHSA-rwwr-mcmf-whxp) and mysql2 3.24.4 (GHSA-f763-mv98-7rv9). No dependency or lockfile changes. |

An early one-piece test expected a KG checker to approve EA and received 422. The fixture now asserts a 409 missing-checker conflict before switching the synthetic review grant to EA. An initial reversal test targeted the movement creation route. It now exercises inventory/adjustments and asserts a 409. Final runs passed. No direct Redis process crash, new currency-exponent matrix, every simultaneous close/revise permutation or physical device run was performed. Existing worker recovery was exercised through expired leases, delayed dispatch and bounded exhaustion. Live exception policy, finance and regulated workflows remain gated. Keep the earlier M03 signoff separate from M04 release approval.

## Commands executed

PowerShell from BusinessOS. Equivalent grouped commands below omit output filtering. The browser used the installed local Playwright and OpenSSL paths.

```powershell
pnpm.cmd --filter @businessos/database db:validate
node --test tests/goods-receipts/migration.test.mjs
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/goods-receipts tests/workspaces/fixture.mjs scripts/local/session.mjs --max-warnings 0
pnpm.cmd exec eslint tests/goods-receipts --max-warnings 0
node --test tests/goods-receipts/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test tests/goods-receipts/browser.test.mjs
node --test --test-concurrency=1 tests/goods-receipts/browser.test.mjs tests/goods-receipts/native.test.mjs
node --test --test-concurrency=1 tests/purchase-orders/native.test.mjs tests/suppliers/native.test.mjs tests/inventory/native.test.mjs tests/adjustments/quarantine.test.mjs tests/stock-monitor/worker.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
$env:M0109_BASE_SHA=(git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
node scripts/release/preflight.mjs
node scripts/release/sast.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
pnpm.cmd audit --audit-level high
git -c core.safecrlf=false diff --check
```

**Stop.** Independent review pending. M04.04 has not started.
