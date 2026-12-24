# M03.09 · Inter-branch stock transfer

**M03.09-A · 16 December 2026 · Phase A · BLOCKED pending human design approval**

Move stock once between two branches in the same workspace. A picker can tell what to send, a receiver can record what actually arrived, and the Owner can account for every unit without re-entering the shipment. All operating examples and limits below are proposals for synthetic fixtures. External validation is pending.

## 1. Scope and repository baseline

| Evidence | Design consequence |
| --- | --- |
| [Prompt 036](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M03/M03.09.md), [work items](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEMS.csv), [roadmap](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/ENGINEERING_EXECUTION_ROADMAP.md) | P0, high risk. Inventory B03 owns INV-004 and INV-AC4. Include partial and damaged receipts, cancellation and exception handling. |
| [Master](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) §§0.2, 6.3, 6.5, 16–21, 23 and [feature trace](../../product/FEATURE_TRACEABILITY.csv) | Preserve INV-001–003, SEC-001/002, INT-010 and PROD-034. Protect on-hand, commitments, non-sellable custody, provenance and branch visibility. |
| [Transition disposition](../../transition/M02_RECONCILIATION_PLAN.md), [M03.01 verification](../M03.01/VERIFICATION.md), [live tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv) | M02 prerequisite rests on the requester's recorded Security and QA RG1 confirmation for PR #4 candidate fd4f25e. M03.01–08 are in review. [M03.08](../M03.08/VERIFICATION.md) has local count evidence. Prior reviews and RG2 remain open. |
| HEAD 709a934d98441dfc532540bb0e88dab48315935e plus existing local work | Checked the working tree including 28 fixture migrations, [ledger](../../../apps/api/src/inventory/ledger.ts), [replay](../../../apps/api/src/inventory/queries.ts), [roles](../../../apps/api/src/role-administration/policy.ts) and [count tests](../../../tests/counts/). No implemented transfer aggregate, transfer API or dedicated workbench found. Recheck this working tree before Phase B. |

One active stock-tracked variant per line, configured units including indivisible one-piece SKUs, one fixed source and destination location in distinct active branches. Use fictional Tenant B for two branches and Tenant A for isolation. Fixture configuration allowlists directed location pairs, actions per membership, policy revision, eligible variants and maximum lines. Require inventory and transfer entitlements, audit capture and valid unit policy. Missing configuration fails closed. No new plan, role catalogue, provider, warehouse bin, serial, service, purchase, valuation, shipping, order, money, tax or offline posting behavior. Currency math is inapplicable because no value is transferred here.

## 2. Daily workflow and decision rules

The working assumption is one request per consignment and one receipt per physical delivery. Frequency is unmeasured. Dispatch the full approved pick in one operation. Split arrivals use separate receipts. Cancel and request again for a different quantity or route before dispatch.

| From | Human action | Atomic result and next person |
| --- | --- | --- |
| New | Authorized requester chooses route and SKU quantities | REQUESTED v1. Check availability. Show the manager what needs approval. No stock commitment yet. |
| REQUESTED | Distinct authorized manager approves the complete request | APPROVED. Revalidate both sides, unit limits and current stock. Invite the picker to confirm the physical pick. |
| APPROVED | Source operator confirms all items picked | PICKED. Allocate exact quantities at source. Show the amount set aside and remaining available. No movement yet. |
| PICKED | Source operator confirms physical dispatch | IN_TRANSIT. Consume only this pick, post one source TRANSFER_OUT per line and put the same units in transit. Destination receives a pending task. |
| REQUESTED, APPROVED or PICKED | Requester or elevated Owner cancels with reason, or authorized manager declines a request | CANCELLED. Require confirmation of physical return to shelf for PICKED. Release this allocation exactly once. Keep the history. |
| IN_TRANSIT or open EXCEPTION | Destination receiver records accepted and damaged quantities against delivery reference | Post TRANSFER_IN for accepted units only. Keep ordinary partial receipts IN_TRANSIT. Show outstanding by line. Once all units arrive without discrepancies, mark RECEIVED. |
| IN_TRANSIT or open EXCEPTION | Receiver reports missing units, or records damage in a receipt | EXCEPTION. Identify affected lines and reason. Missing units remain outstanding. Segregate damaged arrivals immediately as non-sellable custody at destination. |
| Open EXCEPTION | Receiver records subsequent arrivals. Distinct manager reviews evidence and resolves with reason | Keep EXCEPTION until all units are accounted for. Close as RECEIVED with visible discrepancy history and damaged quantities still segregated. No further receipt allowed. |

