# M02.08 verification

**Status** Roni paul signed off the local synthetic implementation on 8 December 2026 IST. Verification remains `PASS_REVIEW_REQUIRED` and the tracker remains `IN_REVIEW` pending independent review, staging and RG1 qualification. [Local signoff](APPROVAL.md#local-implementation-signoff) · [Design](DESIGN.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

**Candidate** Local working tree on `businessos/m02-01-mod` above `a4292e22f88e255553e83c483587c7ae7d15da99`, verified on 8 December 2026 IST. No candidate commit, PR or independent reviewer is recorded. The fixture run used Docker 29.9.3, PostgreSQL 17.9, Redis 7.4.8 and local Chromium with synthetic Tenant A/B.

| Evidence | Observed result |
| --- | --- |
| `OWN-004`, `INV-002`, `INV-AC6`, `M028-01` | Native suite passed. One selected opening-stock row created exactly one movement, one completion outbox fact and a balance of `1.25000000`. The amount snapshot was 5 USD minor units. Row provenance resolved to the fixture SKU and movement. Catalog product, variant, customer and supplier writes passed. Variant parent and unit scale were preserved. Customer provenance excluded contact details. |
| `M028-02`, `M028-03` | Native suite passed. All-rows approval and the wrong exclusion count failed before writing. Correct eligible-only approval published one row and recorded two exclusions. A conflicting two-row approval left zero posted rows, outbox facts and new balances. Concurrent same-key approval reused the receipt. Late worker replay had no effect. Lost dispatch recovered after lease expiry. A 251-row import prepared two chunks. Three injected storage interruptions produced a retryable receipt that a verified Owner resumed. |
| `M028-04`, `M028-05` | Native suite passed. Tenant B, Staff, missing step-up, bad CSRF, stale version, invalid cursor, expired approval and suspended membership were denied or failed closed as applicable. Cancellation and reversal replay were idempotent. Reservation and an existing reference blocked reversal. A permitted reversal added an immutable opposite movement, reconciled the balance to `0.00000000` and preserved the original. |
| `M028-06` | Chromium passed keyboard approval, disabled state, exact exclusion confirmation, receipt focus, refresh recovery, row filtering, cancellation, Staff denial and session expiry. Reflow passed at 320, 390, 430, 768, 1280, 1440 and 1920 px with reduced motion enabled. Visually inspected the ADS review and receipt captures. [Mobile](../../../.turbo/m0208-verification/import-review-390.png) · [Tablet](../../../.turbo/m0208-verification/import-review-768.png) · [Desktop](../../../.turbo/m0208-verification/import-receipt-1440.png) |
| ADS color contrast | Calculated WCAG relative-luminance contrast for the configured ADS token pairs. Body text on white is 17.75:1, white text on primary is 6.50:1, error text on its soft surface is 6.05:1 and the input border on white is 4.97:1. |
| Migration and generated clients | Prisma fixture validation and generation passed. Native suites applied the full migration chain in fresh databases and passed migration status and schema drift checks. OpenAPI generation and additive compatibility passed. HTTP contract and security suites passed 10 tests. Database unit suite passed six tests. |
| Regression and source checks | Both existing M02.07 fixture suites passed with the M02.08 migration present. The M02.07 preview regression included CSV, XLSX and a 10,000-row input. API and production-mode web builds, 14 typecheck tasks, lint, scoped test lint and Gitleaks 8.30.1 passed. The scan covered 1,007 files and detected the redacted positive control. M02.08 adds no dependency. |
| Fixture measurements | The selected opening row and two exclusions reconciled in 1,063.4 ms. A 251-row product batch recovered and published in 3,207.5 ms. The posted-row page query took 0.135 ms under `EXPLAIN ANALYZE`. One receipt poll returned a safe 503 under contention and recovered on retry. These values are individual fixture observations. |

## Commands

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build --webpack
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd --filter @businessos/database db:generate
pnpm.cmd --filter @businessos/database test:unit
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd exec eslint tests/import-commit tests/imports/fixtures.mjs --max-warnings 0
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs

Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
$env:M0208_EVIDENCE_DIR=(Join-Path (Get-Location).Path '.turbo/m0208-verification')
node --test --test-concurrency=1 tests/import-commit/native.test.mjs tests/import-commit/browser.test.mjs
node --test --test-concurrency=1 tests/imports/native.test.mjs tests/imports/browser.test.mjs
git -c core.safecrlf=false diff --check -- .
```

The final native and Chromium run passed two suites with zero failures and zero skips. During development, a Prisma introspection directive required an unapproved preview flag, a reversal SQL parameter had conflicting types, audit settlement exposed a competing row lock order and the first browser run used a relative navigation URL. The final checks passed after removing the Prisma preview directive, fixing parameter binding and lock order, and using the isolated browser origin. The SQL migration retains the unique opening-position index.

## Pending evidence

- `NOT_RUN` Hosted staging, hosted rollout/rollback, actual provider or inventory adapter qualification, independent review and full `SC-01`. Applicable release requirements and decision gates are recorded in the design.
- `NOT_RUN` Real Redis service shutdown during a live import, hosted outbox delivery, maximum-size commit load, browser assistive-technology review and an XLSX-specific commit fixture. Local evidence includes lease recovery, signed worker processing, storage-failure retry, CSV publication and the existing XLSX preview regression.

Rollback for this item disables fixture admission and UI, pauses dispatch and preserves the immutable history. [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)
