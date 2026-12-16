# M03.08 Physical counts and cycle counts

**Design M03.08-A v1.0.0** | 14 December 2026 IST | HIGH | Phase A prepared for explicit approval

## 1. Scope and preflight

A workspace Owner creates a dated stock count at one active branch and stock location. An assigned counter records physical quantities without seeing system quantities. A different authorized supervisor reviews discrepancies and posts approved corrections through the existing inventory ledger. A partial entry survives navigation, sign-out and another authorized session. Staff count without halting sales. Supervisors resolve stale counts before any posting.

| Source | Design consequence |
| --- | --- |
| [M03.08](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M03/M03.08.md), [roadmap](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/ENGINEERING_EXECUTION_ROADMAP.md), [live tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv) | Work item 35 of 123. M03.08 is NOT_STARTED. Its predecessor M03.07 has synthetic verification and is IN_REVIEW. Independent merge review is open. |
| [Master blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md), [milestone gates](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MILESTONE_GATES.md), [feature trace](../../product/FEATURE_TRACEABILITY.csv) | INV-004 requires cycle and full counts, expected and counted quantities, configurable multi-person verification, approval and journal correction. INV-001/002/003 stock and commitment invariants still apply. PROD-034 requires simple operation, delegated work and oversight. RG2 stock evidence and merchant operations acceptance remain pending. |
| [M02 disposition](../../transition/M02_RECONCILIATION_PLAN.md), [M03.01 verification](../M03.01/VERIFICATION.md) | Reuse the requester-confirmed Security and QA RG1 approval for PR #4 candidate fd4f25e documented in M03.01. The earlier checkpoint report remains historical evidence. Use the existing synthetic workspace authority and active branch constraints. |
| [M03.05 verification](../M03.05/VERIFICATION.md), [M03.06 verification](../M03.06/VERIFICATION.md), [M03.07 verification](../M03.07/VERIFICATION.md) | Preserve movement versions, append-only history, active holds, converted commitments, pending damage restrictions and separate quarantine. M03.05/M03.06/M03.07 remain under independent review. The proposed development scope is synthetic. |

Supported scope is existing stock-tracked active variants with configured units, across ordinary and one-piece stock. A cycle count selects a subset of the eligible SKU roster. A full count covers the complete eligible SKU roster at one location, including known zero balances. The server builds the roster from all active stock-tracked positions with balance or quarantine history and any explicitly configured active zero-stock SKU at the location. Eligibility uses the existing unit resolver. Reject missing or mixed configuration, omitted tracked positions, or an oversized full roster. Provide the actual roster size and support a smaller cycle count within the configured limit. An item unknown to the inventory system goes to the Owner for item setup and a new count. Counts are initiated manually at the team's discretion. Tenant A and B are fictional test accounts.

This item covers sellable on-hand reconciliation and the existing commitment calculation. Include held and allocated physical units still in on-hand. Exclude segregated quarantine and work requiring inspection. Pending damage in the selected position must be resolved through M03.07 before starting its count or posting its variance. Existing imports, sale issue, stock adjustments and hold lifecycle keep their owners. Count gains and losses carry no invented valuation, tax or financial posting. Stock transfers, bins, providers, offline write queues, scanner integrations and automatic scheduling are outside scope.

## 2. Personas, workflow and states