Partial means at least one unit fraction accounted for with a positive remainder. An ordinary split requires PARTIAL_DELIVERY. Missing is an observation against the open remainder, never an additional debit. A short delivery can be resolved by receiving the remainder later. Unrecovered loss stays visible for investigation. No silent write-off, automatic restock, retroactive cancellation, generic reversal or edit of posted legs. A wrong posting requires pausing affected stock, retaining evidence and escalating for separately approved remediation. A real return of accepted goods can use a new authorized reverse-direction transfer. Damage release, disposal and loss accounting require their own approved disposition policy.

### Worked acceptance example

For a single SKU with 10 at A, 2 held and 1 already allocated, available is 7. B starts empty.

| Action | A on hand | A available | In transit | B available | B segregated |
| --- | ---: | ---: | ---: | ---: | ---: |
| Approve 5 | 10 | 7 | 0 | 0 | 0 |
| Pick 5 | 10 | 2 | 0 | 0 | 0 |
| Dispatch 5 | 5 | 2 | 5 | 0 | 0 |
| Accept 3 | 5 | 2 | 2 | 3 | 0 |
| Accept 1, record 1 damaged | 5 | 2 | 0 | 4 | 1 |
| Manager confirms segregation | 5 | 2 | 0 | 4 | 1 |

The journal has one issue of 5 and receipts of 3 and 1. One separate damaged arrival accounts for the difference. Replaying any operation must leave these figures unchanged.

## 3. Ownership, consistency and concurrency

Inventory owns transfer queries, commands, custody and ledger postings. Use [InventoryService.transaction](../../../apps/api/src/inventory/service.ts), Workspace authority, Branch Settings references and Catalog stock item lookup. Never write their private tables. No transfer reservations with invented customer TTLs. Use the existing allocated quantity calculation for picked commitments. Count physically picked units in source on-hand until dispatch. Keep separate damaged arrivals out of counts of sellable stock and out of M03.07 inspected inbound choices.

- For each position, available equals sellable on-hand less active unexpired holds, converted commitments, pending damage and open picks. Check each component once in shared replay. Show the picked portion of allocated stock on transfer detail. All inventory writers must observe picks even during a transfer pause.
- For each dispatched line, outstanding equals dispatched less cumulative accepted less cumulative damaged. Require all three quantities nonnegative, accepted plus damaged at most dispatched, no receipt before dispatch and zero outstanding for closure. The global one-piece guard includes on-hand, quarantine, transit and segregated damage exactly once. A pick is already on hand. A transfer into B must exchange transit for on-hand atomically without transient double counting.
- Reauthorize within the transaction. Lock workspace authority, existing transfer header and lines, both branch/location references in stable ID order, catalog rows by variant and balances by variant/location across locations. The catalog lock also protects first receipt into an absent balance. Read a single DB timestamp after locks for availability. Recompute legal state, active configuration, approval limits and journal integrity. Refuse stale reviews, drift or insufficient stock for any line. Revalidate original approval before pick and dispatch. Revocation after dispatch must still allow a currently authorized receiver to complete custody.
- Under the same locks consume this pick before posting the issue, or subtract the matched transit quantity before posting the receipt. Use internal, validated posting context only. Require linked legs at deferred constraint time. Roll back the whole command on any failed line, audit, event, receipt or invariant. Concurrent count review must see a changed balance version or changed commitment before posting. An inactive branch, changed SKU or unavailable policy blocks new work. Protect active routes and item identity against removal while stock is committed or in transit. Restore authorized configuration to recover stranded work.

## 4. Persistence and provenance

Add one forward fixture migration after [stock counts](../../../packages/database/fixtures/migrations/20261214000700_stock_counts/migration.sql), matching [Prisma models](../../../packages/database/fixtures/schema.prisma) and rehearsal digest. Proposed tables use tenant_id and id UUID composite primary keys, integer versions, timestamptz(6) UTC and restricted deletes. Names below describe required columns.

