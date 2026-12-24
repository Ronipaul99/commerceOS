# M04.03 · Goods receipt and quality disposition

**HIGH · Synthetic design approved by requester on 22 December 2026**

The requester explicitly approved M04.03 design in this conversation. Resume this item only. Independent review and human authorization remain required before merge.
22 December 2026 · PUR-002, INV-AC3, SC-05, PROD-034 B04/B10 · order 040/123

[Requested prompt](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.03.md) · [Master Blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [Work items](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEMS.csv) · [Milestone gates](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MILESTONE_GATES.md) · [Live tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv)

## 1. Decision requested and baseline

The requester approved the synthetic receipt workflow, including partial deliveries, explicit inspection, supplier evidence, transaction boundaries, mobile scanner input and the independent quarantine review described below. The goal is to record each supplier delivery once and make only inspected, accepted goods available to sell. The design baseline predates the implementation. See [implementation evidence](IMPLEMENTATION_EVIDENCE.md) and [verification](VERIFICATION.md) for the executed scope.

| Evidence inspected on c2a68f8 plus existing working changes | Consequence for M04.03 |
| --- | --- |
| [Transition](../../transition/M02_TRANSITION_SPECIFICATION.md), [readiness](../../transition/M02_TRANSITION_READINESS.md), [M03 closeout](../../M03_CLOSEOUT.md), [subsequent role confirmation](../M04.01/DESIGN.md) | M02 transition and M03/RG2 stock signoffs were confirmed by the requester, including the five roles. No earlier approval covers this new stock command. |
| [Supplier verification](../M04.01/VERIFICATION.md), [PO verification](../M04.02/VERIFICATION.md), [PO service](../../../apps/api/src/purchase-orders/service.ts), [schema](../../../packages/database/fixtures/migrations/20261222000200_purchase_orders/migration.sql) | Active branch supplier links, approved snapshots, versioning, release quantities, ordering and history are implemented locally. Both items remain IN_REVIEW. No merge or release assumed. Migration 32 is the upgrade baseline. |
| [PO arithmetic](../../../apps/api/src/purchase-orders/model.ts), [PO screen](../../../apps/business-web/app/(owner-auth)/workspaces/purchase-orders/review.tsx) | Remaining currently subtracts cancellations alone. Revision and cancellation know nothing about posted receipts. Guard these transitions under the same PO lock and show receiving progress on this specific screen. |
| [Ledger](../../../apps/api/src/inventory/ledger.ts), [quarantine design](../M03.07/DESIGN.md), [adjustment commands](../../../apps/api/src/inventory/adjustments.ts), [source reader](../../../apps/api/src/inventory/adjustment-sources.ts), [local bindings](../../../scripts/local/policies.mjs) | Existing typed RECEIPT movement, stock reconciliation, DAMAGED_INBOUND, quantity limits, inspection source and checker rules must be reused. Local inspected sources are currently empty. A manual receipt cannot serve as a GRN. |
| [Feature trace](../../product/FEATURE_TRACEABILITY.csv), [UX contract](../../product/PROACTIVE_OPERATIONS_AND_UX.md), [ADS](../../design/DESIGN_SYSTEM.md), [amendment](../../design/PRODUCT_UX_AMENDMENT.md), [UI rules](../../design/CODEX_UI_INSTRUCTIONS.md), [mobile shell](../../../apps/business-mobile/app/index.tsx) | Goods receipts is a planned Operations destination. Target the existing authenticated responsive web app on phones, tablets and desktops. A scanner that emits keyboard input and manual entry require no new camera library, provider, or native sign-in flow. |

Only stock-tracked goods with configured units, active approved PO lines, an authorized branch and eligible stock locations qualify. An entitlement must enable both receipt reads and writes independently of UI visibility. Use synthetic Tenant A/B only. No services, serialized or regulated flows, multi-currency accounting, automatic overreceipt, write-off, supplier payment, credit, claim settlement, purchasing return, bill matching or financial posting. A supplier lot **reference** is trace text, without lot valuation, regulated tracking or expiry automation. G-02 and G-03 boundaries remain intact.

## 2. Workflow and owner decisions

**Receiving owner.** Open Operations → Goods receipts, or Receive goods from an eligible PO. Choose the order once. Show PO number, supplier, authorized branch, approved revision, delivery date, ordered, cancelled, received, open quantity, unit, cost coverage and previous GRNs. Preselect the only eligible destination if unambiguous. Otherwise require selection. Never default a delivered quantity to the entire outstanding amount.

1. Enter a stable supplier delivery reference. Add supplier invoice reference, lot reference and a private inspection note as applicable. Scan a SKU or barcode into a labelled keyboard input or search the outstanding PO lines. Match exactly within the tenant and order. No match, ambiguous barcode or completed line requires a visible correction. Repeated scans focus the existing row. They never increase quantity or submit.
2. Enter delivered quantity and explicitly choose Accept all for that row or open Inspect. Record damaged and other rejected amounts separately. Show the calculated good quantity, discrepancy reason, physical isolation instruction and projected outstanding quantity. No preselected acceptance. Confirm each line. The owner can remove an unposted line, cancel the draft after confirmation or review again. Losing access clears draft data.
3. Review the destination, supplier reference, accepted stock increase, isolated units and balance due in **units**. Confirm once. Disable duplicate submission. An offline draft cannot post. On timeout preserve the unchanged request and key in memory for retry. After reload look up the delivery reference before trying again. On conflict refresh and re-inspect affected lines. Never silently reapply a stale count.
4. Return a numbered, printable goods receipt note (GRN) with the receiving actor, time, PO version, destination, per-line disposition, discrepancies, receipt movement links, quarantine review links and remaining quantities. Show a link back to the PO and previous GRNs. No supplier contact, bank field or internal review note on the printable copy. Show actual server state after commit.
5. For exceptions, visibly separate **Isolated · awaiting review** from **Quarantine posted**. A distinct authorized stock checker uses the existing M03.07 review surface. Recheck assignment, unit, ceiling, maker separation and current evidence at decision time. Approval posts the non-sellable lot exactly once. Rejection, withdrawal or stale review leaves the discrepancy unresolved and the goods non-sellable. Show the reason and link to the existing authorized re-review path. No automatic restock, payment, replacement or reopening of the PO.

**Proposed missing-checker rule.** If an exception cannot be routed to a qualified checker, keep that inspection unposted and tell the owner which branch needs a reviewer. Do not partially save the good lines, manufacture an approval or bypass the existing quantity policy. A clean delivery does not require this exception review. The local single-owner PO approval setting confers no quarantine approval rights.

**UX states.** Preserve Sidebar v1.0, tokens, typography and shared workspace controls. Show loading, no eligible order, missing location, no matches, blocked branch, stale policy, invalid quantities, duplicate delivery and recoverable failure inline. Show one primary action per step. Desktop uses line rows and review totals. Mobile uses stacked line cards, a visible scan field and reachable confirmation controls. Announce scan results and errors, restore focus to the affected line, support Tab, Enter and Escape without unintended posting, visible focus, AA contrast, zoom, reduced motion and reflow. Keep scanner input, evidence and sensitive data out of URLs, telemetry and browser storage.

## 3. Accounting for physical quantities

For each PO variant use exact decimals in its approved unit. All values are nonnegative. Received must be positive per submitted row. A single submission contains at most one row per PO variant and one destination. Split shipments have distinct delivery references. Reject unsupported unit conversions, excess precision, duplicate rows and one-piece violations.

| Invariant | Required outcome |
| --- | --- |
| received = accepted + rejected + damaged | The three quantities are disjoint. Rejected means other defective goods physically retained for isolation. Damaged is never counted again inside rejected. A short shipment stays outstanding. |
| isolated = rejected + damaged | Require a reason and private evidence note for exceptions. A receipt line may produce separate DAMAGED and DEFECTIVE inspected sources. Each source has at most one effective quarantine entry. Pending isolation plus posted quarantine is a breakdown of that same exception quantity. |
| open = ordered − cancelled − sum(posted received) | Sum by tenant, PO and variant across compatible versions. Never subtract quarantine a second time. No unapproved overreceipt or negative open amount. Compare each row under lock. |
| sellable delta = accepted | No movement for zero accepted. Use ledger on-hand and availability rules, retaining reservations and allocations. Quarantine, review and replay never increase availability. One-piece checks include pending physical custody. |
| physical completion and discrepancy resolution are independent | PARTIALLY_RECEIVED while any eligible units remain, RECEIVED when all ordered units arrived, CLOSED for final authorized short closure. Never infer supplier settlement. Defects remain visible after physical completion. |

**SC-05 acceptance example** with no starting stock, reservations, allocations or cancellations

| Step | Received to date | Accepted to date | Isolated pending | Posted quarantine | Sellable increase | Backorder |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Approved PO for ten | 0 | 0 | 0 | 0 | 0 | 10 |
| GRN 1 receives six, one damaged | 6 | 5 | 1 | 0 | 5 | 4 |
| Independent checker confirms damaged intake | 6 | 5 | 0 | 1 | 5 | 4 |
| GRN 2 receives four intact | 10 | 9 | 0 | 1 | 9 | 0 |
| Replay either GRN or checker decision | 10 | 9 | 0 | 1 | 9 | 0 |

Also verify the second delivery before checker confirmation. The result after review is identical. Never add a replacement allowance implicitly. A delivery entirely rejected for defects consumes the physically delivered quantity, creates no sellable movement and records an outstanding supplier discrepancy. A refused shipment that was never received into custody is outside this posting path.

**PO compatibility.** Keep the existing purchase order status enum, approved terms and versions intact. Add an authoritative receiving progress query linked to the PO and display it alongside commercial status. A PO is receivable only when its current terms are APPROVED or PARTIALLY_CLOSED with an approved ancestor and positive open quantity. Compute current PO remaining and close bounds from posted receipts plus cancellations. Close-all releases only outstanding units. Reject revision and cancellation once any receipt posts. Preserve historical document quantities as of the selected version. Lock against simultaneous PO revision, cancellation and closure. Preserve the original quoted total and never classify it as a payable.

## 4. Proposed storage and transaction

Use one additive PostgreSQL fixture migration after 20261222000200_purchase_orders, matching Prisma models and a rehearsed migration digest. No backfill or conversion of past manual movements. Existing POs start with zero linked receipts. UUID fields and references are non-null unless marked optional.

| Record | Columns and integrity |
| --- | --- |
| goods_receipts | tenant_id, id, order_id, branch_id, supplier_id, location_id, member_id, user_id, event_id and correlation_id UUID. number bigint positive and tenant-unique. po_version and receipt_sequence positive integers. posted_at timestamptz. currency varchar(3), exponent smallint 0–6. delivery_key, key_digest and fingerprint keyed digests. evidence bytea sealed per tenant and GRN with delivery, optional invoice and notes. PK (tenant_id,id). Unique (tenant_id,order_id,receipt_sequence), (tenant_id,supplier_id,delivery_key), (tenant_id,key_digest) and (tenant_id,event_id). |
| receipt_lines | tenant_id, id, receipt_id, order_id, variant_id, branch_id, location_id, nullable movement_id UUID. po_version and line position integers. SKU, unit and scale snapshots. received, accepted, rejected and damaged numeric(24,8). unit_cost_minor bigint nonnegative copied from approved PO. Optional sealed lot reference and discrepancy evidence. PK (tenant_id,id), unique (tenant_id,receipt_id,variant_id) and unique linked movement. Quantity equality, precision, nonnegative and accepted-positive iff movement-present checks. |
| Receipt inspection sources | For each nonzero failure bucket derive one stable inspected source ID tied to receipt line and condition. Store the source-to-adjustment link with tenant, branch, position, line, quantity, condition, source and initial adjustment ID in an append-only receipt_dispositions row. Unique line plus condition and unique tenant plus source. Read current review and lot state from Inventory by this source, including linked replacement history. Never create another quarantine balance. |

Add only necessary composite unique targets. FK receipt to (tenant,order,version), (tenant,order,branch,supplier), (tenant,branch,location), (tenant,member,user) and scoped outbox. Bind each line to its header including order, version and destination, to (tenant,order,version,variant) in po_lines and to (tenant,branch,location,variant,movement). Bind disposition to the same scoped line and Inventory adjustment. Restrict deletes and updates. Deferred checks verify totals, movement direction, quantity, reference and evidence links at commit. Enforce immutability by triggers. Index tenant/branch/posted time/id for keyset history, tenant/order/variant for totals, tenant/order/sequence for contention and tenant/source for review. No unconstrained client-calculated projection.

**Command boundary**

1. Use the established session, CSRF, workspace revision and tenant authority lock. Verify the receipt flag, active tenant, verified elevated owner, branch scope and inventory grants. Look up a scoped replay before rejecting a consumed version. Bind the key to actor, target, normalized full payload and preconditions. Identical replay returns the original immutable result after fresh authorization. Changed intent conflicts. A new key for the same supplier delivery cannot create a second GRN.
2. Lock the tenant and current PO head in the existing purchasing lock order. Validate approved source, version, receipt sequence, branch, supplier, destination, active stock variants and configured units. Lock positions in stable variant/location order, then recompute open quantities, quarantine and pending inspections. Reuse stock reconciliation, pending-damage, count and one-piece guards. Avoid a separate preflight read as write authority.
3. Allocate the GRN number under the tenant lock. Use a Purchasing-owned service and Inventory-owned methods accepting the **same** SQL transaction. Pass trusted, preallocated line IDs to the ledger. Follow the existing reserved posting convention with a server-only GRN/ reference and prohibit spoofing or standalone reversal through manual entry. Keep the published movement source enum compatible. Only Inventory writes movements, balances, adjustment commands and quarantine lots.
4. For exceptions, expose immutable inspected sources transactionally to M03.07 through a scoped internal reader. Factor its submit logic into a transaction-aware method, preserving maker, checker, threshold, duplicate, audit and policy checks. Do not call another HTTP endpoint or start a nested transaction. Revalidate the same source during later review. Pending isolated quantities must be included in unique-piece custody and source reuse checks, including after a rejected review. Do not reuse fixture-only inspected arrays as production authority.
5. Persist the GRN, lines, disposition links, immutable actor evidence and one purchasing.goods_received v1 outbox event atomically with the Inventory commands and their existing events. Any failure rolls back all rows, stock, PO progress and events. Reads after commit are authoritative. Signed BullMQ verification checks the committed event against the GRN and stock links. Inbox dedupe makes replay harmless. No worker accepts goods, approves adjustments or posts stock.

Never edit a GRN or reopen quantities through a manual adjustment. Link existing authorized correction evidence to its source. Block unsupported GRN reversal, supplier return or financial adjustment and route to documented review. No autonomous reversal endpoint.

## 5. Typed private API

Proposed routes under /api/v1. Add only these operations and DTOs in packages/api-contracts/openapi.json and regenerate packages/api-contracts/src/index.ts and packages/api-client/src/index.ts. Browser cookie and X-Workspace-Context-Version required. Responses use private, no-store caching. No tenant, actor, role, cost, movement ID or policy override accepted in an input. UUID means canonical lower-case UUID. Quantity means a nonnegative decimal string with at most 16 whole and 8 fractional digits, additionally bounded by unit scale. No floats or exponent notation. Closed objects reject extra keys.

| Method and path | Inputs | Successful body |
| --- | --- | --- |
| GET /goods-receipts/orders | Optional q up to 120 characters, limit 1–50 default 25, cursor | 200 page of eligible order summaries with orderId, number, supplierName, branchName, expectedDate and progress |
| GET /goods-receipts/orders/{orderId} | Authorized PO UUID | 200 ReceivingOrder with ETag for current order version and receipt sequence. Also support read-only completed progress for PO drill-down. |
| GET /goods-receipts | Optional orderId, cursor and limit as above | 200 page of ReceiptSummary, newest first |
| GET /goods-receipts/{receiptId} | Authorized GRN UUID | 200 ReceiptDetail with linked PO, stock movements, discrepancy and current review states |
| POST /goods-receipts | ReceiptInput, Idempotency-Key, X-CSRF-Token, If-Match from ReceivingOrder | 201 ReceiptResult on commit or exact replay. No public write route. |

Use scoped signed opaque cursors bound to principal, tenant, permitted branches, revision, query and sort. Pages are {items,nextCursor} with a nullable cursor. ETag is a quoted pair of positive PO version and nonnegative posted receipt count, for example `"2-0"`. Require both to match inside the transaction. PO closure uses the existing PO version plus a fresh receipt-aware remaining check.

- **ReceivingOrder** has orderId, number, supplierName, branchName, expectedDate, poVersion, receiptSequence, progress, locations[{id,name}], currency, exponent and lines[{variantId,sku,label,barcode|null,unit,scale,ordered,cancelled,received,accepted,rejected,damaged,open,unitCostMinor}]. Progress values are OPEN, PARTIALLY_RECEIVED, RECEIVED and CLOSED. Unit cost is a minor-unit string, never a client override.
- **ReceiptInput** requires orderId, locationId, deliveryReference (1–80 trimmed characters) and lines (1–50). Optional invoiceReference (1–80). Each line requires variantId, received, accepted, rejected and damaged. Optional lotReference up to 80 and inspectionNote up to 500. Require a nonblank inspectionNote for any rejected or damaged amount. Normalize reference case, whitespace and Unicode before tenant/supplier duplicate checks. Reject controls, external URLs as evidence and unsupported files. Store textual supplier evidence only in this proposal.
- **ReceiptSummary** has id, number, orderId, orderNumber, branchName, supplierName, postedAt, progressAtPost and hasDiscrepancy. **ReceiptResult** adds poVersion, receiptSequence, locationId and lines[{id,variantId,received,accepted,rejected,damaged,openAfter,movementId|null,inspectionSourceIds[]}]. Return the original snapshot on replay. **ReceiptDetail** adds actorMembershipId, currency, exponent, supplier references, label and unit snapshots, line unitCostMinor, lotReference, inspectionNote and dispositions[{sourceId,condition,quantity,adjustmentId,state,quarantineId|null}]. Never expose a foreign record through drill-down.
- **Example** with authorized synthetic IDs, Idempotency-Key and If-Match `"2-0"`

```json
{
  "orderId": "00000000-0000-4000-8000-000000000001",
  "locationId": "00000000-0000-4000-8000-000000000002",
  "deliveryReference": "DEL-001",
  "invoiceReference": "SUP-01",
  "lines": [{
    "variantId": "00000000-0000-4000-8000-000000000003",
    "received": "6",
    "accepted": "5",
    "rejected": "0",
    "damaged": "1",
    "lotReference": "LOT-A",
    "inspectionNote": "One crushed unit isolated at inspection."
  }]
}
```

Next delivery uses DEL-002, a new key and the returned fresh order tag. Four accepted units complete physical receipt. Five units would exceed the remaining four. The server does not accept an overreceipt flag.

Shared {code,message,details,requestId} errors. 400 malformed keys, selectors, cursor or precondition. 401 expired identity. 403 insufficient privileges or CSRF. 404 invisible resource. 409 stale version, duplicate source, changed key intent, blocked PO, missing authorized checker, excess receipt or stock mismatch. 422 invalid line, scale, inspection note or quantity identity. 429 throttled. 503 transient failure or missing required dependency. Return only safe field and line identifiers. Never expose raw supplier evidence or foreign identifiers in errors.

## 6. Security and data handling

| Actor | Granted scope | Denied |
| --- | --- | --- |
| Elevated verified owner with explicit synthetic receipt policy | Read and post for eligible workspace positions, view costs, private evidence and print GRN | Foreign workspaces, inactive locations, unauthorized positions, self-approval, overriding unit costs or prior history |
| Authorized independent stock checker | Existing M03.07 branch-assigned inspection review and decision within quantity ceiling | GRN creation, unrelated branches, supplier evidence and costs, self-review |
| Other staff, cashier, standard owner, expired/revoked session | No new grants | Navigation, deep links, reads, creation and private fields |
| Verification worker | Signed scoped event reference and inbox only | Posting, approval and financial actions |

Recheck membership, entitlement and position on all commands, reads, replay and print. Keep evidence sealed with existing purpose-specific keys and tenant/receipt/line context. No browser secrets, external messaging, file upload, webhook or supplier authentication. Audit branch, actor, outcome, versions, GRN, movement and adjustment IDs with redacted telemetry. Do not log notes, invoice references, costs, session cookies, keys, scan payload or full request body.

## 7. Verification plan after approval

These are the planned checks at design approval. [Verification](VERIFICATION.md) records the executed subset, findings and remaining gaps.

| ID | Test and fixture | Required observation |
| --- | --- | --- |
| GR03-01 | Arithmetic and closed-schema cases, 0–8 quantity decimals, currency exponents 0/2/3, one-piece SKU | Reject negative, fractional excess, duplicate variants, zero delivered, mismatched splits, unknown properties, cost overrides. Preserve exact PO unit cost. No valuation formula. |
| GR03-02 | Real PostgreSQL HTTP SC-05 and one all-rejected delivery | Assert every row of the example, second-before-review ordering, discrepancy and backorder visibility, no pre-acceptance stock, one quarantine entry per source and zero sellable for rejected-only goods. |
| GR03-03 | Concurrent same/different keys, simultaneous last units, edit/close/cancel versus receipt | One response identity for identical replay. One credit per delivery. No overreceipt, duplicated movement, duplicate approval or negative open quantity. Two tenants may use the same reference. |
| GR03-04 | Tenant B, wrong branch, wrong location, inactive SKU, absent checker, self-review, revoked owner, stale tags, API mass assignment | Deny list/detail, source, mutation, cursor and evidence leakage. No stock mutation on denied decisions. Block raw manual GRN references and unsupported reversals. |
| GR03-05 | Inject failure after first movement, before adjustment and at outbox insert. Simulate response loss, expired leases, stale generation, Redis outage and exhausted retry | Entire transaction rolls back or one committed GRN is recoverable. Inbox once, bounded dead letter, no worker-created stock. |
| GR03-06 | Upgrade populated schema 32 including PO revisions and previous stock, repeat deploy, schema drift, query plans | Preserve all prior rows. Validate indexes, FKs, triggers, redacted telemetry and migration digest. Measure small and 50-line cases plus same-PO contention. |
| GR03-07 | Connected browser with two roles, scan input and manual fallback, print, retry and historical drill-down | No accidental post or double scan. Test 320/390/430/768/1280/1440 and relevant 1920 widths, focus, labels, keyboard, reflow, reduced motion and contrast. Capture screenshots. Physical scanner and merchant timing need separate evidence. |

```powershell
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
pnpm.cmd --filter @businessos/database db:validate
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd exec eslint tests/goods-receipts --max-warnings 0
node --test --test-concurrency=1 tests/goods-receipts/*.test.mjs
node --test --test-concurrency=1 tests/purchase-orders/native.test.mjs tests/suppliers/native.test.mjs tests/inventory/native.test.mjs tests/adjustments/quarantine.test.mjs tests/stock-monitor/worker.test.mjs tests/contracts/http.test.mjs tests/security/http.test.mjs
node scripts/release/sast.mjs
node scripts/security/scan-secrets.mjs
pnpm.cmd audit --audit-level high
git diff --check
```

Set the existing local Playwright, OpenSSL and Gitleaks paths as in [M04.02 verification](../M04.02/VERIFICATION.md). Require browser execution without a skip. Use disposable PostgreSQL and Redis. After a successful upgrade rehearsal record the exact digest and run release preflight against the actual base. Record command outcomes, failures, environment, p95 only if measured, sample sizes, query plans, accessibility gaps and independent review evidence separately.

## 8. Operations and rollback

Use an explicit synthetic receipt policy and BUSINESSOS_GOODS_RECEIPTS_FIXTURE_UI guard, with the supplier, PO, stock, adjustment and audit dependencies present. No hosted registration. Proposed bounds mirror the local PO service with 120 calls per actor/tenant per minute, keyset reads and 2/3/5 second lock/statement/transaction ceilings subject to the 50-line rehearsal. No production SLA. Common case is one delivery at one location with multiple lines. Rehearse 50 competing final-unit attempts and a separate tenant performing unrelated work. Measure blocking, failures and index usage. Avoid unbounded per-line reads and review starvation under the existing tenant lock.

Alert on unreconciled GRNs, duplicate movement links, negative open quantities, stuck isolated goods, lock contention, spikes in 409/429/503, oldest unverified event and dead letters. Use signed references, bounded polling, existing lease retry and inbox pattern. Monitor storage from append-only lines, audit and encrypted notes. Do not invent a bill estimate.

If drift occurs, stop receipt writes and preserve evidence. Reconcile each GRN to its approval, effective release quantities, movement chain, quarantine source and adjustment decisions. Check that pending and posted stock are disjoint. Only an authorized operator can replay a verified delivery job. Disable UI entry and drain workers. **Keep receipt-aware PO and inventory guards installed while any GRN exists.** A blind return to M04.02 could permit double receipt or close delivered quantities. Do not drop tables, reverse quantities automatically or delete audit evidence. Restore matched database, sealing keys and queue state in isolation. Reconcile tenant totals, replay keys, approval links and pending reviews before reopening. Prefer a forward repair.

## 9. Decision and stop record

| State | Decision and owner |
| --- | --- |
| CONFIRMED | [Blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) §§6.4 and SC-05, PUR-002, INV-AC3. Accepted stock only, no implicit overreceipt or early closure. M03.07 independent review remains mandatory. |
| CONFIRMED | [ADR-024](../../adr/ADR-024.md) and G-18 apply only within existing tooling. [M03.07](../M03.07/DESIGN.md) and [M04.02](../M04.02/DESIGN.md) govern the interfaces being extended. No new provider or technology decision. |
| APPROVED · requester, synthetic only | Synthetic owner receipt grants, browser scanner and manual fallback, one destination and stable delivery reference per GRN, raw lot and sealed documentary references, atomic stock credit and isolation request, independent confirmation of quarantine, no implicit replacement and receipt-aware short closure. |
| BLOCKED beyond this scope | Product and Domain own G-02/G-15 regulated, lot-controlled or service semantics. Finance and Product own G-03 valuation. Product owns G-04 live exception policy. Legal/Finance own G-06/G-17 statutory behavior. G-16 external validation remains pending. New camera SDK or native auth requires separate architecture review. No such expansion requested. |
| BLOCKED for merge/release | Separate inventory-concurrency and security review, human merge authorization and M04 RG2 domain evidence required. Existing dependency audit findings in M04.02 remain release issues. No PR, independent reviewer or live signoff claimed. |

The design stop was satisfied by the recorded M04.03 approval. Do not execute M04.04.

## BC-05 and BC-06 goods receipt update

23 December 2026 IST · **PROPOSED · BLOCKED pending explicit design approval** · M04.03 / PUR-002 / INV-AC3 / SC-05 / PROD-034-F / B04 and B10

[Updated prompt §1A and Phase A](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.03.md) · [Carton receipt](../../product/BARCODE_FLOW_PLAN.md#bc-05) · [Accepted-unit labels](../../product/BARCODE_FLOW_PLAN.md#bc-06) · [Screen plan](../../design/SCREEN_PLAN.md#barcode-interactions-for-design-review) · [Existing evidence](VERIFICATION.md)

### Confirmed baseline

At 5f3c4ad with prior local barcode work, the live item remains IN_REVIEW for the original synthetic receipt. [BC-04 approval](../M04.02/APPROVAL.md) excludes receipt posting and unit labels. The [catalog lookup](../M03.03/VERIFICATION.md), [variant code registry](../M03.02/VERIFICATION.md) and [carton plan](../M04.02/VERIFICATION.md) exist locally. No change to the original approvals, roadmap, gates or tracker.

- [Inspection](../../../apps/business-web/app/%28owner-auth%29/workspaces/goods-receipts/inspection.tsx) already selects a PO line by SKU or barcode. Repeated input focuses that line. The [receipt service](../../../apps/api/src/goods-receipts/service.ts) protects the command key, supplier delivery reference, PO version and receipt sequence. The [migration](../../../packages/database/fixtures/migrations/20261222000300_goods_receipts/migration.sql) records movements and discrepancies without carton identity. A second key and different delivery reference cannot identify the same box today.
- The [PO carton reader](../../../apps/api/src/purchase-orders/cartons.ts) pauses all boxes sharing a variant with a manual receipt. A confirmed carton link must distinguish that box from unrelated open boxes. Preserve this fail-closed behavior for unlinked deliveries. Reuse the [receipt permission checks](../../../apps/api/src/goods-receipts/read.ts) and existing PO, catalog, stock and supplier bill owners.

### BC-05 · One inspection and one posting path

1. The authorized receiving Owner opens [Goods receipts](../../../apps/business-web/app/%28owner-auth%29/workspaces/goods-receipts/receipts.tsx). Offer **Scan carton**, **Find PO** and manual line entry. Keep supplier, branch, allowed destination and PO progress visible. No printer or scanner is required. A scan only opens a preview or resumes the authorized posted GRN.
2. Resolve an exact AMB- label against the current PO plan. A supplier box reference must have a unique saved supplier mapping. Require narrowing by supplier or PO when ambiguous. Never select the first match or interpret a product code, arbitrary URL or unapproved encoded payload as a packing list. For an unknown or unreadable label, retain the manual path. A posted, retired or mismatched box cannot be submitted as a fresh scan. Recheck the applied reference before confirming a preassigned carton.
3. For unplanned goods use the existing manual PO and SKU flow. Optionally assign an internal identity at the dock to a new box against the selected open PO lines. An assignment reserves the code only. Reuse existing label rendering and the PO owner's identity rules. A carton created at the dock does not amend approved PO terms or silently consume a planned assignment. Retain the no-label manual command. Receivers explicitly confirm each box and use a stable distinct delivery reference per physical receipt under the existing supplier duplicate guard.
4. Display expected, ordered, open, observed, accepted, damaged and rejected quantities per variant and unit. Show authorized INR PO unit cost and expected extensions using exact line precision and existing minor-unit rounding. Separate declared supplier amounts from approved PO amounts. Display unavailable information explicitly. BC-04 stores intended quantities and references without independent supplier prices. Never present PO cost as a supplier declaration. Reject forged totals and price overrides. Route differences to existing [supplier bill review](../../../apps/api/src/supplier-bills/service.ts) using the GRN. No bill or payable created by scanning.
5. Require explicit inspection and **Confirm receipt**. Reject inactive or unknown variants, wrong destination, excess over the remaining PO, duplicate lines and invalid precision. Flag contents that differ from the plan and require a discrepancy explanation. A partial box closes that physical identity once. Leave unreceived PO quantities open for another box. Require received = accepted + damaged + rejected per line. Post only accepted stock and preserve the existing isolation evidence and independent quarantine review.
6. On success show the original GRN, quantities outstanding, exceptions and next authorized action. A rescan opens the same receipt even after the order closes. Same-key retries must match their original fingerprint. A different key for the same posted carton returns the existing authorized result with clear already-posted feedback. A conflicting submission cannot overwrite that inspection or claim a second success for different contents.

### BC-06 · Accepted units on the posted note

- Extend the [posted GRN](../../../apps/business-web/app/%28owner-auth%29/workspaces/goods-receipts/note.tsx) with accepted, confirmed labelled, pending and remaining quantities by immutable receipt line and variant, plus last print outcome. Only discrete EA lines with scale zero qualify for unit-copy suggestions. Exclude damaged, rejected, quarantined and unreceived units. Preserve the standard GRN print action. No per-piece serialization, conversion or cost on labels.
- Reuse an active verified manufacturer or internal variant barcode after exact sample validation against the variant. Confirm existing labels separately from requesting print copies. When a code is missing, flag it on the receiving task and let an authorized editor use the existing BC-01 catalog workflow. Reload and verify the saved mapping. No automatic variant creation, new grant or automatic overwrite. Other receipt work can continue.
- Print only outstanding accepted units by default. Persist a batch before opening the local print dialog. Confirm applied count and sample explicitly. An unknown outcome remains pending until reconciled. After partial failure release only the confirmed shortfall for another attempt. Require a reason for replacement copies. Replacements never increase the labelled total. Revalidate current label identity and permissions on issue and confirmation. Never replay receipt posting to recover labels.

### Proposed API, storage and failure handling

Keep all published shapes intact. Use additive typed operations under /api/v1/goods-receipts in the [controller](../../../apps/api/src/goods-receipts/controller.ts), [OpenAPI](../../../packages/api-contracts/openapi.json), generated contracts and client. Preserve the original manual POST, lookup and note routes.

| Proposed operation | Request and result |
| --- | --- |
| GET /cartons/lookup | Exact bounded code and optional orderId, scoped to current authority. Return a discriminated preview with carton ID, current PO version and sequence, authorized lines and locations, or the posted receipt ID. Preserve leading zeroes. No writes. |
| POST /orders/{orderId}/cartons | Optional unplanned box assignment with destination and intended variant quantities. Return stable carton ID and code on replay. No stock effect. |
| POST /cartons/{cartonId}/receive | Existing receipt fields plus checked label, source and discrepancy evidence. Revalidate under lock and return the authoritative GRN result or the prior authorized receipt. No client cost authority. |
| GET /{receiptId}/labels | Return scoped line IDs, variant identity, eligible code state, exact quantities and latest batch outcome. |
| POST /{receiptId}/labels | Line ID, action (flag missing, confirm existing, issue or replace), bounded quantity, sample or reason as applicable. Return recorded action ID and counts. |
| POST /{receiptId}/labels/{batchId}/confirm | Record applied count, verified sample, outcome and failure reason as applicable. Return reconciled counts. |

- Derive tenant and actor from authenticated workspace context. Check active receipt entitlement, branch, location and make grants on every affected position before disclosing carton contents, costs or posted results. Never use general catalog access as receipt authority. Preserve current session revision, CSRF, request key, If-Match and rate limits. Closed input, 400/422 invalid, 401/403 denied, neutral 404 for unavailable records, 409 stale or conflicting, 429 throttled and 503 unavailable. Keep sensitive references and discrepancy evidence sealed. No raw labels or prices in logs, telemetry or queue payloads.
- Proposed additive PostgreSQL/Prisma migration with composite tenant FKs for carton assignments, immutable carton-to-GRN links and receipt line label batches and outcomes. Enforce one claim per tenant and carton and one link per GRN. Bind planned assignments to the actual PO, branch, variant and version. Index tenant/order, supplier reference, carton and receipt line lookups. Scope command keys and fingerprints to the actor and action. No guessed links or historic backfill. Respect existing 50-line bounds and numeric(24,8) scale.
- Reuse the PO lock and current receipt transaction. Recheck the unique carton claim **after** waiting for the lock and before rejecting an old receipt sequence. Only a new claim may write the GRN, linked lines, custody evidence, accepted movements and existing purchasing.goods_received outbox event. Roll back all on failure. Keep existing worker checks, deduplication and recovery. Label actions lock receipt lines separately, reserve pending copies and prevent concurrent over-issue. No external printing during a transaction.
- Limit cross-module work to the receipt linkage required for the PO carton availability read. For example, posting A leaves B usable when it still fits the open PO. Unlinked receipts still pause overlapping boxes. Reuse the existing catalog editor, variant registry and billing review. No changes to supplier bill calculations, PO commercial terms, POS, fulfilment or unrelated prompts.
- Reuse ADS controls, responsive panels, status and alert regions. Preserve drafts on recoverable errors and clear data on access change. Disable posting while offline, pending or stale. Ignore superseded responses. Separate Enter in scanner fields from confirmation, restore focus, and support keyboard, reduced motion, mobile reflow and retry.

### Planned checks and recovery

| Case | Required observable evidence after approval |
| --- | --- |
| GR03-BC05-A | Synthetic 12 small and 8 large at ₹100 and ₹125. A expects 10 and 4 worth ₹1,500. Accept 10 and 3, isolate one large. Verify 13 sellable units and B still open for 2 and 4. Match supplier, internal and manual paths with no lookup postings. |
| GR03-BC05-B | Race two receivers and different command keys, replay after lost response, change delivery reference, stale PO, wrong or inactive label, unreadable input, foreign tenant, revoked location, forged cost, overage, partial receipt and rollback fault. Assert one GRN and one movement set per physical box. |
| GR03-BC06-A | Confirm existing small labels and print three large labels only. Verify missing code, concurrent assignment, denied editor, wrong sample, uncertain print, partial success, replacement reason and unchanged stock, invoice and GRN counts. |
| Regression | Run [goods receipt tests](../../../tests/goods-receipts/), [PO compatibility tests](../../../tests/purchase-orders/) and [bill regression](../../../tests/supplier-bills/) including SC-05 6 + 4 with one damaged. Check migration twice, contract compatibility, builds, lint, types, security, concurrency, outbox recovery, bounded query plans, responsive Chromium screenshots and observed timings. Separate simulated input from hardware evidence. |

**Rollback.** Pause label issuance and carton claims separately. Resolve uncertain keys against stored results, reconcile PO remainder, GRN dispositions, stock and outbox links, isolate questionable labels and preserve all mappings, batches and history. Resume the original manual path only after excluding already received boxes. No destructive downgrade or second receipt for a label error.

**Decision.** The original M04.03 approval applies to its earlier design. The updated prompt requires separate explicit approval for BC-05 and BC-06 before implementation. BC-06 depends on BC-05. Retain ADR-024, G-18, G-04 and the original release boundaries. No new provider, live policy, camera library, supplier payload format or launch approval is implied. Independent Security and Inventory Engineering review and human authorization remain mandatory before merge. No M04.04 execution.
