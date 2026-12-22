# M04.06 — Customer dedupe, merge and history preservation

**APPROVED for synthetic implementation · HIGH · 23 December 2026 · CRM-001, CRM-AC2, SEC-004, PROD-034 / B12**

[Requested prompt](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.06.md) · [Master](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [Roadmap](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/ENGINEERING_EXECUTION_ROADMAP.md) · [Trace](../../product/FEATURE_TRACEABILITY.csv) · [Execution rules](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/UNIFIED_PROMPT_STANDARD.md)

**The requester approved this synthetic design in the M04.06 continuation on 23 December 2026.** The owner keeps one active profile. The other becomes a read-only alias. Both retain their original IDs, private fields, contact permissions, interactions and purchase references. The combined view shows the origin of every event. No contact match initiates a merge.

## 1. Boundary and repository evidence

Examined the working tree at base `c2a68f8`, including uncommitted M04 work. Order 043/123. The supplied and canonical prompts agree on the feature, risk and stop. [Checkpoint](../../transition/M02_TRANSITION_READINESS.md), [reconciliation](../../transition/M02_RECONCILIATION_PLAN.md), [RG1](../../M02_CLOSEOUT.md) and [M03 closeout](../../M03_CLOSEOUT.md) record the transition and prior signoffs. [M04 gate](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MILESTONE_GATES.md) requires M03 and scoped evidence. [M04.05 verification](../M04.05/VERIFICATION.md) and the [tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv) show the prerequisite implementation in review. No prior approval covers this design. Keep all earlier review states.

| Existing evidence | Consequence |
|---|---|
| [Profile parser](../../../apps/api/src/customers/model.ts) accepts kind, value, allowed and evidence. [Customer service](../../../apps/api/src/customers/service.ts) uses tenant-keyed contact lookup and a shared-contact warning. | Consent and a matching number cannot establish contact ownership. Keep the existing save warning independent. No backfill from permission evidence, owner login, imports or names. |
| [Customer migration](../../../packages/database/fixtures/migrations/20261223000100_customers/migration.sql) has encrypted fields, a versioned event ledger and immutable access audit. Contact rows are replaced on edit. [Worker](../../../apps/api/src/customers/verification.ts) verifies event delivery. | A contact ordinal can be reused. Bind verification to an exact contact generation. The worker provides no proof of contact ownership. |
| [Current UI](../../../apps/business-web/app/%28owner-auth%29/workspaces/customers/directory.tsx) shows one profile and history by version. [Native tests](../../../tests/customers/native.test.mjs) exercise a missing merge route. | Add a focused comparison and combined timeline. Exercise the real enabled endpoint with two tenants as well as the disabled composition. |
| [Schema](../../../packages/database/fixtures/schema.prisma) has unique tenant purchase references and supplier purchasing. No native customer order, invoice, payment or return aggregate exists here. | Exercise trusted synthetic purchase references and immutable external fixture references. Defer native downstream integration assertions until those aggregates exist. Supplier bills cannot stand in for customer invoices. |

Only enabled synthetic Tenant A/B, active verified workspace owners and native profiles in the same active branch. Preserve the stock-led baseline and anonymous selection. No new navigation destination, staff grant, CRM import conversion, address reconciliation, new messaging, OTP provider, enquiry, financial operation, automated match acceptance, bulk merge or public integration.

## 2. Journeys and screen behavior

**Persona and outcome.** An owner at the counter can recognize a returning shopper, review duplicates once and find earlier activity without retyping contacts. All flows are hypotheses pending external validation.

1. **Default.** In Sell → Customers → Profile, show a compact “Possible duplicates” section only for authorized users. Fetch candidates on opening the profile without delaying the ordinary profile, directory or walk-in path. Show masked match type, confidence explanation, name and purchase count. No suggestion when neither side has current proof. Distinguish “No verified matches” from unavailable results with Retry. Never infer identity from tags, names, addresses or a last-four match.
2. **Compare.** “Review match” opens a comparison with clearly labeled “Keep active” and “Link as alias”. Default to the opened profile as keeper. “Swap” obtains a fresh preview. Show masked fields, branch, both profile versions, match reasons, conflicting permissions, counts of linked profiles and purchases, and a summary of retained notes/addresses. Use the existing separately audited reveal for private details. Do not copy private fields into preview. Show that payments, invoices, refunds and returns stay attached to their original references. Current sales integration is unavailable, never shown as a verified zero balance.
3. **Decide.** The system suggests only. A verified phone match alone is LIMITED with a shared-number warning. Verified email alone is SINGLE_CHANNEL. Matching both kinds is MULTI_CHANNEL. These are evidence categories, never probabilities. Even a strong match needs explicit elevated owner action. Require a reason and an unchecked “I checked both profiles and confirmed the same customer” control. For phone-only matches require a second explicit acknowledgment of independent corroboration outside the shared number. No auto-trigger, preselection of confirmation or default Enter submit. “Keep separate” closes with no mutation. Uncertain identity means cancel.
4. **Confirm.** Show both names and direction again immediately above “Confirm merge”. Disable during submission. On commit open the keeper with a success announcement, linked profile count, timeline and “Review merge” audit action. A direct old link identifies the alias, allows scoped original history and links to the current keeper. New selections use the keeper. An anonymous walk-in still requires no profile. Access to addresses and notes stays on the original profile through audited reveal in read-only mode for aliases.
5. **Recover.** On a stale profile, changed evidence, permission or graph revision, discard preview and require another review. On uncertain network result freeze the payload, preserve its key and offer exact retry. After reload check the audit trail before a new attempt. Keep committed success visible if timeline refresh fails. Retry the read separately. Clear sensitive state on workspace change, logout or authorization loss. No partial success before database commit and no user-facing unmerge. Escalate mistakes under §9.
6. **History.** Each row identifies original profile, timestamp and event type. Link the merge entry to actor, reason, direction, match kinds, time and reference. Preserve old preferences as historical. Show no scheduled follow-up when unavailable. Do not schedule or send messages.

Follow [ADS](../../design/DESIGN_SYSTEM.md), [amendment](../../design/PRODUCT_UX_AMENDMENT.md) and [UI rules](../../design/CODEX_UI_INSTRUCTIONS.md). Reuse the workspace shell, panels, buttons, alerts, focus patterns and tokens. Side-by-side comparison on wide screens, stacked labeled cards down to 320 px. Keep direction visible beside confirmation. Keyboard order follows reading order. Move focus to comparison title, return to trigger on cancel, announce status and focus errors. Text conveys risk without color. Test contrast, visible focus, zoom, reduced motion and reflow against WCAG 2.2 AA.

## 3. Ownership, matching and invariants

Customers owns candidate search, preview, confirmation, alias resolution and combined reads. No writes to other domains. Use a separate synthetic merge capability under the existing customer policy. Disable by default outside the explicit synthetic composition.

- **Proof source proposed for approval.** Only trusted test setup can attest a synthetic contact. Insert a proof tied to tenant, customer, latest CREATE/UPDATE event version, kind and the exact existing keyed contact lookup, after verifying that contact on the current row. No browser write, provider, production fallback or consent-derived proof. A new profile edit invalidates old attestations until re-established. PURCHASE events alone do not invalidate them. Recheck validity on candidate, preview and commit. Absent proof means no eligible pair. Live verification authority requires a separate decision.
- **Matching.** Use the existing validated contactKey and tenant HMAC. Compare the full normalized phone digits or trimmed lower-case email with the same kind, never infer country codes or strip email aliases. Validate both sides against current sealed contacts. Match only two distinct active roots in one branch. Never use retired alias contacts to establish a new identity. Group multiple hits per candidate, display strongest category and each matched kind.
- **Graph.** A merge creates one immutable directed link from the retiring root to the keeper root. Descendants retain old edges. Resolve until a root is reached, detect cycles, reject inconsistent graphs, expose one directory result per root, and resolve old searches to the keeper with an alias hint. Exact old IDs remain addressable. Anonymous null resolves to null. Prevent edits to retired profiles. Preserve replay of previously accepted writes before rejecting a fresh alias write. Never retarget an already accepted purchase. A late authoritative event for the historical ID retains that ID. New selections resolve to the current root.
- **Preservation.** Do not update, delete or reassign customer IDs, contact rows, notes, addresses, tags, consent events, orders, invoice snapshots, allocations, payments, returns, balances, refunds or stock during merge. Keep original history and individual export contracts. Combined lifetime purchases count distinct tenant purchase UUIDs. Historical event decryption uses its original tenant, customer and version. A permission grant never propagates from another profile. Conflicting or withdrawn permissions show a warning and suppress follow-up eligibility for that channel. Preserve original records and make no messaging decisions beyond this display.
- **Consistency.** Authoritative reads use PostgreSQL after commit. The unified timeline is a derived view over original events and merge links, without copying event payloads. Publish one `crm.customer_merged` v1 event in the same transaction. Reuse signed dispatch and inbox verification for the merge event. Delivery delays never undo a merge or trigger financial automation.

## 4. Persistence and atomicity

Expand [fixture schema](../../../packages/database/fixtures/schema.prisma) and add one forward migration after `20261223000100_customers`. Proposed SQL types below. All foreign keys restrict update/delete.

| Structure | Keys and constraints |
|---|---|
| customers | Add unique (tenant_id, branch_id, id) for branch-safe composite references. Keep profile version and existing event sequencing intact. |
| customer_contact_proofs | tenant_id, customer_id, proof_id UUID, profile_version int positive, kind PHONE or EMAIL, lookup text, verified_at timestamptz, revoked_at nullable timestamptz. PK (tenant_id, proof_id). FK (tenant_id, customer_id, profile_version) → customer_events. Check timestamp order. Index (tenant_id, kind, lookup, customer_id, profile_version). Validate proof version action and current membership of lookup in service. Only fixture setup supplies these records. |
| customer_merge_links | tenant_id, branch_id, id, source_id, target_id, member_id, user_id, request_id, event_id UUID. source_version and target_version positive int. created_at timestamptz from DB. confidence, reason_code, key_digest, fingerprint, preview_digest text. match_kinds text[] constrained to the two channels, corroborated boolean. PK (tenant_id,id). Unique (tenant_id,source_id), (tenant_id,member_id,key_digest) and (tenant_id,event_id). Distinct IDs required. Both endpoints FK (tenant_id,branch_id,customer ID) → customers. Actor FK → tenant_memberships(tenant_id,id,user_id). Event FK → outbox_events(tenant_id,event_id). Reverse index (tenant_id,branch_id,target_id,created_at,id). Append-only trigger for links. |

The link doubles as the alias record and immutable successful approval audit. Timestamp, actor, evidence category, versions and receipt remain inspectable without logging a phone or name. Add database protection against cycles and non-root targets at insert under the same tenant lock as the command. Existing customers begin with no proofs or links. No new quantity, currency, tax or valuation math.

**Transaction order.** Authenticate, enforce CSRF, scope and throttle. Lock workspace authority using the M04.05 path, then active branch, then both customer rows in UUID order. Verify scoped membership, visibility and feature entitlement before looking up the actor's keyed receipt. Return the original receipt on identical successful replay even after token expiry. Reject changed payload with the same key. For a new command verify canonical roots, versions, all relevant proof rows under lock, cluster revisions, preview token and explicit approvals. Lock the linked groups in stable order as needed under tenant serialization. Recompute match and impact under the lock. Insert the outbox event and link atomically. On any failure roll back both. Publish only through dispatch after commit. No provider I/O.

Use a signed cluster revision over sorted member IDs, current versions and link IDs. Recompute for both sides on confirmation, including any late purchase. A unique source alone cannot prevent opposite-direction races. Enforce the root rule in a database insert guard with serialized checks as well as the service. Bound recursion by statement timeout and detect revisits explicitly. Never return partial clusters.

## 5. Typed REST contract

Add to [OpenAPI](../../../packages/api-contracts/openapi.json) and regenerate contracts and client. Prefix `/api/v1/customers`. Use existing owner cookie, X-Workspace-Context-Version, POST CSRF header, no-store headers and request correlation. Strict bodies, no tenant/branch selectors. IDs are UUIDs, timestamps UTC ISO strings, versions positive integers, counts nonnegative integers. Page size 20, opaque signed cursor ≤1024 characters. Omit cursor for the first page. Return null nextCursor at the end.

| Method and suffix | Input | Success |
|---|---|---|
| GET /{customerId}/duplicates | Optional cursor | 200 {items: Match[], nextCursor: string or null} |
| POST /merge/preview | {sourceId, targetId} | 200 Preview. Read only. Reversing direction requires a new preview. |
| POST /merge | Idempotency-Key and {sourceId, targetId, sourceVersion, targetVersion, previewToken, reasonCode, confirmed: true, corroborated: boolean} | 201 Receipt, identical status and receipt on successful replay |
| GET /{customerId}/timeline | Optional cursor and optional kind=ALL or MERGE, default ALL | 200 {rootId, purchases, items: Entry[], nextCursor: string or null}. MERGE is the audit view. |

- **Summary** = {id, version, name, profileCount, purchaseCount, addressCount, hasNotes}. **Match** = {candidate: Summary, confidence: LIMITED | SINGLE_CHANNEL | MULTI_CHANNEL, kinds: (PHONE | EMAIL)[], maskedMatches: string[]}. No proof keys or full channel values.
- **Preview** = {source: Summary, target: Summary, confidence, kinds, maskedMatches, permissionConflict: boolean, combinedPurchaseCount, requiresCorroboration: boolean, previewToken: string, expiresAt}. Sign a short-lived opaque nonce and digest with a purpose-separated server MAC over tenant, branch, actor, workspace revision, direction, versions, both cluster revisions, matched proof identities, impact, policy revision and expiry. Proposed validity five minutes. No raw personal fields in the token. Reject client-supplied confidence, keeper fields, contact evidence and unknown keys.
- **Receipt** = {mergeId, sourceId, targetId, sourceVersion, targetVersion, mergedAt}. **Entry** is a tagged union. PROFILE includes {kind: PROFILE, originalCustomerId, version, action: CREATE | UPDATE | PURCHASE, at, purchaseId: UUID or null, interaction, permissions} using M04.05 field rules. MERGE includes {kind: MERGE, receipt, actorMembershipId, reasonCode, confidence, kinds, corroborated}. Reason codes are DUPLICATE_ENTRY or CUSTOMER_CONFIRMED. No free-text reason. The unified timeline and audit are elevated only. Keep the original per-profile history and its version cursor unchanged. Add optional canonicalId and aliasCount on scoped detail and search results. Show keeper purchase count from the group. Preserve selection shape.
- **Example.** Given fixture UUIDs S and T with current verified phone matches, POST preview with sourceId S and targetId T returns LIMITED and requiresCorroboration true. Confirm with the returned versions, token, fresh key, CUSTOMER_CONFIRMED, confirmed true and corroborated true. The receipt links S to T. An unchecked acknowledgment, reversed token, stale revision, anonymous ID or forged verification cannot create an edge.
- **Errors.** Follow the existing error envelope. 400 malformed body/selector/key, 401 signed out, 403 insufficient privilege or CSRF, 404 hidden, foreign, disabled or inactive target, 409 stale preview, alias change, version conflict or mismatched replay, 422 self-merge, absent valid match or incomplete approval, 429 throttle and 503 timeout/unavailable. Check resource scope before reporting match eligibility. Never return foreign customer existence, contact fragments or proof details in errors.

## 6. Authority and privacy

| Actor | Allowed | Denied |
|---|---|---|
| Enabled, elevated, verified owner of active workspace | Inspect matches, review and confirm within one active branch, view scoped combined history and audit | Different tenant/branch, client verification claims, changing past references, silent consent union |
| Standard verified owner | Existing M04.05 masked reads and selection with alias resolution | Candidate discovery, comparison, approval, unified private view, private export or reveal |
| Member, cashier, anonymous browser, revoked session, inactive workspace | No new rights. Operator walk-in uses existing authorized null selection. | All merge operations and indirect bypass via guessed IDs |
| Verification worker | Verify signed event reference, generation, lease and immutable row under tenant | Choosing a winner, editing a profile or approving a merge |

Recheck authorization on each route and retry. Use the existing verified owner lock, masking, HMAC and encryption conventions. Keep preview out of URLs, caches, analytics and persistent browser storage. Reveal/export stay separately elevated, explicit and audited per original profile. Log redacted reason, correlation and outcome for denied or conflicted attempts through existing telemetry. No new file handling, webhook, secrets, network provider, customer authentication or client database access.

## 7. Scale and recovery

Assume routine profile reads and occasional manual merges. Measure with skewed shared-phone fixtures. Restrict candidates by indexed tenant/contact equality and active branch before decryption. Use a deterministic category and UUID order. Timeline uses descending (time, event kind, stable ID) with customer event_id or merge ID as the tie-breaker. Sign cursors against actor, tenant, scope, filter, root and group revision. Reject stale pagination and refresh. Inspect EXPLAIN ANALYZE for contact, reverse link and timeline queries. Check large linked groups and avoid fetching every encrypted note for a list.

Start with M04.05 limits of 120 requests per actor/tenant/minute and 2 s lock, 3 s statement and 5 s transaction timeouts. These are test settings. Measure contention across tenants and opposite-direction confirmations. Keep durable outbox dispatch, signed BullMQ references, SKIP LOCKED, expiring leases, bounded retries and dead letters. Use event type crm.customer_merged, schema version 1, aggregate CUSTOMER_MERGE, aggregate ID mergeId, aggregate version 1, correlation request ID, causation source ID, payload {mergeId, sourceId, targetId}. Verify against the link in the customer worker and deduplicate through the existing inbox. No customer names or proof material on the queue.

## 8. Phase C verification plan at design time

Use synthetic database and HTTPS browser fixtures only. No runtime changes or tests are authorized at this design stop.

| ID | Proposed proof and expected result |
|---|---|
| CM01 | Unit tests for case and punctuation normalization, kind separation, same suffix, shared phone, stale/revoked proof, replacement at the same ordinal, consent-only evidence and two verified kinds. No automatic mutation. |
| CM02 | Real PostgreSQL upgrade from 35 migrations, repeat deploy and drift check. Compare original customer/event/access/stock rows before and after. Direct foreign-tenant, cross-branch, self, cycle, duplicate-source and audit mutation attempts fail. |
| CM03 | Create two verified synthetic profiles with different notes, addresses, permission states and purchases. Preview, cancel, swap, confirm. One keeper and one audit link. Compare exact original foreign keys and encrypted rows, unified chronological entries, one count per purchase, old ID lookup and null walk-in. Link another root and check multi-hop resolution, pagination and alias edit denial. |
| CM04 | Exercise the registered controller with real Tenant A/B UUIDs and same contact, alternate and archived branches, standard owner, member, bad CSRF, missing key, tampered token, expired elevation and stale scope. Confirm no leak or new edge. Retain M04.05 disabled-route regression. |
| CM05 | Concurrent A→B, B→A, A→C and repeated key requests. Race profile edit, late purchase and proof revocation. At most one valid edge from A, no cycle. Drop response after commit and recover same receipt. Inject failure between inserts. Verify atomic rollback, stalled worker recovery, stale generation rejection, replay and one inbox entry. |
| CM06 | Real browser, desktop/tablet/320 px. Review confidence, shared phone warning, unchecked safeguards, keyboard navigation, focus, cancel, retry, forbidden state, lost response, linked history, audit and workspace clearing. Record screenshots, actual interaction counts and timings. |
| CM07 | Verify immutable test-only order/invoice/payment/return references keyed to the original shoppers alongside actual purchase events. Record native sales, invoice, payment and return integration as NOT_RUN until owning modules exist. Do not present fixture references as financial acceptance. |
| CM08 | Measure queries and end-to-end timings under shared-contact skew, busy tenants and paged history. Verify no private data in outbox, logs, error responses or browser storage. Record configuration and failures. |

Planned commands from repository root after approval, with local fixture browser and OpenSSL settings. New test files below are proposed.

```powershell
pnpm.cmd --filter @businessos/database db:validate
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref HEAD
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd lint
pnpm.cmd typecheck
node --test --test-concurrency=1 tests/customers/migration.test.mjs tests/customers/native.test.mjs tests/customers/browser.test.mjs tests/customers/merge-migration.test.mjs tests/customers/merge.test.mjs tests/customers/merge-browser.test.mjs
node scripts/release/sast.mjs
node scripts/security/scan-secrets.mjs
pnpm.cmd audit --audit-level high
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
```

## 9. Operations and rollback

- Release only through the synthetic workspace composition and local UI capability, gated by customer access. Roll out alias-aware reads and verification before enabling confirmation. No staging or production change. Proposed touch points are the customer API, worker verifier and workspace wiring, Prisma migration, OpenAPI/client generation, customer directory and comparison components, local fixture and tests. No new sidebar item.
- Inspect redacted counts of previews, confirmations, replays, conflicts, denied access, transaction timeouts, unresolved references, dispatch failures and oldest pending event. Investigate any cycle or cross-scope invariant breach immediately. Restrict incident investigation to authorized operators. Preserve correlation IDs and audit records. Profile index growth, proof retention, timeline reads and outbox volume drive cost. No invented service target.
- On a suspected mistaken merge disable confirmations and affected selections, retain scoped read-only audit, and escalate to the authorized owner and Security. Do not delete edges or rewrite history. Any correction requires a separately reviewed recovery decision covering subsequent references. No automatic reversal.
- On rollout failure stop new merges, drain or quarantine pending verification, and retain alias-aware reads and write protection wherever links already exist. Reverting to unaware writers would reactivate duplicates. With zero links, disable the capability and revert application additions. Keep the forward migration. Rehearse restoring database and matching keys in isolation, reconciling link, ledger and inbox counts before any cutover.

## 10. Decision and approval record

| State | Decision and authority |
|---|---|
| CONFIRMED | CRM-001 / CRM-AC2, SEC-004 and B12 require human review, retained originals, masked contacts and safe coordination. [ADR-024](../../adr/ADR-024.md) and G-18 preserve the existing stack. G-02, G-15 and G-17 remain within the stock-led India baseline. No new technology, jurisdiction or money behavior. |
| APPROVED · synthetic implementation only | Requester authorized synthetic proof fixtures, same-active-branch scope, elevated owner approval, explicit shared-phone corroboration, immutable directed aliases, conservative consent display and read-only derived history. One active profile simplifies daily lookup. Original records stay individually accessible for audit. |
| BLOCKED for live use | Product and Security must identify a trusted customer contact verification authority before enabling real matching. G-01 owner verification is independent. G-08 messaging remains disabled pending Product, Legal and Security. G-12 privacy, access, correction and retention need Privacy/Legal and Security. G-06 and G-17 statutory documents and applicable RG2 financial controls stay with their respective owners. No approvals inferred. |
| APPROVED before code | The requester explicitly approved M04.06 design after the Phase A stop. See [implementation evidence](IMPLEMENTATION_EVIDENCE.md) and [verification](VERIFICATION.md). |
| BLOCKED before merge | Mandatory independent review by a separate context or engineer, human merge authorization, relevant security and reference-preservation evidence and disposition of existing release risks. No reviewer, PR, external UAT or release claimed. |

Phase A changes this file only. No runtime code, schema, API contract, tracker, prior evidence or other work item changed.
