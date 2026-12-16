# M03.06 verification

14 December 2026 IST | HIGH | INV-003 | INV-AC1/2 | SC-02 inventory portion | PASS_REVIEW_REQUIRED

[Design](DESIGN.md) | [Approval](APPROVAL.md) | [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

The requester approved the synthetic design. This is author verification in a working tree based on 709a934 with earlier milestone changes. No independent approval, release decision or new PR. The live tracker remains IN_REVIEW. Windows, Node 22.22.2, pnpm 9.4.0, disposable local PostgreSQL 17.9, Redis 7.4.8, BullMQ, Next.js 16.4.6 and temporary TLS Chromium sessions. No tenant or production data used.

## Results

| Case | Observed result |
| --- | --- |
| [RES06-01](../../../tests/reservations/arithmetic.test.mjs) | Exact scale 0, 3 and 8, overflow, invalid formats, excess precision, fractional piece and T equal to deadline. |
| [RES06-02](../../../tests/reservations/native.test.mjs) | Two separate staff sessions and source lines at the same one-piece SKU. Exactly one HTTP 201, one 409 INSUFFICIENT_STOCK. One physical movement, one active hold, one receipt, one audit and one reservation event. Other member denied. Same cancellation key replays the receipt. Different key cannot release twice. |
| [RES06-03](../../../tests/reservations/concurrency.test.mjs) | Two independently composed Nest APIs with separate admission queues in one Node process, one shared fixture database. 50 different keys and source lines, 1 success and 49 stock conflicts, no extra movements. All 50 retries of the winner returned the original receipt. Tenant B remained readable. Hold vs issue produced one winner. Initial measured burst 2,368 ms, 21.11 requests/s, p50 1,488 ms, p95 2,298 ms. Standalone repeat after the final migration guard gave 2,362 ms, 21.17 requests/s, p50 1,516 ms and p95 2,299 ms, again with one winner and 49 stock conflicts. |
| [Opening reversal](../../../tests/reservations/opening.test.mjs) | Real import commit worker. Referenced opening reversal refused during and after the hold. Stock restored to one available after cancellation. |
| [RES06-04 and 09](../../../tests/reservations/transitions.test.mjs) | Unauthorized, partial and wrong-source conversions denied. Caller rollback preserved the hold. Conversion replay produced one outstanding allocation without a new movement. H=5, R=2, A=1 admitted issue 2 and denied 3 plus a correction. Result H=3, R=2, A=1, available=0. Pausing admission preserved obligations. Trusted payment failure released once. Release vs conversion produced one terminal winner. |
| [RES06-05](../../../tests/reservations/worker.test.mjs) | Injected receipt, audit and outbox failures rolled back. Effective expiry restored availability before the worker ran, including after staff suspension. Wrong tenant, changed deadline and stale generation could not expire stock. Four due references, including one exhausted, quarantined and retried after an authorized review. Four expiry facts and eight verified inbox effects, with one physical movement overall. Terminated real [worker threads](../../../tests/reservations/crash.mjs) before commit and after commit before acknowledgement. An uncommitted transition rolled back. The committed transition survived replay without duplicate effects. Lost enqueue was simulated before starting the Redis workers. |
| [RES06-06](../../../tests/reservations/contract.test.mjs) | Cross-tenant and cross-branch denial, action and role revocation, missing session, origin, CSRF, key and stale context, malformed inputs, actor-bound cursors, state history and immutable replay. No exposed consume operation. |
| [RES06-07](../../../tests/reservations/browser.test.mjs) | Chromium, two signed-in staff and Owner. Simultaneous keyboard confirmations to observable results in 2,956 ms in the combined run. One cancellation before submission, one stock conflict, offline protection, one lost release response retried unchanged and one failed refresh with receipt retained. Four commands for two holds and releases. Visible focus, labelled controls, reduced motion and no document overflow at 320, 390, 430, 768, 1280, 1440 and 1920 CSS px. [Desktop](reservations-1440.png) / [Tablet](reservations-768.png) / [Mobile](reservations-390.png) |
| [RES06-08 upgrade](../../../tests/reservations/migration.test.mjs) | Upgraded 25 to 26 migrations. Workspace, category, product, SKU, opening and balance preserved. Zero inferred reservations, successful repeat deployment and no Prisma drift. LF migration SHA-256 43407139196ec672472e6dd6a605197c819aaa8c6b96aa8f7fca592a5b1e596f. |
| [RES06-08 load](../../../tests/reservations/load.test.mjs) | 10,000 stock positions and 10,000 movements for the hot SKU. Held one, 9,999 available, other tenant zero. Last measured grid LIMIT 0.285 ms / 26 shared hits, prefix WindowAgg 41.617 ms / 702 hits, reservation Index Scan 0.129 ms. Hold plus component EXPLAIN 721 ms. Local measurements include competing test workloads. No production SLO inferred. |

## Checks and reruns

Run from BusinessOS after building the packages. The browser harness uses M0202_PLAYWRIGHT_MODULE pointing to the installed Playwright index.mjs, M0202_OPENSSL pointing to Git's openssl.exe and M0306_EVIDENCE_DIR pointing at this directory. Native suites create and stop disposable local containers. Gitleaks uses the locally installed scanner.

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/api exec tsc -p tsconfig.json
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd --filter @businessos/database db:validate
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
$env:M0109_BASE_SHA = (git rev-parse origin/main)
node scripts/contracts/generate.mjs --check --base-ref $env:M0109_BASE_SHA
node scripts/release/preflight.mjs
$env:GITLEAKS_BIN = (Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
node scripts/release/sast.mjs
pnpm.cmd exec eslint tests/reservations --max-warnings 0
pnpm.cmd lint
pnpm.cmd typecheck
git -c core.safecrlf=false diff --check
node --test tests/reservations/concurrency.test.mjs
node --test --test-concurrency=2 tests/reservations/worker.test.mjs tests/reservations/migration.test.mjs tests/reservations/native.test.mjs tests/reservations/contract.test.mjs tests/reservations/transitions.test.mjs tests/reservations/opening.test.mjs tests/reservations/arithmetic.test.mjs tests/reservations/load.test.mjs
node --test --test-concurrency=2 tests/reservations/browser.test.mjs tests/inventory/browser.test.mjs tests/inventory/native.test.mjs tests/inventory/imports.test.mjs tests/inventory/recovery.test.mjs tests/inventory/contract.test.mjs tests/role-administration/native.test.mjs tests/audit-history/native.test.mjs tests/security/http.test.mjs tests/contracts/http.test.mjs
node --test --test-concurrency=1 tests/inventory/native.test.mjs tests/security/http.test.mjs tests/reservations/concurrency.test.mjs tests/reservations/contract.test.mjs tests/reservations/native.test.mjs tests/reservations/worker.test.mjs
```

- API and web builds passed. Typecheck passed 14/14. Initial lint flagged a type dependency cycle. Extracting common position types resolved it. Final lint and boundary checks passed for 238 modules. Contract regeneration and comparison passed against HEAD and origin/main edef326. Preflight reported 21 baseline and five additive migrations. Gitleaks 8.30.1 detected the synthetic positive control and passed the source scan. Targeted SAST passed on 191 source files. Prisma and diff checks passed.
- The first browser run tried to focus an action while reconnect refresh had it disabled. Waited for actionability, kept the focus assertion, fixed the clipped mobile selector and repeated the test. The combined run passed both browser flows, inventory contracts, recovery and imports, role, audit and HTTP contract checks. It passed 17 of 19 overall. The M03.05 50-request replay returned 35 HTTP 201 and 15 HTTP 503 responses under overlapping load. AUTH-06 returned a null subprocess status after its five-second limit. The serial rerun passed the original ledger replay with all 50 HTTP 201 and all six AUTH tests. It completed 10 of 11 tests with one cancellation when RES06-03 exceeded the 240-second test deadline. The exact unchanged concurrency test passed independently in 38.8 seconds including fixture setup. The reason for that cancellation was not isolated. These are focused reruns, not a clean combined run. Treat timing under overlapping workloads as a review risk.
- The eight-suite reservation group passed 8/8. Further focused reruns included additional read-only staff, Owner elevation, fractional piece and worker interruption checks. All ten reservation test files have passing execution evidence across the runs. No timeouts or assertions were relaxed.

## Review limits

NOT_RUN for merchant usability, full screen-reader and 200% zoom assessment, formal contrast certification, production load, separate API hosts, full backup restoration, production Redis failover and live provider integration. Queue-age and pool/lock wait distributions were not isolated. Fixture TTL values of 300 seconds for interactive flows and 1 second for expiry tests are synthetic inputs. Database time determined deadline eligibility.

Full SC-02 remains dependent on social booking, actual order allocation, payment, fulfillment and settlement owners. Review the inventory handoff before M05.03 activation. Independent inventory concurrency and security review, G-04 live policy, G-16 external validation, RG2 and human merge authorization remain pending. No M03.07 work.
