# M04.02 verification

**23 December 2026 · India currency recheck.** The current PO workflow uses INR with two decimal places. Two synthetic owners drafted and approved an order for INR 10.50. A stale USD policy blocked new purchase options while the prior order retained INR. See [review](screens/inr/review.png), [approved order](screens/inr/approved.png) and [print](screens/inr/print.png). The earlier USD observations below are historical.

**PASS_REVIEW_REQUIRED** • 22 December 2026 • PUR-001 • PROD-034 B04/B10 • STANDARD

[Design](DESIGN.md) • [Implementation, walkthrough and rollback](IMPLEMENTATION_EVIDENCE.md) • [Tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv)

Synthetic working tree on c2a68f8 with the existing M04.01 dependency and staged authentication changes. Windows PowerShell, Node 22.22.2, pnpm 9.4.0, PostgreSQL 17.9 and Redis 7.4.8 in disposable Docker containers, Next.js 16.4.6 and Chromium via the existing Playwright fixture. No PR, external validation or independent review. The functional result does not authorize release.

## Actual results

Four distinct feature tests passed with zero skips. The regression run passed 24 of 24. Repeated executions are counted once.

| Test | Observations |
| --- | --- |
| [P1 arithmetic and validation](../../../tests/purchase-orders/native.test.mjs) | BigInt ties round to even, including an extension above JS safe integer range. Invalid money strings, excess quantity, fractional scale violations and zero release rejected. |
| [P2 HTTP and PostgreSQL](../../../tests/purchase-orders/native.test.mjs) | Both tenants start at PO-1. Tenant B could neither see nor approve Tenant A's order. Wrong branch, foreign supplier or SKU, invalid date, duplicate line, CSRF omission, unauthenticated request, unprivileged member and unauthorized checker blocked. At the inclusive 1,050 minor-unit fixture threshold the maker was denied. A 1,020 order allowed the configured owner. No live threshold implied. An archived supplier blocked approval. |
| P2 state and concurrency | Six simultaneous same-key approvals returned version 2 in **605 ms** with one approval event. Competing distinct keys returned 201 and 409. Changed precondition, direct mutation of approved lines and stale revision failed. Revision returned to draft while historical delivery instructions stayed intact. No receiving endpoint. Closing a draft failed. A 10-unit order released four, rejected seven more and closed its remaining six. Stock movements stayed empty. Cancellation respected terminal states. |
| P2 rollback and queue | Injected SQLSTATE 40001 during line insert returned 503. Version stayed at four and the same key then succeeded. A stale worker generation produced no inbox row. After a lost lease, signed Redis/BullMQ verification completed nine distinct events once. Replaying a processed reference did not add effects. Tenant-number EXPLAIN on two Tenant A documents showed Sort under Limit and **0.178 ms** execution. Small local sample only. |
| [P3 Chromium](../../../tests/purchase-orders/browser.test.mjs) | Two owners. Draft ten at USD 1.00 plus 0.20 quoted line tax and 0.30 shipping. Lost creation response, same-key retry, one order. UI blocked maker approval. Second owner saw USD 10.50 and approved. Print media showed the business and order without action buttons. Partial and final close, read-only history, second draft, below-threshold approval, revision with carried-forward cost, cancellation and workspace-change clearing all passed. |
| [P4 migration](../../../tests/purchase-orders/migration.test.mjs) | 31 → 32 migrations kept pre-existing tenant, branch and supplier data. New tables empty, Prisma drift check and repeat deployment passed. Repeated after moving to tenant-specific numbering. Manifest updated for tested SQL. Release preflight against origin/main edef326 found 21 baseline and 11 additive migrations. |
| Regression and local composition | 24/24 across HTTP contract, security, release controls, supplier and stock-monitor worker tests. Clean local launcher verified 32 migrations, zero initial accounts or workspaces, sign-in, JWT refresh, password recovery, new workspace, local inbox, signed-out state and 23 pages. Check mode exited. |
| Tooling | API and web builds passed. ESLint passed including scoped tests. Boundaries accepted 312 modules and 1,397 dependencies. Typecheck 14/14 (nine cached). Prisma validation, generated-client consistency, API compatibility against HEAD and origin/main, Git whitespace and static analysis (253 files) passed. Reviewed additive spec with Git patience diff and compared parsed published schemas and operations. |

