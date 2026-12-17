# M03.05 ? Verification

**PASS_REVIEW_REQUIRED** for the approved synthetic scope on 14 December 2026 IST. [Design](DESIGN.md) ? [Approval](APPROVAL.md) ? [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

Windows PowerShell, Node 22.22.2, pnpm 9.4.0, disposable PostgreSQL 17.9 and Redis 7.4.8 Docker containers, Playwright Chromium and temporary loopback TLS. Working tree based on 709a934 with earlier catalog, media and pricing changes present. No M03.05 commit, PR, independent signoff or release. No business data migrated.

## Results

The final inventory run passed eight tests with no failures or skips in 170.066 seconds. INV-001 and INV-002 cover the ledger, quantities and audit. PROD-034 covers the visible receipt, status and recovery.

| Case | Observed result |
| --- | --- |
| [INV05-01](../../../tests/inventory/arithmetic.test.mjs) | Passed. Decimal addition, eight-place minimum, exact large signed quantity, invalid precision, exponent, negative, zero and non-string rejection. |
| [INV05-02/03](../../../tests/inventory/native.test.mjs) | Passed. Fifty simultaneous HTTP requests with one key returned 50 identical 201 receipts with one movement, projection, audit and outbox event. Received 1.25 KG, issued 0.25 and compensated back to 1.25 at version 3. Replayed the original receipt. Duplicate source, altered key payload, negative result, repeat correction and late opening rejected. Concurrent openings, cross-location one-piece receipts and last-unit issues each produced one 201 and one 409. Direct mutation and invalid catalog changes rejected. |
| [INV05-04](../../../tests/inventory/recovery.test.mjs) | Passed. Injected failures at movement, projection, audit and outbox insertion returned 500 as expected and left zero effects. A lost lease was reclaimed through Redis/BullMQ and duplicate acknowledgement left one inbox effect. Privileged fixture corruption and missing projection blocked posting and suppressed available stock. Isolated replay restored agreement. Unit drift was detected. |
| [INV05-05](../../../tests/inventory/contract.test.mjs) | Passed. Standard Owner read and elevated-write distinction, cashier denial, revoked membership replay, CSRF, missing key, stale workspace, extra fields, missing outbox scope and audit redaction. Native suite also checked Tenant B isolation, branch/location mismatch, cursor tampering and flag removal. Generated client exercised in browser. |
| [INV05-06](../../../tests/inventory/imports.test.mjs) | Passed. Explicit valid-row selection from a mixed file, cost and currency preservation, single commit under worker retry, zero fixture openings, changed unit binding rejection, eligible reversal and blocked reversal after issue. Legacy native import regression passed separately. |
| [INV05-07](../../../tests/inventory/browser.test.mjs) | Passed. Owner searched, selected a variant, submitted by keyboard and saw the receipt and quantities. Rejected an excessive issue while retaining input, refreshed, issued, corrected and recovered from a stale version. Dropped a committed response and retried once. Retained receipt across failed refresh. Reduced motion and no document overflow at 320, 390, 430, 768, 1280, 1440 and 1920 CSS px. [Desktop](inventory-1440.png) ? [Tablet](inventory-768.png) ? [Mobile](inventory-390.png) |
| [INV05-08 upgrade](../../../tests/inventory/migration.test.mjs) | Passed 24 to 25 migrations, prior workspace, category, product and SKU preservation, Prisma drift check and repeat deploy. Fresh deployments exercised by native suites. Migration SHA-256 (LF) 63f7674a919993f4b25076e92d621dead8bb8989d0d399f60648bf32a17c3d2b. |
| [INV05-08 load](../../../tests/inventory/load.test.mjs) | Passed with 10,000 positions and 10,000 movements for one SKU. Grid LIMIT plan 0.139 ms with 25 shared hits. Prefix WindowAgg 16.403 ms with 702 shared hits. These are component queries. A concurrent burst of 40 Tenant A reads, 10 competing writes and five Tenant B reads yielded 45 HTTP 200, one 201 and nine 409. Final available 10,001. Elapsed 6,383 ms, 8.62 requests/s, p50 3,825 ms and p95 6,160 ms. Includes waiting, session validation and replay. This local hot-position tail latency needs review before wider use. |

## Commands and supporting results

Run from BusinessOS. Set M0202_PLAYWRIGHT_MODULE to the installed Playwright index.mjs, M0202_OPENSSL to Git's openssl.exe and M0305_EVIDENCE_DIR to this directory. For each standalone outbox/telemetry native suite use a fresh redis:7.4.8-alpine container with a random loopback host port mapped to 6379, set M0106_REDIS_URL to that loopback address and stop the container after the suite.

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/api exec tsc -p tsconfig.json
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd lint
pnpm.cmd exec eslint tests/inventory --max-warnings 0
pnpm.cmd typecheck
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse origin/main)
node --test --test-concurrency=2 tests/inventory/load.test.mjs tests/inventory/browser.test.mjs tests/inventory/native.test.mjs tests/inventory/imports.test.mjs tests/inventory/arithmetic.test.mjs tests/inventory/contract.test.mjs tests/inventory/recovery.test.mjs tests/inventory/migration.test.mjs
node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs tests/release/controls.test.mjs tests/role-administration/policy.test.mjs tests/catalog-taxonomy/embedded.test.mjs
node --test --test-concurrency=2 tests/inventory/native.test.mjs tests/inventory/imports.test.mjs tests/import-commit/native.test.mjs tests/branch-settings/native.test.mjs tests/role-administration/native.test.mjs tests/catalog-products/native.test.mjs tests/audit-history/native.test.mjs tests/outbox/isolation.test.mjs
node --test tests/outbox/isolation.test.mjs
node --test tests/telemetry/controls.test.mjs
node --test tests/telemetry/native.test.mjs
$env:M0109_BASE_SHA = (git rev-parse origin/main)
node scripts/release/preflight.mjs
node scripts/release/sast.mjs
$env:GITLEAKS_BIN = (Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
git -c core.safecrlf=false diff --check
```

- HTTP, security, release, role policy and taxonomy checks passed 28 tests. Existing branch, role, catalog, audit and import native suites passed six tests. The combined native run passed eight of nine including two inventory tests. The outbox suite could not start without its dedicated Redis URL. Its isolated rerun passed all seven reported tests. Telemetry passed three controls and four native tests. Node counts include parent tests where reported.
- Earlier focused runs identified a cross-tenant test ID in the opening race and a browser selector matching the wrong label. Corrected the test setup and used the combobox role. Initial single-statement load seeding exceeded fixture statement timeout. Batched synthetic inserts without increasing the timeout. The first contention run returned eight 500s under pool pressure. Added bounded per-tenant admission ahead of the transaction and avoided unnecessary grid work for exact SKU reads. The final run above had zero 5xx responses in the load case.
- API and Business Web builds, strict typecheck, lint, dependency checks, Prisma validation, generated contract compatibility and diff checks passed. Initial preflight and secret scan lacked environment variables. Reran with origin/main edef326 and the installed Gitleaks 8.30.1. Preflight verified 21 baseline and four additive migrations. Targeted SAST and redacted secret scan passed with a detected positive control.

## Review limits

NOT_RUN for hosted rollout, production traffic, full backup restoration, live migration of historic fixture openings, real merchant usability measures, full manual assistive technology and contrast certification. The UI tests use an elevated session. API tests exercise standard access and denial. The simulated inventory lease loss and the general outbox crash tests are separate. No independent reviewer has signed off on stock concurrency, permissions, recovery or RG2. Keep the synthetic flags off outside the controlled fixture. M03.06 has not been started.
