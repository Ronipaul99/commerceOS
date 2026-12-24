# M03.10 verification

**PASS_REVIEW_REQUIRED** | 16 December 2026 | INV-005, B03, PROD-034 | Standard risk

[Design](DESIGN.md) | [Implementation, operating limits and rollback](IMPLEMENTATION_EVIDENCE.md) | [Tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv)

Local synthetic Tenant A/B verification. Windows PowerShell, Node 22.22.2, pnpm 9.4.0, Next.js 16.4.6, Playwright, disposable Docker PostgreSQL 17.9 and Redis 7.4.8. The test target is the working tree identified in implementation evidence. Human review remains pending.

## Results

Seven distinct M03.10 tests passed. Eleven related regression tests passed. Repeat runs are counted once.

| Test | Observed behavior |
| --- | --- |
| [SM10-01](../../../tests/stock-monitor/arithmetic.test.mjs) | Explicit zero triggered low stock at zero. No threshold stayed OK. Eight-decimal comparison retained precision. Negative, non-string, excessive scale, overflow, exponent and fractional piece inputs failed. |
| [SM10-02](../../../tests/stock-monitor/native.test.mjs) | Tenant A configured 3 on stock of 5. Reserving 2 exposed 3 available and 0 allocated. Releasing ended the episode. A second hold produced one new LOW fact. Clearing removed the alert. Twelve concurrent writes using one key returned the same receipt. Stale version and changed payload returned 409. Missing CSRF and investigator edits returned 403. Cross-tenant location, variant and cursor, injected tenant, wrong-view cursor and paused writes were rejected. |
| [SM10-03](../../../tests/stock-monitor/drift.test.mjs) | Disposable fixture changed the projection from 5 to 9. The worker showed QUANTITY, journal 5, on hand 9 and unavailable stock. Duplicate delivery and repeated scans left one drift event. Acknowledgment replay returned the same result. A failed recheck kept the hold. Restoring 5 through the fixture and running again still blocked stock and writes. The second branch hid its previous low entry and exposed only its own zero totals and a generic hold. A reviewer lacking that branch was denied. Removing assignment denied replay. Authorized matching recheck restored availability and low listing. Movement rows remained identical throughout. Fact and monitor deletion failed. |
| [SM10-04](../../../tests/stock-monitor/worker.test.mjs) | A threshold of 2 followed by issuing 1 of 3 produced a scheduled low observation. Page size 1 yielded to the other tenant. A stale generation had no effect. Forced fifth-attempt exhaustion required authorized recovery once. Injected outbox failure rolled back incident creation. After expiring leases, signed BullMQ processing completed both tenants with three verified inbox effects. |
| [SM10-05](../../../tests/stock-monitor/migration.test.mjs) | Applied migration 30 over 29 with existing workspace, taxonomy, product, SKU, opening stock, balances and active, expired and converted reservations. Preservation checks, Prisma schema comparison and repeat deploy passed. |
| [SM10-06](../../../tests/stock-monitor/browser.test.mjs) | Owner corrected an invalid point, retried a lost response with the same key and saw BOWL at 10 available against 10. A branch operator acknowledged 11 against journal 10. Offline disabled recheck. The first recheck kept the hold. Matching fixture restoration and explicit recheck cleared the queue. Operator had no save control. No page errors. Low view selection to rendered SKU measured 949 ms in the screenshot run and 364 ms on rerun. |
| [SM10-07](../../../tests/stock-monitor/load.test.mjs) | 25 positions, 10,000 movements for one SKU, five pages of five with a concurrent second-tenant read per pass. Total 723.26 ms. Individual samples 198.89, 136.60, 140.12, 133.67 and 113.96 ms. PostgreSQL EXPLAIN ANALYZE on the balance grid returned Limit at 0.059 ms with 14 shared hits. The movement prefix WindowAgg took 9.722 ms with 346 shared hits. These two component queries do not measure the entire scheduled workflow. |
| Regression suite | 11 passed, 0 skipped. Four HTTP contract tests plus adjustment protections, two count workflows, opening-stock import reversal, movement recovery, reservation handoff and inter-branch transfer. |
| Build, contract and safety | API and Business Web builds passed. Prisma validated. Contract generation and compatibility passed against HEAD and origin/main. Release preflight reported 21 baseline and 9 additive migrations. Gitleaks 8.30.1 detected the synthetic control and passed the 1,535-file scan. Targeted static analysis passed 225 files. ESLint and boundary checks passed with 276 modules and 1,205 dependencies. Typecheck passed 14 of 14 tasks, 13 cached on the final run. Git whitespace check passed. |