| Table | Data and constraints |
| --- | --- |
| stock_transfers | source_branch_id, source_location_id, destination_branch_id, destination_location_id, requester_id and requester_user UUIDs, state checked text, policy_version and version positive integers, created_at, updated_at, finalized_at nullable. Both (tenant,branch,location) FKs to stock_locations. Distinct branches. Immutable route and maker. |
| transfer_lines | transfer_id, variant_id UUIDs, sku_snapshot and unit text, scale smallint 0–8, one_piece boolean, requested numeric(24,8) positive. Tenant FKs to header and variant. Unique (tenant_id,transfer_id,variant_id). Immutable after creation. |
| transfer_commands | transfer_id, member_id, user_id, request_id, event_id UUIDs, action, reason, delivery_ref nullable, prior_version, resulting_version, key_digest, fingerprint, minimal receipt jsonb and occurred_at. Tenant/member/user FK, transfer FK and scoped event linkage. Unique tenant/key digest, tenant/transfer/resulting version and tenant/transfer/non-null delivery reference. |
| transfer_entries | transfer_id, line_id, command_id, branch_id, location_id, variant_id UUIDs, kind OUT, ACCEPTED, DAMAGED or MISSING, quantity numeric(24,8), movement_id nullable. Scoped composite FKs bind line and command to same transfer and movement to exact position. Only OUT and ACCEPTED require a unique movement. One OUT per line, one entry per command/line/kind. MISSING records the observation only. |

Use existing exact [decimal helpers](../../../apps/api/src/inventory/model.ts), scaled bigint and canonical decimal strings. Reject NaN, signs, exponent syntax, overflow, excess scale and fractional pieces before SQL casting. Enforce scale, positivity and piece checks in SQL. Zero components create no entries. Reconstruct picked commitments from PICKED headers and immutable lines, transit and damage from entries, with no mutable parallel balance. Check transitions, command version continuity, matching actor/route, sums and final state by locked database guards. Protect history against update, delete and truncate. Index each branch side by tenant, branch, state, updated_at and id, lines by tenant/variant/transfer and entries by tenant/line/kind and tenant/variant/transfer.

Use [Ledger.post](../../../apps/api/src/inventory/ledger.ts) with existing ISSUE and RECEIPT wire operations. Transfer entries distinguish TRANSFER_OUT and TRANSFER_IN and supply a unique uppercase `TRF/<entry UUID>` reference. Reserve that prefix in generic writes, reject forged or unmatched references in SQL, and exclude linked movements from corrections in Ledger and [adjustment sources](../../../apps/api/src/inventory/adjustment-sources.ts). Verify sign, quantity, unit, version, branch and provenance in both directions. Abort migration on existing namespace collision. No historical edits or backfill.

## 5. Internal API

Proposed base `/api/v1/stock-transfers` on the existing cookie-authenticated NestJS API. Generate [OpenAPI](../../../packages/api-contracts/openapi.json) and [typed client](../../../packages/api-client/src/index.ts) together. All objects reject unknown fields. UUID identifiers, positive safe integer versions, UTC ISO strings, canonical unsigned decimal quantities. A routeId is an opaque configured selector for both locations, never authority. No tenant, actor, branch override, state, cost or movement inputs.

| Method and suffix | Contract |
| --- | --- |
| GET /options | Optional routeId, limit, cursor. Return permitted routes with id, sourceLabel, destinationLabel, policyVersion, maxLines and allowed actions. Selected route returns paged eligible variants with variantId, sku, unit, scale and source stock snapshot. |
| GET collection | Optional routeId, state, limit, cursor. Return paged Summary filtered to authorized pairs before pagination. |
| GET /:id | Return Summary, lines, checkedAt and strong ETag binding principal, authority revision, policy, route, version and stock review snapshot. |
| GET /:id/history | limit, cursor. Return paged facts with action, version, occurredAt, reason, deliveryRef and entries containing lineId, kind, quantity and permitted movement link. |
| POST collection | Request {routeId, policyVersion, lines:[{variantId, quantity}]}. Require 1 through configured maxLines distinct eligible variants. Return 201 Receipt. |
| POST /:id/approve, /:id/pick, /:id/dispatch | Each accepts {expectedVersion}. Require current detail If-Match. Verify complete consignment. Return 200 Receipt. |
| POST /:id/cancel | {expectedVersion, reason, returnedToShelf}. Reasons REQUEST_WITHDRAWN, DECLINED, PICK_ERROR. Boolean true required exactly for PICKED. |
| POST /:id/receive | {expectedVersion, deliveryRef, lines:[{lineId, accepted, damaged}], reason}. Require If-Match. Unique lines with positive combined quantity each. Omitted lines stay open. Reason COMPLETE, PARTIAL_DELIVERY or DAMAGED, with damage taking precedence. |
| POST /:id/exception | {expectedVersion, reason:"MISSING", lines:[{lineId, quantity}]}. Positive quantities within outstanding. Record at most one missing observation per line. Subsequent receipts update the remainder. |
| POST /:id/resolve | {expectedVersion, reason}. Require If-Match and manager review. Reason DAMAGE_SEGREGATED if any damage, otherwise MISSING_RECOVERED. |

