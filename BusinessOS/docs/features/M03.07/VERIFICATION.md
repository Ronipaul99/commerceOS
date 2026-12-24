# M03.07 verification

14 December 2026 IST / **PASS_REVIEW_REQUIRED** for the approved synthetic scope / HIGH risk / Tracker IN_REVIEW

[Approved design](APPROVAL.md) / [Change map, exact commands and rollback](IMPLEMENTATION_EVIDENCE.md) / [Prompt](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M03/M03.07.md) / [Tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv)

## Acceptance and results

Tests below are local runs on disposable data. Counts across reruns refer to distinct cases. A passed case covers its actual assertions. Outstanding parts of the larger design matrix remain explicit below.

| ID and test | Result and observation |
| --- | --- |
| INV-002/004 / ADJ07-01 arithmetic | PASS. Integer-scaled quantities at scales 0, 3 and 8, exact signed effects, malformed quantities, one-piece fractions and approval precision. |
| INV-002/004 / ADJ07-02 native | PASS. On hand 5 KG with 2 held and 1 allocated leaves 2 available. Reporting 1 damaged reduces availability to 1. Approval changes on hand to 4 and quarantine to 1 with availability still 1. A separate verified inverse restores 5 and 0. Denied extra hold, excessive issue and direct reversal. Duplicate correction requests against a manual receipt plus a legacy correction produced one accepted request, two conflicts and one inverse. Confirmed audit pair. |
| INV-AC5 / ADJ07-03 quarantine | PASS. Damaged inbound at zero produced only quarantine and zero movements. Another damaged inbound left 5 sellable and 5 available, including after its correction. Direct write-off at the test threshold was refused. Reviewed write-off and inverse, below-threshold explicit permission and retry, withdrawal and replacement, duplicate intake, invalid condition, second-branch one-piece conflict and archive denial passed. |
| SEC-005 / ADJ07-04 security | PASS. Two tenants, wrong branch, cashier, omitted decision context, wrong approval unit, manager cap, self-approval, forged fields, CSRF, Origin, absent key, stale context and review, cross-actor cursor, replay after expiry, redaction, missing checker and pause. Pausing refused new submissions and posting while keeping pending damage unavailable. |
| INV-004 / ADJ07-05 concurrency | PASS. Two NestJS API instances against one database. 50 concurrent decisions yielded one HTTP 200 and 49 HTTP 409 responses, zero 5xx. All 50 retries matched the winning receipt. One journal entry and one lot. Tenant B read succeeded. Approval vs rejection and pending damage vs issue vs hold each had one winner. Elapsed 4.206 s, 11.89 decisions/s including conflicts, p50 2.419 s and p95 4.070 s. Review tail latency before live use. |
| INV-004 / ADJ07-06 recovery | PASS. Injected five transaction failures after movement, disposition entry, command, audit and outbox inserts. Each preserved the restriction and original balance. Terminated verifier threads before and after commit. Wrong tenant, stale generation, lease expiry and duplicate delivery left two verified inbox effects and two stock movements including the initial receipt. Rejected direct INSERT, UPDATE, DELETE and TRUNCATE of projected stock and attempts to rewrite evidence. |
| INV-001/003 / ADJ07-07 migration | PASS. PostgreSQL 17.9 upgrade 26 to 27 preserved the existing workspace, product, SKU, manual opening, balance and ACTIVE, EXPIRED and CONSUMED reservations. Prisma drift and repeat deploy passed. Fresh databases used throughout the native suites. |
| PROD-034 / ADJ07-08 browser | PASS. Owner confirmation to visible result 1.67 s. Separate manager context, no maker form, keyboard dismissal and confirmation, stale decision blocked, offline action disabled, one lost response retried, failed refresh recovered, journal link focused review. Two receipts and one posted effect. Expiring reviewer access cleared incident detail. |
| INV-002 / ADJ07-09 load | PASS. 10,000 positions, 10,000 sellable movements on the hot SKU. Available 10,000 to 9,998, quarantine 2, second workspace unchanged. Submit 186.97 ms, detail plus approval and parallel Tenant B read 455.12 ms. EXPLAIN ANALYZE grid 0.056 ms, prefix sum 11.584 ms, pending and quarantine index scans 0.041 and 0.060 ms. Latest fixture sample. |

## Repository checks and repairs

