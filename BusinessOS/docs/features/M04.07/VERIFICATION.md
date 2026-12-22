# M04.07 · PASS_REVIEW_REQUIRED

23 December 2026 · STANDARD · CRM-002 / CRM-AC1 · B12 / PROD-034 · IN_REVIEW

[Design](DESIGN.md) · [Change map, access boundaries and rollback](IMPLEMENTATION_EVIDENCE.md)

Tested locally against c2a68f826aba7beb1d59def19a09b160f12859f8 plus existing working tree changes, including M04.01–06. Windows, Node 22.22.2, pnpm 9.4.0, PostgreSQL 17.9, Redis/BullMQ, Nest/Supertest, Next production build and HTTPS Chromium. Disposable data only. Human review required before merge. No reviewer, new PR, deployment or merchant approval recorded.

## What passed

| Case | Observed outcome |
|---|---|
| EN1 · contract and state | Accepted six inbound channels. Rejected invalid date, empty interest, unknown channel, unsafe photo URL, injected send/stage/currency fields, negative or fractional minor units, empty completion and illegal transitions. |
| EN2 · persistence | 1/1. Migrated 36 → 37 with a pre-existing workspace unchanged. Empty new collection, Prisma drift check and repeat deploy passed. |
| EN3 · lifecycle | Instagram interest with 129999 paise. Contacted, reassigned, completed, quoted, lost, reopened with identical customer and task, then contacted, quoted and won. Eleven immutable activities. The active profile resolved after merge and the original FK stayed intact. Expiring the remaining phone enquiry dismissed its task and cleared the customer's open view. Reopening won and expired records failed. No stock movements. |
| EN3 · privacy and authority | Signed out 401, staff and non-elevated owner 403, foreign tenant, branch and assignee 404. Wrong CSRF rejected. Social channel assumed no contact permission. Phone consent withdrawal reflected on the next read. Invalid photo and rejected scan failed. Authorized image replay yielded one WebP attachment without EXIF. |
| EN3 · concurrency and recovery | Injected SQL 40001 returned expected 503 with zero enquiries and zero enquiry events. Concurrent same-key creates returned identical receipts. Changed payload and duplicate linked interest rejected, including after merge. Competing assignments returned 201 and 409. Old assignee lost the personal action and could not complete it. Wrong-generation job ignored, expired lease recovered, 33 events verified once each after replay. |
| EN3 · measurement | Final synthetic run took 2,059 ms for 20 sequential creates and three paged requests. EXPLAIN ANALYZE on the branch and assignee overdue query reported Index Only Scan and 0.17 ms. This small synthetic sample includes a rejected cursor reuse. No sustained throughput or production latency claim. |
| EN4 · customer handoff | Chromium created a customer and used View enquiries without retyping their name. Dropping a successful 201 and retrying produced one enquiry. Owner reassignment removed the overdue action from the former personal queue. List → board → quoted → lost → reopened retained one customer. A duplicate warning left the draft editable. Cancel returned to the list. Profile showed overdue review. Workspace change cleared history. |
| Regression and tooling | Combined API run 4/4 including CRM1 and CRM2. Final EN1 and EN3 rerun 2/2. Browser run 2/2 including CRM4. Zero skipped in these runs. Builds, Prisma validation, lint and boundaries (350 modules, 1,623 dependencies), targeted ESLint and 14/14 typechecks passed. Contract checks passed against HEAD and origin/main (edef326). Static analysis passed for 289 files. Gitleaks 8.30.1 detected the positive control and passed the source scan. Release preflight reported 21 baseline and 16 additive migrations. |
| Local smoke | Self-closing check passed. Blank fixture with 37 migrations, 27 web routes including enquiries, local inbox, signed-out session, password login and JWT refresh, recovery and session revocation, workspace creation and INR pricing. |

The first native attempt stopped during Prisma fixture setup before integration assertions. A fresh run passed. The additional browser regression checks a correction made during review. Duplicate business conflicts allow edits, while stale versions still require reload.

## UI evidence

[Mobile create](screens/create.png) · [Mobile board](screens/mobile-board.png) · [Tablet follow-up](screens/overdue.png) · [Desktop list](screens/list.png) · [Desktop board](screens/board.png) · [Reopened history](screens/history.png)

Chromium at 320, 820 and 1366 CSS pixels with reduced motion enabled. Checked document width, keyboard activation, visible focus on Tab, labelled inputs, text status alongside colour, accessible action names and non-drag alternatives. Reviewed the captured layouts for clipping, legibility, primary actions and status hierarchy. No independent WCAG audit, instrumented contrast sweep, assistive technology study, merchant task timing or production load test performed.

## Commands

Run from the BusinessOS root with the fixture tools installed. Browser settings below are local paths used for this run.

```powershell
pnpm.cmd --filter @businessos/database db:validate
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
node --test tests/enquiries/migration.test.mjs
node --test --test-concurrency=1 tests/enquiries/native.test.mjs tests/customers/native.test.mjs
node --test tests/enquiries/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test --test-concurrency=1 tests/customers/browser.test.mjs tests/enquiries/browser.test.mjs
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/enquiries tests/workspaces/fixture.mjs scripts/local/session.mjs --max-warnings 0
pnpm.cmd exec eslint tests/enquiries --max-warnings 0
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

## Open decisions

**Dependency audit failed** with exit 1 and 11 findings, including high advisories for plist (GHSA-rwwr-mcmf-whxp) and mysql2 (GHSA-f763-mv98-7rv9), previously recorded in [M04.06](../M04.06/VERIFICATION.md). No dependency changes. Resolve or formally disposition before release.

The result covers the synthetic workflow only. Human code review remains pending. No live permission grants, messaging, production scanning or quote conversion. Retention and provider approvals remain open for real data. M04.08 remains unstarted.