## Browser evidence

[Desktop list](directory.png) • [Draft](draft.png) • [320 px draft](draft-mobile.png) • [390 px maker](maker.png) • [820 px checker](review.png) • [1440 px approval](approved.png) • [Print media](print.png) • [390 px partial closure](partial.png)

Keyboard Enter and Tab, visible input outline, reduced motion preference, no horizontal document overflow at captured sizes, disabled approval and print control hiding were checked in the connected browser test. Actual print device, screen readers, measured contrast, zoom, external task times, full manual keyboard and WCAG certification remain NOT_RUN. Existing global navigation was preserved.

## Failures and remaining gates

- Initial web build rejected access to user and assurance fields before narrowing the session type. Scoped lint found an unused import and a conditional expression. Corrected and reran the checks. The 503 in P2 was deliberately injected.
- Local Gitleaks 8.30.1 source scan with canary passed. **Dependency audit failed** with two high, eight moderate, one low and zero critical findings. High findings are plist 3.1.1 via Expo (GHSA-rwwr-mcmf-whxp) and mysql2 3.24.4 via Prisma (GHSA-f763-mv98-7rv9). No manifest or dependency lock changes. Release remains blocked pending security disposition and human review.
- No production data, hosted configuration, statutory tax calculation, actual receiving, GRN, settlement, third-party dispatch, release, production recovery or sustained load test. The local launcher permits a single owner to approve. Two-person separation is exercised with an explicit policy in the tests. M04.03 was not started.

## Commands run from BusinessOS

```powershell
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd --filter @businessos/database db:validate
node --test tests/purchase-orders/migration.test.mjs
node --test tests/purchase-orders/native.test.mjs
node --test --test-concurrency=1 tests/purchase-orders/migration.test.mjs tests/purchase-orders/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test tests/purchase-orders/browser.test.mjs
node --test --test-concurrency=1 tests/stock-monitor/worker.test.mjs tests/suppliers/native.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs tests/release/controls.test.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
pnpm.cmd exec eslint apps/api/src/purchase-orders apps/api/src/http/transport.ts apps/api/src/workspaces/feature.ts apps/api/src/workspaces/synthetic.ts "apps/business-web/app/(owner-auth)/workspaces/purchase-orders" "apps/business-web/app/(owner-auth)/workspaces/layout.tsx" "apps/business-web/app/(owner-auth)/workspaces/navigation/context.tsx" "apps/business-web/app/(owner-auth)/workspaces/navigation/workflows.tsx" "apps/business-web/app/(owner-auth)/workspaces/navigation/map.ts" "apps/business-web/app/(owner-auth)/workspaces/navigation/shell.tsx" tests/purchase-orders tests/workspaces/fixture.mjs scripts/local/session.mjs apps/api/src/inventory/verification.ts apps/api/src/imports/worker.ts --max-warnings 0
pnpm.cmd lint | Select-Object -Last 10
pnpm.cmd typecheck | Select-Object -Last 10
$env:M0109_BASE_SHA=(git rev-parse origin/main); node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA; if ($LASTEXITCODE -ne 0) {exit $LASTEXITCODE}; node scripts/release/preflight.mjs
node scripts/release/sast.mjs
pnpm.cmd audit --audit-level high --json | node -e "let s=''; process.stdin.on('data',d=>s+=d).on('end',()=>{let r=JSON.parse(s);console.log(r.metadata?.vulnerabilities);for(const a of Object.values(r.advisories||{}))if(a.severity==='high')console.log(a.module_name,a.title,a.github_advisory_id,a.findings[0].version,a.findings[0].paths[0])})"
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path; node scripts/security/scan-secrets.mjs
git -c core.safecrlf=false diff --check
```

