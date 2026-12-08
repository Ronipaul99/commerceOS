# M02.07 verification

**Result** `PASS_REVIEW_REQUIRED` for the local synthetic M02.07 implementation, with manual dry-run signoff recorded. The tracker is `IN_REVIEW`. On 8 December 2026 IST the candidate was the working tree on `businessos/m02-01-mod` based on `a4292e22f88e255553e83c483587c7ae7d15da99`. [Implementation](IMPLEMENTATION_EVIDENCE.md) · [Signoff](APPROVAL.md#local-synthetic-signoff)

## Manual preview and signoff

Roni paul confirmed completing the manual dry run and approved local synthetic signoff on 8 December 2026 IST. The Windows preview used loopback HTTPS on port 3047, disposable PostgreSQL and Redis, and synthetic Tenant A and Tenant B. Before handover, `node .turbo/m0207-manual/smoke.mjs` passed Chromium checks for CSV preview, rejected-row download, tenant isolation and Staff denial. The manual confirmation refers to the dry run.

At the user's request, the preview was stopped through `.turbo/m0207-manual/stop.requested`. `Wait-Process` confirmed the preview process exited. `docker ps --all --filter label=businessos.fixture=m02.07-manual` returned no preview containers, and `Get-NetTCPConnection -State Listen -LocalPort 3047` found no listener.

## Executed checks

| Check | Command and observed result |
| --- | --- |
| `M027-01` and `M027-02` parser tests | `node --test tests/imports/format.test.mjs` passed two cases covering UTF-8 BOM, quoted values, exact minor-unit precision, sparse XLSX fields, corrupt XLSX and inert CSV output. |
| `M027-01` through `M027-05` native HTTP | The final serial command below passed with PostgreSQL 17.9 and Redis 7.4.8. Prisma applied the additive migration and checked schema drift. The five import kinds passed CSV/XLSX dry runs. The 10,000-row product fixture reported 9,994 accepted and six rejected. The opening-stock fixture rejected the foreign location and accepted the local location. Checks also covered duplicate SKUs, formula cells, invalid encoding, scope and role rejection, expired sessions, stale mappings, signed worker processing, retries, duplicate dispatch, cancellation and unchanged tenant state. |
| `M027-06` Chromium | The final serial command passed upload, keyboard operation, focus, duplicate mapping validation, dry run, row filter, rejected CSV, resume, Staff denial and session expiry. Checked horizontal reflow at 320, 390, 768, 1280 and 1440 px. [Mobile](../../../.turbo/m0207-verification/import-preview-390.png) · [Tablet](../../../.turbo/m0207-verification/import-preview-768.png) · [Desktop](../../../.turbo/m0207-verification/import-preview-1440.png) |
| Build and static checks | `pnpm.cmd --filter @businessos/api build`, `pnpm.cmd --filter @businessos/business-web build --webpack`, `pnpm.cmd typecheck` (14 tasks), `pnpm.cmd lint`, and `pnpm.cmd exec eslint tests/imports tests/workspaces/fixture.mjs --max-warnings 0` passed. |
| Prisma and contracts | `pnpm.cmd --filter @businessos/database db:validate` and `pnpm.cmd --filter @businessos/database db:generate` passed. `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)` and `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs` passed. The latter ran ten tests. |
| Supply chain | `pnpm.cmd audit --json` reported 0 critical, 1 high, 8 moderate and 1 low finding in the workspace. No advisory was on a path containing the approved parsers. The high finding is `cross-spawn` GHSA-w3gc-668g-rf8f through the existing ESLint dependency tree. Dependency remediation belongs to the release gate. `node scripts/security/scan-secrets.mjs` with the local Gitleaks 8.30.1 binary passed and detected the synthetic positive control with values redacted. |
| Fixture measurement | Upload through preview for 10,000 rows completed in 2,397.8 ms. The Node test process showed a 27.8 MiB RSS increase between samples. The rejected-row query took 0.221 ms in PostgreSQL. These are single fixture observations. Hosted load, sustained throughput and production peak memory are `NOT_RUN`. |

```powershell
Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
$env:M0207_EVIDENCE_DIR=(Join-Path (Get-Location).Path '.turbo/m0207-verification')
node --test --test-concurrency=1 tests/imports/native.test.mjs tests/imports/browser.test.mjs
```

The final serial run passed two tests with zero failures or skips. Earlier runs exposed fixture module resolution, browser label ambiguity, a reset during cross-tenant upload testing and Prisma deployment timeouts under parallel execution. The fixture now resolves the existing Testcontainers installation, browser mapping labels are explicit, the foreign upload guard uses a small independent request, and the final run used serial fixture execution.

The hosted scanner, storage, authoritative catalog, contact and inventory sources, staged retention policy, release security evidence, independent review before merge, and full `SC-01` remain pending. Redis shutdown and restore with a live import in flight, manual screen reader testing and hosted rollback were `NOT_RUN`. The synthetic worker exercised an unavailable scanner and stopped after three attempts. Rollback uses the feature flag and composition boundary documented in the implementation record.

The local implementation is on `businessos/m02-01-mod`. The M02.06 prerequisite and G-18 parser approvals were recorded on 8 December 2026 IST. [Design](DESIGN.md) · [Approvals](PLANNING_EVIDENCE.md#approval-recorded) · [Implementation](IMPLEMENTATION_EVIDENCE.md)

## Phase A preflight

| Check | Command and result |
| --- | --- |
| Branch and baseline | `git status --short --branch`, `git log -6 --oneline`, `git rev-parse HEAD` showed `businessos/m02-01` at `2802fdb294add4693f4dad89fa18dd62b5fd1df6`, with existing M02.06 changes. The M02.07 implementation and evidence folder were absent at preflight. |
| Trace and predecessor | Read the v3.3 prompt, binding blueprint sections for import, architecture, scope, security and gates, `AGENTS.md`, roadmap, work-item and tracker rows, gate checklist, technology decisions and ADR-024. `rg -n '^M02\.0[678],'` on `WORK_ITEMS.csv` and `WORK_ITEM_STATUS.csv` verified `OWN-004` and the M02.06 predecessor. M02.05 acceptance was recorded for M02.06. M02.06 local acceptance for advancement was pending. |
| Existing runtime | Inspected M01.08 file contracts and scan/worker code, schema and application module paths. The existing upload is text-only and 16 KiB. Manifest and lockfile search found no CSV/XLSX parsing stack for this feature. |
| Scope verification | `git -c core.safecrlf=false diff --check` passed. An inline `node -` check passed for all ten design sections, six planned test IDs, local links, whitespace and tracker states. Only the M02.07 tracker row and its three design/evidence documents were changed during this work. Existing M02.06 changes were preserved. |

## Historical Phase A stop

| Area | Result |
| --- | --- |
| Initial status | `BLOCKED`. Runtime changes were held until prerequisite and parser approvals arrived. Tests were `NOT_RUN` at that point. |