## Repairs and rechecks

The first native and drift run stopped on a missing assert import in the new fixture. Added the import and reran both successfully. A second review found that a held SKU could still have an older LOW observation at another location. Updated the LOW query and current settings read to respect that hold without exposing other branch details. Extended SM10-03 to cover two locations. Rebuilt the API and reran SM10-02, SM10-03, SM10-04, SM10-06 and static checks successfully. Migration, load and regression results above precede that final monitor read change.

## Visual and accessibility evidence

| Scenario | Mobile | Tablet | Desktop |
| --- | --- | --- | --- |
| Owner settings | [390](settings-390.png) | [768](settings-768.png) | [1440](settings-1440.png) |
| Low stock | [390](low-390.png) | [768](low-768.png) | [1440](low-1440.png) |
| Branch investigation | [390](investigation-390.png) | [768](investigation-768.png) | [1440](investigation-1440.png) |

Reviewed all nine captures. A stacked location selector and controls allow narrow layouts. Desktop places locations and views beside the results. The discrepancy explains the variance, shows unavailable stock in text and offers an authorized recheck. The browser asserted no horizontal document overflow at 320, 390, 430, 768, 1280, 1440 and 1920 CSS pixels with reduced motion requested. Keyboard submission, input focus on validation, button focus and Enter confirmation passed. Manual focus visibility throughout the journey, measured contrast, screen reader, zoom and physical device coverage remain NOT_RUN. No WCAG certification or merchant acceptance claimed.

## Commands

Run from BusinessOS. The browser uses the existing local Playwright and OpenSSL installations. The repeated native and drift command also ran after the final API rebuild.

```powershell
node scripts/contracts/generate.mjs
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
pnpm.cmd exec eslint tests/stock-monitor --max-warnings 0
pnpm.cmd lint | Select-Object -Last 28
pnpm.cmd typecheck | Select-Object -Last 10
node --test tests/stock-monitor/migration.test.mjs
node --test --test-concurrency=1 tests/stock-monitor/arithmetic.test.mjs tests/stock-monitor/drift.test.mjs tests/stock-monitor/native.test.mjs
node --test --test-concurrency=1 tests/stock-monitor/drift.test.mjs tests/stock-monitor/native.test.mjs
node --test --test-concurrency=1 tests/stock-monitor/worker.test.mjs tests/stock-monitor/load.test.mjs
node --test --test-concurrency=1 tests/inventory/recovery.test.mjs tests/inventory/imports.test.mjs tests/reservations/transitions.test.mjs tests/adjustments/native.test.mjs tests/counts/native.test.mjs tests/transfers/native.test.mjs tests/contracts/http.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; $env:M0310_EVIDENCE_DIR=(Resolve-Path docs/features/M03.10).Path; node --test tests/stock-monitor/browser.test.mjs
# Separate session without screenshot output
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; node --test --test-concurrency=1 tests/stock-monitor/browser.test.mjs tests/stock-monitor/worker.test.mjs
```

## Review boundary

The timings are local observations. Merchant usability, full-repository end-to-end testing, production throughput, retention, cost, live scheduling and disaster recovery at production scale remain NOT_RUN. A signed-in investigator and explicit recovery authority must be configured before operational use. Keep the feature opt-in. Confirm the inclusive comparison, investigator assignments and sweep configuration with Product and Operations.

Independent inventory and security review is pending. No PR or reviewer approval is recorded. Human review is required before merge. Engineering and Operations RG2 and the release decisions in the design remain open. M04.01 has not started.
