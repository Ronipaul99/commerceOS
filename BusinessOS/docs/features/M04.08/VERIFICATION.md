# M04.08 · PASS_REVIEW_REQUIRED

23 December 2026 · STANDARD · CRM-003 / G-04 · B12 / PROD-034 · IN_REVIEW

[Design](DESIGN.md) · [Change map, order boundary and rollback](IMPLEMENTATION_EVIDENCE.md)

**Scope of result** — synthetic quotation workflow through durable, freshly validated draft-order command. Actual sales-order creation and stock allocation at confirmation are NOT_RUN pending M05.01–03. No confirmed order, reservation, customer message, payment, export or production enablement. The user confirmed M03 and RG2 role coverage in the conversation after the historical closeout. M04.07 remains in review. Human review and independent review of pricing, access and inventory concurrency remain pending before merge. No PR or new commit.

Tested the shared Windows checkout at c2a68f826aba7beb1d59def19a09b160f12859f8 plus existing changes, Node 22.22.2, pnpm 9.4.0, PostgreSQL 17.9, Redis/BullMQ, Nest/Supertest, Next production build and HTTPS Chromium. Synthetic Tenant A/B only.

## Results

| Check | Actual evidence |
|---|---|
| QT1 validation | PASS. Positive exact decimal quantity. Rejected duplicate SKU, injected price, paid or tenant fields, invalid leap day, zero quantity, invalid deposit and unconfirmed decision. |
| QT2 upgrade | PASS 1/1. PostgreSQL 37 → 38 preserved pre-existing workspace, empty quotations, repeat deployment and Prisma drift check. |
| QT3 lifecycle | PASS. Expired revision 1 rejected acceptance. Revision 2 accepted without stock. Empty inventory prevented conversion. A price change from 501 to 530 paise blocked the old revision. Revision 3 required new acceptance. Selling 0.25 of the required 1.25 KG blocked conversion. Replenishment allowed one command for revision 3. Exact half-even total 664 paise including a synthetic 2 paise tax response. Zero pickup shipping charge. Original price and six history entries retained. Missing tax treatment left payable null and rejected acceptance. |
| QT3 integrity | PASS. Staff, foreign tenant and SKU, customer from another branch, blocked branch, bad CSRF, absent or reused key, stale version, excessive deposit and immutable line deletion rejected. Forced SQL 40001 yielded expected 503, state remained ACCEPTED. Two concurrent requests with the same key returned one receipt. Another conversion and further revision failed. No reservations created or change to available stock on conversion. Wrong generation ignored, expired lease recovered and replay left 27 verified inbox records for 27 events. Checked payload exclusion of customer and price data. |
| QT3 measurement | Final run took 4,040 ms for 20 sequential drafts plus two list requests. Signed cursor rejected a filter change. EXPLAIN ANALYZE of the tenant and branch keyset probe used Index Only Scan in 0.127 ms. Small fixture only. No sustained load or SLA claim. |
| M03.04 regression | PASS. Scope, schedules, discount authority, override, audit and repricing suite passed alongside QT1 and QT3, 3/3 with zero skips. Includes expected induced failure. |
| QT4 browser | PASS 1/1, zero skips. Branch selection, masked customer lookup, SKU and 1.25 quantity, optional deposit, revision without re-entering customer, explicit acceptance and handoff. Dropped successful conversion response and retried with one database command. Inspected accepted terms, returned to list and cleared on workspace change. |
| Engineering | PASS. Prisma validation, both builds, lint with 357 modules and 1,674 dependencies, targeted ESLint, all 14 typechecks, generated OpenAPI compatibility against HEAD and origin/main, targeted static analysis of 296 files, Gitleaks 8.30.1 positive control and 1,979 files, release preflight 21 baseline plus 17 additive migrations and whitespace check. |
| Local launcher | PASS. Self-closing check with 38 migrations, zero seeded accounts and workspaces, 28 web routes including quotations, local inbox, signed-out session, password login, JWT refresh, recovery and session revocation, new workspace and INR pricing. Local default tax treatment remains unconfigured. The complete conversion test uses the approved pricing test fixture. |
| Dependency audit | OPEN. Exit 1, 11 findings including high plist GHSA-rwwr-mcmf-whxp and mysql2 GHSA-f763-mv98-7rv9, as in [M04.07](../M04.07/VERIFICATION.md). Resolve or formally disposition before release. No dependency updates. |

Initial QT2 named the wrong preceding directory. Corrected the check to 20261223000300_enquiries. QT3 setup duplicated the inventory fixture's tenant insertion. Removed the extra bootstrap and enabled the existing test worker fixture. Lint identified an unused pricing proof binding. Replaced it with an explicit snapshot field list. QT4 timed out on a wrapped select label. Used accessible combobox roles and waited for branch selection. Reran affected checks successfully.

## Visual and accessibility evidence

[Create · 320](screens/create.png) · [Draft · 1366](screens/draft.png) · [Accepted · 820](screens/accepted.png) · [History · 1366](screens/history.png) · [Handoff · 320](screens/mobile.png) · [List · 1366](screens/list.png)

Reviewed the six captured layouts, labels, action placement, readable status and amount hierarchy. Chromium checked document width, keyboard entry, visible focus after Tab, accessible control names and reduced-motion mode. Full contrast instrumentation, screen-reader certification, merchant task timing and external validation were NOT_RUN.

## Commands used

```powershell
pnpm.cmd --filter @businessos/database db:validate
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
node --test tests/quotations/migration.test.mjs
node --test tests/quotations/native.test.mjs
node --test --test-concurrency=1 tests/quotations/native.test.mjs tests/pricing/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test tests/quotations/browser.test.mjs
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/quotations tests/workspaces/fixture.mjs scripts/local/session.mjs --max-warnings 0
pnpm.cmd exec eslint tests/quotations --max-warnings 0
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node scripts/release/sast.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
$env:M0109_BASE_SHA=(git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
node scripts/release/preflight.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
pnpm.cmd audit --audit-level high
git -c core.safecrlf=false diff --check
```

Live G-04 policy, statutory and retention decisions, export approval and M05 confirmation are outside this result. Follow the [rollback procedure](IMPLEMENTATION_EVIDENCE.md#rollback-and-recovery) if disabling the feature. M04.09 remains unstarted.
