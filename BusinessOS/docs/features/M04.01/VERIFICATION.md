# M04.01 verification

22 December 2026 • PUR-001 • B04 and B10 • **PASS_REVIEW_REQUIRED** for synthetic feature acceptance. **Release blocked** pending human review, security disposition and hosted access decisions.

[Design](DESIGN.md) • [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md) • [Live tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv)

Windows PowerShell, Node 22.22.2, pnpm 9.4.0, Next.js 16.4.6, Playwright Chromium and disposable Docker PostgreSQL 17.9. Local working tree based on c2a68f8. Only synthetic identities and business records. Repeat runs counted once.

## Observations

| Test | Result |
| --- | --- |
| S1 in [native.test.mjs](../../../tests/suppliers/native.test.mjs) | Rejects invalid contacts, duplicate branch IDs, unsupported fields, full bank input and invalid lead days. CSV quotes cells, guards formula prefixes and excludes private fields. |
| S2–S3 in native.test.mjs | Real HTTP and PostgreSQL. West sees the supplier, East and Tenant B do not. Cross-tenant read, edit, branch lookup, cursor and link denied. Wrong CSRF, invalid context and suspended owner rejected. Cashier cannot read, create, update or export. Standard owner cannot open detail, edit or export. Private contact sealed. Same code blocked, normalized duplicate name warns, confirmed separate record accepted. |
| S2–S3 failure and performance | Six same-key submissions committed once in 242 ms. Two edits at one version returned 200 and 409. A journal failure returned 503 and rolled back the edit. Same-key retry after repair succeeded. An active-ID query with two synthetic suppliers used Limit / Index Only Scan in 0.074 ms. No sustained load, production latency or throughput claim. |
| S4 in [browser.test.mjs](../../../tests/suppliers/browser.test.mjs) | Create with contact, bank suffix, terms and lead time. Reject missing branch. Drop the successful HTTP response, retry, verify one row. Duplicate warning prevents silent save. Correct name, cancel, search, compare branches, export safe CSV, reopen contact, archive and verify removal from lookup. Workspace switch notification clears private editor. |
| S5 in [migration.test.mjs](../../../tests/suppliers/migration.test.mjs) | PostgreSQL 17.9 upgraded from migration 30 to 31. Existing branch and tenant unchanged. Three new tables empty, Prisma drift check and repeat deploy passed. Final supplier run 4/4 tests across S1–S5, zero skipped. |
| Regression | 13/13 combined HTTP contracts, security, previous migration and native tests including S1–S3. The earlier 29→31 rehearsal preserved workspace, catalog, stock and reservation data. 11/11 release controls passed. Local launcher checked 31 clean migrations, zero users and workspaces, password, refresh, recovery and 22 routes including Suppliers, then exited. Launcher and 29→31 run preceded final SQL transaction markers. |
| Tooling | API and web builds, scoped ESLint, workspace lint and boundaries (303 modules, 1,348 dependencies), 14/14 typechecks (nine cached), Prisma validation, contract generation and compatibility, static checks (245 files) and Git whitespace check passed. Removing the seven supplier operations and seven supplier schemas from the parsed spec reproduced the existing index spec exactly. |

## UI evidence

[Create at 320 px](mobile.png) • [Directory at 390 px](directory-mobile.png) • [Create at 820 px](tablet.png) • [Directory](directory.png), [lookup](lookup.png) and [detail](edit.png) at 1440 px.

Reviewed captures. The narrow form stacks controls and contacts. Branches and status stay visible on the supplier row. The test requested reduced motion, checked document reflow at the captured widths, opened creation with Enter and verified Tab focus visibility on supplier code. NOT_RUN for measured contrast, full keyboard traversal, screen readers, physical devices and WCAG certification.

## Exceptions and pending approvals

- Initial Docker access failed in the sandbox. The checks ran against local Docker with permission. ESLint initially flagged a missing URL import in a test. The first browser run reached the branch selector then timed out on an exact label locator. The corrected role-based dropdown selectors and reruns passed.
- The original preflight rejected complex constraints with MIGRATION_SQL_UNSAFE. After S5, recorded the exact SQL digest in [the rehearsal manifest](../../../infra/release/m02-migration-rehearsal.json) with no change to migration policy. Preflight passed against origin/main edef326 with 21 baseline and 10 additive migrations.
- Gitleaks was absent from PATH. The repository's cached 8.30.1 detected the canary and passed source scanning. The first npm audit option was unsupported and sandbox registry access failed. An authorized registry retry reported **two high, eight moderate and one low**, zero critical. High findings are plist 3.1.1 (GHSA-rwwr-mcmf-whxp via Expo) and mysql2 3.24.4 (GHSA-f763-mv98-7rv9 via Prisma). No package or lockfile changes. The security release check is not clean. Dependency remediation and risk review remain separate.
- No queue or delivery test applies to a synchronous directory. Full unrelated suites, production restore, independent code review, external validation and release were not performed. No PR or approver recorded for this item. Do not advance automatically.

## Commands from BusinessOS

```powershell
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd --filter @businessos/api typecheck
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
pnpm.cmd exec eslint apps/api/src/suppliers apps/api/src/http/transport.ts apps/api/src/workspaces/feature.ts apps/api/src/workspaces/synthetic.ts "apps/business-web/app/(owner-auth)/workspaces/suppliers" "apps/business-web/app/(owner-auth)/workspaces/layout.tsx" "apps/business-web/app/(owner-auth)/workspaces/navigation/context.tsx" "apps/business-web/app/(owner-auth)/workspaces/navigation/workflows.tsx" "apps/business-web/app/(owner-auth)/workspaces/navigation/map.ts" "apps/business-web/app/(owner-auth)/workspaces/navigation/shell.tsx" tests/suppliers tests/workspaces/fixture.mjs scripts/local/session.mjs
pnpm.cmd exec eslint tests/suppliers --max-warnings 0
pnpm.cmd typecheck | Select-Object -Last 14
node scripts/release/sast.mjs
pnpm.cmd --filter @businessos/database db:validate
$env:M0109_BASE_SHA=(git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
node scripts/release/preflight.mjs
pnpm.cmd lint | Select-Object -Last 20
node --test tests/release/controls.test.mjs
node --test --test-concurrency=1 tests/suppliers/native.test.mjs tests/stock-monitor/migration.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
node --test --test-concurrency=1 tests/suppliers/migration.test.mjs tests/suppliers/native.test.mjs tests/suppliers/browser.test.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path; node scripts/security/scan-secrets.mjs
pnpm.cmd audit --audit-level high --json | node -e "let s=''; process.stdin.on('data',d=>s+=d).on('end',()=>{let r=JSON.parse(s);console.log(r.metadata?.vulnerabilities);for(const a of Object.values(r.advisories||{}))if(a.severity==='high')console.log(a.module_name,a.title,a.github_advisory_id,a.findings[0].version,a.findings[0].paths[0])})"
git -c core.safecrlf=false diff --check
```
