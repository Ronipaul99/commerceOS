# M03.09 verification

**PASS_REVIEW_REQUIRED for synthetic fixtures only.** [Approval](APPROVAL.md) / [Implementation, exact commands and rollback](IMPLEMENTATION_EVIDENCE.md) / [Tests](../../../tests/transfers/)

16 December 2026. Local verification by the implementer. Eight distinct transfer cases passed across runs. Earlier failures and remaining review obligations are listed below. No customer data, hosted CI, independent review, merge or release is claimed.

| Proof | Observed result |
| --- | --- |
| TR09-01 arithmetic | Exact eight-place acceptance and damage split, over-receipt, invalid and duplicate lines rejected. |
| TR09-02 INV-004 and INV-AC4 | PostgreSQL and HTTP. Started with 10 on hand, 2 reserved and 1 converted commitment. Available fell from 7 to 2 at pick. Dispatch left 5 on hand, 2 available at source, 5 in transit and zero at destination. Receipt of 3 left 2 in transit. Accepting 1 more with 1 damaged left 4 available at destination. Confirmed manager resolution, recovered shortage, pre-dispatch cancellation, cancellation versus dispatch, negative and duplicate rejection. A one-piece transfer blocked duplicate creation during transit, then left 1 at destination and zero at source. |
| TR09-03 concurrency | Two independent NestJS instances with shared PostgreSQL. 50 competing picks of the same last unit produced 1 success and 49 conflicts. A hold failed after pick and again after dispatch. 50 final receipt attempts produced 1 HTTP 200 and 49 HTTP 409. Every one of 50 retries of the winner reproduced the original receipt. Tenant A remained readable. Final receipt p50 2156 ms, p95 3744 ms, last 3882 ms. |
| TR09-04 authority | Tenant A denied Tenant B detail, history, route and cursor. Tested unknown fields, CSRF, restricted stock fields, unauthorized approval, mismatched ETag, quantity limits, expired destination assignment, revoked replay, pagination, idempotency and paused writes. |
| TR09-05 atomicity | Injected failures on the second movement, command, audit and transfer outbox. Each left the original pick with zero transfer movements. Retry posted two linked issues. Protected history rejected edits. Killed verification workers before and after inbox commit, exercised wrong generation, expired lease and real Redis redelivery. Four events deduplicated without additional stock postings. |
| TR09-06 upgrade | Real PostgreSQL 17.9 from 28 migrations to 29 and repeat deploy. Prior workspace, catalog, SKU, opening projection, active, expired and converted holds preserved. Prisma validation and drift checks passed. Other suites exercised fresh databases. |
| TR09-07 browser | Production Next.js on loopback HTTPS in Chromium. Owner request, manager approval, picker dispatch, receiver split delivery, damaged arrival, manager resolution and Owner drill-through to the exact issue. Offline controls, lost committed receipt response and exact retry passed. One request confirmation took 1498 ms from the test action through visible status. Four roles, seven successful business commands, one Owner request, one lost-response recovery. No browser page errors observed. |
| TR09-08 local load | 10,000 movements on a hot SKU, 25 positions. A 25-line request through dispatch plus detail and a concurrent second-tenant read took 4204 ms. The ledger prefix query took 10.29 ms. With 10,000 transfer headers, 20 dashboard pages of 25 transfers had p50 78.69 ms and p95 85.17 ms. The isolated route index query used an Index Only Scan, 29 shared hits and 0.121 ms. Synthetic seed records are for read profiling only. |

## Browser evidence

| Stage | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Owner request | [1440 px](request-1440.png) | [768 px](request-768.png) | [390 px](request-390.png) |
| Picker dispatch | [1440 px](transit-1440.png) | [768 px](transit-768.png) | [390 px](transit-390.png) |
| Partial receipt | [1440 px](partial-1440.png) | [768 px](partial-768.png) | [390 px](partial-390.png) |
| Manager review | [1440 px](review-1440.png) | [768 px](review-768.png) | [390 px](review-390.png) |

Confirmed keyboard focus and Enter on confirmation actions, reduced motion emulation and no horizontal document overflow at 320, 390, 430, 768, 1280, 1440 and 1920 px. Spot-checked captured layouts. Manual screen reader, full contrast measurement, translation stress, 200% zoom and physical device usability are NOT_RUN. No merchant usability result.

## Repository checks and repairs

