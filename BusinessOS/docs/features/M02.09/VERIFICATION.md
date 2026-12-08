# M02.09 verification

**Status** Roni paul signed off the local synthetic implementation on 8 December 2026 IST. Verification remains `PASS_REVIEW_REQUIRED` and the tracker remains `IN_REVIEW` pending independent review, hosted qualification and RG1. [Local signoff](APPROVAL.md#local-implementation-signoff) · [Design](DESIGN.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

**Candidate** Local working tree on `businessos/m02-01-mod` above `a4292e22f88e255553e83c483587c7ae7d15da99`, verified on 8 December 2026 IST. The predecessor is the [M02.08 local signoff](../M02.08/APPROVAL.md#local-implementation-signoff). PostgreSQL 17.9, Redis 7.4.8 and Chromium used disposable local fixtures and synthetic Tenant A/B. No candidate commit, PR, independent review or deployment is recorded.

| Check | Observed result |
| --- | --- |
| `WF-001`, `OWN-003`, `M029-01` | Native fixture created an unlinked employee, delivered a single-use invitation to a fake mailbox and accepted it as the intended verified user. Acceptance linked exactly one membership and timed Cashier grant. The invitee could select A and list A1. Their preceding Tenant B selection was preserved until they chose A. |
| `SEC-002`, `M029-02–04` | The wrong authenticated recipient, another tenant, bad CSRF, a past expiry, an unauthorized role, salary payload and foreign branch were denied. Concurrent exact-key acceptance replay returned the same membership. A new key could not reuse the proof. Effective permissions expired on time. Offboarding denied two sessions scoped to A while the user's B membership remained available. The stable employee ID, membership reference, revoked role and immutable audit survived. |
| `M029-05` | Issuance before dispatch was recovered by the worker. Three injected delivery failures produced a dead letter and removed sealed payload. The Owner revoked and reissued the invitation, and a replaced or expired proof stayed invalid. Fresh and upgrade migrations passed Prisma schema drift. A seeded pre-existing role stayed active with null expiry across repeated migration deployment. |
| `M029-06` | Chromium passed the Team create and invite journey, explicit branch/access confirmation, verified link acceptance, fragment removal, keyboard focus, Staff denial, offboarding confirmation and same-tab used-link rejection. Reduced-motion reflow passed at 320, 390, 430, 768, 1280, 1440 and 1920 px. Visually checked the ADS layout. [Mobile](../../../.turbo/m0209-verification/team-390.png) · [Tablet](../../../.turbo/m0209-verification/team-768.png) · [Desktop](../../../.turbo/m0209-verification/team-1440.png) · [Acceptance](../../../.turbo/m0209-verification/invitation-accepted-390.png) |
| ADS contrast | Relative-luminance checks on the rendered ADS tokens gave 17.75:1 for body text on white, 6.50:1 for white text on blue, 6.05:1 for error text on its soft surface and 4.97:1 for the input border on white. |
| Regressions and security | Existing role-admin tests and the M02.09 upgrade suite passed five tests combined. HTTP contract and security regressions passed 10 tests and the database unit suite passed six. API and web builds, 14 typecheck tasks, lint and dependency boundaries, scoped test lint, additive contract check, Prisma validation and client generation passed. Gitleaks 8.30.1 passed for 1,025 source files and detected its redacted positive control. |
| Measured fixture performance | The final native run observed 2,932.9 ms from issue through fake delivery, acceptance and branch checks. The scoped page lookup for a 250-record directory measured 0.318 ms in PostgreSQL. These are individual local measurements. |

## Commands

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build --webpack
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd --filter @businessos/database db:generate
pnpm.cmd --filter @businessos/database test:unit
pnpm.cmd typecheck
pnpm.cmd lint
pnpm.cmd exec eslint tests/employees tests/workspaces/fixture.mjs --max-warnings 0
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs

Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
node --test --test-concurrency=1 tests/employees/native.test.mjs
node --test --test-concurrency=1 tests/employees/migration.test.mjs tests/role-administration/native.test.mjs tests/role-administration/policy.test.mjs
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
$env:M0209_EVIDENCE_DIR=(Join-Path (Get-Location).Path '.turbo/m0209-verification')
node --test --test-concurrency=1 tests/employees/browser.test.mjs

$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
git -c core.safecrlf=false diff --check -- .
```

Initial runs found a Prisma relationship cardinality mismatch, an incorrect test path for current workspace, asynchronous focus, ambiguous select labels, and an invitation fragment that did not reset when reopened on the same page. The final checks ran with these corrected. The stock rules scanner also matched a cursor namespace constant as a generic key. The constant was named explicitly and the stock rules rerun passed.

## Outstanding qualification

`NOT_RUN` Hosted delivery, approved contact retention, real-provider failure recovery, hosted rollback and RG1. The fixture exercised delayed dispatch and failed mailbox attempts. An actual Redis shutdown during delivery and manual screen-reader review were not run. Full `SC-01` and real order attribution require their owning work items. Independent engineering and security review and human merge authorization remain pending. [Rollback](IMPLEMENTATION_EVIDENCE.md#enablement-and-rollback)