All successful action POSTs return 200 Receipt {transferId, commandId, version, state, occurredAt}. Summary contains id, routeId, sourceLabel, destinationLabel, state, version, lineCount, partial, dispatchedAt (nullable), updatedAt and allowedActions. Detail lines contain lineId, variantId, sku, unit, scale, requested, picked, dispatched, accepted, damaged, outstanding and permitted source/destination snapshots {onHand, reserved, allocated, pickedAllocation, available, version, status}. Unreconciled values are null with MISMATCH and disabled posting. Page envelope {items, nextCursor, checkedAt}, limit 25 default, 100 maximum. Use stable keysets by updatedAt/id descending for transfers, version descending for history, variant ID for options. Bind authenticated cursors to actor, tenant, revision, policy, filters and resource. Refresh list after mutations.

Example partial receipt for a single dispatched line with 5 outstanding

```json
{
  "expectedVersion": 4,
  "deliveryRef": "DELIVERY-01",
  "lines": [{"lineId":"00000000-0000-4000-8000-000000000001","accepted":"3","damaged":"0"}],
  "reason": "PARTIAL_DELIVERY"
}
```

Normalize delivery references to uppercase, 1–48 ASCII letters, digits or hyphens. One stable physical delivery reference per transfer receipt prevents a fresh key from posting the same delivery twice. Require Idempotency-Key for every write. Match tenant-scoped HMAC digest and fingerprint over actor, method, target, canonical input and original review tag. Recheck current access before replay, then return the original committed receipt before stale-state checks. Serialize competing key claims and re-read the winner. A changed request with that key returns 409 IDEMPOTENCY_KEY_REUSE.

Errors use {code, message, details, requestId}. Return 400 for malformed input, 401 expired authentication, 403 denied action, 404 concealed route, 409 stale version, invalid transition, stock conflict, duplicate delivery or excess receipt, 422 for negative, all-zero or invalid unit quantities, 429 with Retry-After and 503 when paused or busy. Reject a receipt for 6 of 5 atomically. No speculative public routes.

## 6. Access and privacy

Use [scoped HTTP](../../../apps/api/src/http/scoped.ts), CookieAuth, workspaceRead, existing origin/CSRF and privileged MFA controls. Lock and re-check active tenant, user, verified membership and matching session revision. For each read, command and replay validate both ends of the configured directed route against [Branch Settings](../../../apps/api/src/branch-settings/service.ts). Check member branch grants separately for each end. A single related-object check cannot prove access to two branches under current policy. Keep that restriction intact. Bind all identifiers and child lookups to tenant and parent transfer.

| Actor | Required authority and visible actions |
| --- | --- |
| Owner | Verified current workspace Owner with both endpoints in scope sees the dashboard and authorized movement links. Require elevation and enabled route for request or pre-dispatch cancellation. No self-approval or bypass. |
| Requester, picker and receiver | Active members with branch access on both sides and explicit fixture membership grants for the ordered route and each action. Requester may withdraw own work, picker may pick and dispatch, receiver may receive or report missing. Separate the receiver from the dispatching user. Branch visibility alone grants no transfer action. |
| Manager | Named route reviewer with stock.read and stock.approve for both branches. Use [stockChecker](../../../apps/api/src/role-administration/service.ts) per branch on gross requested totals grouped by unit. Require a different user from requester and, for resolution, every reporting receiver. Check exact unit and cap. Reject unsupported precision or cap range without rounding. Allow decline only in REQUESTED. |
| Others | Deny unassigned, one-sided, expired, suspended, platform support or other-tenant sessions. Omit hidden routes from lists, cursors, history, counts and errors. |

The fixture policy explicitly grants transfer summary, line and history fields for assigned routes. Limit stock snapshots to Owner and members with stock.read on both sides. For operators without that permission omit both snapshots, expose only their assigned transfer quantities and action eligibility, and use server checks for availability. Restrict creation options to requesters with source stock visibility. Keep delivery references within authorized detail history. Return no membership records, user IDs, cost, raw audit or keys. No external webhook, file, secret distribution or provider is involved. Preserve no-store responses, bounded JSON, strict field profiles, redacted denials and rate limits.

## 7. Business Web and handoffs

