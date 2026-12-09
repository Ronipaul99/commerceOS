# M02.02 verification

## Local sign-in handoff on 9 December 2026 IST

The original disposable preview reproduced separate outcomes for the same fresh session. `GET /api/v1/auth/session` returned `200` and `GET /api/v1/me/workspaces` returned `401`. The preview was still running after the one-hour lifetime of its temporary protected API verification key. A new loopback fixture has a 50-minute lifetime. Returning email-code users go straight to the workspace list when the local workspace UI is enabled. Each session still uses explicit workspace selection through the existing API.

`pnpm.cmd --filter @businessos/business-web build` and focused ESLint passed. `node --test tests/workspaces/browser.test.mjs` passed with connected Chromium and disposable PostgreSQL. The fresh preview also passed `node .turbo/m02-workspace-preview/auth-smoke.mjs --workspace-check` with a fictional account. The smoke verified OTP signup, passkey enrollment and step-up, draft creation, explicit workspace selection, onboarding, and returning OTP sign-in with the same workflow. The browser received `200` for workspace list, current workspace, and onboarding requests.

**Result** `PASS_REVIEW_REQUIRED` for local synthetic testing. On 2 December 2026 IST, the automated tests ran in a working tree based on `5c280b54f3c2200c0b48b85ddcae41de879b54ee` on `businessos/m02-01`. Tests used Windows, Node.js 22.22.2, pnpm 9.4.0, fictional Tenant A/B, Docker PostgreSQL 17.9 and Redis 7.4.8, plus loopback Chromium and TLS. The local implementation commit is `70618c0618a3ca6abedd5b596fc2d0b1d7cca178`. Independent review is pending. [Approval](APPROVAL.md) · [Implementation evidence and rollback](IMPLEMENTATION_EVIDENCE.md)

| Check | Exact command and result |
|---|---|
| Install and build | `pnpm.cmd install --frozen-lockfile --offline --ignore-scripts`, `pnpm.cmd --filter @businessos/api build`, and `pnpm.cmd --filter @businessos/business-web build --webpack` passed. The first web build could not resolve missing workspace package links. The pinned offline install restored them and changed no dependency manifest or lockfile. |
| Types and lint | `pnpm.cmd typecheck` passed all 14 tasks. `pnpm.cmd lint` and `node node_modules/eslint/bin/eslint.js tests/workspaces --max-warnings 0` passed. The first lint run rejected a regex containing a literal control-character range. The final rule uses the Unicode control-character property. |
| OpenAPI and HTTP | `node scripts/contracts/generate.mjs --check --base-ref 5c280b54f3c2200c0b48b85ddcae41de879b54ee` passed. `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs` passed 10 of 10. The first run passed 9 of 10 and timed out in the existing AUTH-06 child process. The rerun after the build passed AUTH-06. |
| Owner and telemetry controls | `node --test --test-concurrency=1 tests/owner-auth/controls.test.mjs tests/telemetry/controls.test.mjs` passed 6 of 6. |
| Prisma and PostgreSQL | `pnpm.cmd --filter @businessos/database db:validate` and `pnpm.cmd --filter @businessos/database test:postgres` passed. The PostgreSQL suite passed 6 of 6, including schema validation and client generation, clean and staged migrations, repeat seed, restore and transactional checks. |
| Workspace native | `node --test tests/workspaces/native.test.mjs` passed 5 of 5 with the Redis setup below. Duration was 66.1 seconds including fixture startup and migration. Earlier runs exposed a denial-message assertion, a timeout during a concurrent cold build, and a fault fixture that stopped at authentication before reaching workspace telemetry. The final run asserted both outage boundaries and captured redacted traces. |
| Connected Business Web | `node --test tests/workspaces/browser.test.mjs` passed 1 of 1 with the browser setup below. The run took 59.7 seconds and verified 390, 430 and 1280 px layouts. The final workspace outage test observed HTTP `503`. |
| Secret scan and scope | `node scripts/security/scan-secrets.mjs` passed for 843 files with `GITLEAKS_BIN` pointing to the checksum-verified Gitleaks 8.30.1 executable. The synthetic canary was detected and findings stayed redacted. `git diff --check` passed. Only the M02.02 tracker row changed. |