## BC-04 carton verification

23 December 2026 IST · [M04.02 §1A](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.02.md) · [Approval](APPROVAL.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md#bc-04-purchase-order-carton-planning) · PUR-001 / PROD-034-F / B04 and B10

**PASS_REVIEW_REQUIRED** for synthetic fixtures. Windows PowerShell, Node 22.22.2, pnpm 9.4.0, disposable PostgreSQL 17.9, Redis and local Chromium with loopback TLS. Working tree based on 5f3c4ad including pre-existing barcode changes. No commit, PR, deployment, release approval or tracker promotion. Human review is outstanding. 18 distinct tests passed across runs.

| Check | Result |
| --- | --- |
| [PO-BC04-A/B/C](../../../tests/purchase-orders/cartons.test.mjs) | Two mixed cartons covered 12 small and 8 large units at ₹100 and ₹125 for a ₹2,200 total. Tested excessive, duplicate, empty, fractional EA and foreign quantities, duplicate supplier references, old client shape, command retry, maker denial, Tenant B isolation, member denial, missing CSRF, stale print, wrong box, concurrent first print and reasoned reprint. One revision won and one conflicted. Changed contents received a new code, compatible contents retained theirs, historical codes could not be used for current checks, a short closure paused affected labels and cancellation blocked verification. No stock movement or receipt line created. Save and read of 50 single-line cartons took 239 ms locally. |
| [Manual receipt compatibility](../../../tests/purchase-orders/carton-receipt.test.mjs) | Two 2.5 KG cartons were eligible on an approved 10 KG order. One manual receipt of 1 KG left 9 KG open, one stock movement and both overlapping labels awaiting reconciliation. Neither print nor verification could post or claim a carton. Goods receipt runtime unchanged. |
| [Code 128 B](../../../tests/purchase-orders/carton-bars.test.mjs) | Fixed AMB- vector passed including checksum 77, 319 modules including quiet zones, expected bar and space widths, and rejection of a variant label. |
| [Carton browser](../../../tests/purchase-orders/cartons-browser.test.mjs) | Two authorized owners. Prevented allocating 11 of 10 units, accepted 6 plus 4 and preserved supplier reference 0017. Maker could not approve. Checker approved, selected carton 2, rejected carton 1 and matched carton 2. Aborted the response after the first print was recorded. Exact retry and one reasoned reprint rendered the same 82-bar code with two total database records. Stock remained unchanged. Initial save to visible review took 936 ms. After restoring scan focus, the rerun passed in 62.603 s with 932 ms save to review. Confirmed focus after lookup and isolated the captured label element in print media. The [print preview](bc04-label.png) shows the destination and box identity without order costs. |
| [P1 and P2](../../../tests/purchase-orders/native.test.mjs) | Existing money rounding, closure bounds, immutable revisions, authorization, approval replay, concurrency and worker verification passed. Six approval retries took 296 ms. Directory sort measured 0.056 ms. The intentional failure path logged HTTP 503. |
| [P3](../../../tests/purchase-orders/browser.test.mjs) and [P4](../../../tests/purchase-orders/migration.test.mjs) | Existing manual two-owner drafting, order printing, closure and history passed. Upgraded 31 to 42 migrations, preserved prior records and passed Prisma drift and repeat deployment checks. |
| Contracts and security | 10/10 tests across HTTP contracts and authentication. API and Business Web builds, generated contract compatibility against HEAD, Prisma validation, release preflight (21 baseline and 21 additive migrations), SAST on 315 source files and PO test lint passed. Workspace lint, boundaries (378 modules), 14/14 typecheck tasks, Gitleaks 8.30.1 over 2,081 files with redacted positive control, final PO lint and web typecheck passed. Raw pnpm audit exited 1 with eight moderate and one low finding. No high or critical findings. Release audit guard passed. |
| Corrections during verification | Initial API compilation caught a missing validation import. The initial contract check rejected optional fields on the published PoDraft. Restored the original contracts and used additive planning endpoints without changing the compatibility checker. The API build and compatibility rerun passed. |

### Screen evidence

Keyboard entry, correction, status feedback, reduced-motion emulation and zero horizontal overflow were checked in Chromium at 320, 390, 768 and 1440 CSS px. No actual scanner or printer attached. Print requests were intercepted locally.

| Screen | Desktop | Tablet | Mobile |
| --- | --- | --- | --- |
| Plan cartons | [1440](bc04-plan-1440.png) | [768](bc04-plan-768.png) | [390](bc04-plan-390.png) |
| Verify label | [1440](bc04-review-1440.png) | [768](bc04-review-768.png) | [390](bc04-review-390.png) |

**NOT_RUN** for physical scanner and printer qualification, external merchant testing, full assistive technology certification, hosted CI, live database migration or traffic. Approval covers PO planning only. Box-level receipt posting and accepted-item labels remain separate. Reconcile printed labels with physical boxes and current receipt history before any live rollout.

### Commands for this delta

```powershell
$env:CHECKPOINT_DISABLE='1'; pnpm.cmd --filter @businessos/database db:validate; if($LASTEXITCODE){exit $LASTEXITCODE}; node --test tests/purchase-orders/migration.test.mjs
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build; if($LASTEXITCODE){exit $LASTEXITCODE}; node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
$env:CHECKPOINT_DISABLE='1'; node --test --test-concurrency=1 tests/purchase-orders/cartons.test.mjs tests/purchase-orders/native.test.mjs
pnpm.cmd --filter @businessos/business-web build
$env:CHECKPOINT_DISABLE='1'; node --test --test-concurrency=1 tests/purchase-orders/carton-bars.test.mjs tests/purchase-orders/carton-receipt.test.mjs
$env:CHECKPOINT_DISABLE='1'; $env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; node --test --test-concurrency=1 tests/purchase-orders/cartons-browser.test.mjs tests/purchase-orders/browser.test.mjs
node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs
$env:M0109_BASE_SHA=(git rev-parse origin/main); node scripts/release/preflight.mjs; Write-Output "preflight $LASTEXITCODE"; node scripts/release/sast.mjs; Write-Output "sast $LASTEXITCODE"; pnpm.cmd --filter @businessos/database db:validate; Write-Output "db $LASTEXITCODE"; node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD); Write-Output "contracts $LASTEXITCODE"; pnpm.cmd exec eslint tests/purchase-orders --max-warnings 0
pnpm.cmd lint; if($LASTEXITCODE){exit $LASTEXITCODE}; pnpm.cmd typecheck; if($LASTEXITCODE){exit $LASTEXITCODE}; pnpm.cmd exec eslint tests/purchase-orders --max-warnings 0; if($LASTEXITCODE){exit $LASTEXITCODE}; $env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path; node scripts/security/scan-secrets.mjs
$report=Join-Path (Resolve-Path .turbo) ("dependency-audit-m0402-bc04-"+[Guid]::NewGuid().ToString()+".json")
$raw=pnpm.cmd audit --audit-level high --json
$status=$LASTEXITCODE
[IO.File]::WriteAllLines($report,[string[]]$raw,[Text.UTF8Encoding]::new($false))
Write-Output "pnpm audit exit $status"
(Get-Content -Raw $report | ConvertFrom-Json).metadata.vulnerabilities | ConvertTo-Json
node scripts/release/gate.mjs audit $report $status
undefined
pnpm.cmd exec eslint 'apps/business-web/app/(owner-auth)/workspaces/purchase-orders' tests/purchase-orders --max-warnings 0; if($LASTEXITCODE){exit $LASTEXITCODE}; pnpm.cmd --filter @businessos/business-web typecheck
git -c core.safecrlf=false diff --check -- .
```
