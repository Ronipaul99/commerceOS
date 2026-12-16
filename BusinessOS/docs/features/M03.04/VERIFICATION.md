# M03.04 · Local verification

**PASS_REVIEW_REQUIRED** for the approved synthetic implementation on 14 December 2026 IST. Windows, Node 22.22.2, pnpm 9.4.0, PostgreSQL 17.9 in disposable Docker containers and Playwright Chromium on temporary localhost TLS. Working tree based on 709a934 plus earlier local catalog changes. [Design](DESIGN.md) · [Scoped approval](APPROVAL.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md).

## Results

| Check | Result |
| --- | --- |
| PRC01 [Arithmetic](../../../tests/pricing/evaluator.test.mjs) | Two tests passed. Integer ratios, half-even ties above JS safe integer precision, fractional quantities, exponent 0/2/3 fixtures, residual allocation conservation, overflow, nonstacking, post-rounding cap checks, absent treatment and synthetic inclusive/exclusive handling. |
| PRC02–04 [Native integration](../../../tests/pricing/native.test.mjs) | Passed. Workspace, channel, branch and combined scopes, future cutover, missing policy treatment, immutable historical price rows, cross-tenant and branch denial, actual cashier assignment, stale context, step-up, cost masking, invalid CSRF and injected selectors. Replayed commands kept one receipt. Two competing edits produced one 200 and one 409. Rejected a stale proof and a revoked override. Injected audit failure intentionally returned 500 and left the list at its original revision. |
| PRC05 [Browser](../../../tests/pricing/browser.test.mjs) | Passed. Owner saved a price, recovered from excess decimal places with focused feedback, previewed a line with an order discount, authorized an override and reviewed history. A conflicting save kept the entered value until explicit reload. Reduced motion, keyboard submit and no document overflow at 320, 390, 430, 768, 1280, 1440 and 1920 CSS pixels. [Desktop](pricing-1440.png) · [Mobile](pricing-390.png) |
| PRC06 [Upgrade](../../../tests/pricing/migration.test.mjs) | Passed upgrade from 23 to 24 migrations with pre-existing tenant, category, product, SKU and versions preserved. Prisma drift check and repeat deploy passed. Native tests also exercised fresh deployment. LF-normalized migration SHA-256 7e7bdadf4241ea0e2c01002bb4705ceead8c1f5c909d1232061a277696c214a0. |
| PRC06 load | With 10,000 additional synthetic priced variants, ten sequential HTTP previews took 1,430 ms on the final run. EXPLAIN ANALYZE of the tenant/variant/start predicate used prices_effective and took 0.070 ms. This single predicate measurement excludes the remaining preview logic. No production SLA or percentile inference. |
| PRC07 reprice | The transaction-level reprice accepted the signed original and authorized override with matching payable amounts, retained the cost snapshot reference, rejected a changed price, and refused a final amount when treatment was absent. End-to-end order creation, confirmation and immutable order lines are NOT_RUN until M05.01–03. |
| Regression | 28 passed across HTTP contract, security, release controls, access policy and embedded taxonomy. Six more passed on native PostgreSQL covering branch settings, role grants/revocation, business profiles, product lifecycle and audit. Zero skipped in these runs. |
| Engineering | API and Business Web builds, lint, test lint, 14 typecheck tasks, Prisma validation, compatibility against origin/main (edef326), release preflight and diff checks passed. Preflight counted 21 baseline migrations and three local additions including M03.02–03. No dependency boundary violations across 218 modules. Targeted SAST passed on 173 sources. Gitleaks 8.30.1 detected the synthetic control and passed the redacted 1,310-file scan. |

## Commands executed from BusinessOS

The web build used BUSINESSOS_STAGE_GOOGLE_AUTH=0 and the Owner, workspaces, catalog taxonomy, catalog products, catalog media and pricing fixture UI flags set to 1. The browser test supplies its own runtime flags. M0202_PLAYWRIGHT_MODULE and M0202_OPENSSL point to installed local binaries or entrypoints. M0304_EVIDENCE_DIR points to this feature folder.

```powershell
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd lint
pnpm.cmd exec eslint tests/pricing --max-warnings 0
pnpm.cmd typecheck
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse origin/main)
node --test tests/pricing/migration.test.mjs
node --test --test-concurrency=1 tests/pricing/browser.test.mjs tests/pricing/evaluator.test.mjs tests/pricing/native.test.mjs
node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs tests/release/controls.test.mjs tests/role-administration/policy.test.mjs tests/catalog-taxonomy/embedded.test.mjs
node --test --test-concurrency=1 tests/branch-settings/native.test.mjs tests/role-administration/native.test.mjs tests/business-profile/native.test.mjs tests/catalog-products/native.test.mjs tests/audit-history/native.test.mjs
$env:M0109_BASE_SHA = (git rev-parse origin/main)
node scripts/release/preflight.mjs
node scripts/release/sast.mjs
$env:GITLEAKS_BIN = (Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
git diff --check
```

## Failures addressed and outstanding checks

- Prisma initially rejected model field references and an unnamed self-relation. Corrected both before migration testing.
- The first native test returned 400 before reaching the cashier check. Only declared branch targets are accepted now. The regression covers an unexpected nested branch and an extra override target as well as the actual 403.
- One browser attempt timed out during container startup. Two later assertions used an ambiguous alert and an exact label that included select options. Scoped the validation alert and used the accessible combobox role. After inspecting the screenshots, corrected text encoding and replaced raw actor UUIDs with safe labels. The final run checked both corrections and recaptured evidence.
- Real merchants, statutory calculation, production load, separate cold/warm benchmarking, multi-tenant contention profiling, full assistive-technology/contrast certification, restore from backup and hosted rollback are NOT_RUN. The test-only policy uses a fixed synthetic tax response. No business rate is approved. Queue retry and dead-letter checks do not apply to these synchronous operations.
- Independent financial/security review, human merge authorization and hosted release remain pending. No independent signoff, PR, production deployment or subsequent work item is recorded.
