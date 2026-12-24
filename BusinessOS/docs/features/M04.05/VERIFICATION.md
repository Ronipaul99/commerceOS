# M04.05 · PASS_REVIEW_REQUIRED

23 December 2026 · CRM-001 · B12 · PROD-034 · STANDARD · IN_REVIEW

[Design](DESIGN.md) · [Files, scope, risk and rollback](IMPLEMENTATION_EVIDENCE.md)

Windows PowerShell, base c2a68f8 with existing uncommitted work through M04.04 and INR. Disposable local PostgreSQL 17.9, Redis/BullMQ, Nest API, production Next build and HTTPS Chromium. No production data, new dependency, commit, PR, reviewer or signoff. Prior review and release gates remain unchanged.

| Check | Observed result |
|---|---|
| CRM1 · model | PASS. Closed nested fields, limits, duplicate contact normalization, required consent evidence and valid profile. |
| CRM2 · scoped API and DB | PASS. Distinct Tenant A/B profiles with identical contact keys remain isolated. Foreign reads, edit, selection, reveal, export and history denied. Both cross-tenant merge requests returned 404 because no merge route exists. Archived branch inaccessible. Unauthorized member, non-elevated private operations, bad CSRF, stale context and injected tenant rejected. |
| CRM2 · counter and history | PASS. Null customer selection required no contact or shopper credentials, produced zero customers and rejected extra email. Known selection verified. Two addresses, phone and email, explicit withdrawal and historical permission retained. Standard history omits interaction text. Linked synthetic purchase twice, one reference and one derived purchase. No stock movements. No money calculation in this scope. |
| CRM2 · reliability | PASS. Forced SQL 40001 returned expected 503 and rolled back. Concurrent create replay returned same receipt. Changed key payload rejected. Competing edits returned 200 and 409. Immutable ledger and private access audit, two audited private reads. Wrong worker generation produced no inbox effect. Expired lease recovered through signed worker, 24 inbox receipts after replay. |
| CRM2 · performance | Final run, 20 sequential additional creates and 3 page requests in 1995 ms. Keyset paging returned 20 then 1, branch cursor substitution denied. EXPLAIN ANALYZE directory key query used Index Only Scan, 0.189 ms. Single machine, small synthetic set, no SLA inference. |
| CRM3 · migration | PASS. First test failed on a copied supplier table assertion. Corrected to test absence of customers before upgrade. PostgreSQL 17.9 upgraded 34 → 35, preserved workspace, Prisma drift and repeat deploy passed. |
| CRM4 · UI | PASS. One Chromium test, zero skipped. Keyboard opens create, Tab shows visible focus. Anonymous selection, contact permission, address, lost response after actual 201, retry with one stored profile, selection, search, JSON download, reveal, edit, withdrawal and workspace broadcast clearing. Reduced motion enabled, no horizontal document overflow at captured widths. |
| Build and assurance | PASS API and web builds, lint including dependency rules (339 modules), targeted ESLint, 14/14 typechecks, generated contract checks, Prisma validation, diff check, SAST 279 sources and secret scan 1,923 files including positive control. Preflight baseline 21, additive 14, flag revision 1. |
| Local smoke | PASS. Self-closing clean fixture, 35 migrations, 26 web routes, signed-out state, inbox, password/JWT and recovery, workspace creation and INR two-decimal pricing. |
| Dependency audit | OPEN. 11 findings overall including two high advisories, plist GHSA-rwwr-mcmf-whxp and mysql2 GHSA-f763-mv98-7rv9. Already recorded in M04.04. No dependency changes. Requires disposition before release. |

## Captured UI
[Directory · 1366](screens/directory.png) · [History · 1366](screens/history.png) · [Editor · 820](screens/tablet.png) · [Editor · 320](screens/mobile.png)

Visually inspected the shared navigation, masked contact, permission state, control placement and wrapping. Walk-in took one button activation from the loaded directory. Full assistive technology audit, instrumented contrast audit, sustained load, merchant timing and external user feedback NOT_RUN.

## Commands executed
```powershell
pnpm.cmd --filter @businessos/database db:validate
node --test tests/customers/migration.test.mjs
node scripts/contracts/generate.mjs
pnpm.cmd --filter @businessos/api build
node --test tests/customers/native.test.mjs
pnpm.cmd --filter @businessos/business-web build
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"; $env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"; node --test tests/customers/browser.test.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/customers tests/workspaces/fixture.mjs scripts/local/session.mjs --max-warnings 0
pnpm.cmd exec eslint tests/customers --max-warnings 0
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node scripts/release/sast.mjs
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path; node scripts/security/scan-secrets.mjs
$env:M0109_BASE_SHA=(git rev-parse origin/main); node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA; if ($LASTEXITCODE -ne 0) {exit $LASTEXITCODE}; node scripts/release/preflight.mjs
pnpm.cmd audit --audit-level high
git -c core.safecrlf=false diff --check
```

## Review boundary
Human review required before merge. No independent review performed. Synthetic owner scope only. The counter handoff validates an ID or null, with a trusted test purchase source. Live POS checkout, customer merge execution, imported customer reconciliation, follow-up scheduling, messaging and legal retention decisions remain outside this verification. No subsequent prompt started.