| Step | Human action | System response and next action |
| --- | --- | --- |
| Plan | Elevated Owner selects location, assigned counter, count type and cycle SKUs. The policy can require an independent second count. | Derive the roster and expected snapshot at a database timestamp. Verify staffing, branch, policy version and full roster, then open the count. Show task progress in Stock counts. |
| Count | Assigned staff opens the task on a tablet, counts, enters quantity including explicit zero and saves a line. | Persist the draft under the current revision, show saved progress and next uncounted SKU. Resume from server state. A blank line remains uncounted. |
| Submit | Counter confirms that all lines are recorded. Where required, a second assigned staff member completes a separate blind tally. | With one counter, send to supervisor review. With two counters, hide the first tally and expected stock from the second. Matching tallies become reviewable, discrepancies require a new round. Both participants can see submission status. |
| Review | Supervisor sees expected, count, signed variance and current on-hand, held, other commitments and available stock with a checked time. | Show variance by SKU and quantity unit. Show any blockers and recommendation to recount. Confirmation gives scope, number of gain/loss lines and their stock effects. |
| Recount | Supervisor requests a fresh count after a movement, roster change, tally disagreement or confirmed counting error. | Keep previous observations and reasons. Capture a fresh complete snapshot, increment round and return to the blind counter. Carry forward no quantities. Require a current valid roster and policy. A changed full roster needs a fresh full snapshot. |
| Approve and post | Supervisor confirms the current review after checking all discrepancies. | Commit all nonzero signed movements, receipt, audit and outbox atomically. A zero-variance count completes without movements. Show a receipt with movement links in Inventory. |
| Cancel | Elevated Owner cancels a nonterminal count with a reason. | Keep observations and command history. Release the location's open-count slot. No stock effect. Cancelled and posted sessions are terminal. |

Statuses are OPEN, SECOND_COUNT when required, IN_REVIEW, NEEDS_RECOUNT for disagreeing submitted tallies, POSTED and CANCELLED. An OPEN or SECOND_COUNT status supports partial server-saved lines. A stale approval returns a conflict with no state or ledger change. Authorized reassessment creates a new round from an IN_REVIEW or NEEDS_RECOUNT session. Policy or staffing revocation can require cancellation and a new count. After posting, a suspected counting error is handled by a new, independently approved count against fresh physical evidence. Mutating a prior count receipt or casually reversing one of its movements would break traceability.

### Tablet UI and recovery

Add a fixture-gated Stock counts link in Inventory and the existing workspace navigation, with routes under /workspaces/inventory/counts and deep links by count ID. Use the shared ADS form, status, confirmation and list patterns. The Owner sees start/resume/progress. The counter sees SKU, location, unit, their quantity entry, save status and progress. The supervisor sees an actionable review with current values and reasons for any disabled decision. No expected count, variance, other person's quantity or movement links appear in a blind view, including its response DTO, browser-cache entries and rendered page metadata.

Use large labelled quantity fields, row save and next-focus behavior, generous tablet targets, semantic tables with reflow to compact mobile rows, visible focus and live status for save, loading and conflict. Use accessible confirmation for approval and cancellation. In-flight or uncertain writes preserve input and a retry key for the same request. Reopen a count to recover server-saved entries after reload. Disable writes offline, permit retry after reconnect, and clear scope-bound state on tenant switch, access loss or sign-out. Prefer one primary action in each state. Render separate validation, stale, missing, permission, empty and error states. Verify keyboard, contrast, 200% zoom, reduced motion and 320/390/768/1280/1440/1920 px layouts. Use approved tokens and typography and the existing Sidebar v1.0. [ADS](../../design/DESIGN_SYSTEM.md) / [Experience amendment](../../design/PRODUCT_UX_AMENDMENT.md) / [Operational UX](../../product/PROACTIVE_OPERATIONS_AND_UX.md)

## 3. Transaction model and inventory invariants

Inventory owns all count commands, expected snapshots, authority, journal linkage and verification. Source modules retain their existing transaction paths. Locks follow the verified workspace authority, then count session and its branch/location bindings, then stock positions by variant UUID and location. Reuse InventoryService transaction admission, ledger replay and stock checks. Stock writes including writes from other API processes must participate in PostgreSQL authority and stock locks. Verify zero-position initialization, openings and reservation/adjustment lock ordering with integration tests. Hold no database lock across human interaction.

Save expected on-hand H0, stock version V0, quarantine sequence Q0, unit, scale, one-piece flag and snapshot time per line. Before posting, replay ledger and commitments under the same transaction as the movements. Require current stock version equal to V0 and current quarantine sequence equal to Q0. Recheck current unit, eligibility, active lifecycle, policy and full-roster fingerprint. Compare versions even when the intervening movements net to zero. Any discrepancy requires a new round. Refresh review on a change to live commitments and require approval of the refreshed review token. Compute each variance exactly as entered count minus H0. Negative movement is permitted only when the live available quantity can absorb its whole magnitude, leaving all held, allocated and damaged quantities protected. Verify one-piece conservation across all locations, including quarantine. Pending damage blocks the selected position. A bad projection, unsupported precision or uncertain inventory position fails closed.

