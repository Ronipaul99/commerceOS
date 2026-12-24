# M03.03 · Product media and search verification

**PASS_REVIEW_REQUIRED** for the local synthetic catalog slice. Recorded 14 December 2026 IST on Windows with Node 22.22.2, pnpm 9.4.0, Docker PostgreSQL 17.9 and headless Chromium. Base feature/M03 at 709a934 plus local M03.02. Human review pending. [Design](DESIGN.md) and [implementation, demonstration and rollback](IMPLEMENTATION_EVIDENCE.md).

## Executed checks

| Commands | Observed outcome |
| --- | --- |
| `pnpm.cmd --filter @businessos/api build`, `pnpm.cmd --filter @businessos/business-web build` | Both passed. Products route built with the fixture flags below. |
| `pnpm.cmd lint`, `pnpm.cmd exec eslint tests/catalog-media --max-warnings 0`, `pnpm.cmd typecheck` | Passed. No boundary violations across 210 modules. All 14 typecheck tasks succeeded. |
| `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse origin/main)` | Passed compatibility against edef326 and checked generated files. Existing schema and operation definitions compared equal to HEAD. |
| `pnpm.cmd --filter @businessos/database db:validate`, `node --test tests/catalog-media/migration.test.mjs` | Passed. Upgraded 22 → 23 migrations with a seeded workspace, category, product and SKU. Confirmed product version unchanged, media version initialized, no schema drift and repeat deploy safe. |
| `node --test --test-concurrency=1 tests/catalog-media/native.test.mjs tests/catalog-media/storage.test.mjs` | 2 passed. Tenant A/B, staff denial, stale context, CSRF on intent and raw upload, expired intent, tampered grant, wrong resource, spoofed MIME, rejected and unavailable scanner, missing and altered objects, private delivery, parallel retry, reorder, stale write, archive, lookup and S3 adapter bounds. |
| `node --test --test-concurrency=1 tests/catalog-media/browser.test.mjs tests/catalog-products/browser.test.mjs` | 2 passed. Search by variant, rejection recovery, upload, keyboard move with visible focus, unsaved edit warning, alt text, save, reload and decoded images. Prior product lifecycle and staff denial also passed. |
| `node --test --test-concurrency=1 tests/catalog-products/native.test.mjs tests/catalog-taxonomy/embedded.test.mjs` | 6 passed including nested tests. Verified concurrent SKU protection and taxonomy on the expanded schema. |
| `pnpm.cmd --filter @businessos/file-jobs test:unit` | 4 Jest tests passed, including the original bounded file behavior. |
| `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs tests/release/controls.test.mjs` | 21 passed. |
| `node scripts/release/preflight.mjs` with M0109_BASE_SHA set to origin/main SHA | Passed. 21 historical migrations plus two local additions, M03.02 and M03.03. M03.03 LF-normalized SHA-256 is 83d0a3706339b667891748f64b95dde70ffb3eb67fd29470be598bf99cc1fe2d. |
| `node scripts/release/sast.mjs`, `node scripts/security/scan-secrets.mjs`, `git diff --check` | Passed. Static analysis covered 165 files. Gitleaks 8.30.1 detected the synthetic control and passed the redacted source scan. Git reported working-tree line ending warnings only. |

## Measurements and limits

- The native test seeded 10,000 products with one variant each in addition to the archived control. Fifteen distinct sequential selective authenticated API requests took 1,483 ms on the final run. Two broad 50-row cursor pages returned 100 distinct IDs. EXPLAIN ANALYZE on the selective tenant-scoped index predicates showed bitmap scans on catalog_products_name_terms (17.818 ms) and catalog_variants_terms (22.117 ms). These are local measurements, with no throughput or production SLA claim. Short queries and very common matches can still scan more rows.
- The input PNG contained EXIF. The returned 1280 × 640 WebP from a 1600 × 800 input had neither EXIF nor ICC. Uploaded bytes went through real decoding and re-encoding. The test host supplied scanner verdicts and an in-memory object store. S3 signing and fetch used synthetic responses. No real antivirus efficacy, cloud bucket, external imports or CDN were tested.
- The browser used reduced motion and checked reflow at 320, 390, 430, 768, 1280, 1440 and 1920 CSS pixels. Inspected [390 px](gallery-390.png) and [1440 px](gallery-1440.png) screenshots with synthetic color samples. Automated screen reader certification, full contrast/zoom audit, external usability, production concurrency, prior-image restore and hosted release were NOT_RUN. No public search projection or queued media worker exists in this slice.
- Initial test-file ESLint errors were corrected with explicit Node imports and browser globals. Invoking the existing Jest file with the Node test runner failed at module loading. Its package Jest command passed. The initial screenshot captured previews loading. The final test waits for refreshed, decoded images. The first offline package command encountered a store location mismatch. The existing offline pnpm store supplied sharp with no download.

## Reproduction environment