- Both production-mode application builds, Prisma validation, adjustment test lint, repository lint and dependency boundaries (249 modules), and all 14 typecheck tasks passed. Fixed date typing during the API build. Dependency lint found an inventory model cycle and passed after separating the policy types. The final request list shares a locked stock snapshot per position within one transaction. Reviewed retries check permission before returning the receipt and avoid repeating history replay.
- OpenAPI reproducibility and compatibility against HEAD and local origin/main passed. Release preflight counted 21 baseline and six additive migrations in this working tree. Only the last belongs to M03.07. Gitleaks with redacted positive control, targeted static analysis and git diff --check passed.
- The combined regression run had 24 passes and one failure across inventory, import/opening, holds, expiry, browser, roles, audit, HTTP contracts and authentication. AUTH-06 returned a null process status at the 5-second CLI timeout under concurrent load. Rerunning tests/security/http.test.mjs in isolation passed 6/6 including AUTH-06 in 2.84 s. No timeout, assertion or authentication code was changed. The combined run remains recorded as failed.
- The final six-case rerun passed on the rebuilt API and web application. It covered native corrections, quarantine, security, hot history and the unchanged inventory and reservation browser scenarios. All nine distinct ADJ07 cases passed across the recorded runs.

## Experience evidence

| Role | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Owner | [1440](owner-1440.png) | [768](owner-768.png) | [390](owner-390.png) |
| Branch reviewer | [1440](manager-1440.png) | [768](manager-768.png) | [390](manager-390.png) |

The Owner sees the request, current availability and separate restriction. The reviewer sees the incident, signed impact and eligible decisions. The browser check uses keyboard confirmation and dismissal, focus checks and reduced-motion emulation. Both roles were checked for document overflow at 320, 390, 430, 768, 1280, 1440 and 1920 CSS pixels. Captures show the pending state. Full manual screen-reader testing, zoom, measured contrast and physical devices remain unverified. These checks do not establish WCAG conformance.

## Remaining risks and approvals