Example with integer units. A count starts with on-hand 10 at movement version 7. An intervening issue posts 2 at version 8. The original count of 9 cannot post. The team creates a new round at 8 on hand and counts 7. An independent supervisor approves the new variance of -1. On-hand becomes 7 and the ledger retains the earlier issue. If live commitments exceed 7, keep the count pending and send the supervisor to review those commitments. Never release a hold to make a count fit.

Use scaled integer arithmetic with NUMERIC(24,8) storage and canonical decimal strings at the API. No floating point, currency exponent, quantity conversion or rounding. Quantity zero is valid for a count, one-piece quantities are 0 or 1, and unsupported fractions or unrepresentable approval precision fail validation. A supervisor's permitted approval limit is evaluated on the sum of absolute variances per unit across the count and also on each line. Opposite signed discrepancies never cancel for authority. Zero-variance completion still needs explicit supervisor authority and live branch stock-read access. It creates no movement, so no positive adjustment limit is evaluated.

## 4. Proposed persistence and migration

One additive fixture migration after 20261214000600_adjustments, with corresponding Prisma models and manifest digest. Keep prior migration bytes intact. Existing databases start with zero count rows. Resolve any collisions for reserved COUNT/ references before activating that namespace. The migration must fail explicitly on a collision. Reject client-supplied COUNT/ references after migration. Legacy exact replay uses its existing authority and fingerprint. Normal inventory operations preserve their existing contract and closed enum.

| Table | Fields and constraints |
| --- | --- |
| stock_counts | Tenant UUID, count UUID, branch/location UUIDs, type, state, round, revision, policy revision, creator/counter and optional verifier membership/user pairs, created/updated/finalized timestamps. Composite keys bind tenant and location. Active-state unique location index prevents duplicate simultaneous counts. Index tenant, branch, location, assignee/status and updated time for task lists. |
| stock_count_lines | Tenant, count, round, branch, location and variant, stable line UUID, immutable expected snapshots and exact quantity, SKU/unit/scale/one-piece snapshots, counted/verified quantities and timestamps, optional movement link on posted variance. Unique variant per count round. Composite FKs bind count, variant and any movement in the same tenant and position. Per-line checks enforce valid precision, units, zero semantics and one-piece quantities. Once a round is submitted, protect its quantities from further edits by the submitting role. Preserve previous rounds and posted movement links. |
| stock_count_commands | Tenant, command ID, count, round, resulting revision, operation, actor pair, scoped key digest, fingerprint, timestamps, decision reason, event ID when applicable, and minimal immutable receipt. Unique tenant key digest and count revision, with an independent uniqueness guard for the posted decision. Store no blind snapshot in replay responses. Index receipt linkage. |

Use the existing ledger's RECEIPT and ISSUE for positive and negative count reconciliation. Bind COUNT/<line UUID> and an internal count posting context to the reviewed line with an exact FK/link and movement constraints. Require position, sign, amount, reference and revision to match the approved round. Distinguish count movements by linkage and a journal label without adding public stock-movement enum values or misclassifying them as customer sale or supplier purchase. A deferred consistency check requires the posted stock movement, line, command and audit/outbox evidence to agree at commit. Protect prior count movements from the generic adjustment endpoint and M03.07 correction eligibility by count linkage. Count-related writes next to the existing ledger are part of M03.08 integration. No count endpoint or worker writes stock balances directly.

## 5. Typed contract proposal

All routes under /api/v1/inventory. IDs are scoped UUIDs. Use closed DTOs, a typed OpenAPI schema and generated client functions. Mutations require workspace context, session CSRF, verified Origin, Idempotency-Key and appropriate authorization. Use current membership, actor and branch context from the server. Item details use GET with no-store. The review DTO and review ETag are separate from blind detail and draft versions.

