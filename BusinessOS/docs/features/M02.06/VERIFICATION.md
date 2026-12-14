# M02.06 verification

## Guided setup refresh

Verified locally on 9 December 2026 IST from `main` at `6bd41a4` with the uncommitted UI and browser test updates. The guided path shows Business details, Billing profile, First location and Review setup. Next saves and advances. Back keeps in-page edits. Optional tasks stay collapsed by default. The review links to the existing checks required for activation under OWN-003 and OWN-007. The UI uses the published profile and scoped branch locations without asking for their technical references. This refresh uses the existing API, database schema and activation policy.

| Check | Result |
| --- | --- |
| `pnpm.cmd --filter @businessos/business-web build` | Passed the production build and TypeScript checks. |
| `pnpm.cmd exec eslint 'tests/onboarding/browser.test.mjs' 'apps/business-web/app/(owner-auth)/workspaces/onboarding/onboarding.tsx' 'apps/business-web/app/(owner-auth)/workspaces/onboarding/page.tsx' --max-warnings 0` | Passed. |
| `node --test --test-concurrency=2 tests/onboarding/native.test.mjs tests/onboarding/browser.test.mjs` | Two passed with zero failures or skips. The native suite used disposable PostgreSQL 17.9. The browser suite exercised Back and Next, keyboard focus, optional skips, draft resume, missing profile, stale and offline saves, readiness and expired sessions. |
| Visual inspection | Chromium captures at 1280, 768 and 390 px were reviewed. The step navigation reflowed on mobile and the focused heading stayed visible. [Desktop](../../../.turbo/m0206-guided-setup/onboarding-desktop.png) · [Tablet](../../../.turbo/m0206-guided-setup/onboarding-tablet.png) · [Mobile](../../../.turbo/m0206-guided-setup/onboarding-mobile.png) |

The test run used a local Playwright installation via `M0202_PLAYWRIGHT_MODULE`, Git's OpenSSL via `M0202_OPENSSL`, and `.turbo/m0206-guided-setup` as `M0206_EVIDENCE_DIR`. `M0104_ADMIN_URL` was cleared. Hosted verification and manual screen-reader testing are `NOT_RUN` for this refresh.

## Current branch requalification

**Result** `PASS_REVIEW_REQUIRED` for the synthetic wizard on `businessos/m02-01` at `2802fdb294add4693f4dad89fa18dd62b5fd1df6` plus the local readiness-display correction. Checked on 5 December 2026 IST. The tracker remains `IN_REVIEW`.

| Check | Command and observed result |
| --- | --- |
| Reproduction | The added browser assertion failed on the original web build. The server marked Team and sales channels unavailable, while the wizard navigation still showed Complete. The native suite passed in that run. |
| API and web builds | `pnpm.cmd --filter @businessos/api build` and `pnpm.cmd --filter @businessos/business-web build --webpack` passed. |
| Static and contract checks | `pnpm.cmd typecheck` passed all 14 tasks. `pnpm.cmd lint` found zero dependency violations. `pnpm.cmd exec eslint tests/onboarding --max-warnings 0`, `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)`, and `git -c core.safecrlf=false diff --check` passed. |
| Prisma, contracts and security | `pnpm.cmd --filter @businessos/database db:validate` passed. `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs` passed 10 tests. `node scripts/security/scan-secrets.mjs`, with `GITLEAKS_BIN` set to `.turbo/m02-01/scanner/gitleaks.exe`, passed for 971 files and detected the synthetic positive control with findings redacted. |
| `M026-01` through `M026-06` | The command below passed both suites with zero failures or skips. The native suite used disposable PostgreSQL 17.9, applied migrations, checked schema drift, and exercised save and resume, readiness failures, tenant isolation, and one-time activation. The browser verified the step label and count when readiness was lost and restored. Desktop and mobile captures were reviewed. [Desktop](../../../.turbo/m0206-readiness-refresh/onboarding-desktop.png) · [Mobile](../../../.turbo/m0206-readiness-refresh/onboarding-mobile.png) |
| Local performance measurement | Eight authenticated reads and the query measurement took 1126.8 ms in the final fixture run. PostgreSQL reported 0.225 ms for the ten-row lookup. Hosted load is `NOT_RUN`. |

