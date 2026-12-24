# M03.08 verification

16 December 2026 IST / **PASS_REVIEW_REQUIRED** / HIGH risk / INV-004

[Approved design](APPROVAL.md) / [Implementation, reproduction and rollback](IMPLEMENTATION_EVIDENCE.md)

## Evidence

| Check | Actual outcome |
| --- | --- |
| CNT08-01 exact quantity | PASS. Accepts explicit zero for count and the configured precision. Rejects blank, negative, exponent, overflow and invalid one-piece quantities. |
| CNT08-02 native workflow | PASS, two cases. Full roster includes a zero-stock one-piece SKU. A partial count resumed in another authorized session. The two blind tallies disagreed, a fresh round retained the old rows, and matching tallies posted one linked correction. A matched count closed with zero movements. Cancellation retained history. |
| CNT08-03 stale state, commitments and race | PASS. Rejected the old review after an issue and again after a receipt restored the original balance with a newer version. Held stock blocked a negative variance and stayed committed until its authorized release. In the rebuilt race, 50 approvals produced one HTTP 200 and 49 HTTP 409 responses. All 50 retries reproduced the chosen receipt. Tenant B remained readable. p50 1,723 ms, p95 2,657 ms, total 2,738 ms. |
| CNT08-04 scope and authority | PASS. Two tenants, unassigned counter, closed request shape, CSRF, no blind stock or approval fields, maker-checker separation, approval cap, stale review and replay after revocation. |
| CNT08-05 transactions and recovery | PASS. Opposite signed changes could not bypass the supervisor's gross cap. Injected four failures including the second movement, the count command, the audit fact and the count outbox event. All rolled back. Worker termination before commit and after commit, stale generation, lease loss and Redis redelivery yielded three deduplicated count events. Tests rejected direct balance mutation and attempts to rewrite count history. |
| CNT08-06 migration | PASS. PostgreSQL 17.9 upgraded 27 to 28 migrations. Existing workspace, product, SKU, opening projection and active, expired and converted holds were preserved. Prisma drift and repeat deploy passed. Fresh databases ran in the native fixtures. |
| CNT08-07 browser | PASS. Three roles and six browser widths each at 320, 390, 768, 1280, 1440 and 1920 CSS px. Saved and resumed the tablet count. Cancelled one submit confirmation, blocked an intervening sale conflict, requested a new round, disabled posting offline, replayed a lost approval response and followed the owner's exact movement link. Journal retained the sale and appended one correction from 8 to 7. Counter save to visible status took 888 ms on the final run. |
| CNT08-08 bounded count and hot stock | PASS. 10,000 eligible positions and 10,000 preexisting movements for the hot SKU. Refused a full count above the 25-item fixture limit. The 25-item cycle posted one correction from 10,000 to 9,999 with Tenant B unchanged. Bound refusal plus snapshot took 704.74 ms. Approval plus parallel Tenant B read took 2,074.97 ms. Count line index scan took 0.174 ms. A single local measurement. |

## Builds and regressions

- API and Next.js production builds, repository lint and dependency rules, all 14 typecheck tasks, count test ESLint, Prisma validation, OpenAPI compatibility against HEAD and origin/main, additive migration preflight, Gitleaks and targeted static analysis passed. The exact commands appear in the implementation evidence. The API build initially surfaced an inferred enum type issue in the create DTO, which was corrected.
- First browser run timed out locating the counter selector. A response check and accessible combobox selector showed the page and API worked, and the browser rerun passed. A recovery fixture used the same key for a SKU and a second actor. Renaming the fixture's actor field unblocked the actual fault tests. The concurrency test initially read the reservation ID at the wrong level of the receipt. Reusing the existing release fixture resolved the test setup.
- The combined run executed 11 prior inventory, import, reservation, adjustment, permission and contract cases. Ten passed. The existing inventory replay stress test returned 16 successful receipts and 34 HTTP 503 responses under overlapping fixture load. The isolated rerun passed with all 50 responses HTTP 201 and identical receipts. The overlapping result remains part of the evidence.

## Browser images

| Role | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Owner | [1440](owner-1440.png) | [768](owner-768.png) | [390](owner-390.png) |
| Counter | [1440](counter-1440.png) | [768](counter-768.png) | [390](counter-390.png) |
| Supervisor | [1440](reviewer-1440.png) | [768](reviewer-768.png) | [390](reviewer-390.png) |

## Open review

- Independent inventory concurrency and security review, human merge approval and Engineering and merchant operations RG2 acceptance are pending. G-04 live exception policy and G-16 external validation remain open. The 25-item limit is fixture configuration. Larger full counts require qualification within a reviewed policy.
- Full manual accessibility checks for contrast, screen-reader and zoom are pending. The browser run exercised keyboard focus, reduced-motion emulation and reflow. Measured human usability and live staff workflows remain pending.
- Hosted CI, physical scanners, full load/backpressure characterization, instrumented pool/lock waits, migration namespace collision rehearsal and isolated backup restore are untested. Contention uses two NestJS instances in one test process. The rollback procedure retains movement provenance and all historical count evidence.

## BC-03 verification