Run from the BusinessOS root with the repository's disposable database tooling and local Chromium. For web build and browser tests set BUSINESSOS_OWNER_AUTH_FIXTURE_UI, BUSINESSOS_WORKSPACES_FIXTURE_UI, BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI, BUSINESSOS_CATALOG_PRODUCTS_FIXTURE_UI and BUSINESSOS_CATALOG_MEDIA_FIXTURE_UI to 1, and BUSINESSOS_STAGE_GOOGLE_AUTH to 0. M0202_PLAYWRIGHT_MODULE points at the installed Playwright index.mjs, M0202_OPENSSL at Git's OpenSSL executable and M0303_EVIDENCE_DIR at docs/features/M03.03. The browser harness supplies temporary TLS and starts and closes its own servers. GITLEAKS_BIN points at .turbo/m02-01/scanner/gitleaks.exe.

No human or independent approval recorded. Merge and release remain separate decisions. M03.04 was not started.

## BC-02 · Exact active variant search · 23 December 2026

**PASS_REVIEW_REQUIRED** for the approved M03.03 lookup adjustment. Base `5f3c4ad` plus existing in-progress BC-01 and v3.4 documentation. Windows, Node.js 22.22.2, headless Chromium, disposable PostgreSQL 17.9, synthetic workspaces. [Design](DESIGN.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md) · [Desktop](bc02-1440.png) · [Mobile](bc02-390.png).

| Scope | Observed result |
|---|---|
| `pnpm.cmd --filter @businessos/api build`, `pnpm.cmd --filter @businessos/business-web build`, `pnpm.cmd lint`, `pnpm.cmd typecheck` | Passed. No boundary violations across 371 modules. 14 of 14 typecheck tasks passed. Final focused ESLint also passed for the lookup, product screen and media tests. |
| `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)` and `node --test tests/contracts/http.test.mjs` | Generated client compatibility passed. Four tests passed. |
| `node --test tests/catalog-media/barcode-query.test.mjs` | One passed. Checked full length, case, leading zeros, encoded punctuation, extra fields and invalid shapes. |
| `node --test --test-concurrency=1 tests/catalog-media/storage.test.mjs tests/catalog-media/migration.test.mjs` | Two passed. The existing 22 to 41 migration rehearsal preserved prior product records, passed schema drift checks and repeated deploy. Private object limits passed. No new migration for this adjustment. |
| `node --test tests/catalog-media/native.test.mjs` | Passed before and after the update. Verified primary, internal and alternate labels, sibling selection, inactive product and variant, removal, reserved ambiguity, SKU-only, malformed input, stale scope, staff denial and tenant isolation. No additional product command receipts. Original gallery checks included unsafe input, scan rejection, private grants, replay and archive. |
| Query plans and timing | Tenant/value primary index confirmed by EXPLAIN ANALYZE. On a local fixture seeded with 10,000 products, 15 repeated barcode reads took 851 ms total. Fifteen selective text queries took 1,518 ms total. Both existing text indexes and two distinct cursor pages passed. These are fixture measurements only. |
| Browser command below | Two passed. Keyboard-style input and manual entry picked the correct sibling, focused the marked row, distinguished alternate and primary values and rejected incomplete or excessive input. A delayed first response could not replace a newer match. Cancelling the change kept unsaved text. Verified lookup reflow at 1440, 768, 390 and 320 px. Gallery upload, reorder, alt text, rejection recovery and existing BC-01 product editor also passed. |
| Security and release | `node scripts/release/sast.mjs` passed 308 files. `node scripts/security/scan-secrets.mjs` passed 2,043 files with the redacted positive control using Gitleaks 8.30.1. `pnpm.cmd audit --audit-level high --json` exited 1 with eight moderate and one low advisory, zero high or critical. `node scripts/release/gate.mjs audit <report> 1` passed. No dependency changes. Release preflight and whitespace checks passed. |

```powershell
$env:CHECKPOINT_DISABLE='1'
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
$env:M0202_OPENSSL="C:/Program Files/Git/usr/bin/openssl.exe"
$env:M0303_EVIDENCE_DIR="$PWD/.turbo/m0303-bc02"
node --test --test-concurrency=1 tests/catalog-media/browser.test.mjs tests/catalog-products/browser.test.mjs
pnpm.cmd exec eslint tests/catalog-media packages/ui-web/src/barcode-lookup.tsx 'apps/business-web/app/(owner-auth)/workspaces/products/products.tsx' --max-warnings 0
$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
$env:M0109_BASE_SHA=(git rev-parse HEAD)
node scripts/release/preflight.mjs
git -c core.safecrlf=false diff --check -- .
```

**NOT_RUN** — physical scanner qualification, hosted malware scanning and object storage, production load and rollback, exhaustive assistive-technology review and real merchant validation. Browser input was simulated, media tests used the repository's synthetic provider policies. Manual review, PR and merge remain pending. The live M03.03 tracker already references this file. No tracker or next-item change.