```powershell
Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
$env:M0206_EVIDENCE_DIR=(Join-Path (Get-Location).Path '.turbo/m0206-readiness-refresh')
node --test --test-concurrency=2 tests/onboarding/native.test.mjs tests/onboarding/browser.test.mjs
```

The correction uses existing API routes and schema. It adds no data, permissions or event changes. Rollback can restore the previous compatible web build. Final human review, M02.05 hosted prerequisite evidence, full `SC-01` with authoritative import, inventory, sale and receipt results, and hosted `RG1` acceptance remain pending. Hosted rollout and rollback were `NOT_RUN`.

## Local implementation verification

**Result** `PASS_REVIEW_REQUIRED` for synthetic M02.06. The tracker is `IN_REVIEW`. Full `SC-01`, staging qualification and the `RG1` milestone gate are pending.

The user accepted the M02.05 local prerequisite on 5 December 2026 IST. The test candidate is the uncommitted M02.06 working tree on `businessos/m02-01` based on `8c0707dab946629fb0f476e92ee69ed5f92ff5d3`. This scope uses only fictional test data. [Prerequisite acceptance](PLANNING_EVIDENCE.md#prerequisite-acceptance) · [Design](DESIGN.md) · [Implementation](IMPLEMENTATION_EVIDENCE.md)

| Check | Command and actual result |
| --- | --- |
| API and UI build | `pnpm.cmd --filter @businessos/api build` and `pnpm.cmd --filter @businessos/business-web build --webpack` passed. Next.js listed the dynamic `/workspaces/onboarding` route. The first build attempts identified a telemetry allowlist type and incorrect API error access. Both were corrected. |
| Types, lint and contracts | `pnpm.cmd typecheck` passed 14 tasks. `pnpm.cmd lint` passed with zero dependency violations. `pnpm.cmd exec eslint tests/onboarding tests/workspaces/fixture.mjs --max-warnings 0` passed after the first test lint errors were fixed. `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)` passed for the four added operations and published contract compatibility. |
| PostgreSQL and Prisma | `pnpm.cmd --filter @businessos/database db:validate` and `pnpm.cmd --filter @businessos/database db:generate` passed with Prisma 7.10.1. `pnpm.cmd --filter @businessos/database test:postgres` passed 6 tests, including staged upgrade, clean migration and Prisma drift, prior writer compatibility, restore and rollback, transaction failures and replay on disposable PostgreSQL 17.9. |
| Security regressions and redaction | `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs` passed 10 tests. `$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path` followed by `node scripts/security/scan-secrets.mjs` passed for 955 files with Gitleaks 8.30.1 and detected the synthetic positive control without displaying it. |
| `M026-01` through `M026-05` | Native HTTP and PostgreSQL test passed. It saved all ten steps, resumed after logout in a new session for the same Owner, denied foreign branch/location references and draft access by Staff, and verified that an anonymous request could not read the draft. A synthetic rejected import and missing payment, invoice or go-live evidence blocked activation. A verified fixture SKU allowed the optional catalog import to be skipped. The test denied stale selection, missing CSRF, foreign origin, duplicate key changes and activation without step-up. Concurrent retries produced one activation and immutable audit record for Tenant A. Tenant B stayed in `DRAFT`. The simulated database outage returned 503. |
| `M026-06` | Connected Chromium test passed at 390 px and 1280 px. It exercised keyboard navigation and focus, inline validation, saves, optional skips, stale-edit recovery, retry after disconnection, missing-settings navigation, Owner-only access and expired-session handling. Both captures were reviewed locally. [Desktop](../../../.turbo/m0206-verification/onboarding-desktop.png) · [Mobile](../../../.turbo/m0206-verification/onboarding-mobile.png) |
| Fixture performance | Eight authenticated progress reads and the lookup measurement took 481.5 ms in the final local run. PostgreSQL reported 0.045 ms for the ten-row step lookup. Hosted load tests and service-level measurements are `NOT_RUN`. |

The final connected run reported 2 passed, 0 failed and 0 skipped.

The fixture run used Node 22.22.2, pnpm 9.4.0, Docker Engine 29.9.3, disposable PostgreSQL 17.9 and connected Chromium over loopback TLS. Docker Desktop was started locally after the initial daemon check failed. The web build used `BUSINESSOS_STAGE_GOOGLE_AUTH=0`, `BUSINESSOS_OWNER_AUTH_FIXTURE_UI=1`, `BUSINESSOS_WORKSPACES_FIXTURE_UI=1` and `BUSINESSOS_ONBOARDING_FIXTURE_UI=1`. The browser harness supplies those local flags for the onboarding test.

```powershell
Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
$env:M0206_EVIDENCE_DIR=(Join-Path (Get-Location).Path '.turbo/m0206-verification')
node --test --test-concurrency=2 tests/onboarding/native.test.mjs tests/onboarding/browser.test.mjs
```

Earlier fixture attempts exposed four setup and contract issues. The browser inherited the local staging flag and correctly hid the wizard, so the isolated test now overrides that flag. Anonymous testing now reaches the authentication layer over the required HTTPS transport. Branch drafts now use `branchReference` so the shared scope-selector rejection stays in force. The synthetic profile uses the default payment preference because protected payment changes require their own authority.

Final human code review is pending. Hosted migration, live rollout and rollback rehearsal are `NOT_RUN`. A rollback can disable the fixture entry points while preserving schema and activation history. The real import, stock, sale, receipt and staff workflows still need their own `SC-01` evidence. External validation is pending.

## Historical Phase A preflight

| Check | Command or inspected source | Actual result |
| --- | --- | --- |
| Current checkout and scope | `git status --short --branch`, `git log -8 --oneline`, `git rev-parse HEAD`, `git -c core.safecrlf=false diff --check` | `businessos/m02-01` at `8c0707dab946629fb0f476e92ee69ed5f92ff5d3`. Existing staged and unstaged landing work was present before M02.06. The Git index retained the same staged file list. M02.06 runtime files were absent. Diff whitespace check passed. |
| Required sources | Read M02.06 prompt, the applicable master sections, scope and evidence policy, `AGENTS.md`, M02.06 roadmap and work-item rows, milestone gates, technology decisions and ADR-024. Looked up ADR-014 and `SC-01` in the master. | OWN-002, OWN-003 and OWN-007 and the M02 `RG1` exit trace agree. The wizard lifecycle is separate from M02.02 tenant status. No missing required source for Phase A. |
| Required predecessor | `rg -n '^M02\.0[456],' prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv` and review of `docs/features/M02.05/{APPROVAL,VERIFICATION,STAGING_READINESS}.md` | M02.05 is `IN_REVIEW`. It has design approval and prior passing local tests. No recorded acceptance of the M02.05 implementation was found. The pack requires human approval before advancing. |
| Milestone prerequisite | Read the M01 closeout record in the local main closeout checkout at `.turbo/m01-closeout/repo/BusinessOS/docs/M01_CLOSEOUT.md` | The record says `SIGNED_OFF` on 2 December 2026 IST. It is prior signoff evidence. No new hosted checks were run. |
| Current source and code boundaries | `rg -n 'onboarding\|onboarding/' apps/api/src packages/api-contracts apps/business-web/app packages/database/fixtures` and inspection of the workspace service and composition, profile controller and typed client | No onboarding route, persistence or domain service exists in the inspected runtime. M02.02 creates `DRAFT` workspaces. M02.05 is available in the synthetic profile composition. The current stage composition disallows the profile provider. |
| Phase A evidence consistency | Inline Node check using `node -` and `git show HEAD:BusinessOS/prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv` | Passed for all ten ordered design sections, the ten exact step keys in both tables, relative links, document whitespace, and a single changed tracker row with M02.06 `BLOCKED`. |
| Runtime checks, security and performance | `NOT_RUN` | No migration, OpenAPI generation, typecheck, lint, disposable Postgres, browser, security, hosted or load tests ran for M02.06. No code, DB, API, UI or event impact. No measured latency. |
| Release and rollback | `NOT_RUN` | No reviewer, PR, release, migration or rollback. Proposed rollback preserves activation and audit state under a compatible version. |

At the end of Phase A, `M026-01` through `M026-06` were planned tests. The results above record the subsequent implementation work. [Verification plan](DESIGN.md#8-verification-plan)
