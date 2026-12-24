# M00–M02 reconciliation · Prompt 02 ASSESS

**Review status** 9 December 2026 IST. The owner approved v3.4 documentation adoption and prompt synchronization and authorized ASSESS. The Product Experience Amendment review adds two proposed screen refinements. TR-M02-001 is implemented and locally verified. All other proposed adjustments await individual approval.

[27-item disposition matrix](M00_M02_RECONCILIATION_MATRIX.csv) · [Baseline verification](M02_ASSESSMENT_EVIDENCE.md) · [Canonical v3.4 Master Blueprint](../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [Adoption audit](REPOSITORY_ADOPTION_AUDIT.md)

## Assessment outcome

| Disposition | Items | Outcome |
| --- | --- | --- |
| `DOC_ONLY` | M00.01–M00.06 | Keep the RG0-reviewed planning and approval evidence. Link existing artifacts to v3.4 handoffs, safeguards and synthetic usability checks through TR-M02-003. |
| `RETAIN_VERIFIED` | M01.01, M01.03, M01.04, M01.06 | Retain app boundaries, typed API, schema and transaction tooling and outbox/replay foundation within recorded verification scope. |
| `UX_DELTA` | M02.02, M02.06, M02.09 | Prioritize draft setup (TR-M02-004) and unresolved readiness checks (TR-M02-002), and clarify Team access recovery (TR-M02-005). |
| `ENGINEERING_DELTA` | M02.07 | Fix reproducible preview-row failure and reload state through TR-M02-001. Keep existing parsing, upload, mapping and posting boundaries. |
| `REVALIDATION_ONLY` | M01.02, M01.05, M01.07–M01.10, M02.01, M02.03–M02.05, M02.10–M02.11 | Compliant capabilities observed in scoped source and recorded evidence. Confirm candidate-level functional or gate evidence listed in the matrix. |
| `BLOCKED` | M02.08 | The synthetic adapter provides local append-only movements and durable approval, retry and reversal. Hosted authoritative stock posting depends on the correct domain-owned adapter, M03.05 and scoped approvals. |
| `NOT_APPLICABLE_WITH_REASON` | None | All 27 existing work items have a checkpoint disposition. Individual checks may be inapplicable to a particular surface or environment. |

The live tracker still has all M00 rows `NOT_STARTED`, mixed M01 statuses and all eleven M02 rows `IN_REVIEW`. The matrix keeps these recorded values and blockers intact. RG0 evidence covers the original six planning decisions. M01.02 and M01.08 have historical fixture passes despite live tracker blockers. M01.09 has passing release rehearsal evidence, and M01.10 has scoped Oracle staging approval and integrated PR ancestry despite its tracker status. The M01 milestone signoff SHA cited in the closeout remains unresolved. Record any approved tracker reconciliation separately. [RG0](../RG0_SIGNOFF.md) · [M02 closeout](../M02_CLOSEOUT.md) · [Live tracker](../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv)

## Proposed adjustment tasks

### TR-M02-001 · Restore Import Center preview-row recovery

**Status** Approved and implemented for local verification on 9 December 2026 IST. Connected PostgreSQL and Redis verification remains pending. [Implementation evidence and rollback](deltas/TR-M02-001/VERIFICATION.md)

**Owner and reviewers** Web engineering with QA and Security review for workspace scope. **Risk** Moderate client state and async scope risk. Legacy M02.07, `OWN-004`, PROD-034-A/C and the ADS loading, error and recovery requirements.

**Observed difference** A transient rows response of HTTP 503 leaves the current job visible with an alert and “Loading rows…” indefinitely. No row retry action is offered. In a separate synthetic conflict scenario, selecting **Reload import** fetched the same READY job/version, cleared displayed rows and did not issue a new row request. The row request count held at 3 and the pane returned to “Loading rows…”. The effect depends on workspace context, job ID, status, version, filter and cursor. Clearing rows with the same dependency values leaves it idle. These are reproducible client behaviors under isolated response fixtures. Their frequency in hosted operations is unknown. [Import Center source, row effect and Reload handler](<../../apps/business-web/app/(owner-auth)/workspaces/imports/import-center.tsx>) · [Browser evidence](M02_ASSESSMENT_EVIDENCE.md#responsive-and-recovery-evidence)

**Implementation impact** Scope the change to `apps/business-web/app/(owner-auth)/workspaces/imports/import-center.tsx`, its CSS module if spacing or focus requires it, and the owning `tests/imports/browser.test.mjs` regression. Keep distinguishable row loading, loaded-empty and failed states, an explicit retry for the same selection, and a row refresh when **Reload import** succeeds even if the server version matches. Keep current filter when valid, return to the first page if the previous cursor is obsolete and cancel or disregard older responses after a new request, workspace switch, denial or unmount. Preserve API errors, context revision, job idempotency, existing uploads and mapping. No DB migration, backend DTO, permissions, events or write behavior is proposed.

**Acceptance and tests**

- A transient network or 5xx failure ends the loading state and exposes a keyboard-operable retry. Retry returns the authorized current rows with the same applicable filter and no extra upload or preview writes.
- A same-version Reload fetches a fresh row page or visibly retains valid rows while refreshing. The newer-version case uses only rows for the newer preview. Empty rows have their own message.
- Pending work for Tenant A cannot render after switching to Tenant B, revocation or expired session. A 401/403 remains a cleared session or permission outcome. Sort, pagination, field mapping and rejected-row download retain existing behavior.
- Add focused cases to M027-06 for failed row read, recovery at unchanged version, filter/cursor behavior and late response. Rerun M027-01–05, M027-06 and applicable boundary/replay regression for M02.08 with synthetic fixtures. Verify at 320/390, 768 and 1440 and confirm error, focus and progress announcements.

**Dependencies and rollback** Existing API only. Native connected verification needs approved disposable PostgreSQL and Redis/BullMQ or an already qualified equivalent fixture environment. Read-only Chromium failure injection can test the client first. Revert only the approved UI/test change or restore the prior compatible web build. Existing preview records, mappings and receipt/audit data remain valid. No replay of writes is needed.

### TR-M02-002 · Put unresolved onboarding checks first

**Status** Proposed, pending explicit approval. **Owner and reviewers** Product, Design and Web QA, with the original readiness boundary reviewed by API/Security. **Risk** Low UI risk with activation eligibility regression coverage required. Legacy M02.06, `OWN-002/003/007`, PROD-034-C.

**Observed difference** The readiness review renders required checks in original step order as equal-weight controls. At 390 px with three verified checks, all three completed actions precede every unresolved action. The long first-product label wraps away from its “Setup needed” status. Verified progress and the four-step presentation already exist. Chromium confirmed that the initial load error recovers through **Reload**. [Readiness list](<../../apps/business-web/app/(owner-auth)/workspaces/onboarding/onboarding.tsx>) · [Onboarding layout](<../../apps/business-web/app/(owner-auth)/workspaces/onboarding/onboarding.module.css>) · [Evidence](M02_ASSESSMENT_EVIDENCE.md#responsive-and-recovery-evidence)

**Implementation impact** Update the existing readiness list in `onboarding.tsx` and `onboarding.module.css` under the onboarding route. Present unresolved required checks before verified checks. Keep each status within its own row under reflow, retain verified details and link to the same existing step or authorized settings target. Use server-backed statuses and the existing text to distinguish setup needed, correction and unavailable without introducing invented paths. Keep current order within each group and use existing tokens and focus styles. Existing draft, save, optional skip, failure handling, readiness evidence, passkey and activation logic stay in place. No DTO, database, event, permission or workflow change is proposed.

**Acceptance and tests**

- With mixed required states, the first actionable unresolved row precedes verified rows, all ten checks are represented, correct focus moves to the existing actionable step and text status remains associated at 320/390, 768 and 1440.
- All passing, mixed and unavailable states retain count and reason clarity. Existing progress, optional tasks, resume, conflicts and activation blockers are preserved. The UI never reports a later owning module as ready on presentation alone.
- Extend the presentation assertion in M026-06 for ordering and focus. Rerun M026-01–05 against the unchanged API rules, including missing attestation, unauthorized staff, stale selection, idempotency and privileged activation. Record desktop/mobile snapshots and keyboard inspection.

**Dependencies and rollback** Product and Design confirm the presentation within ADS 1.0. The readiness refinement uses the current onboarding surface. Revert the presentation change or restore the prior compatible web build. Saved drafts, eligibility and accepted activation history need no migration or repair.

### TR-M02-003 · Attach v3.4 trace to the original M00 decision packet

**Status** Proposed, pending explicit approval. **Owner and reviewers** Product, Architecture, Security and QA for their respective M00 evidence. **Risk** Low documentation and evidence provenance risk. Legacy M00.01–M00.06, PROD-034-A–E.

**Observed difference and impact** The original RG0 packet predates PROD-034. The adopted product docs provide journey and module summaries. The M00 review artifacts need a cross-reference so reviewers can trace each role and exception to its authorized command owner, approval and synthetic regression. Append a companion cross-reference under `docs/transition/` or extend this review plan, using `docs/product/PROACTIVE_OPERATIONS_AND_UX.md`, the feature trace and the M00 planning artifacts as sources. Preserve the original RG0-reviewed files and digests, including their historical gate decisions. No runtime, migration or queue change.

**Acceptance and tests** Each of the six M00 rows links to an existing assumption, ownership/invariant/access/decision or QA artifact and its relevant v3.4 rule. Show who handles the action, the authorization or approval boundary, and where evidence is due for applicable flows. Record measurement methods in synthetic terms, with baseline and targets pending validation. Validate six links and original RG0 hashes. The document does not assert customer validation or new gate closure.

**Dependencies and rollback** Confirm documentary scope with the M00 review owners. Revert the companion text if required, preserving review records and previously approved planning artifacts.

### TR-M02-004 · Prioritize the selected Owner draft’s setup action

**Status** Proposed for individual approval. **Work item** M02.02 (OWN-001 and §16.2), with the existing M02.06 route as the handoff. **Risk** Low presentation risk with tenant, role and entitlement regression checks. **Reviewers** Product, Design and Web QA.

**Confirmed gap** The workspace selector renders **Create a draft** before the selected draft’s actions. **Workspace onboarding** appears as a standard link alongside other settings even when the Owner has selected a draft and onboarding is enabled. This order was visible in the captured 390 px Owner fixture. The intended frequent action is to continue the selected draft. [Workspace implementation](<../../apps/business-web/app/(owner-auth)/workspaces/workspaces.tsx>) · [Assessment screenshot](../../.turbo/m02-assess/workspaces-390.png)

**Impact and acceptance** Give the existing setup link primary emphasis for the currently selected, authorized Owner draft when onboarding is enabled. Use a familiar label such as **Continue setup** and keep draft creation and all current settings actions reachable. When no workspace is selected, the view is loading, access is denied, the active tenant changes or onboarding is disabled, preserve valid existing states and suppress any stale setup action. Staff and active-workspace paths retain their existing scope. Use current workspace summary and feature visibility. API, schema, tenant selection and activation contracts stay in their existing scope.

**Verification and rollback** Extend the existing workspace browser coverage for selected draft, no draft, switch, disabled onboarding and Staff. Check task order and keyboard focus at mobile, tablet and desktop sizes. Restore the prior workspace presentation if needed. Workspace IDs and saved onboarding data require no rollback.

### TR-M02-005 · Distinguish Team access denial from passkey verification

**Status** Proposed for individual approval. **Work item** M02.09 (WF-001 and OWN-003), PROD-034-C. **Risk** Moderate client-state and permissions presentation risk. **Reviewers** Web engineering, QA and Security.

**Confirmed gap** The Team UI maps every HTTP 403 to **Verify with a passkey**. The employee service also returns 403 when Team is disabled for the tenant, including for an elevated Owner. An entitlement denial therefore offers a recovery action that cannot restore access. The code path is confirmed from the client mapper and employee service. Connected browser confirmation is pending. [Team failure state](<../../apps/business-web/app/(owner-auth)/workspaces/team/team.tsx>) · [Employee service](../../apps/api/src/employees/service.ts)

**Impact and acceptance** Keep the existing passkey action for a known session that needs elevation. For a generic 403, use safe access-denied or feature-unavailable messaging and an authorized workspace recovery path. Use verified session information or existing explicit responses to distinguish expiration and step-up. Preserve clearing of stale employee, invitation and selection data after denial or workspace changes. The employee service remains authoritative for Owner, entitlement, branch and role checks. No new error envelope, provider, grant or role is proposed.

**Verification and rollback** Cover unelevated Owner, elevated-but-unentitled Owner, Staff denial, session expiry and scope loss in Team browser coverage, and rerun the existing native permissions checks in an approved fixture environment. Verify accessible alert text and reachable keyboard action. Revert only the proposed Team presentation and its regression tests. No employee or invitation data migration is needed.

## Product Experience Amendment screen review

| Current scope | Review disposition |
| --- | --- |
| M00 and M01 platform foundations | Apply the experience and shared component requirements during applicable work. Continue existing evidence and approval checks; no new M00 screen or platform UI work is implied. |
| Sign-in, recovery and account | Retain the approved Amibey authentication visuals and existing verified flows. Candidate-level provider and recovery verification remains in M02.01. |
| Workspaces and onboarding | Apply the approved review process to TR-M02-004 and the existing TR-M02-002. Preserve the ten server-backed steps and all readiness checks. |
| Branches, roles and business profile | Keep existing scoped actions and protected controls. This pass established no additional presentation change for these screens. Candidate-level entitlement, grant and review evidence remains due. |
| Import preview and commit | TR-M02-001 is implemented and locally verified. Connected verification remains pending. Preserve the explicit preview/commit boundary and existing M02.08 hosted authority blocker. |
| Team, audit history, and data/privacy | Team’s access recovery is TR-M02-005. Retain the existing audit and privacy workflow surfaces within their scope, with the original candidate and release verification still due. |
| Sidebar v1.0 | Preserve the approved pattern and the current surfaces. Verify the exact reference and labels before proposing a sidebar implementation adjustment. |

[Approved Product Experience Amendment](../design/PRODUCT_UX_AMENDMENT.md) · [27-item review matrix](M00_M02_RECONCILIATION_MATRIX.csv)

## Blocked decisions and regression gates

| Open checkpoint decision | Evidence required before making the affected claim |
| --- | --- |
| Exact M01 signoff evidence | Reconcile the unavailable closeout SHA with archived signoff, scope and the ancestry of the actual tested candidate. Record the explicit outcome and approvers with the newer M01 delivery records. |
| RG1 and hosted feature coverage | Security and QA record the gate decision for an identified candidate. Use PR #4 approval and successful release CI as pipeline evidence. Add candidate-bound Tenant A/B and branch results, privileged MFA, staff grant and revoke, audit and scope, and applicable hosted onboarding/import/egress evidence. G-01 hosted linking evidence, G-07 branch entitlement, G-11 recovery and G-12 retention remain scoped separately. |
| M02.08 / M03.05 and complete SC-01 | Retain fixture preview/commit and approved local opening-stock history. Inventory and Architecture need an authorized domain-owned posting path and migration/compatibility review under existing scope. Use authoritative pricing, payments, inventory, test sale and receipt according to the original scenario. Record the setup/import segment separately from those pending dependencies. |
| Sidebar artifact and product expansion | Product and Design must attach the exact approved seven-group reference and surface/entitlement scope. The local prototype and workspace links remain the observed reference. FIN-EXP-01, POS-EXP-01, UX-EXP-01/02/03, OPS-EXP-01 and GROWTH-EXP-01 retain their decisions and separate approval. |
| Native PostgreSQL/Redis regression | This host did not have an available Docker engine. Use an isolated native test environment, rerun migration apply/status/drift and old-data preservation, context/security and queue replay, M02 feature acceptance and integrated browser workflows. Keep hosted preparation and approval outside ASSESS. [Regression matrix](M02_ASSESSMENT_EVIDENCE.md#regressions-due-before-checkpoint-verification) |

### Navigation reference

Sidebar v1.0 remains the approved pattern, including seven parent groups, direct child links, group-level expansion, fixed header and plan footer, and independently scrolling navigation. The standalone sample-data overview illustrates five domain groupings and a collapse action. The authenticated workspace reviewed in Chromium has capability-filtered workspace actions. The exact approved seven-group asset, label order and target surface still need repository confirmation before any sidebar implementation comparison. [ADS shell](../design/DESIGN_SYSTEM.md#3-shell-and-navigation) · [Standalone overview](../design/businessos-overview.html)

The next authorized action is review of these specific proposals and evidence. If approved, invoke only the selected `APPLY_DELTA TR-M02-###`. Checkpoint verification follows applicable approved deltas and original gates. M03.01 remains conditional on verified checkpoint readiness and a separate request. [Prompt 02](02_RECONCILE_EXISTING_BUILD.md)


### Business Web navigation follow-up, 16 December 2026

The requester authorized a connected Business Web shell and a new mapping of current and planned features. The M02.02 workspace switcher previously held a growing list of independent links, leaving Owners and members to return home to change workflows. The [screen map and evidence](../design/BUSINESS_WEB_NAVIGATION.md) document the shared sidebar, top bar, current access checks, draft protection and disabled planned entries. The seven labels are a working proposal pending visual review. Preserve the historical assessment above. No change to milestone dispositions or entitlement rules. If navigation causes a regression, roll back the shared layout, exit guards and workspace links together.

### Supplied screen follow-up, 17 December 2026

The requester authorized replacing the superseded UI with the [supplied designs](../../UI-Screens/product-ui/Final_product_UI_Screens/). This records presentation changes to existing work items. The original assessment, evidence, milestone decisions, flags and role checks remain in force.

| Work item | Observed gap and adjustment | Regression check |
| --- | --- | --- |
| M02.01 | Account actions and recovery shared a crowded layout. Use centered access cards and a security action list. | Check validation, focus, recovery, zoom and session actions. |
| M02.02 | Workspace, search and creation controls were spread across routes. Group them in the sidebar and top bar. | Check keyboard return, workspace changes, restricted destinations and unsaved work. |
| M02.07 and M02.08 | The handoff between upload, mapping, preview and approval was hard to follow. Show four stages through the receipt. | Keep preview errors, cancellation, resume and Owner approval. |
| M02.09 | Employee creation, invitation and removal competed for space. Separate directory, dialog, drawer and confirmation. | Verify branch role, expiry, invitation acceptance and scoped offboarding. |

See [browser evidence and rollback](../design/UI_VERIFICATION.md). Proposed integrations and additional entitlements in the reference images remain outside this change.

### M02.01 OTP card sizing

The requester reported that the email verification card was too large. The approved presentation change caps the shared card at 384 CSS pixels, reduces padding and groups the resend countdown beside its action. Registration, sign-in, and recovery use the shared verification component. Roll back the verification CSS and matching layout assertions together.

The Business Web production build and ADS access-screen browser test passed. Chromium exercised signup and reset verification, paste, focus, resend, expiry, the 44-pixel mobile targets, seven viewport widths and 200% CSS zoom. Local captures were taken at 390, 768, and 1440 CSS pixels.

### M02.01 password sign-in in the local preview

The local launcher presented the earlier email-code login. The requester asked to use the approved email-and-password experience in the local instance. The launcher explicitly enables the existing password service in the loopback test composition. Sign-up shows email, code and password in sequence. The server checks the code when it creates the verified account and password credential. Password login opens a standard JWT session. Forgot password follows the current policy for password accounts before passkey enrollment.

The launcher check passed with 30 migrations and 21 web routes. It verified code delivery, browser binding, one-time signup proof, password login, session cookie protections, reset and revocation. The ADS access-screen browser test and the staging password and Google account-linking regression both passed.

Restore the prior launcher configuration and matching local UI and API wiring together to roll this local change back. The existing credential schema and staging gate still apply.

### M02.01 passkey step in the local launcher

The requester asked to remove passkey setup and repeated verification from the local test flow. The default launcher goes directly to workspaces after sign-up or password sign-in and omits the passkey controls from the account screen. The synthetic loopback password composition allows an active session to meet the privilege check through its existing expiry. Tenant and role authorization still apply. Use `-RequirePasskey` to exercise actual step-up in the local fixture under the original rules.

The launcher smoke check advanced beyond the JWT access window, refreshed the session, and verified workspace creation with the default settings. With `-RequirePasskey`, the same creation request was denied without verification. Password reset and session revocation passed in both modes. The ADS browser test confirmed that the default local account screen omits passkey actions. The native owner regression passed session rotation, passkey enrollment, backup credential and account recovery checks. The launcher and local account presentation can be reverted together without a database migration.

### M02.02 and M02.06 first-owner entry

After sign-in, a first-time Owner can name their workspace and proceed directly into the existing wizard. A returning Owner with one eligible workspace resumes its saved setup while it is a draft. With multiple workspaces, the Owner chooses a workspace before setup opens. The handoff checks the server-controlled workspace status and membership. Activation opens Overview and future sign-ins skip automatic onboarding. The Owner can open the read-only activation record from Administration.

The first workspace form uses a setup-specific heading and primary action to explain the handoff. Finish later opens the normal Overview so the Owner can reach other setup tasks without a redirect loop. Activation still uses the existing readiness and approval path. Revert the workspace entry and presentation together to roll back this change.

The Business Web build, scoped ESLint, ADS access checks, and connected Chromium onboarding and navigation tests passed. The owner-entry test observed the initial form at 320 CSS pixels, saved-step resume at 768, and active Overview at 1440. A new session opened the active workspace with one activation audit entry. A Member entry stayed outside the wizard.

### M02.01 signup verification and sign-in choices

**Signup design approved by the requester on 18 December 2026. Implementation verified locally.** · OWN-001, SEC-002 · [Existing approvals](../features/M02.01/APPROVAL.md) · [Earlier split-flow proposal](../features/M02.01/PASSWORD_SETUP_DESIGN.md)

Before this change, `submitPassword` in `apps/business-web/app/(owner-auth)/owner-auth.tsx` advanced after a six-digit format check. The API checked the OTP only on `password/finish`. The two password fields, password sign-in, JWT access and rotating refresh cookies already existed. Google was available in restricted staging only.

**Approved signup scope**

1. Reuse the existing Google control on `/register` and `/sign-in` with distinct REGISTER and LOGIN intents wherever the provider is configured. Preserve provider restrictions, duplicate-contact handling and explicit account linking. The local launcher defaults to email only. It supports [optional local credentials](../../scripts/local/README.md#optional-local-google-signup-and-sign-in) restricted to a single test mailbox and a fixed loopback callback. No live configuration was activated.
2. Keep the existing email challenge and send limits. On signup only, submit `{challengeId, code}` to `POST /api/v1/auth/password/verify`. Stay on the code screen on failure. Verify purpose, browser binding, expiry and attempts under a row lock. On success replace the OTP digest with a fresh setup proof digest, move the existing `PASSWORD_REGISTER` flow from `PENDING` to `EXCHANGING` and return `{setupId, next: "SET_PASSWORD"}` with a five-minute Secure HttpOnly cookie. Issue no session at this point.
3. Show **New password** and **Confirm password** only after verification. Check both fields match and send only `{setupId, password}` to `POST /api/v1/auth/password/complete`. Retain the 15-character minimum. Require the setup cookie and the correct unexpired flow. Atomically consume the proof, recheck uniqueness, create the identity and credential, audit registration and issue the normal session. Expired setup requires a fresh code. Keep the existing combined endpoint for older clients, reset and Add password behavior unchanged.
4. Keep email and password login on `password/login`. Preserve session revocation, MFA policy and the existing workspace handoff. Registration grants no tenant membership or branch access. No workspace UI changes.

**Implementation and acceptance** · Update owner-auth service/controller, OpenAPI and generated client, gateway route allowlist, access forms, launcher checks and tests. Reuse the current identity schema and encrypted delivery pipeline. Check invalid, expired, throttled, replayed, concurrent, wrong-purpose and cross-browser requests, mismatched passwords, duplicate addresses, JWT refresh and revocation, Google callback failures and recovery. Exercise keyboard focus, mobile, tablet and desktop layouts. Independent engineering and security review remains required before merge.

**Rollback** · Restore the previous web client before closing the new routes and reverting the API. Outstanding setup proofs expire and users can request another code. Preserve accounts, sessions and audit history. No schema change is required. [Verification evidence](../features/M02.01/VERIFICATION.md#signup-verification-and-sign-in-choices)

### Post-checkpoint barcode screen review, 23 December 2026

Planning only. The original 27 checkpoint dispositions remain unchanged. See [source inspection, proposed adjustments and rollback](../product/BARCODE_FLOW_PLAN.md#current-implementation-and-gaps) for the later screens.

| Existing route and actor | Confirmed gap and proposed review |
|---|---|
| `/workspaces/products` · catalog editor · M03.02–03 | Variant barcode is optional and list search uses name, SKU and label. Review exact variant lookup, conflict handling and label assignment under BC-01–02. |
| `/workspaces/inventory` and its adjustments, counts and transfers · authorized staff · M03.05, M03.07–09 | Review BC-03 for task-specific lookup and verification while retaining stock commands, blind counts and approvals. |
| `/workspaces/purchase-orders` and `/workspaces/goods-receipts` · buyer and receiver · M04.02–03 | Existing receipt scan selects a matching PO line. Review carton identity, actual quantities, cost comparison and accepted-unit labels under BC-04–06. |

Future fulfilment, POS and delivery screens stay with their original prompts. No runtime changes or checkpoint reruns are authorized by this entry.