Add a gated Stock transfers link in the existing Inventory workspace and an authorized workspace entry for assigned members. Proposed route `/workspaces/inventory/transfers`, optionally with a scoped transfer UUID. Preserve [ADS](../../design/DESIGN_SYSTEM.md), [experience amendment](../../design/PRODUCT_UX_AMENDMENT.md), logo, Sidebar v1.0, tokens, Inter, SVGs and shared controls. Keep all work inside Inventory. No global dashboard changes, notifications or automation rules.

- Open on **Stock in transit** with route, status, dispatch time, quantities by SKU and unit, outstanding, discrepancies, freshness and permitted next action. Provide access to requests, picks and completed history from the same list. Never sum unlike units or present a page subtotal as a workspace total. Owner sees exceptions first. Assigned operators see their own next step.
- Choose an eligible pair, select SKUs and enter quantities once. Show on-hand, reserved, allocated and available with time checked where permitted. Review route, units and effect before approving, dispatching or receiving. Carry line data forward. Offer explicit acceptance of remaining items after inspection, with partial or damaged entry available per line. Never pre-confirm physical receipt. Explain outstanding and segregated amounts on success. Expand history for decisions, reason, timestamps and authorized drill-through to the exact ledger reference.
- Use loading and distinct no-work/no-route states. Explain field errors inline, move focus to the first invalid input, preserve valid in-memory draft entries and prevent double submits. Re-fetch list, detail and affected balances after commit or window refocus. Announce successful receipt with remaining quantity. On conflict compare refreshed state and require new confirmation. On lost response retain identical body, tag and key for explicit retry. After reload inspect server history before resubmitting. Show offline, paused and stale states with writes disabled. Show retry timing for overload. Clear drafts and cached scope on logout, tenant change or revoked access.
- Use an accessible table on desktop, stacked labeled lines on smaller screens, visible focus, keyboard-operable dialogs with focus return, 44 px touch targets, decimal input modes, textual status and live feedback. Verify WCAG 2.2 AA, reduced motion, contrast, keyboard, screen reader, long labels and 200% zoom. Capture natural layouts at 390, 430, 768, 1280, 1440 and 1920 px and test 320 px reflow.

## 8. Operations, reliability and rollback

Commit a command record, redacted audit and one versioned outbox event per successful transition alongside any existing inventory.movement_posted events. Proposed event types are inventory.transfer_requested, transfer_approved, transfer_picked, transfer_dispatched, transfer_received, transfer_cancelled, transfer_exception and transfer_resolved, all under the inventory namespace. A receipt event records the resulting state including partial or damaged arrivals. Use schema v1, aggregate STOCK_TRANSFER, header UUID/version, command causation, request correlation and payload {transferId, action, state, version}. Use source branch for outbound actions and destination for inbound actions. Restrict cross-branch history to jointly authorized detail. Keep general branch audit free of opposite-side details.

Extend [verification worker](../../../apps/api/src/inventory/verification.ts) for transfer-verification. Redis/BullMQ carries signed lease references. Verify tenant, branch, generation, lease, event, immutable command version and links, then deduplicate in the PostgreSQL inbox. Delayed, reordered or duplicate jobs never post stock. Follow existing bounded claims, exponential lease backoff and five-attempt dead lettering. Alert on stuck custody, mismatches, failed audit, dead letters, growing oldest event age, conflicts and timeout rates. Use low-cardinality action/result metrics and redacted correlation IDs. No raw references, product, actor or payload in logs. Authorized operations staff inspect command and journal, restore dependencies, replay only the failed event under a new generation and verify inbox and quantities. Never replay a physical action for a worker failure.

Keep the current per-tenant admission queue (64), actor limit (120 per 60 seconds), 5 s admission and transaction limits, 1 s lock and 3 s statement timeouts. Test cross-process contention because local queuing alone does not serialize writes. Primary reads reflect committed data as of checkedAt. Refresh stale views explicitly. Hot SKUs, long journal replay and two-sided branch locks are primary costs. Bound request size to 25 lines for the test fixture. Measure query plans, lock waits, worker lag and storage growth before proposing larger loads. No production SLA or cost estimate.

1. Back up and rehearse on disposable PostgreSQL. Verify migration digest, fresh deploy, upgrade, re-deploy and drift. Deploy compatible readers and stock writers everywhere before enabling any transfer. Drain incompatible workers and API versions.
2. Enable only for the selected synthetic policy with separate enabled and accepting controls, existing workspace/inventory fixture flags and proposed BUSINESSOS_TRANSFERS_FIXTURE_UI. Exclude hosted authentication and live use.
3. On incident stop new requests first. Freeze writes for integrity incidents. Retain protected history, pick and custody accounting even with UI disabled. Reconcile each source leg, destination leg, segregation and remainder by command. Resume authorized completion only after review.
4. Before first use, disable the feature and leave additive schema in place. After first use, retain compatible stock guards and roll forward fixes. Never deploy a writer unaware of open picks, transit or damaged stock. Rehearse isolated point-in-time restore and ledger, header, command, audit and inbox comparison before any recovery cutover. Preserve all historical evidence.

