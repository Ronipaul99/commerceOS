# M04.09 · PASS_REVIEW_REQUIRED

23 December 2026 · STANDARD · SOC-001 · PROD-034 · B05 / B01 / B03 · IN_REVIEW

[Design](DESIGN.md) · [Files, operations and rollback](IMPLEMENTATION_EVIDENCE.md)

**Decision** — The manual workflow meets the two-host acceptance case in the synthetic environment. One host secured the only unit. The other received HTTP 409 INSUFFICIENT_STOCK. Retrying the successful request returned the same receipt and left one reservation. No real tenant, external social service, customer communication, payment or sales order was used.

Shared Windows checkout c2a68f826aba7beb1d59def19a09b160f12859f8 with existing local changes. Node 22.22.2, pnpm 9.4.0, PostgreSQL 17.9, Redis/BullMQ, Next.js production build and Chromium over local HTTPS. Synthetic Tenant A/B. The prior M03 and RG2 role confirmation is recorded in the conversation. M04.08 remains in review. No new approval, commit, PR or release. Human review including independent inventory and security review is pending before merge.

## Observed results

| Check | Evidence |
| --- | --- |
| LS1 · [validation](../../../tests/social-sessions/native.test.mjs) | Passed. Manual metadata, invalid fields, link restrictions and decimal precision. |
| LS2 · [database upgrade](../../../tests/social-sessions/migration.test.mjs) | Passed 1/1. PostgreSQL 38 → 39, existing workspace preserved, schema comparison and repeat deployment. First Prisma validation reported incorrect member relation keys. Updated to tenant, membership and user composite references and validated successfully. |
| LS3 · [service and real transaction checks](../../../tests/social-sessions/native.test.mjs) | Passed. Cross-tenant read, denied branch, host restrictions, bad CSRF, missing key, mismatched replay, invalid customer, stale version and revoked assignee rejected. Forced tenant limiter denial returned 429 with no reservation. Injected SQL 40001 returned 503 and rolled back the hold. |
| LS3 · quantity and lifecycle | Two hosts each queued the same one-piece SKU. One 201 and one 409. On hand 1, reserved 1, available 0 after the race. Close retained the hold and blocked entry. Owner cancellation restored availability to 1. A second hold with a one-second policy showed expired and available 1. Attribution survived staff suspension. History deletion failed. |
| LS3 · events and timing | 27 social events checked for minimized payloads. Stale generation ignored, expired lease reclaimed, 27 inbox records after replay. Last serial run created 20 additional sessions and read pages of 20 and 2 in 2,627 ms. Branch list EXPLAIN ANALYZE used an index-only scan, 0.137 ms execution. Local observations only. |
| RES06 · shared reservation regressions | All four cases passed across runs. Independent API queues with 50 intents yielded 1 creation and 49 stock conflicts before 50 lost-response retries. Measured 8.44 requests/s, p50 3,499.68 ms and p95 5,747.18 ms in this local run. Two-staff contention, cancellation, consumption and allocation checks passed. The initial worker crash test timed out and a retry failed at Prisma setup under concurrent load. The unchanged serial rerun passed, including expiry versus consumption, broker loss, crash recovery and inbox redelivery. Four expiries, one quarantine recovered, eight verified effects. |
| LS4 · [browser](../../../tests/social-sessions/browser.test.mjs) | Passed. Keyboard start, branch, channel, product selection, sales credit, customer search, quantity one, private note, aborted response after server 201, retry, exactly one persisted hold, close and reopen report, clear private data on workspace change. Reduced motion enabled, visible Tab focus asserted at customer search, no document overflow at 320, 820 and 1366 px. Reran after folding live metrics and avoiding periodic refresh during field entry. |
| Engineering checks | API and web builds passed. Workspace lint passed with 364 modules and 1,720 dependency edges. Typecheck passed 14/14. Targeted ESLint passed including final screen and tests. Contract generation and compatibility checks passed against HEAD and origin/main (edef3262). Release preflight passed with baseline 21, additive 18 and flag revision 1. A separate shell without M0109_BASE_SHA returned RELEASE_BASE_INVALID. Repeating with origin/main set as shown below passed. Verified 42 evidence links, the single tracker row update and git diff --check. Migration 39 SHA-256 matches bb93e5dd4f27881b23552c623317fb5fd397aaf6f6471039ce9c75276288b5f6. |
| Security | Targeted static scan passed for 302 source files. Gitleaks 8.30.1 passed 2,000 files including a separate redacted positive control. pnpm audit JSON process exited 1 with 8 moderate and 1 low, 0 high and 0 critical. The repository audit gate passed. No dependency changes made for this item. |
| Local launcher | Passed with a clean database, 39 migrations, zero initial accounts or workspaces, password sign-in and reset, JWT refresh, revocation, workspace creation, two-decimal INR, 29 web routes, inbox and sign-out. The check exited 0. |

## Screens

[Start on phone](screens/start.png) · [Desktop entry](screens/entry.png) · [Mobile entry](screens/phone.png) · [Tablet hold](screens/held.png) · [Desktop report](screens/report.png) · [Mobile report](screens/closed.png)

## Commands and prerequisites

From BusinessOS, using the existing fixture Docker engine, Playwright module and Git OpenSSL. The browser environment variables point to local tooling. The audit command used the repository gate with the saved JSON and original exit code.

```powershell
pnpm.cmd --filter @businessos/database db:validate
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
node --test tests/social-sessions/migration.test.mjs
node --test tests/social-sessions/native.test.mjs
node --test --test-concurrency=1 tests/reservations/native.test.mjs tests/reservations/concurrency.test.mjs tests/reservations/transitions.test.mjs tests/reservations/worker.test.mjs
node --test tests/reservations/worker.test.mjs
node --test --test-concurrency=1 tests/reservations/worker.test.mjs tests/social-sessions/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test tests/social-sessions/browser.test.mjs
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/social-sessions tests/workspaces/fixture.mjs scripts/local/session.mjs --max-warnings 0
pnpm.cmd exec eslint 'apps/business-web/app/(owner-auth)/workspaces/social-sessions' tests/social-sessions --max-warnings 0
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

## Review limits

- NOT_RUN — full repository regression suite, production load and disaster restore, full WCAG audit, screen-reader or physical device testing, merchant task timing and usability validation. Browser results apply to responsive web only.
- The inventory expiry versus consumption race was exercised. Actual social booking conversion, order handoff and payment flows remain pending their own approved items. No native app authentication or provider integration added.
- G-04 operational policy, G-12 retention and independent stock/access review remain open before live rollout. Preserve the inventory worker and reconcile active holds during [rollback](IMPLEMENTATION_EVIDENCE.md#rollback-and-recovery). M04.10 remains NOT_STARTED.
