# M02.11 verification

**Status** Roni paul confirmed local testing and signed off the local synthetic implementation on 8 December 2026 IST. Verification is `PASS_REVIEW_REQUIRED` and the tracker is `IN_REVIEW` pending independent review and hosted qualification. [Local signoff](APPROVAL.md#local-implementation-signoff)

**Scope** Approved local synthetic implementation. Candidate is the working tree on `businessos/m02-01-mod` above `a4292e22f88e255553e83c483587c7ae7d15da99`. M02.10 local signoff is recorded. No candidate commit or PR has been created. [Approval](APPROVAL.md) · [Preflight](PLANNING_EVIDENCE.md) · [Implementation and rollback](IMPLEMENTATION_EVIDENCE.md)

| Check | Observed result |
| --- | --- |
| `M0211-01` | A and B exported their own synthetic customer names after native PostgreSQL fixture imports and BullMQ processing. A verified Owner downloaded JSON and CSV, including schema and import provenance. Catalog returned an imported SKU. Stock returned exact signed quantities `1.25000000` and `-1.25000000` with the original movement reference. An empty export returned a quoted schema header with zero records. |
| `M0211-02` | Foreign tenant job/detail, branch, customer, cursor and proof were denied. Staff, basic assurance, a different session, bad CSRF, revoked name entitlement, security-suspended workspace, superseded and expired grants and duplicate redemption were denied. Download data excluded contact fields. The CSV quoter neutralized a synthetic spreadsheet formula. Stored artifact bytes were sealed and expiry cleared payload and key version. |
| `M0211-03` | Missing or expired operator grant, foreign subject and attempted approval fields were denied. Unverified, held, released and closed-without-action requests produced the expected states. An active hold prevented closure. Source stock, customer and tenant records were preserved. The opening and reversing movements still summed to zero. |
| `M0211-04` | Concurrent exact replay returned one job. Different-key tenant quota, conflicting reuse, expired claim recovery, cancellation fencing, and permission revocation before authorized processing passed. A and B jobs reached ready independently. PostgreSQL preserved audit and import authority. |
| `M0211-05` | Fresh migration and Prisma schema parity passed. Applying the additive migration twice from the preceding schema preserved an existing M02.10 audit export, left the new tables empty, and rejected a cross-tenant requester FK. M02.08 and M02.10 native regression suites passed. |
| `M0211-06`, ADS 1.0 | Chromium exercised empty states, keyboard-confirmed export and cancellation, secure download, focus on download confirmation, expired status, failure after exhausted claims, privacy submission, retention hold and staff denial. Responsive reflow with reduced motion passed at 320, 390, 430, 768, 1280, 1440 and 1920 px. Primary button contrast was 6.50:1 and the retention-hold badge was 5.20:1. Reviewed mobile, tablet and desktop renders. [Mobile](../../../.turbo/m0211-verification/merchant-data-390.png) · [Tablet](../../../.turbo/m0211-verification/merchant-data-768.png) · [Desktop](../../../.turbo/m0211-verification/merchant-data-1440.png) |
| Quality and security | API and web builds, 14 strict typecheck tasks, lint and dependency boundaries, scoped test lint, Prisma 7.10.1 validate and generate, and additive generated contracts passed. The isolated HTTP contract and security rerun passed 10 tests and PostgreSQL toolkit unit tests passed six. Gitleaks 8.30.1 passed 1,059 source files and detected its redacted synthetic positive control. Five feature documents, 43 local links and nine M02.11 operations passed the inline consistency check. |
| Measured fixture performance | The final native run measured 1,848.7 ms for a recovered export, concurrent Tenant B export and scoped download. Its tenant/requester report list query took 0.083 ms in PostgreSQL. The run used fictional local data and provides an individual measurement. |

## Commands

Ran from the BusinessOS root on 8 December 2026 IST with Node 22.22.2 and pnpm 9.4.0. The native fixtures used PostgreSQL 17.9 and Redis 7.4.8. The Playwright harness used headless Chromium and temporary local TLS.

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build --webpack
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd --filter @businessos/database db:generate
pnpm.cmd --filter @businessos/database test:unit
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/merchant-export tests/workspaces/fixture.mjs --max-warnings 0
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs

Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
node --test --test-concurrency=1 tests/merchant-export/native.test.mjs
node --test --test-concurrency=1 tests/merchant-export/migration.test.mjs tests/audit-history/native.test.mjs tests/import-commit/native.test.mjs
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
$env:M0211_EVIDENCE_DIR=(Join-Path (Get-Location).Path '.turbo/m0211-verification')
node --test --test-concurrency=1 tests/merchant-export/browser.test.mjs

$env:GITLEAKS_BIN=(Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/security/scan-secrets.mjs
git -c core.safecrlf=false diff --check -- .
```

The initial schema validation exposed Prisma's preview requirement for introspected partial indexes. The partial uniqueness remains enforced by SQL and fixture schema parity passed without enabling a new preview feature. The initial download tests incorrectly expected unquoted CSV headers, and the added stock reversal test initially used the wrong import receipt field. The assertions and reference were corrected. The concurrent HTTP regression run returned a null child exit status for AUTH-06, which has a five-second subprocess timeout. An isolated rerun passed without changes to the HTTP security suite.

## Outstanding qualification

`NOT_RUN` Hosted G-12 policy and processor controls, G-14 billing continuity, hosted isolation and capacity, restore drill, real subject-data handling, and manual screen-reader review. The local recovery test used a deliberately expired lease and subsequent native BullMQ processing. A live broker outage and maximum-size load qualification remain unverified. Independent engineering and security review and RG1 remain pending. [Enablement and rollback](IMPLEMENTATION_EVIDENCE.md#local-enablement-and-rollback)