## Manual preview and synthetic signoff

On 2 December 2026 IST, Roni paul confirmed that the M02.02 preview worked after manual testing, confirmed completion of manual review, and approved synthetic signoff. The preview used a fictional owner session and disposable PostgreSQL on the local Windows PC. Independent review and external customer validation are pending. [Signoff record](APPROVAL.md#synthetic-signoff)

## Cases and invariants

- **M022-01/02/03** The verified elevated owner creates Tenant A and Tenant B. Another browser session keeps its own selection. A member gets summary access without owner setup access. Closed input validation, foreign or suspended membership, tenant URL/header/query substitution and revoked sessions are denied. Database constraints reject mismatched membership, session and user references.
- **M022-04/05** Concurrent duplicate creation produces one draft and one owner membership. A changed payload conflicts with its previously used key. Concurrent switches from one version admit one writer. An already-admitted A write loses authority after switching to B. An independent signed A job executes in A through BullMQ and replay leaves one effect. Work dependent on the browser's old A scope fails closed.
- **M022-06/07** The fixture applies the migration to an empty database and to a database containing intact M02.01 identity data, then checks Prisma drift. The connected browser verifies a keyboard-driven create, unchanged draft count after a lost response, cancellation of late A data after switching to B, conflict recovery, focus and responsive widths. A workspace-store fault clears the prior summary. Telemetry tests exercise admission and transaction failure separately and check redaction, audit trace correlation and committed-create counting.
- Neither quantity nor currency arithmetic applies to workspace creation or switching. This slice owns no branch-scoped write, money or stock operation.

## Local performance

One local burst issued 12 lists, four duplicate-create replays and two reselections together. Observed p50 was 197.9 ms and p95 was 273.2 ms over all 18 requests, including the local HTTP harness. PostgreSQL `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` for the cursor page used a limit and nested loop through `tenant_memberships_user_id_id_idx` and `tenants_pkey`. The A/B fixture proves the index path and exercises concurrent reads and replays. Sustained k6 load, lock-wait distributions, production capacity and SLAs are `NOT_RUN`. k6 was unavailable on this runner.

## Reproduction

Run from the BusinessOS root after building the API and web app. Clear `M0104_ADMIN_URL` from the test process so the fixture starts a disposable PostgreSQL container. The native workspace test also needs a disposable, dynamically bound Redis instance.

```powershell
$name = 'businessos-m0202-redis-' + [guid]::NewGuid().ToString('N')
Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
try {
  docker run --rm -d --name $name -p '127.0.0.1::6379' redis:7.4.8-alpine
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  $address = docker port $name '6379/tcp'
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  $env:M0202_REDIS_URL = 'redis://' + $address.Trim()
  node --test tests/workspaces/native.test.mjs
  exit $LASTEXITCODE
} finally {
  docker stop $name
}
```

For the connected browser test, set `M0202_PLAYWRIGHT_MODULE` to the installed Playwright `index.mjs` and `M0202_OPENSSL` to the local OpenSSL binary. This run used Playwright `1.66.0-alpha-2026-11-18` and Git for Windows OpenSSL. `node --test tests/workspaces/browser.test.mjs` starts a loopback HTTPS proxy and Next.js process with the synthetic browser route flags. The harness cleans up its children, TLS files and database fixtures.

## Release boundary

Risk is **HIGH**. M02.01 predecessor acceptance and independent engineering and security review of the M02.02 candidate are pending. G-01 and G-18 live identity/provider decisions, hosted database and operational approvals, hosted RG1 evidence and merge approval remain open. Hosted migration and staging tests are `NOT_RUN` under the synthetic-only approval. External customer validation is `NOT_PERFORMED`. [Milestone gates](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MILESTONE_GATES.md)