## 9. Verification plan

All cases below are proposed under tests/transfers. Execution, runtime metrics, screenshots and usability measurements are **NOT_RUN** at this design gate.

| Case and file | Deterministic proof |
| --- | --- |
| TR09-01 arithmetic.test.mjs | Test decimal fractions, one piece, scale, zeros, negative values, NaN, overflows, duplicate lines, allowed states, aggregate caps and conservation. |
| TR09-02 native.test.mjs | Real PostgreSQL and HTTP. Run the worked INV-AC4 example, clean complete delivery, multiple lines, missing then recovered, damage-only and cancellation at each legal phase. Verify two legs, segregation, audit, outbox and no changes for early, excess, repeated or late actions. |
| TR09-03 concurrency.test.mjs | Race 50 attempts on last unit across independent API queues, competing holds, picks, counts and issues. Race cancel versus dispatch and 50 final receipts. Exactly one winner per exclusive transition, no negative, 50 identical retries reproduce winner. Check a new key with reused deliveryRef on a partial delivery. Test reversed route lock order and one-piece duplication during transit. |
| TR09-04 security.test.mjs | OpenAPI, generated client, closed payloads, cookie/CSRF, tenant A/B, mixed routes, wrong line, maker, receiver, branch removal, revoked replay, unit limit, tampered cursor/tag, redaction, disabled policy and direct SQL safeguards. |
| TR09-05 recovery.test.mjs | Break second line, audit, command and outbox writes. Expect no partial effects. Lose HTTP response. Interrupt worker before and after inbox commit, exhaust lease, redeliver stale generation, recover once. Reject forged TRF references and generic reversals. |
| TR09-06 migration.test.mjs | Fresh and populated 28→29 migration, prefix collision, round-trip drift, repeat deploy, pause and recovery. Preserve existing stock, openings, reservations, adjustments, counts, permissions and journal. |
| TR09-07 browser.test.mjs | Playwright role handoffs and Owner oversight through the API. Verify partial receipt, damage, conflict, retry, denied scope, precise movement links and ADS states. Record observed completion, elapsed time, interactions, errors, handoffs and Owner interventions. |
| TR09-08 load.test.mjs | Hypothetical 10k transfers and hot 10k-movement history, bounded 25-line shipment and simultaneous Tenant A read. Capture EXPLAIN ANALYZE with buffers, p50/p95, errors, throughput and tenant fairness with environment details. |

Planned commands after approval, using the repository's disposable PostgreSQL, Redis and browser harnesses

```powershell
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd lint
pnpm.cmd exec eslint tests/transfers --max-warnings 0
pnpm.cmd typecheck
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
node --test --test-concurrency=1 tests/transfers/arithmetic.test.mjs tests/transfers/native.test.mjs tests/transfers/concurrency.test.mjs tests/transfers/security.test.mjs tests/transfers/recovery.test.mjs tests/transfers/migration.test.mjs tests/transfers/browser.test.mjs tests/transfers/load.test.mjs
node --test --test-concurrency=1 tests/inventory/native.test.mjs tests/inventory/imports.test.mjs tests/reservations/transitions.test.mjs tests/adjustments/native.test.mjs tests/adjustments/quarantine.test.mjs tests/counts/concurrency.test.mjs tests/role-administration/native.test.mjs tests/contracts/http.test.mjs
$env:M0109_BASE_SHA = (git rev-parse origin/main)
$env:GITLEAKS_BIN = (Resolve-Path .turbo/m02-01/scanner/gitleaks.exe).Path
node scripts/release/preflight.mjs
node scripts/release/sast.mjs
node scripts/security/scan-secrets.mjs
git -c core.safecrlf=false diff --check
```

Record actual commands, failures, unavailable dependencies, environment, revision, evidence and remaining review in IMPLEMENTATION_EVIDENCE.md and VERIFICATION.md after approval.

## 10. Change boundary and decision log

