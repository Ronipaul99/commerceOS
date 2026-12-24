# M03.02 Verification

**Status `PASS_REVIEW_REQUIRED` for the implemented catalog scope.** Verified locally on 14 December 2026 IST from `feature/M03` at `709a934` with the M03.02 changes. The actual order snapshot check depends on the order aggregate in M05.01. Human review and hosted release qualification are pending.

## Results

| Check | Actual result |
| --- | --- |
| `pnpm.cmd lint` and `pnpm.cmd typecheck` | ESLint and package boundaries passed. 14 typecheck tasks passed. |
| `pnpm.cmd --filter @businessos/api build` and `pnpm.cmd --filter @businessos/business-web build` | Passed. Business Web included the fixture-enabled Products route. |
| `pnpm.cmd --filter @businessos/database db:validate` | Passed the Prisma fixture schema validation. Native deployment and schema drift also passed with the final migration. |
| `node scripts/contracts/generate.mjs --check --base-ref <main SHA>` | Passed generation and published contract compatibility. |
| `node --test tests/catalog-products/native.test.mjs` | Passed against PostgreSQL 17.9. Covered normalized parallel SKU creation, no SKU reuse, earlier-version conflict, replay, field validation, unauthorized writes, scoped filtering and immutable archived details. |
| `node --test tests/catalog-products/browser.test.mjs` | Passed in Chromium against PostgreSQL 17.9. An Owner created a draft with two variants, corrected required attributes, activated, and archived it. Staff could neither load the workspace's product catalog nor read its product data. Keyboard focus and reflow passed at 1920, 768, 390 and 320 CSS pixels. |
| `node .turbo/m0302/upgrade.mjs` | Passed a disposable upgrade from 21 to 22 Prisma migrations, preserving the seeded M03.01 category and existing workspace data. Schema drift and a repeated deployment passed. |
| `node scripts/release/preflight.mjs` with `M0109_BASE_SHA` set to `origin/main` | Passed with 21 historical migrations and one additive migration. |
| `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs tests/release/controls.test.mjs tests/catalog-taxonomy/embedded.test.mjs` | 26 passed. The first parallel run timed out in the existing AUTH-06 child process assertion. The serial rerun passed without changing that test. |
| `node scripts/release/sast.mjs` | Targeted static analysis passed on 161 source files. |
| `node scripts/security/scan-secrets.mjs` | Gitleaks 8.30.1 detected the synthetic positive control and passed the 1,274-file source scan. |

Early runs surfaced an API build and schema mismatch and a generic error for SKU conflicts. Rebuilt against the final schema and registered the intended catalog codes with the existing redacted HTTP error envelope. The native and browser scenarios passed on the corrected implementation.

## Acceptance and follow-up