| Method and route | Request and response |
| --- | --- |
| GET /count-options | Filter by eligible branchId/locationId, with limit and cursor for cycle SKU selection. Owner receives authorized locations, roster items with id/SKU/unit and candidate distinct counters, verification mode and policy revision. No expected amounts. Full count resolves from the server roster independently of page size. |
| GET /counts | Optional branchId, locationId, state and cursor with a bounded page. Return CountSummary items containing id, mode, scope labels, round, revision, phase, progress of the permitted phase, updatedAt and actor-eligible next action. |
| POST /counts | CreateCount has branchId, locationId, mode FULL or CYCLE, counterMembershipId, optional verifierMembershipId only where required, policyVersion, and unique variantIds for CYCLE only. 201 CountReceipt. |
| GET /counts/:id | Return role-declared response. Counter view adds assigned lines and own phase quantity saved time. Oversight view adds progress and current blocker state. Authorized supervisor review adds expected/counted/current quantities, exact signed variance, comparison flags, position health, eligibility and checkedAt, with a strong ETag binding actor, count version and current comparison. Posted receipt contains the scoped movement links for users authorized to see them. |
| PUT /counts/:id/lines/:lineId | SaveCountLine has expectedVersion and quantity string. Server infers first or second tally from state and actor. 200 CountReceipt. |
| POST /counts/:id/submit | SubmitCount has expectedVersion. Actor and state determine permitted tally. Resolve all required quantities and advance or require recount. 200 CountReceipt. |
| POST /counts/:id/recount | Recount has expectedVersion and reason STOCK_CHANGED, ROSTER_CHANGED, TALLY_MISMATCH or COUNT_ERROR. Authorized supervisor opens next round using the existing location, current policy and revalidated roster. 200 CountReceipt. |
| POST /counts/:id/approve | Approve has expectedVersion and If-Match review ETag. One atomic decision requires freshly validated authority, policy, source and state. 200 CountReceipt. Authorized review readers can open the linked movement IDs from the posted count detail. |
| POST /counts/:id/cancel | Cancel has expectedVersion and reason COUNT_CANCELLED or ASSIGNMENT_UNAVAILABLE. Owner ends a nonterminal session. 200 CountReceipt. |

CountReceipt carries countId, state, round, version, command time and the updated line ID where applicable. Decision linkage is exposed through authorized historical detail. Duplicate commands replay the original immutable receipt only after a current authorization check. A different payload, target or actor with the same key fails conflict. Replayed decisions use original idempotency inputs before transient stock comparison and create no additional movement. Bind cursor HMAC to tenant, actor, role, policy, filters and scope. Record audited events for start, submit, recount, posted and cancelled with stable reason codes. Line saves retain durable command evidence. Keep expected and variance data out of routine events and logs.

Example save body { "expectedVersion": 3, "quantity": "0" }. Accept only explicit version and quantity on that route. Reject extra delta, expected quantity, approver or tenant keys with 400, missing authentication with 401, permission/branch failure with 403 or concealed 404 as appropriate, and payload/domain quantity errors with 422. Return 409 for stale revision, stock or review, incomplete tally, active location count, state transition or idempotency mismatch. Reuse standard 429 and 503 responses. Error body uses the existing code, message, safe details and correlation ID. A blind response omits expected values and stock state that would reveal them.

## 6. Authority and privacy

| Actor | Server rights |
| --- | --- |
| Elevated verified Owner | Start and cancel within entitled location and observe progress and approved history. May inspect authorized inventory information through existing owner controls. |
| Assigned verified counter or independent verifier | Count-only synthetic grant at the exact branch/location and participant role. Only sees the current round's assigned SKU list and own quantity in this feature. No approval, roster changes or cancellation. The two counters use different users. |
| Separate branch supervisor | Explicit synthetic count-review grant plus active BRANCH_MANAGER_STOCK stock-read permission, approved scope and applicable unit caps. Must be distinct from the Owner creator and both counters by user ID. Inspect review, request recount, approve or view scope-authorized history. |
| Others | No count access. Existing cashier or role membership alone grants no additional access. |

