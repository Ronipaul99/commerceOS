# M02 ASSESS baseline verification

**Scope** 9 December 2026 IST, Windows, Node 22.22.2, pnpm 9.4.0. Runtime baseline `6b1fcb28310a7acc3d53b530d2133d4c678fb61c` on `upgrade/amibey-v3.4`, with approved Prompt 01 documentation in the worktree. Runtime files, SQL, tests and release files were identical to HEAD at inspection. The assessment used repository source, isolated HTTP and embedded fixtures, and local Chromium with synthetic response fixtures. [Reconciliation plan](M02_RECONCILIATION_PLAN.md) · [Source and release audit](REPOSITORY_ADOPTION_AUDIT.md)

## Checks executed

| Command or evidence | Result and boundary |
| --- | --- |
| `pnpm.cmd run lint` | Passed. No dependency violations across 192 modules and 700 dependencies. |
| `pnpm.cmd run typecheck --concurrency=2 --force` | 14/14 passed, zero cache hits. Next route types generated. |
| `pnpm.cmd --filter @businessos/api build` and `pnpm.cmd --filter @businessos/business-web build --webpack` | Both passed. The local production web build exposed the existing App Router entries. Other deployable builds are covered by historical evidence and were not repeated here. |
| `pnpm.cmd --filter @businessos/database db:validate` and `pnpm.cmd --filter @businessos/database test:unit` | Prisma schema valid and 6/6 database toolkit tests passed. |
| `node scripts/contracts/generate.mjs --check --base-ref b1db40a003f49182199fc2133955ea4f34a5f8c5` | Passed generated contract drift and published surface compatibility check against the first parent of merged PR #4. |
| `node scripts/release/preflight.mjs` with `M0109_BASE_SHA=b1db40a003f49182199fc2133955ea4f34a5f8c5` | Passed. Seven baseline migrations, 13 additive migrations, rollout revision 1. This is a source history check. |
| `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs tests/release/controls.test.mjs infra/local/host-smoke.test.mjs tests/telemetry/controls.test.mjs tests/owner-auth/controls.test.mjs tests/role-administration/policy.test.mjs tests/imports/format.test.mjs tests/files/embedded.test.mjs` | First pass 39/40. The only failure was the child service startup timeout in host smoke during parallel local activity. `node --test infra/local/host-smoke.test.mjs` passed 3/3 in isolation, and the same full batch reran at 40/40 with zero failures or skips. No reproducible app regression was found from the timeout. |
| Embedded PostgreSQL | The embedded file suite applied all 20 migrations to PostgreSQL 17.5 and ran five protected-file cases, including scope/expiry, idempotency, cancellation and fault recovery. This used the repository diagnostic adapter. |
| Native and hosted | `docker info` could not reach the Docker Engine on this host. WSL enumeration returned access denied. Real PostgreSQL/Redis-backed suites, freshly applied hosted migrations, connected browser feature suites, provider flows and full SC-01 are `NOT_RUN` here. PR #4 final candidate `fd4f25e` has saved successful contract, outbox, database, auth, context and portable release workflows, including disposable staging and rollback. [Release run](https://github.com/Ronipaul99/commerceOS/actions/runs/48120624726) |

## Responsive and recovery evidence

The actual production Next.js build ran on loopback with explicit local fixture flags. Cached Playwright Chromium rendered sign-in, workspace selection, onboarding review and a saved import preview. Browser HTTP responses used fictional Tenant A fixture records. The harness intercepted API requests and blocked external origins. This verifies render behavior and UI state transitions. Connected authentication, role enforcement and data posting use separate results.

| Observation | Evidence |
| --- | --- |
| Reflow and first keyboard target | At 320, 390, 768 and 1440 px, all four screens had document width equal to viewport width and one main heading. A sampled Tab action reached a focus-visible input, button, link, select or disclosure. Chromium reported reduced-motion preference enabled. Visual review covered the auth card, workspace actions, the mobile readiness list and the desktop preview. Full manual screen-reader, zoom, focus-order and contrast coverage are `NOT_RUN`. |
| Onboarding transient load | Injected a 503 on progress read. The screen displayed an error and one **Reload** button. Clicking Reload when the fixture returned to 200 restored the review screen. |
| Onboarding priority | The rendered 390 px view showed 3/10 verified checks, with all three verified actions preceding the seven unresolved checks. At 390 px, the long first-product action wrapped with its status under the row. This is the observed refinement target for TR-M02-002. |
| Import rows transient failure | Injected a 503 on the preview row read. The screen retained preview counts and “Loading rows…” after the alert. No row retry or reload control was rendered for this error. |
| Import same-version recovery | Started from two visible preview rows, injected a 409 on the rejected-row download action and returned the same READY job/version from the metadata reload. Visible rows were cleared and the row request count remained 3 before and after. The page displayed “Loading rows…” with no new rows read. This isolates the client recovery behavior. |

Screenshots are local artifacts in the repository’s ignored `.turbo/m02-assess/` directory. [Sign-in at 390 px](../../.turbo/m02-assess/sign-in-390.png) · [Workspace at 390 px](../../.turbo/m02-assess/workspaces-390.png) · [Onboarding at 390 px](../../.turbo/m02-assess/onboarding-390.png) · [Import at 1440 px](../../.turbo/m02-assess/import-1440.png) · [Failed rows](../../.turbo/m02-assess/import-row-retry-gap.png) · [Same-version reload](../../.turbo/m02-assess/import-same-version-reload.png)

## Regressions due before checkpoint verification

| Coverage | Existing entry points and remaining assertions |
| --- | --- |
| M01 platform and historical data | Repository Compose runbook, `pnpm.cmd --filter @businessos/database test:postgres`, `tests/execution-context/isolation.test.mjs`, `tests/outbox/isolation.test.mjs`, `tests/files/integration.test.mjs`, `tests/telemetry/native.test.mjs` and portable release rehearsal. Use disposable A/B, prior-schema fixtures and the exact candidate. Check migration chain and drift, earlier export records, prior-image compatibility, rollback/forward, exact values, outbox replay and scoped queue/file work. |
| M02 identity and delegation | Existing native/browser suites under `tests/owner-auth`, `tests/workspaces`, `tests/branch-settings`, `tests/role-administration`, `tests/business-profile` and `tests/employees`. Preserve hash/identity links, audited provider and passkey scope, cross-tenant/branch denial, stale context, idempotency, protected versioning, staff invite/expiry/offboard and loss of access after privilege revocation. |
| M02 setup, imports and audit egress | Tests under `tests/onboarding`, `tests/imports`, `tests/import-commit`, `tests/audit-history` and `tests/merchant-export`. Repeat native and connected browser M026 and M027 plus M028 replay/rollback/reversal, audit immutability and masking, private expiry/retention and additive migration preservation. Test fixture preview and local posting separately. |
| Cross-feature candidate | Combine approved scope on a named disposable release candidate. Test fault handling and responsive keyboard/focus behavior, carry security and release results to RG1 reviewers, preserve historical evidence and note unavailable provider conditions. Verify SC-01 only through stages with qualified authoritative dependencies. |

The two reproduced import symptoms are present on the existing baseline. No runtime change was made in ASSESS, so post-change results remain pending.
