# M02.10 verification

**Status** Roni paul confirmed local testing and signed off the M02.10 local synthetic implementation on 8 December 2026 IST. Verification is `PASS_REVIEW_REQUIRED` and the tracker is `IN_REVIEW` pending independent review and hosted qualification. [Local signoff](APPROVAL.md#local-implementation-signoff) · [Design](DESIGN.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

**Candidate** Local working tree on `businessos/m02-01-mod` above `a4292e22f88e255553e83c483587c7ae7d15da99`, verified on 8 December 2026 IST. The preflight and predecessor acceptance are recorded separately. Node 22.22.2, pnpm 9.4.0, Prisma 7.10.1, PostgreSQL 17.9, Redis 7.4.8 and headless Chromium exercised fictional Tenant A/B in disposable local fixtures. Candidate commit, PR and independent reviewer are pending. [Preflight](PLANNING_EVIDENCE.md) · [M02.09 signoff](../M02.09/APPROVAL.md#local-implementation-signoff)

| Check | Observed result |
| --- | --- |
| Master §§4 and 20, `M0210-01` | Branch update produced one entry with Owner membership, occurrence time, controlled reason, request correlation and an allowlisted diff. An actual opening-stock import and reversal through the M02.08 fixture wrote linked movement evidence. The reversal recorded `1.25000000` to `0` and the original and compensating movement quantities summed to zero. |
| `M0210-02` | Tenant B could not fetch an A event or download. Foreign branch selection, cursor replay after scope or filter change, staff and basic-assurance sessions denied. The synthetic support port required an explicit operator/case grant with current expiry and matching branch and returned the minimized fields. |
| `M0210-03` | Invalid salary, email and provider fields rejected at capture. The domain branch name was absent from the projected audit and CSV. Role grant and revocation, employee creation and profile submission and withdrawal produced scoped entries. A protected bank reference was absent from the persisted changes. SQL roles and append-only triggers blocked evidence mutation. |
| `M0210-04` | Native tests verified concurrent source replay and conflicting source reuse, transaction rollback on forced audit insert failure, and auditable branch removal. Fresh and additive migrations passed. Applying the upgrade twice preserved an earlier branch audit record and kept the new tables empty on upgrade. |
| `M0210-05` | Same-key export retries preserved the artifact. Changed filters with the same key failed. Revoked export access, cross-tenant, alternate-session and expired proofs denied. Racing redemptions returned one download and one denial. The CSV matched the chosen filter, the encrypted payload cleared on redemption or bounded cleanup, and the row-limit rejection added zero artifacts. |
| `M0210-06`, ADS 1.0 | Chromium passed keyboard filtering, empty results, detail focus and focus return after resize, explicit CSV confirmation, download completion, Staff denial and no browser errors. Reflow under reduced motion passed at 320, 390, 430, 768, 1280, 1440 and 1920 px. Rendered primary text contrast on blue measured 5.86:1. Visually checked the table, stacked rows, form labels and detail focus. [Mobile](../../../.turbo/m0210-verification/audit-history-390.png) · [Tablet](../../../.turbo/m0210-verification/audit-history-768.png) · [Desktop](../../../.turbo/m0210-verification/audit-history-1440.png) |
| Regressions and security | Seven native tests for the M02.03, M02.04, M02.05, M02.06, M02.08 and M02.09 workflows passed. HTTP contract/security had 10 passes. Database unit tests had six passes. API and web builds, Prisma validation and generation, 14 typecheck tasks, lint and boundary checks, scoped fixture lint and additive client check passed. Gitleaks 8.30.1 passed for 1,041 source files and detected its redacted positive control. |
| Measured fixture performance | The final native run measured 3,413.7 ms for stock import, reversal and scoped audit detail. PostgreSQL reported 0.047 ms for one indexed branch lookup with 10,000 synthetic audit rows. These are individual measurements from the local fixture. |

## Commands

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build --webpack
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd --filter @businessos/database db:generate
pnpm.cmd --filter @businessos/database test:unit
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/audit-history tests/workspaces/fixture.mjs --max-warnings 0
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs

Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
node --test --test-concurrency=1 tests/audit-history/native.test.mjs
node --test --test-concurrency=1 tests/audit-history/migration.test.mjs
node --test --test-concurrency=1 tests/branch-settings/native.test.mjs tests/role-administration/native.test.mjs tests/business-profile/native.test.mjs tests/onboarding/native.test.mjs tests/import-commit/native.test.mjs tests/employees/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
$env:M0210_EVIDENCE_DIR=(Join-Path (Get-Location).Path '.turbo/m0210-verification')
node --test --test-concurrency=1 tests/audit-history/browser.test.mjs

$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
git -c core.safecrlf=false diff --check -- .
```

The API lint initially reported an unused import and the expanded test lint reported an implicit Node Buffer global. Both were corrected. Chromium's first contrast check raced a CSS transition. The passing check waits for the enabled control with reduced motion set and samples the rendered colors.

## Outstanding qualification

`NOT_RUN` Hosted qualification, scheduled retention, forensic restore, production-size load and manual screen-reader review. Browser reflow and focus checks ran in Chromium. Paging and tampering controls were exercised at the API and database layers. The audit browser check covered the history viewer, while the native source-flow regressions also exercised their original behavior. Independent engineering and security review, human merge authorization and hosted RG1 remain pending. [Enablement and rollback](IMPLEMENTATION_EVIDENCE.md#enablement-and-rollback)
