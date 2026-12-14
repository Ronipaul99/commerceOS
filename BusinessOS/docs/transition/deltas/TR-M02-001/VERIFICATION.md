# TR-M02-001 · Import Center preview-row recovery

**Status** Approved by the requester on 9 December 2026 IST. Implemented and verified locally within the approved moderate-risk client scope. Connected PostgreSQL and Redis verification remains pending. Engineering and QA review, Security review of scope invalidation, and human merge authorization remain applicable.

[Approved delta and acceptance](../../M02_RECONCILIATION_PLAN.md#tr-m02-001--restore-import-center-preview-row-recovery) · [Before evidence](../../M02_ASSESSMENT_EVIDENCE.md#responsive-and-recovery-evidence) · [Legacy M02.07 prompt](../../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M02/M02.07.md)

## Implementation and compatibility

The Import Center now tracks the row result against the active workspace revision, import, version, filter, cursor and explicit refresh. It displays a scoped error and keyboard-operable retry when a row read fails. Retry retains the selected filter and applicable page. A successful **Reload import** requests rows even when the saved version matches. A changed import version or an invalid current cursor returns to the first page with the filter intact.

Requests are aborted when a read is superseded or its workspace is invalidated. Workspace changes, authorization loss, session expiry and unmount clear or discard scoped results. The existing generated client still sends the workspace context revision. The retry and metadata reload actions use the existing read endpoints. OpenAPI, migrations, policies, feature flags, and posting behavior are outside the diff. 

[Import Center](<../../../../apps/business-web/app/(owner-auth)/workspaces/imports/import-center.tsx>) · [Connected regression](../../../../tests/imports/browser.test.mjs)

## Verification

| Check | Observed result |
| --- | --- |
| `pnpm.cmd run lint` and `pnpm.cmd exec eslint tests/imports/browser.test.mjs --max-warnings 0` | Passed. Dependency-cruiser checked 192 modules and 700 dependencies. |
| `pnpm.cmd run typecheck --concurrency=2 --force` | 14/14 passed, zero cache hits. |
| `pnpm.cmd --filter @businessos/business-web build --webpack` | Passed production compilation, TypeScript and route generation. |
| `node --test --test-concurrency=1 tests/imports/format.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs` | 12/12 passed, including CSV/XLSX parsing, contract reproducibility and scoped/error/security regression. |
| `node scripts/contracts/generate.mjs --check --base-ref b1db40a003f49182199fc2133955ea4f34a5f8c5` and release preflight at the same base SHA | Passed. Seven baseline and 13 additive migrations, rollout revision 1. This compares tracked contracts and history. |
| `node .turbo/tr-m02-001/verify-preview.mjs` with the installed Playwright module | Passed against the real loopback Next.js build. Synthetic API responses reproduced 503 retry, unchanged-version reload, new-version reload, obsolete cursor fallback, filtered empty, late filter response, workspace invalidation during a row read and 401/403 clearing. All row reads carried the fixture workspace revision. No import writes or browser page errors were recorded. |
| M027 native/connected browser and M028 native regression | `NOT_RUN`. Docker Engine was unavailable on this host. M027-06 now includes keyboard retry, forced same-version reload, filter and page preservation, and a delayed prior response. Test syntax and lint were checked. Connected acceptance and replay/posting regression remain open on approved disposable PostgreSQL and Redis. |

### ADS and accessibility evidence

The existing Amibey tokens and controls style the regional error and retry. Chromium checked 320, 390, 430, 768, 1280, 1440 and 1920 px with visible keyboard focus and reduced-motion preference, plus 200% CSS zoom at 1920 px. The sampled error text used `#101828` on white, a 17.75:1 contrast ratio. Pressing Enter on retry retained focus within the row results region and displayed the recovered data. The transient loading status and error alert are distinct. Full screen-reader and connected workflow verification remain pending.

Local synthetic evidence is under `.turbo/tr-m02-001/`.

- [Retry at 390 px](../../../../.turbo/tr-m02-001/row-read-error-390.png) · [768 px](../../../../.turbo/tr-m02-001/row-read-error-768.png) · [1440 px](../../../../.turbo/tr-m02-001/row-read-error-1440.png)
- [Recovered preview at 390 px](../../../../.turbo/tr-m02-001/preview-recovered-390.png) · [Browser assertions and requests](../../../../.turbo/tr-m02-001/browser-results.json) · [Local browser harness](../../../../.turbo/tr-m02-001/verify-preview.mjs)

## Rollback

Revert this delta’s web component and connected test change together, or restore the prior compatible Business Web build. There is no schema or data rollback. Existing upload jobs, mappings, preview rows, receipts, audit and authorization retain their current API/storage contracts. After a rollback, confirm the existing import opens, filters and downloads rejected rows for an authorized Owner and clears data on session or workspace loss. The original retry gap will recur on the previously affected failure paths.
