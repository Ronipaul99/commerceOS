# M03.01 Verification

**Status `PASS_REVIEW_REQUIRED` for the catalog editor follow-up.** The catalog implementation is on `main` through PR #5. The user confirmed Security and QA approved RG1 for the M02 predecessor. [PR #4 candidate `fd4f25e`](https://github.com/Ronipaul99/commerceOS/pull/4) · [PR #5](https://github.com/Ronipaul99/commerceOS/pull/5)

## Catalog editor follow-up

Verified on 14 December 2026 IST on `feature/M03` at `709a934` with the editor and regression changes present. CAT05 first failed against the previous build because starting another category discarded the draft without a confirmation. It passed against the updated build.

| Check | Result |
| --- | --- |
| `pnpm.cmd --filter @businessos/business-web build` | Passed with the Owner, workspace and catalog fixture UI flags. Next.js completed its TypeScript check. |
| `node --test tests/catalog-taxonomy/browser.test.mjs` | CAT05 passed in Chromium. Dismissing the prompt preserves edits when adding or switching categories, cancelling the edit or returning to Workspaces. Accepting it switches category and the published value remains intact. The preset, export, permission and responsive checks also passed. |
| `node --test tests/catalog-taxonomy/native.test.mjs` | 5 passed against PostgreSQL 17.9, including migration deployment and schema drift, tenant isolation and concurrent writes. The synthetic acceptance sequence took 2,573 ms. |
| `node --test tests/catalog-taxonomy/embedded.test.mjs` | 5 passed, including a simulated receipt-write failure and successful retry after rollback. |
| `pnpm.cmd lint` and `node scripts/contracts/generate.mjs --check --base-ref <main SHA>` | Passed. |
| `pnpm.cmd typecheck` | 14 tasks passed. |
| `node scripts/release/preflight.mjs` with M02 base `6bd41a4` | Passed with 20 historical migrations and one additive migration. |

The follow-up has no migration, API contract or deployment flag change. Human review of the editor change is pending. Merchant validation, production load testing and a full assistive-technology audit remain unmeasured.

## Initial implementation checks

| Command or check | Actual result |
| --- | --- |
| `pnpm.cmd lint` | Passed ESLint and workspace dependency boundaries. |
| `pnpm.cmd typecheck` | Passed across 14 tasks. |
| `pnpm.cmd --filter @businessos/api build` | Passed. |
| `pnpm.cmd --filter @businessos/business-web build` | Passed with the fixture flags. The dynamic `/workspaces/catalog` route built successfully. |
| `pnpm.cmd --filter @businessos/database db:validate` and `db:generate` | Passed Prisma schema validation and generated the fixture client. |
| `node scripts/contracts/generate.mjs --check --base-ref a1b349f249f258d5ed607ba50bdcb08d79d1b27b` | Passed existing operations and schema compatibility and generated source consistency. |
| `pnpm.cmd --filter @businessos/database test:unit` and `pnpm.cmd --filter @businessos/execution-context test:unit` | 6 and 8 passed. |
| `node --test tests/contracts/http.test.mjs tests/security/http.test.mjs infra/local/host-smoke.test.mjs` | 13 passed. |
| `node --test tests/files/embedded.test.mjs` | 6 passed with all 21 SQL migrations applied. |
| `node --test tests/catalog-taxonomy/embedded.test.mjs` | 5 passed. Embedded PostgreSQL 17.5 applied 21 SQL migrations and preserved a pre-existing tenant. |
| `node --test tests/catalog-taxonomy/browser.test.mjs` | 1 passed through the HTTPS fixture, with Chromium, the production Next.js build and the embedded PostgreSQL API. |
| `node --test tests/catalog-taxonomy/native.test.mjs` | Blocked at container startup. Testcontainers could not find a working runtime and the Docker engine pipe was unavailable. No native migration, Prisma drift or native concurrency result. |
| `M0109_BASE_SHA=<base> node scripts/release/preflight.mjs` | Returned `MIGRATION_SQL_UNSAFE`. Existing release policy requires separate qualification for this migration. |
| `pnpm.cmd audit --audit-level high --json` | Registry request failed with `EACCES`. No current registry audit result. No dependencies were added. |

The interrupted-publish probe initially returned 500. The service now maps retryable database failures to 503 and the rerun verified full transaction rollback. The embedded runner's initial nested test timeout was corrected before recording the passing run. Browser qualification isolated the local staging environment flag and corrected the accessible names of select controls before recording the passing run.

## Feature assertions

| Test | Verified behavior |
| --- | --- |
| CAT01 | Template-free first category, nested categories, localized labels, unit and preset round-trip, exact decimal strings, `false` as a required Boolean, choices, unknown and missing fields. |
| CAT02 | Duplicate codes, orphan and cyclic parents, unsupported item and attribute types, markup, invalid locale, reserved scope keys and category omissions rejected. |
| CAT03 | Two merchant taxonomies coexist and export independently, including a code used in both workspaces. Staff and unauthenticated access, stale context, read-only Owner writes and invalid CSRF denied. Composite parent FK rejects a foreign tenant's category. |
| CAT04 | Publishing preserves IDs. Same-key replay returns the original revision, changed-input replay is rejected and simultaneous stale writes produce one success. Injected database failure at receipt creation returned 503 and rolled back the update. Exact retry then committed. |
| CAT05 | Keyboard opens the editor and moves focus to the first input. An Owner creates a nested category and translation, publishes a typed attribute and optional preset, copies the preset into another category, corrects a duplicate code and downloads the published JSON. The read-only Owner and staff views hide restricted controls. Reflow passed at widths of 1440, 768, 390 and 320 CSS pixels. |

The embedded API acceptance sequence took 1,871 ms on Node 22.22.2 with PostgreSQL 17.5. This includes setup and the positive, negative and recovery requests in a disposable, in-process database. Production throughput, query plans under load, merchant usability and hosted checks are unmeasured.

## UI evidence

Inspected the [desktop editor with advanced controls](catalog-desktop.png) and the [mobile basic editor](catalog-mobile.png) captured by CAT05. To reproduce, build Business Web with the Owner, workspace and catalog fixture flags on and the staging Google flag off. Set `M0202_PLAYWRIGHT_MODULE` to the installed Playwright entrypoint, `M0202_OPENSSL` to the local OpenSSL executable if needed and `M0301_EVIDENCE_DIR` to the screenshot destination. The browser run covers keyboard focus and reflow. A full assistive-technology and WCAG audit remains unmeasured.

## Baseline release evidence

PR #5 candidate `1b8935c` passed all 10 portable release jobs, including contracts, supply chain, independent review, the disposable staging and rollback rehearsal, and the final release gate. The rehearsal manifest binds the exact catalog migration to SHA-256 `3e94669d5b5b24748ec7c3b6b76c6f3832323fe5f5f109eeccf7b78be57748d2`. Catalog use remains limited to the authorized synthetic configuration. [GitHub Actions run](https://github.com/Ronipaul99/commerceOS/actions/runs/49257567235)

See the [design](DESIGN.md) and [implementation and rollback evidence](IMPLEMENTATION_EVIDENCE.md).