- API and Business Web builds, 14/14 typecheck tasks, lint, dependency boundaries, transfer test ESLint, additive migration preflight, Prisma validation, contract compatibility against HEAD and origin/main, targeted static analysis, Gitleaks and whitespace checks passed. Twelve regression tests passed across inventory, imports, reservations, adjustments, counts, roles and HTTP contracts. The regression run began before the final one-piece custody refinement. The updated native test exercised that refinement.
- Initial new fixture missed an assertion import. Approval returned a server error until the finalization timestamp was explicitly typed. Web TypeScript required explicit receipt and shortage line types. Dependency lint found a model cycle, resolved by extracting transfer policy types. All affected checks were rerun.
- A stale success notice appeared after refreshing a later state. Cleared it before refresh. The expanded offline browser test first disconnected before detail loaded. Waiting for an actionable receipt button fixed the test. The 10,000-row load seed exceeded its single statement timeout. Seeding in bounded batches kept runtime limits intact.
- The working tree includes prior local milestone work. Only M03.09's tracker row is updated here. No prior item is reclassified.

## Outstanding gates and risk

Independent Security and Inventory Engineering review, Product/QA/Internal Operations acceptance, human merge authorization and RG2 remain open. No PR or reviewer assigned. G-02/G-15 capability expansion, G-03 valuation, G-04 live exception policy, G-11 capacity, G-12 retention, G-16 external validation and G-17 jurisdiction decisions remain outside this approval. Keep live transfers disabled.