Phase B would touch only the transfer domain and controller in apps/api/src/inventory, shared stock replay and posting protections, workspace wiring, worker, audit and telemetry allowlists, fixture schema/migration and rehearsal manifest, API contracts and generated client, Inventory web entry and transfers view, transfer tests and targeted regressions, this feature's evidence and the M03.09 tracker row.

| State | Decision and owner |
| --- | --- |
| CONFIRMED | Architecture baseline ADR-003/004/005/010 and [ADR-024](../../adr/ADR-024.md) under G-18. Preserve modular NestJS, PostgreSQL/Prisma, transactional outbox/inbox, Redis/BullMQ and approved Business Web tooling. No additional dependency or ADR requested. |
| PROPOSED | Product and Inventory Engineering review allocation at pick, one dispatch, partial receipts, distinct physical delivery references and mandatory manager resolution. Segregation preserves custody without assuming a disposal policy. |
| PROPOSED | Product and Security review paired access, explicit fixture action grants, independent manager with both limits and dispatcher/receiver separation. This restricts staffing and keeps single-branch credentials from moving stock across the boundary. |
| BLOCKED | Human design approval of M03.09-A before any implementation. Independent Security and Inventory Engineering concurrency review and human authorization before merge. [M03 gate](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MILESTONE_GATES.md) requires Product, QA and Internal Operations acceptance. RG2 remains open with Engineering and merchant operations. |
| BLOCKED | [Decision register](../M00.05/DECISIONS_LOG.md) governs Product/Domain item scope G-02/G-15, Finance costing G-03, Product live exceptions G-04, Platform capacity G-11, Privacy retention G-12, research G-16 and jurisdiction G-17. No live transfers, loss write-off, valuation or commercial claims authorized. |

Stop at Phase A. Resume only M03.09 after explicit approval.

## BC-03 transfer line verification

23 December 2026 IST · Phase A · **PROPOSED, pending separate approval** · B03 / INV-004 / INV-AC4 / PROD-034-F