Re-evaluate workspace, branch, verified active membership, assignment, entitlement, role expiry, context version and actor separation on every access and replay. Enforce scoped row lookups before the response mapper; filter JSON fields at the server in each role. Synthetic blind sessions use count-only actors without separate expected-stock permissions. The feature's blind projection does not revoke legitimate stock access granted by other work items. Test second sessions, revoked roles and cross-branch/tenant object attempts. Use the existing key infrastructure and controller guards. No file, webhook, secret collection or provider operation is required. Audit captures true actor, scope, reason and versions, with access through the existing audit boundary. Quantities needed for reconciliation remain in the protected count and ledger records.

## 7. Operations, recovery and rollback

- Synthetic policy controls enabled tenants, locations, counters, reviewer eligibility, current policy version, whether a second tally is required, accepting state and a bounded maxLines. Initial fixture case uses a 25-line ceiling. No live default, new role template or provider. Branch admission and backend entitlement are authoritative even when the UI flag is set.
- Commit movement effects and notification facts with immutable stock-count commands. Use the existing outbox/inbox and BullMQ verifier pattern. Audit/outbox failure aborts count posting. Redis outage delays verification and resumes from database references. Worker verifies scope, generation, lease, command and movement linkage and writes a deduplicated verification effect. A verifier never posts stock. Preserve retry and dead-letter behavior. Add redacted counters for draft save, stale review, post, replay, hold conflict, mismatch and worker outcomes using approved telemetry. Track observed duration, lock and queue budget without asserting an SLA.
- Test two synthetic tenants and multiple locations, one hot SKU with a long ledger, 50 concurrent approve intents and 50 retries over two API instances, a full bounded count and other-tenant traffic. Measure p50, p95, status counts, lock waits, pool pressure, SQL plans, queue delay and replay cost. Keep existing transaction timeouts unless separately reviewed. Retain indexes for active location, participant/reviewer history, line roster and command replay.
- On rollback, disable create/save/submit/recount/approve through the accepting policy, preserve authorized reads, valid cancellations and existing records, and drain in-flight work. Keep count movement linkage and reversal guards even if the UI flag is off. Reconcile stock replay, commitments, count lines, receipts, audit, outbox and inbox. Recover failed delivery with original IDs. Use a fresh reviewed count to correct a posted error. Retain additive schema and compatible guards. A previous binary that can fabricate or reverse reserved count-linked movements requires a guarded rollback or isolation. Restore a backup into isolation and verify conservation before resuming. No deletion of approved inventory evidence.

## 8. Verification plan

Every case below is planned. M03.08 runtime, accessibility and performance evidence is NOT_RUN.

| ID and proposed suite | Required proof |
| --- | --- |
| CNT08-01 arithmetic.test.mjs | Zero and blank differ. Test one-piece, measured units, unsupported precision, overflow, signed exact variance, cap equality, gross-per-unit authority and no netting. |
| CNT08-02 native.test.mjs | Tenant A full roster and cycle subset. Save some lines, reopen an independent session, finish blinded count, review zero/gain/loss rows, check exact final stock and linked records. Exercise optional second-blind matching and disagreement, reassessment, cancellation and zero-variance completion. |
| CNT08-03 concurrency.test.mjs | Reproduce intervening issue and restoring receipt with old quantity but new version. Recount proves stock preservation. Test concurrent hold, allocation, damage, inventory-at-zero creation, opening and count. Race approve/cancel and 50 independent approvals over two API instances. Exact same-key original receipt, one posted decision, no oversell, no duplicate line movement. |
| CNT08-04 security.test.mjs | Counter, verifier, other staff, Owner, supervisor, cross-tenant duplicate local refs, swapped branch/location/count/line/assignee/cursor, expired grants, same user on second session, altered versions/tag, wrong precision/unit/approval cap, forged authority fields and replay after revocation. Assert blind data absent in requests, rendered UI, responses, empty/forbidden detail and retry. |
| CNT08-05 recovery.test.mjs | Inject failure after the first of multiple movements, before audit/outbox and after receipt creation. Check complete rollback. Terminate verifier before/after inbox commit and recover dropped/duplicate delivery. Refuse direct projection edits and forged provenance, invalid movement linkage or legacy reversal. |
| CNT08-06 migration.test.mjs | Replay migration from 27 to 28 on real PostgreSQL and fresh fixture. Preserve prior catalog/workspace data, openings, movements, holds, allocations and adjustment/quarantine evidence. Compare Prisma drift and manifest digest. Rehearse pause/resume and collision handling. |
| CNT08-07 browser.test.mjs | Owner starts cycle count, assigned staff saves a draft on tablet, returns and submits, supervisor sees a stale decision following fixture issue, requests recount and posts. Capture desktop/tablet/mobile for roles, keyboard flow, contrast, focus, zoom and errors. Record measured time, steps, handoffs and recovery. |
| CNT08-08 load.test.mjs | Hot ledger, bounded full count and tenant fairness under contention. Verify query/index use and count-to-journal equality, and report latency and actual failures. |