Local measurements include process and DB contention. No production SLA. Review lock duration, the stock replay cost on hot SKUs and absence of an eligible two-branch reviewer before expanding. Existing approval grants support one unit per active manager role per branch and six-place quantities. Unsupported combinations fail closed. Loss and disposal require a separate decision. Full DR cutover, hosted release, reverse-route deadlock stress, exhaustive lease exhaustion, migration prefix-collision rehearsal and a simultaneous transfer-versus-count approval race remain unverified. Follow the [rollback procedure](IMPLEMENTATION_EVIDENCE.md#operations-and-rollback). M03.10 was not started.

## BC-03 transfer verification

23 December 2026 IST · [Updated M03.09 §1A](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.09.md) · [Approval](APPROVAL.md#bc-03-transfer-verification-approval) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md#bc-03-transfer-line-verification) · B03 / INV-004 / INV-AC4 / PROD-034-F

**PASS_REVIEW_REQUIRED** for synthetic fixtures only. Local Windows PowerShell, Node 22.22.2, pnpm 9.4.0, Docker PostgreSQL 17.9 and Redis, temporary loopback TLS and Chromium. Working tree based on 5f3c4ad including earlier barcode work. 21 distinct tests passed across runs, including the unchanged concurrency rerun. No live tracker, production data, dependencies, release or merge changes. No reviewer or PR assigned here. Independent Security and Inventory Engineering review and human merge authorization are pending for this delta.

| Case | Actual result |
| --- | --- |
| [TR09-BC03-A](../../../tests/transfers/barcode-browser.test.mjs) | Passed twice. Source input to visible match took 269 ms, then 241 ms. A newer mismatch superseded an in-flight success. Verified focus on the scan field, pick line and accepted input. Repeated primary and alternate scans preserved a delivery reference, 2.75 KG accepted and 0.25 KG damaged drafts. Only explicit pick, dispatch and receive wrote data. After accepting 3 of 5 KG, a scan showed 2 KG open. A competing delivery invalidated the view. Refresh showed 1 KG open. Offline disabled scan entry. Revoked route access removed restricted details. |
| [TR09-BC03-B/C](../../../tests/transfers/barcode.test.mjs) | Passed with the [label fixture](../../../tests/transfers/barcode-fixture.mjs). Three source checks took 488.9 ms total. Verified exact three-field response, no-store, zero scan postings, paired branch access, wrong role, missing grants, dispatcher separation, Tenant A/B isolation, policy pause, malformed and retired labels, exhausted line on a still open transfer and unknown versus unrelated label. The first test used two object query setters, which yielded a single valid parameter and HTTP 200. A literal duplicate code in the request URL produced the required 400. |
| Posting parity | Replayed dispatch and each split receipt with the original keys. After dispatch, source available 5 KG, destination 0 KG, transit 5 KG. Over-receipt rejected. Accepted 3 then 1 KG and segregated 1 KG damaged. Final destination 4 KG, outstanding 0. Six commands, six transfer events, four custody entries and three stock movements before resolution. Matches the manual TR09-02 conservation example. |
| [Original transfer tests](../../../tests/transfers/) | First non-browser run passed 6 of 7. TR09-01 arithmetic, 02 lifecycle, 04 permissions, 05 rollback and Redis redelivery, 06 migration and 08 load passed. Upgraded 28 to 41 migrations with workspace preserved, Prisma drift clean and repeat deploy successful. Deliberate pause and fault injection exercised 503 and 500 paths. TR09-07 passed separately with Owner request visible in 960 ms, review, pick, dispatch, offline guard, lost receipt response retry, manager closure and three linked movements. |
| TR09-03 concurrency | First run overlapped the web build. Pick had one winner but only 45 of 49 expected conflicts, with HTTP 503 observed. Cause unconfirmed. Unchanged isolated run passed. Two API instances, 50 pick attempts and 50 final receipt attempts each yielded one success and 49 conflicts. Receipt p50 2.148 s, p95 3.689 s, total 3.821 s. All 50 retries of the winning receipt returned its result. One receipt movement. Review availability under load before rollout. |
| TR09-08 performance | 25-line request to transit with second tenant read and detail took 5.443 s. Grid plan 0.088 ms, 10,000 movement prefix replay 12.369 ms. On 10,000 transfers the list used an index-only scan in 0.383 ms. Twenty list calls had p50 81.45 ms and p95 121.71 ms. Local fixture measurements only. |
| Engineering and security | API and Business Web builds, Prisma validation, preflight against local origin/main (21 baseline and 20 additive migrations), contract generation and compatibility against HEAD, 11/11 barcode parser, HTTP contract and authentication checks, SAST over 311 source files and transfer ESLint passed. Workspace lint and dependency boundaries (374 modules), all 14 typecheck tasks and Gitleaks 8.30.1 over 2,071 files with a redacted positive control passed. Dependency audit returned 1 with eight moderate and one low advisory. Zero high or critical findings. Repository audit gate passed. |

### Visual and accessibility checks

Chromium keyboard input, visible field focus, keyboard navigation to the matching item, reduced motion and no horizontal overflow at 320, 390, 768, 1440 and 1920 CSS px. Minimum measured contrast for the enabled labels, buttons, hints and strong text against the verification panel was 5.81 to 1 at both legs. Repeated the browser test with the page scrolled to the top for full screenshots. The existing mobile transfer list can wrap its Route label across lines. The new verification controls fit. Existing shared navigation and list layout are unchanged.

| Operator | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Source pick | [1440](bc03-pick-1440.png) | [768](bc03-pick-768.png) | [390](bc03-pick-390.png) |
| Destination after partial receipt | [1440](bc03-receipt-1440.png) | [768](bc03-receipt-768.png) | [390](bc03-receipt-390.png) |

**NOT_RUN** for physical scanner hardware, full assistive technology certification, live merchant validation, hosted CI and production traffic. Keyboard scanner input was simulated. Scope is the transfer change. Prior milestone evidence is retained separately.

### Commands for this delta

```powershell
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
$env:CHECKPOINT_DISABLE='1'; node --test --test-concurrency=1 tests/transfers/arithmetic.test.mjs tests/transfers/concurrency.test.mjs tests/transfers/load.test.mjs tests/transfers/migration.test.mjs tests/transfers/native.test.mjs tests/transfers/recovery.test.mjs tests/transfers/security.test.mjs
$env:CHECKPOINT_DISABLE='1'; node --test tests/transfers/barcode.test.mjs
$env:CHECKPOINT_DISABLE='1'; node --test tests/transfers/concurrency.test.mjs
$env:CHECKPOINT_DISABLE='1'; $env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; $env:M0309_EVIDENCE_DIR="$PWD/.turbo/m0309-bc03"; node --test tests/transfers/barcode-browser.test.mjs
node --test tests/transfers/browser.test.mjs
node --test --test-concurrency=1 tests/catalog-media/barcode-query.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs
$env:M0109_BASE_SHA=(git rev-parse origin/main); node scripts/release/preflight.mjs; Write-Output "preflight $LASTEXITCODE"; node scripts/release/sast.mjs; Write-Output "sast $LASTEXITCODE"; pnpm.cmd --filter @businessos/database db:validate; Write-Output "db $LASTEXITCODE"; node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD); Write-Output "contracts $LASTEXITCODE"; pnpm.cmd exec eslint tests/transfers --max-warnings 0
pnpm.cmd lint; if($LASTEXITCODE){exit $LASTEXITCODE}; pnpm.cmd typecheck; if($LASTEXITCODE){exit $LASTEXITCODE}; pnpm.cmd exec eslint tests/transfers --max-warnings 0; if($LASTEXITCODE){exit $LASTEXITCODE}; $env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path; node scripts/security/scan-secrets.mjs
$report=Join-Path (Resolve-Path .turbo) ("dependency-audit-m0309-bc03-"+[Guid]::NewGuid().ToString()+".json")
$raw=pnpm.cmd audit --audit-level high --json
$status=$LASTEXITCODE
[IO.File]::WriteAllLines($report,[string[]]$raw,[Text.UTF8Encoding]::new($false))
Write-Output "pnpm audit exit $status"
(Get-Content -Raw $report | ConvertFrom-Json).metadata.vulnerabilities | ConvertTo-Json
node scripts/release/gate.mjs audit $report $status
git -c core.safecrlf=false diff --check -- .
```