- The archived product returned the same ID, category, name, metadata and variant details. Only lifecycle statuses and the product version changed. The current catalog holds those stable records for future order references. A live historical order screen or order line snapshot remains unverified until M05.01.
- The native acceptance sequence took 2,265 ms for synthetic setup and checks, excluding container startup. Production load, real merchant usability, and full assistive-technology verification were not run.
- The migration digest is `643a8e100aa03f9f0844afb37425fb4dab688253f83dc21140714e6adb58cfee`. Hosted prior-image compatibility, rollback and roll-forward remain release checks. Product rollback in this slice disables the fixture entry points and retains additive data. [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

Inspected the captured [desktop](products-desktop.png) and [320 px mobile](products-mobile.png) product editor. [Design](DESIGN.md)

## BC-01 variant barcode update · 23 December 2026

**PASS_REVIEW_REQUIRED** on base `5f3c4ad`. Requester approval covers the BC-01 adjustment for M03.02 only. Human merge review and hosted release qualification remain pending. No commit, PR, production data, vendor activity or tracker promotion. [Design](DESIGN.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

### Local results

Windows, Node.js 22.22.2, PostgreSQL 17.9 Testcontainers, synthetic tenants A and B. Separate invocations with the repository's installed tooling.

| Check | Result |
|---|---|
| `pnpm.cmd lint` and `pnpm.cmd typecheck` | Passed. No package boundary violations across 370 modules and 1,766 dependencies. 14/14 typecheck tasks passed. |
| `pnpm.cmd --filter @businessos/api build`, `pnpm.cmd --filter @businessos/api exec tsc -p tsconfig.json`, `pnpm.cmd --filter @businessos/business-web build`, `pnpm.cmd --filter @businessos/database db:validate` | Passed. Recompiled the API after exposing the specific safe error. Rebuilt Business Web after the narrow-screen fix. |
| `node --test tests/catalog-products/barcode-input.test.mjs` | 2 passed. Alias input, leading zeros, retry ordering, malformed values, reserved prefix, duplicate case and unknown fields. |
| `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)` and `node --test tests/contracts/http.test.mjs` | Passed compatibility and 4/4 tests. Added operations and schemas only. |
| `node --test tests/catalog-products/barcode-migration.test.mjs` | Passed. Ran the preflight with seven pre-existing variants. Preserved all legacy fields, including duplicate, SKU-colliding and unsupported data. Verified the 40 to 41 migration upgrade, Prisma drift and repeat deployment. |
| `node --test --test-concurrency=1 tests/catalog-products/barcode.test.mjs tests/catalog-products/native.test.mjs`, followed by a standalone retry of `node --test --test-concurrency=1 tests/catalog-products/barcode.test.mjs` | Original lifecycle passed, including parallel SKU conflicts and archival (3,040 ms for setup and checks after container startup). Barcode test passed on retry, including wrong tenant, unauthenticated and non-elevated requests, simultaneous claims with one winner, cross-tenant reuse, unchanged SKU, lost-response replay, stale update and retired labels. |
| Browser command below | Chromium passed in 55.39 seconds for the Owner workflow, manual and generated codes on sibling variants, conflict recovery, alternate-code persistence, keyboard controls, staff denial, lifecycle and responsive checks at 1920, 768, 390 and 320 CSS pixels. |
| `node scripts/release/sast.mjs` and `node scripts/security/scan-secrets.mjs` with `GITLEAKS_BIN=.turbo/m02-01/scanner/gitleaks.exe` | Static analysis passed 307 source files. Gitleaks 8.30.1 detected the redacted positive control and passed 2,037 files in the scan. |
| `pnpm.cmd audit --audit-level high --json` and `node scripts/release/gate.mjs audit <report> 1` | Audit exited 1 with eight moderate and one low advisory, zero high or critical. Repository audit gate passed. No dependencies changed. |
| `$env:M0109_BASE_SHA=(git rev-parse HEAD)` then `node scripts/release/preflight.mjs` and `git -c core.safecrlf=false diff --check` | Passed. 40 historical migrations, one additive migration, flag revision 1. |

```powershell
$env:CHECKPOINT_DISABLE='1'
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
$env:M0302_EVIDENCE_DIR="$PWD/.turbo/m0302-bc01"
node --test tests/catalog-products/browser.test.mjs
```

### Findings and boundaries

- Two attempts timed out in the fixture's Prisma deploy step. Disposable database retries passed. The original concurrency test exposed a generic HTTP conflict response. Allowlisting BARCODE_CONFLICT restored the actionable message. The first browser runs exposed that response and an unstable exact-label locator for a filled textarea. The corrected test uses the dialog's accessible textbox role.
- Visual inspection found a wrapped Barcode label at 320 px even though the page had no horizontal overflow. The final test checks the label itself and dialog focus. [Draft](bc01-draft.png) · [Review dialog](bc01-review.png) · [Mobile variants](bc01-mobile.png).
- No physical scanners, printers, sales, inventory changes, lot or serial features were requested. No real orders to verify M05.01 snapshots, production workload benchmark, exhaustive assistive technology audit, actual merchant validation or hosted rollback. Those results remain NOT_RUN. The live M03.02 row already links here and remains in review.