Run the forecast checks below after approval with preexisting local PostgreSQL/Redis and Playwright harnesses. Record environment, exact commands and actual outcomes in IMPLEMENTATION_EVIDENCE.md and VERIFICATION.md. Extend the guardrail regressions for scope and link protections. Use independent security and inventory concurrency review before merge.

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd lint
pnpm.cmd exec eslint tests/counts --max-warnings 0
pnpm.cmd typecheck
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node --test --test-concurrency=1 tests/counts/arithmetic.test.mjs tests/counts/native.test.mjs tests/counts/concurrency.test.mjs tests/counts/security.test.mjs tests/counts/recovery.test.mjs tests/counts/migration.test.mjs tests/counts/browser.test.mjs tests/counts/load.test.mjs
node --test --test-concurrency=1 tests/inventory/native.test.mjs tests/inventory/imports.test.mjs tests/reservations/transitions.test.mjs tests/adjustments/native.test.mjs tests/adjustments/quarantine.test.mjs tests/role-administration/native.test.mjs tests/contracts/http.test.mjs
$env:M0109_BASE_SHA = (git rev-parse origin/main)
$env:GITLEAKS_BIN = (Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/release/preflight.mjs
node scripts/release/sast.mjs
node scripts/security/scan-secrets.mjs
git -c core.safecrlf=false diff --check
```

## 9. Affected files and decision log

Proposed new files include the inventory count domain and controller files, one fixture migration, the count workbench under /workspaces/inventory/counts, and tests/counts. Scoped integrations include the existing ledger, role authority, stock correction source eligibility, workspace and worker composition, audit vocabulary, OpenAPI/generated client, Prisma schema, migration rehearsal digest and M03.08 tracker evidence. No new ADR or dependency requisition is proposed.

| State | Decision and owner |
| --- | --- |
| CONFIRMED | Architecture owns the carried-forward [ADR-024](../../adr/ADR-024.md) stack and existing modular inventory ownership. Retain NestJS, PostgreSQL/Prisma, typed REST, Redis/BullMQ and transactional outbox/inbox. |
| PROPOSED | Product and Inventory Engineering approve strict version-based recounts, bounded per-location full/cycle sessions, single active session per location and optional independent tally. Recounting costs staff time. It retains the actual issued stock and removes the need to guess observation order. |
| PROPOSED | Security and Product approve explicit count participants, branch-scoped review, gross per-unit caps, scoped count provenance and fixture-only access. Test count behavior with later movements even when the displayed stock returns to the original number. |
| BLOCKED | Human approval of M03.08-A is required before implementation. Separate Security and Inventory Engineering review, human merge approval, approved live exception policies, external validation and RG2 remain open. G-02/G-15 gate item expansion, G-04 gates live policies, G-16 gates external claims, G-17 gates jurisdiction-specific effects and G-18 gates any future change in tooling or provider choices. [Decision register](../M00.05/DECISIONS_LOG.md) |

Phase A ends at this proposal. Resume M03.08 after explicit design approval.