- Independent inventory concurrency and security review, human merge approval, Engineering and merchant operations acceptance and RG2 are pending. No reviewer, PR link or release authorization supplied. G-04 live thresholds and exception authority, G-16 external validation and any G-17 jurisdiction-specific effects remain outside the synthetic decision. No provider, financial, downstream return or purchasing behavior was added. Full SC-05/06 await their downstream workflows.
- No hosted CI, production-scale contention, long-run queue backlog, instrumented pool/lock wait or production SLA evidence. The two API instances share a Node process and database adapter. The load case measures long sellable history, not 10,000 adjustment requests. Large request lists still require multiple client pages. No forced live Redis outage, isolated backup restore, full opening-reversal race, exhaustive direct SQL tamper matrix or every suspension and same-user session permutation. Worker tests simulate lost delivery and use actual worker termination and Redis redelivery.
- Keep restrictions in effect if a checker becomes unavailable. Retain linked evidence and compensate under review. The [rollback procedure](IMPLEMENTATION_EVIDENCE.md#operational-safety) applies if reconciliation fails. No M03.08 work, merge or deployment.

## BC-03 verification

23 December 2026 IST · [M03.07 §1A](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.07.md) · INV-002/004 · B03 · PROD-034 · [Approval](APPROVAL.md) · [Change map and rollback](IMPLEMENTATION_EVIDENCE.md#bc-03-adjustment-position-selection--23-december-2026-ist)

**PASS_REVIEW_REQUIRED** for the synthetic selection-only change. Windows PowerShell, Node 22.22.2, pnpm 9.4.0, PostgreSQL 17.9 and Redis in disposable local Docker fixtures, loopback TLS and headless Chromium. Base 5f3c4ad with the earlier barcode work present. The historical results above are unchanged. No independent security or inventory reviewer, PR, merge or deployment is claimed for this delta. The live tracker already points to this file.

| Check | Observed evidence |
| --- | --- |
| [ADJ07-BC03-A/B](../../../tests/adjustments/barcode-browser.test.mjs) | Two variants at Main, one permitted at Annex. Exact 00017, alternate alt+7, typed button and repeated Enter selected the same position as the manual selector. The initial 5 KG receipt and separately approved 1 KG quarantine left 4 KG available and 1 KG quarantined. The browser issued no write requests during selection. PostgreSQL snapshots preserved movements, balances, adjustments, lots and the entry and command counts. |
| Scope and failure | Wrong site and unknown code retained the previous selection. A delayed response could not overwrite a later manual site change. An interrupted positions read allowed retry. Revoking the current position removed the view. A manager saw the existing posted review without scan controls. Declining to discard kept the 2 KG draft and reference. Confirming a switch to EA left both fields empty. |
| UX | Keyboard entry retained focus and selection. Reduced motion and no document overflow at 320, 390, 768, 1440 and 1920 CSS px. Inspected [desktop](bc03-1440.png), [tablet](bc03-768.png) and [mobile](bc03-390.png) captures. |
| ADJ07-BC03-C / [ADJ07-08](../../../tests/adjustments/browser.test.mjs) | Both browser tests passed with no skips in 186.340 s. Owner confirmation to visible result took 1,627 ms. Manager decision, stale rejection, lost response retry, offline recovery and failed refresh passed at seven viewport widths. The initial barcode test timed out locating the wrapped select by label. Used the accessible combobox role and verified the three fixture positions. The rerun and final build passed, including site hint, manual reset and offline coverage on the final build. |
| ADJ07-01 through 07, 09 | Seven of eight passed in the combined run. ADJ07-04 fixture setup failed at Prisma migrate deploy with a null process status while other tests were running. Its unchanged isolated rerun passed. Covered precision, quarantine, write-off thresholds, audit, corrections, tenant and branch checks, forbidden self-approval, replay, delivery recovery and direct projection write rejection. Upgrade from 26 to 41 migrations preserved existing data. Schema drift and repeat deployment checks passed. |
| Contention and load | One 200 and 49 conflicts across 50 simultaneous decisions. All 50 retries matched the winning receipt. Elapsed 5.025 s, p50 2.627 s, p95 4.876 s. Hot-history submit 196 ms, detail plus approval and Tenant B read 440 ms. Damage and quarantine index scans 0.070 and 0.099 ms. Review contention before live use. These measurements cover existing adjustment operations. Scanner timing and merchant usability were not measured. |
| API and security | Combined barcode parser, contracts and HTTP security run passed 10/11. AUTH-06 returned a null process status at its 5 s CLI timeout. Isolated HTTP security rerun passed 6/6 including AUTH-06 in 2.79 s. Generated contract compatibility against HEAD passed. No service, timeout or assertion was changed to resolve either timeout. |
| Build and checks | Business Web production build, strict typecheck (14/14 tasks, ten cached), ESLint, dependency boundaries (372 modules), targeted static analysis (309 files), Gitleaks 8.30.1 (2,051 files with a redacted positive control) and diff checks passed. Audit returned exit 1 with eight moderate, one low and zero high or critical findings. Repository severity gate passed. No dependency changes. |

### Commands for the approved change

```powershell
$env:CHECKPOINT_DISABLE='1'
node --test --test-concurrency=1 tests/adjustments/arithmetic.test.mjs tests/adjustments/concurrency.test.mjs tests/adjustments/load.test.mjs tests/adjustments/migration.test.mjs tests/adjustments/native.test.mjs tests/adjustments/quarantine.test.mjs tests/adjustments/recovery.test.mjs tests/adjustments/security.test.mjs
node --test tests/adjustments/security.test.mjs
node --test tests/catalog-media/barcode-query.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs
node --test tests/security/http.test.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd exec eslint tests/adjustments --max-warnings 0
pnpm.cmd lint
pnpm.cmd typecheck
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
$env:M0307_EVIDENCE_DIR="$PWD/.turbo/m0307-bc03"
node --test tests/adjustments/barcode-browser.test.mjs
node --test --test-concurrency=1 tests/adjustments/barcode-browser.test.mjs tests/adjustments/browser.test.mjs
node scripts/release/sast.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
$report=Join-Path (Resolve-Path .turbo) ("dependency-audit-m0307-bc03-"+[Guid]::NewGuid().ToString()+".json")
$raw=pnpm.cmd audit --audit-level high --json
$status=$LASTEXITCODE
[IO.File]::WriteAllLines($report,[string[]]$raw,[Text.UTF8Encoding]::new($false))
Write-Output "pnpm audit exit $status"
(Get-Content -Raw $report | ConvertFrom-Json).metadata.vulnerabilities | ConvertTo-Json
node scripts/release/gate.mjs audit $report $status
git -c core.safecrlf=false diff --check -- .
```

**NOT_RUN** for physical scanners, full manual screen reader and contrast certification, production load, external customer validation or live deployment. Input was simulated in Chromium. Counts, transfers and label printing remain outside M03.07.
