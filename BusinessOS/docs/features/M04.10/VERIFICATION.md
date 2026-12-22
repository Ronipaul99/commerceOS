# M04.10 · PASS_REVIEW_REQUIRED

23 December 2026 IST · HIGH · SOC-002 / INV-003 · B05, B01, B03 · PROD-034

[Approved design](DESIGN.md) · [Implementation, limitations and rollback](IMPLEMENTATION_EVIDENCE.md)

**Scope of the result.** Approval was recorded in this conversation for the documented synthetic scope. The Inventory allocation reference is the sole destination. The test workflow never confirms a sales order, collects money or sends a request to a buyer. Full SC-02 remains dependency-blocked for real order confirmation, verified partial payment, fulfilment and final settlement. Human and independent stock, access and financial review are pending. No PR, new commit, merge, deployment, M04 closeout or M05 work.

Tested the shared working tree at c2a68f826aba7beb1d59def19a09b160f12859f8 plus existing changes. Windows, Node 22.22.2, pnpm 9.4.0, PostgreSQL 17.9 in Docker, Redis/BullMQ, Nest/Supertest and Next.js 16.4.6 over HTTPS in Chromium. Synthetic Tenant A/B only.

## Test record

| Test | Result and observation |
| --- | --- |
| SB2 · [database](../../../tests/social-bookings/migration.test.mjs) | Passed 2/2. First rehearsal exceeded the 180 s harness timeout. Reran with 360 s per test and unchanged application timeouts. The final run took 63.85 s overall. Upgrade 39 → 40 preserved the existing workspace and passed drift and repeat deployment. Rehearsal with actual M04.09 open, closed, released and elapsed holds preserved quantities, IDs, timestamps, reservation state and outbox history. Exactly three links and zero fabricated commands. SHA-256 471ae7637edd53c4b2996fe2290e93893ad0acb653f8ee68f9c74045578f816f matches the manifest. |
| SB1 · [authority and validation](../../../tests/social-bookings/native.test.mjs) | Passed. Closed input, positive paise with bigint bounds, tenant B, denied branch, staff access, invalid internal grant, CSRF, missing idempotency, stale proof, stale version, duplicate request, excessive amount, disabled destination and forced tenant throttling. The observed 503 responses cover a disabled destination and an injected transaction failure. |
| SB3–6 · same fixture | Passed. Two sessions raced for one unit, one 201 and one 409. A lost or repeated key returned the original receipt. The initial request could not be changed by reusing its key. Direct release and booking cancellation worked. Expired conversion, cancellation and payment request lost to the deadline. Repeating worker delivery left one expiry. The successful conversion survived a later worker attempt, cancellation and request. The original salesperson remained after a branch transfer. No role was granted. |
| SB5 · fault and recovery | Passed. Forced database failure on the booking action after inventory conversion left the hold ACTIVE. Event payloads excluded customer and amount data. Expired verifier lease recovered through the signed worker. Replaying the stale job did not increase verified inbox count. |
| SB8 · contention and query plan | On the final local run the simultaneous conversion succeeded and the request returned 409. A further 50 concurrent conversion attempts and 50 retries conflicted. Exactly one allocation existed. The 102 requests took 3,720.19 ms (27.42 requests/s). For the 100 contention and retry samples, p50 was 1,123.17 ms and p95 1,707.26 ms. The test raised the social request budget to 500 for this burst only. The reduced deadline join with EXPLAIN ANALYZE returned a Limit plan in 0.279 ms. This small dataset does not establish production capacity. |
| SB1/8 · [pricing and paging](../../../tests/social-bookings/paging.test.mjs) | Passed. Removing the synthetic tax evaluator disabled both price-dependent actions while preserving cancellation. The disabled policy returned 404. Twenty-one released bookings paged as 20 and 1 with no duplicates. Wrong-state and tampered cursors were rejected. Session filter and immutable source check passed. |
| SB7 · [responsive journey](../../../tests/social-bookings/browser.test.mjs) | Passed. Session timeline → booking, offline action suppression, cancel, expiry refresh, new booking, invalid amount rejected, ₹1.00 request against ₹5.03 synthetic total, allocation confirmation, lost response after HTTP 200, retry and one persisted conversion. On hand 1, reserved 1, allocated 0, available 0 became 1, 0, 1, 0. Workspace broadcast cleared private details. Checked visible Tab focus, keyboard initiation, reduced motion and no horizontal document overflow at 320, 820 and 1366 px. |
| Existing reservations and live sessions | Passed 7/7. Four inventory tests covered two-staff cancellation, 50 competing intents with 50 retries, allocation versus release, expiry versus consumption, broker loss, worker crash, quarantine recovery and redelivery. Three M04.09 tests covered browser entry, lost-response recovery, manual metadata, two-host contention, isolation, immutable history and verification jobs. The observed 500, 503 and dead-letter diagnostics in those suites were deliberate fault cases. |
| Build and security | Prisma validation, API and web builds, workspace lint (370 modules and 1,766 edges), typecheck (14/14), targeted ESLint and contract checks against HEAD and origin/main passed. SAST passed 307 files. Gitleaks 8.30.1 passed 2,031 files with a redacted positive control. Dependency audit JSON exited 1 with 8 moderate and 1 low, zero high or critical. Repository audit gate passed. No new dependency. Preflight passed (21 baseline, 19 additive, flag revision 1). |
| Local smoke | Passed with a fresh 40-migration database, zero initial accounts/workspaces, JWT refresh, password recovery, old-session revocation, workspace creation, INR, 30 web routes, inbox and signed-out check. Process exited 0. |