23 December 2026 IST · [M03.08 §1A](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.08.md) · B03 / INV-004 · [Approval](APPROVAL.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md#bc-03-blind-count-lookup-and-tally)

**PASS_REVIEW_REQUIRED** for the approved synthetic scope. Windows PowerShell, Node 22.22.2, pnpm 9.4.0, disposable local PostgreSQL 17.9 and Redis fixtures, temporary loopback TLS and Chromium. Working tree based on 5f3c4ad including previous barcode work. No live tracker, release, PR, commit or production data changes. Independent security and inventory concurrency review and human merge approval are outstanding for this delta.

| Case | Actual evidence |
| --- | --- |
| [CNT08-BC03-A browser](../../../tests/counts/barcode-browser.test.mjs) | Started in Find item. Lookup, unknown input and measured-unit fallback issued no writes. Held the first response while entering a second label. Primary 00017 and alternate Alt+7 saved 1 then 2 EA under distinct keys. Dropped the third save response. Retried the identical payload and key, read 3 at version 4. Manual correction to 1 survived reload. A competing save changed the observation to 4. Stale input stopped without a further PUT. Observed only line PUTs, no catalog requests and no stock change from 17 EA. |
| [CNT08-BC03-B native](../../../tests/counts/barcode.test.mjs) | Checked the exact four-field lookup response, isolated Tenant B, rejected a location override, disabled counting, unassigned access, Owner and reviewer access. Two sessions raced the same version. One success, one conflict and a replay with one durable SAVE. Verified one-piece cap, manual correction, independent second count, revoked assignment and unchanged movement count. A same-tenant label outside the cycle returned the same 404 message and details as an unknown code. Retiring the primary label also produced 404. |
| UX | Keyboard focus retained after repeated scans. Go to quantity focused the matching input. No overflow at 320, 390, 768, 1440 and 1920 CSS px with reduced motion. Visually checked [desktop](bc03-1440.png), [tablet](bc03-768.png) and [mobile](bc03-390.png). |
| Existing [CNT08-07](../../../tests/counts/browser.test.mjs) | First combined run encountered HTTP 503 and timed out waiting for Open count after reload. The unchanged isolated rerun passed 1/1 in 50.126 s, with 373 ms from counter save to visible status. Verified three roles at six widths, partial resume, cancelled submit, offline guard, stale approval after a sale, recount and retry after lost approval response. One correction of −1 KG linked to the journal, balance 7. The earlier 503 was not reproduced. |
| Inventory and catalog | 9/9 passed in 658.529 s. Count arithmetic, native workflow, tenant and permission checks, concurrency, load, migration from 27 through 41 with data retention and drift checks, failure rollback, Redis recovery and existing catalog integration. Injected failures exercised error paths. Combined with the two barcode tests, existing browser rerun and 11 checks below, 23 distinct tests passed across runs. |
| Performance | Fifty simultaneous approvals yielded one 200 and 49 conflicts. Total 4.822 s, p50 3.499 s, p95 4.727 s. Bounded refusal plus 25-line snapshot took 1.566 s. Approval plus Tenant B read took 4.240 s. Count line index scan 0.275 ms. Existing catalog lookup used its tenant/code index with 15 API reads in 1.497 s. These synthetic figures cover existing load scenarios. Review contention and rate limits before live use. |
| Build, contracts and security | 11/11 exact barcode parsing, HTTP contract and security tests passed. API and business web builds, generated contract compatibility against HEAD, count test lint, workspace lint, dependency boundaries (373 modules), typecheck (14/14 tasks), SAST (310 files) and Gitleaks 8.30.1 (2,061 files and redacted positive control) passed. Raw dependency audit exited 1 with eight moderate and one low finding. Zero high or critical advisories. The repository release guard passed. No dependency edits. |

### Commands for this change

```powershell
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
$env:CHECKPOINT_DISABLE='1'
node --test --test-concurrency=1 tests/counts/arithmetic.test.mjs tests/counts/concurrency.test.mjs tests/counts/load.test.mjs tests/counts/migration.test.mjs tests/counts/native.test.mjs tests/counts/recovery.test.mjs tests/counts/security.test.mjs tests/catalog-media/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
$env:M0308_EVIDENCE_DIR="$PWD/.turbo/m0308-bc03"
node --test --test-concurrency=1 tests/counts/barcode-browser.test.mjs tests/counts/barcode.test.mjs
node --test --test-concurrency=1 tests/counts/barcode.test.mjs tests/counts/browser.test.mjs
node --test tests/counts/browser.test.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
pnpm.cmd exec eslint tests/counts --max-warnings 0
pnpm.cmd lint
pnpm.cmd typecheck
node --test --test-concurrency=1 tests/catalog-media/barcode-query.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs
node scripts/release/sast.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
$report=Join-Path (Resolve-Path .turbo) ("dependency-audit-m0308-bc03-"+[Guid]::NewGuid().ToString()+".json")
$raw=pnpm.cmd audit --audit-level high --json
$status=$LASTEXITCODE
[IO.File]::WriteAllLines($report,[string[]]$raw,[Text.UTF8Encoding]::new($false))
Write-Output "pnpm audit exit $status"
(Get-Content -Raw $report | ConvertFrom-Json).metadata.vulnerabilities | ConvertTo-Json
node scripts/release/gate.mjs audit $report $status
git -c core.safecrlf=false diff --check -- .
```

**NOT_RUN** for physical scanner hardware, full assistive technology and contrast certification, merchant timing or production traffic. Two distinct input events were simulated in Chromium. No device qualification, live policy decision or later work item is included.