[Updated M03.09 §1A](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.09.md) · [Barcode plan](../../product/BARCODE_FLOW_PLAN.md#bc-03) · [Original approval](APPROVAL.md) · [Original verification](VERIFICATION.md)

### Current implementation and boundary

At 5f3c4ad with existing local barcode work, [TransferDesk](../../../apps/business-web/app/%28owner-auth%29/workspaces/inventory/transfers/desk.tsx) already supports the manual workflow. [TransferRead](../../../apps/api/src/inventory/transfer-read.ts) binds both ends and filters actions and stock fields. [StockTransfers](../../../apps/api/src/inventory/stock-transfers.ts) checks version, stock snapshot, authorization and command identity before posting. The missing step is checking a physical item label against the current transfer line. This addendum preserves M03.09-A and its evidence. It depends on the existing [catalog resolver](../../../apps/api/src/catalog-products/service.ts) and [shared barcode field](../../../packages/ui-web/src/barcode-lookup.tsx).

### Operator experience

| Leg | Who and when | Successful check and separate next action |
| --- | --- | --- |
| Source | Authorized picker, APPROVED, PICK allowed | Show the source label above the field. Match the exact SKU to the approved line, identify requested quantity and unit, and provide a keyboard link to the line. The operator still checks the entire pick and confirms it separately. Dispatch remains a later explicit action. |
| Destination | Authorized receiver, IN_TRANSIT or EXCEPTION, RECEIVE allowed, positive line remainder | Show the destination label and the matched SKU, unit and outstanding quantity. Offer focus on its Accepted field. Preserve any existing delivery reference and accepted or damaged drafts. The operator inspects the delivery, enters quantities and confirms the receipt separately. |

- Use one standalone scan or typed-code field in the existing detail panel. Keep manual lines available without a scanner. Enter checks a label only. Repeated checks replace the result and leave all quantities unchanged. No unit increments, case conversions, proof of physical site, automatic submission or mandatory scan. A label identifies a variant. The authorized transfer fixes the site.
- Use existing ADS styles, a visible leg and location, text feedback, announced loading, match and error states, keyboard focus and responsive reflow. Keep focus ready for another scan. Clear the match on edits or context changes. Ignore superseded responses. Disable lookup while offline, stale, saving or awaiting a command retry. Never restore an old match after refresh. A mismatch clears the prior result and directs the operator to recheck the label or inspect lines manually. Discard restricted details on access loss.
- No scanning on request, approval, dispatch, cancellation, closed transfers or Owner oversight alone. Existing manager review, exception handling, history and Owner visibility stay intact.

### Read contract and stock integrity

1. Add typed GET `/api/v1/stock-transfers/{id}/lookup/barcode?leg=PICK&code=00017` to the [controller](../../../apps/api/src/inventory/transfer-controller.ts), [OpenAPI](../../../packages/api-contracts/openapi.json) and generated contracts and client. Require a transfer UUID, leg PICK or RECEIVE and one full BC-02 code of 1–48 visible ASCII characters without spaces. Preserve leading zeroes and normalize with barcodeQuery. Reject arrays, extra fields and route, tenant or location overrides.
2. Reuse the scoped cookie session, workspace revision, active membership, paired branch grants, configured route and location bindings, enabled and accepting policy, action checks and dispatcher/receiver separation. Validate the requested leg against [current transitions](../../../apps/api/src/inventory/transfer-model.ts). A caller cannot use a leg to switch sites or gain stock or catalog read access.
3. Resolve one active tenant primary or alternate code internally. Require one eligible transfer line with matching variant, SKU, unit, scale and one-piece policy. Check the current transfer snapshot and reject stock mismatches. At pick check source availability against the request. At receipt compute dispatched less accepted less damaged using scaled quantities. A missing report does not reduce outstanding units. Exclude settled lines.
4. Return a closed match, for example `{"lineId":"00000000-0000-4000-8000-000000000017","leg":"PICK","version":2}`. Derive the display from the matching authorized detail only. Compare transfer, workspace, version and leg before showing it. A check never refreshes the write ETag or authorizes a command. Return 400 for malformed queries, 401/403 for authentication or action denial, a uniform 404 for inaccessible resources or unmatched, retired, ambiguous, unrelated or exhausted labels, 409 for stale state or stock conflicts and existing 429/503 responses for throttling or unavailability. Refresh on conflict. Do not reveal a different branch, catalog object, balance or raw code in errors, logs or telemetry.
5. Retain the existing POST pick, dispatch and receive commands, with CSRF, expectedVersion, If-Match, original delivery reference and idempotency key on exact retry. Recheck permissions and stock under existing locks. Pick allocates, dispatch posts the source issue once and only accepted receipts post destination stock. Damaged goods remain segregated. Keep in-transit units unavailable at both ends. An uncertain command uses its existing retry path. A later physical delivery uses a new reference.

### Verification and recovery

Planned after approval using [synthetic transfer fixtures](../../../tests/transfers/fixture.mjs) and the commands in section 9. No new test results are claimed here.

| Case | Planned proof |
| --- | --- |
| TR09-BC03-A | Native and browser checks of primary and alternate labels at source and destination, repeat scans, manual fallback, fractional input, draft preservation, fresh and stale results. Verify no commands, movements, allocations or events from scanning. Compare with the manual control. |
| TR09-BC03-B | Test another tenant, wrong branch or leg, revoked grant, dispatcher receiving, malformed input, unknown and excluded variants, closed and exhausted lines including one settled line in a still open transfer. Inspect payload and UI for restricted stock data. |
| TR09-BC03-C | Dispatch 5, accept 3, verify 2 open, then accept 1 and segregate 1 damaged. Replay dispatch and receipt, race two final receipts and reject over-receipt. Assert one issue of 5, accepted receipts totalling 4, one segregated unit and zero outstanding. Reconcile movements, commands and outbox. |
| Regression | Run TR09-01 through TR09-08 plus new barcode tests, typed contract checks, builds, lint, typecheck and security checks. Measure query and browser timing. Check desktop, tablet, mobile, keyboard, focus, reduced motion, reflow, offline recovery and retry. Report simulated input separately from physical hardware. |

**Operations and rollback.** Reuse the tenant code index, bounded transfer lines (up to 25 in current fixtures), existing transaction limits, no-store responses, rate limits and redacted request telemetry. One lookup per explicit submission. Measure contention on the existing balance snapshot path and watch for conflict, timeout and throttle rates. No new persistence, migrations, background work, events, provider or entitlement. Restore manual-only entry first, then retire the additive lookup after clients roll back. Preserve every command receipt, draft under active review, movement and discrepancy. Reconcile uncertain postings through history before retrying. Escalate confirmed posting errors through the existing correction policy.

**Decision.** Existing ADR-003/004/005/010 and [ADR-024](../../adr/ADR-024.md) remain in force. The [prior approval](APPROVAL.md) covers the original transfer design. M03.09 §1A and Phase A require separate human approval for this synthetic BC-03 change before code. Independent Security and Inventory Engineering review and human authorization remain required before merge. Live exception policy, deployment and other work items are outside this decision.