## UI evidence

[Active hold](screens/hold.png) · [Released](screens/released.png) · [Expired](screens/expired.png) · [Branch list](screens/list.png) · [Amount entry](screens/request.png) · [Confirmation](screens/confirm.png) · [Uncertain response](screens/retry.png) · [Allocated](screens/allocated.png) · [Mobile result](screens/mobile.png)

## Commands

Run from BusinessOS with the local Docker engine and existing installed fixture tools. The browser variables below identify local test tooling.

```powershell
pnpm.cmd --filter @businessos/database db:validate
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
node --test tests/social-bookings/migration.test.mjs
node --test tests/social-bookings/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test tests/social-bookings/browser.test.mjs
node --test --test-concurrency=1 tests/social-bookings/native.test.mjs tests/social-bookings/browser.test.mjs
node --test tests/social-bookings/paging.test.mjs
node --test --test-concurrency=1 tests/reservations/native.test.mjs tests/reservations/concurrency.test.mjs tests/reservations/transitions.test.mjs tests/reservations/worker.test.mjs tests/social-sessions/native.test.mjs tests/social-sessions/browser.test.mjs
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/social-bookings tests/workspaces/fixture.mjs scripts/local/session.mjs --max-warnings 0
pnpm.cmd exec eslint tests/social-bookings --max-warnings 0
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
$env:M0109_BASE_SHA=(git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
node scripts/release/sast.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
$report=Join-Path (Resolve-Path .turbo) ("dependency-audit-"+[Guid]::NewGuid().ToString()+".json")
$raw=pnpm.cmd audit --audit-level high --json
$status=$LASTEXITCODE
[IO.File]::WriteAllLines($report,[string[]]$raw,[Text.UTF8Encoding]::new($false))
Write-Output "pnpm audit exit $status"
(Get-Content -Raw $report | ConvertFrom-Json).metadata.vulnerabilities | ConvertTo-Json
node scripts/release/gate.mjs audit $report $status
node scripts/release/preflight.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
git -c core.safecrlf=false diff --check
```

## Boundaries for review

- The ordinary local launcher lacks a configured tax treatment. Price-dependent actions require a complete server total. The successful conversion journey used the existing synthetic pricing fixture. No tax calculation policy was introduced.
- NOT_RUN — actual M05 sales order handoff, verified financial capture, settlement, native Expo identity and devices, exhaustive accessibility audit, merchant task timing, full repository regression, production performance or disaster recovery. No external merchant acceptance claimed.
- Live G-04, G-05, G-06 and G-12 remain subject to their owners. G-16 remains pending. Independent review and human merge approval are required. M05.01 stays NOT_STARTED.
