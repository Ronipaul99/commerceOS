# M04.10 · Social bookings, expiry and order handoff

**Phase A · BLOCKED pending explicit design approval · 23 December 2026 IST**  
047/123 · HIGH · SOC-002, INV-003 · SOC-AC1/2, INV-AC1/2, SC-02 · PROD-034 · B05, B01, B03

**Decision requested.** Approve the synthetic booking workflow below, including one Inventory allocation reference per converted hold, local recording of an optional INR payment request, and a restricted test destination for demonstrating conversion. A real destination requires M05.01–03. No production enablement, payment verification or new staff grants are requested. Approval of this design does not sign off M04 or RG2.

## 1. Scope and repository findings

[Supplied prompt](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.10.md) and [canonical work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M04/M04.10.md) agree with the [work item row](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEMS.csv), [roadmap](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/ENGINEERING_EXECUTION_ROADMAP.md), [Master Blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) §§0.2, 23 and SC-02, [feature trace](../../product/FEATURE_TRACEABILITY.csv) and [M04 gate](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MILESTONE_GATES.md). Follow the [high-risk standard](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/UNIFIED_PROMPT_STANDARD.md).

Inspected the shared checkout at c2a68f8 with existing changes. [M02 readiness](../../transition/M02_TRANSITION_READINESS.md), [RG1 confirmation](../M03.01/VERIFICATION.md), [M03 closeout](../../M03_CLOSEOUT.md) and subsequent role confirmation in the conversation establish the earlier review context. [M04.09](../M04.09/VERIFICATION.md) is present locally and IN_REVIEW, with independent stock and security review outstanding. [Tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv) remains unchanged. No earlier signoff covers this design.

| Current evidence | Proposed M04.10 change |
| --- | --- |
| [Session hold](../../../apps/api/src/social-sessions/service.ts) already creates one timed SOCIAL reservation using the HOLD event UUID as source. [Migration 39](../../../packages/database/fixtures/migrations/20261223000500_social_sessions/migration.sql) binds the original customer, queue line, salesperson and reservation immutably. | Attach the booking to this exact action in the same transaction. Add a booking view to the session timeline and Sell → Social bookings. No re-entry and no second hold. |
| [Inventory finish](../../../apps/api/src/inventory/reservations.ts) calls [existingLine](../../../apps/api/src/inventory/reservation-access.ts) without an actor on internal consumption. The dynamic session source currently resolves for owner access only. [Local policy](../../../scripts/local/policies.mjs) denies internal workflow authorization. | Resolve an internally authorized booking source only after verifying the trusted transaction binding. Keep other callers denied. Preserve normal configured reservation lines and direct owner cancellation. |
| [M03.06 design](../M03.06/DESIGN.md) represents an outstanding allocation with a unique line ID on a consumed reservation. [Prisma](../../../packages/database/fixtures/schema.prisma) has no sales orders or verified collections. | Use that same allocation representation for synthetic proof. Fail closed without a trusted destination. Never create a substitute order or report a paid sale. |

Hypothesis for Tenant A/B only. An elevated owner hosting a live sale wants to reserve one exact SKU quantity, retain sales credit and finish the booking before expiry, including after the session closes. Supported stock is active, configured and sellable at the session's original branch and location. Exclude non-stock items, split conversion, TTL extensions, reassignments, backorders, other currencies, communications, provider calls, tax decisions and M05 order creation.

## 2. Daily workflow and recovery

1. Continue through **Sell → Live sessions**. Choose the queued SKU and existing customer, confirm quantity and credit, then **Place hold**. Keep the original idempotency key on an uncertain response. Show the existing M04.09 receipt and a direct **View booking** action. No duplicate creation form.
2. In **Sell → Social bookings**, default to active holds for the chosen eligible branch ordered by deadline. Show the customer, SKU, quantity and unit, salesperson, session, absolute local deadline and remaining time. Show server-checked on hand, reserved, allocated and available separately. A last unit already reserved for this booking may have zero free stock and still be convertible.
3. Open a booking from either route. Review server-priced INR terms and the current stock commitment. **Convert to allocation** is the primary action for an eligible synthetic destination. Confirm the quantity and destination type. Clearly label a synthetic result “Stock allocated in test mode. No order or payment created.” If the destination is unavailable, explain the dependency and retain cancellation and expiry. No enabled placeholder.
4. Optional **Record payment request** opens an amount field and discloses that nothing is sent or collected. Display the recorded amount, actor and timestamp separately from stock status. **Cancel hold** confirms the precise SKU, location and quantity released. Session closure leaves the hold live until its own deadline.
5. Expiry, cancellation or allocation ends all booking writes. Keep the original salesperson visible after transfer without granting access in the new branch. Return to the session to request a fresh eligible hold after expiry. No undo of consumption, automatic rebooking or stock correction.
6. Disable mutation while loading, offline, pending or after the displayed deadline. Recheck on focus, reconnect, deadline and explicit refresh. Use database time for decisions. Explain conflicts, price changes and unavailable stock, preserve edits where safe and require fresh confirmation after changed terms. Retry an unknown outcome using the identical request, never a new key. Clear customer and amount data on access loss or context change. Show a genuine empty list and actionable setup or access guidance.

Apply [ADS](../../design/DESIGN_SYSTEM.md), [amendment](../../design/PRODUCT_UX_AMENDMENT.md), [UI instructions](../../design/CODEX_UI_INSTRUCTIONS.md) and [social journey](../../product/PROACTIVE_OPERATIONS_AND_UX.md). Use existing tokens, Sidebar v1.0, panels, status badges and forms. Use compact cards at narrow widths, clear focus return, labeled keyboard controls, text states, reduced motion and an announced expiry change without announcing each second. Responsive authenticated mobile web is proposed. The native shell lacks this authenticated flow. Do not invent a native identity path.

## 3. Ownership and stock invariants

Social owns booking identity, command history and request evidence. Sessions own immutable HOLD attribution. Customers resolves the canonical display identity while retaining the historical reference. Pricing owns the SOCIAL price and proof. Inventory alone writes reservations, balance commitments, terminal audit and expiry. The authorized destination supplies its allocation line inside the same PostgreSQL transaction. No module writes another module's private records.

| Current condition | Allowed result | Stock effect for quantity Q |
| --- | --- | --- |
| M04.09 hold succeeds | ACTIVE booking linked once | Existing reserve increases reserved by Q once |
| ACTIVE before deadline, request recorded | ACTIVE with request | None, including no TTL extension |
| ACTIVE before deadline, authorized conversion | CONSUMED with one immutable allocation line | Reserved −Q, allocated +Q, available unchanged |
| ACTIVE before deadline, cancellation | RELEASED | Reserved −Q, available +Q |
| ACTIVE at or past deadline | Effectively EXPIRED, then journaled EXPIRED | Exclude Q immediately, no second increase at worker completion |
| Terminal state, later incompatible intent | Conflict with refreshed state | None |

On-hand and stock movements do not change in these transitions. Available equals sellable on-hand less active unexpired holds and outstanding allocations. No extra debit for the same line. No browser payment-failure or mark-paid command. A future verified payment failure must use the authorized Inventory path.

**Serialization.** Use the existing workspace and active tenant lock first. Resolve booking, original action, session and reservation scope under that tenant. Use a consistent booking → stock position → reservation lock order for booking writers, matching Inventory's position-before-reservation order. The existing worker and direct inventory release do not need a booking lock. Recheck state, reservation version, original location, binding, quantity and database clock after lock acquisition. Expiry wins at equality. A request-only write must participate in the same serialization and deadline check. On late conversion commit any required expiry before translating the result to a conflict. Do not roll it back by throwing inside the transaction.

A trusted, transaction-scoped adapter authorizes only the exact tenant, booking, source, reservation, branch, location, SKU, quantity, version, operation and server-issued destination. No authority from a submitted line ID. Use Inventory.consume through its existing policy check. Persist the destination binding, booking action, audit and outbox atomically with consumption. If destination persistence fails, roll back the entire conversion. Keep any synthetic capability private to explicit fixtures. The consumed reservation line is the allocation reference, counted exactly once. The future OMS must bind its real destination atomically and cannot add a second commitment.

## 4. Database and migration

Propose additive migration 40 after 20261223000500_social_sessions, mirrored in Prisma and the migration manifest. No updates to the first 39 migrations.

- **social_bookings** — tenant_id and id UUID primary key pair. Use the existing reservation UUID as booking id for deterministic lookup from old receipts. Store branch_id, session_id, source_event_id UUID, hold_version integer, created_at timestamptz and version integer ≥1. Unique (tenant_id,source_event_id) and (tenant_id,session_id,hold_version). Restrictive composite FKs to the reservation, session/branch and HOLD action. Validate that the referenced action really is HOLD, points to this reservation and source event, and matches the original stock position. Keep identity fields immutable. Reference original assignee and customer through that action, without copying editable profile data.
- **social_booking_actions** — append-only rows keyed by tenant, booking and version for REQUEST, CONVERT and CANCEL. Include actor membership/user composite FK, timestamp, request and event UUIDs, key digest, fingerprint, original result fields, optional amount_minor bigint and currency, optional allocation_line_id UUID, and price proof digest where relevant. Enforce tenant-bound FKs and unique event, actor/key and allocation references. Enforce one request per booking and at most one successful terminal command. Only REQUEST carries a positive amount in INR. Only CONVERT has a destination. Inventory is authoritative even on direct release or background expiry with no booking command.
- Index by tenant, branch, created_at and id, plus session lookup. Plan active reads against the reservation expiry index and inspect the actual join plan before adding another index. Use the existing numeric(24,8) quantity, unit, SKU scale and one-piece check. Never convert quantities or money through floating point. Use 2-decimal INR and integer paise as decimal strings at the API boundary, capped by the fresh server payable total and signed bigint range.
- Deploy schema first. With new writers gated, backfill only validated existing session HOLD links, including terminal history, using stable IDs and original timestamps. No synthetic historical events, actor guesses or recreated reservations. Reconcile one-to-one counts and run a catch-up after switching all writers. Stop on mismatch. Verify repeat deployment, old-reader compatibility and crash restart. A disabled booking UI must not stop expiry.

## 5. Typed REST and events

Keep POST /api/v1/social-sessions/{sessionId}/bookings and its M04.09 input and receipt unchanged. Use receipt.reservationId for the link. Extend [OpenAPI](../../../packages/api-contracts/openapi.json) and regenerate [types](../../../packages/api-contracts/src/index.ts) and [client](../../../packages/api-client/src/index.ts) after approval. No public inventory-consume API.

Proposed operations relative to /api/v1/social-bookings. All objects are closed. Identifiers are UUIDs, times UTC ISO strings, quantities exact decimal strings, versions positive integers and state one of ACTIVE, CONSUMED, RELEASED, EXPIRED.

| Method and path | Input | Success |
| --- | --- | --- |
| GET collection | branchId required, optional sessionId, state (defaults ACTIVE), signed cursor | 200 {items: Summary[], nextCursor: string or null, checkedAt}. Limit 20. Bind cursor to actor, tenant, branch, filters and last (expiresAt,id). |
| GET /{id} | No body | 200 Detail with ETag for booking version |
| POST /{id}/payment-request | {amountMinor: digit string, priceProof: opaque string} | 201 Receipt, no capture or delivery |
| POST /{id}/convert | {confirmed: true, priceProof: opaque string} | 200 Receipt only after allocation commits |
| POST /{id}/cancel | {confirmed: true} | 200 Receipt only after release commits |

- Summary = {id, branchId, sessionId, customerId, customerName, assigneeId, sku, quantity, unit, state, expiresAt, version}. Detail adds {locationId, variantId, reservationVersion, checkedAt, expiryPending, onHand, reserved, allocated, available, price, request, allocationLineId, canConvert, canCancel, canRequest, reason}. Unknown stock values are null, never zero by default. Nullable price = {currency: INR, exponent: 2, payableMinor, priceProof}. Nullable request = {amountMinor, currency: INR, recordedAt, actorId}. Destination is nullable until consumed. A reason code explains missing policy, price, destination, stock discrepancy or terminal state.
- Receipt = {id, version, action, state, recordedAt, request, allocationLineId}. A repeated successful command returns its original receipt after authorization, including after expiry. Refresh detail for current state. Existing inventory terminals can change independently of booking version. Recheck both before any write, disable response caching and never treat ETag as stock authority.
- Require authenticated context revision on every call, CSRF, Idempotency-Key and If-Match on writes. Scope key to tenant and actor. Fingerprint route, target, expected version and normalized fields. Resolve replay before stale-version rejection. Same key with changed input conflicts. Separate intents serialize. Reject unknown fields, client actor, timestamps, destination ID, currency override, paid or settled status.
- Example request for ₹50.00 against a sufficient server total is {"amountMinor":"5000","priceProof":"<current proof>"}. Reject zero, fractions of a paise, excess value and stale terms. Use the existing [pricing service](../../../apps/api/src/pricing/service.ts) with SOCIAL scope. Require a current proof for amounts and conversion. Never fall back to another channel or silently accept a different quote. A price change requires review. No automatic adjustment to a recorded request.
- Reuse the repository error envelope and correlation ID. 400 malformed input or missing command precondition, 401 inactive authentication, 403 denied action or CSRF, 404 hidden scope, 409 stale terms/version, key mismatch, expired, consumed or released hold, 422 invalid amount or quantity, 429 throttling, 503 unavailable policy, destination or transaction. No foreign IDs or other buyer details in errors.
- Keep social.session_changed and Inventory facts unchanged. Emit social.booking_changed v1 for new linked bookings and successful booking commands in the same transaction. Minimal payload {bookingId, action}, envelope scoped by tenant, branch, aggregate version, cause and correlation. A signed verification job checks durable facts and deduplicates by consumer and event. Inventory expiry remains authoritative through the [existing worker](../../../apps/api/src/inventory/reservation-expiry.ts). Readers join current Inventory state directly. No duplicated expiry timer, order.confirmed or payment event.

## 6. Authorization and confidentiality

| Actor | Allowed boundary |
| --- | --- |
| Enabled elevated owner | Existing M04.09 host path for new holds. Read, request, cancel and initiate authorized handoff within the active tenant and permitted original branch. Recheck membership, branch, feature, resource and policy on every call including replays. |
| Credited salesperson | Existing eligible branch assignment at booking time. Historical credit grants no CRM or booking authority. Transfer or suspension prevents further assignment, never rewrites prior credit. |
| Internal destination | Only a verified, exact conversion binding in the caller's transaction. No arbitrary reservation or payment authority. |
| Expiry worker | Only eligible due rows and matching lease generation. No user, allocation or collection privileges. |
| Other workspace, signed-out, unsupported role, stale context | Deny and clear cached private data. No cross-tenant linkage through cursors, query, path, body or event. |

Use the existing session, customer and inventory entitlements plus an explicit synthetic booking policy and corresponding UI flag. Deny by default. No new external roles. Keep session notes sealed and excluded from booking payloads, logs and jobs. Record authorized actor separately from immutable credit. No attachments, payment screenshots, webhooks, links sent to buyers or credential collection. No provider signature handling applies in this feature.

## 7. Load and failure handling

Assume synthetic bursts against one SKU and short lists around a deadline. Reuse bounded actor and tenant limiting from M04.09. Apply a tenant write budget to booking commands and avoid a network poll per visible countdown. Use the existing 2 s lock, 3 s statement and 5 s transaction budgets for interactive commands. No remote I/O while locked. Measure contention on tenant, position and reservation rows. Read in bounded pages with scoped joins. Enforce the actual deadline even during queue downtime.

Reuse the current BullMQ signature, lease, generation, retry, exhaustion and inbox controls. Reject forged jobs, reclaim lost leases and tolerate duplicate notifications. Recheck authoritative state after a crash. Never release a consumed line or recreate a hold from an event. Retry transient writes with their original key. On mismatch, keep other reservations intact and direct the owner to stock review.

## 8. Proposed acceptance tests

**NOT_RUN.** These are Phase B/C targets. There is no M04.10 runtime or new test evidence yet.

| ID | Synthetic setup and required assertion |
| --- | --- |
| SB1 · contract and authority | Reject forged tenant, actor, assignment, amount, source and allocation. Exercise stale context, CSRF, disabled flag, wrong branch and Tenant B against Tenant A. Verify generated types, closed schemas, scoped pagination and no private data in logs or events. |
| SB2 · migration | Upgrade 39 → 40 with open, closed, released and expired session histories. Preserve all identities and quantities, zero duplicate actions and no change in stock. Repeat, reconcile counts, reject mismatched links and run Prisma drift check. |
| SB3 · SC-02 stock portion | Extend the [two-host scenario](../../../tests/social-sessions/native.test.mjs). One unit, two hosts, distinct keys. One successful hold, one conflict. Repeat successful conversion with same and competing keys. Exactly one allocation, one consumption, no movement. For on-hand 1, (reserved, allocated, available) changes from (1,0,0) to (0,1,0). |
| SB4 · SOC-AC1 / INV-AC2 | Force both interleavings with separate connections and barriers. Before deadline conversion wins. At equality and after deadline expiry wins. Replay a previously leased expiry after conversion. Race booking cancel, direct owner release and worker. Assert one terminal fact, no double release and (0,0,1) on expiry or cancellation. Reuse [transition](../../../tests/reservations/transitions.test.mjs) and [worker](../../../tests/reservations/worker.test.mjs) regressions. |
| SB5 · request and fault race | Race recording a partial INR request, converting, cancelling and expiry. If request wins, refresh the booking version before conversion. If terminal wins, reject the request. No payment mark, second commitment or TTL extension. Reject stale price. Abort after consumption before destination commit and verify rollback. Drop the successful response and replay. Test duplicate inbox delivery and broker outage. |
| SB6 · SOC-AC2 | Transfer credited salesperson from branch A to another branch in the same tenant. Check the original member and user in the timeline, booking, audit and allocation handoff. Reject changed attribution, new unauthorized assignment and access from the new branch. |
| SB7 · responsive end to end | Start from the existing session and open booking without retyping. Exercise active, closing session, expired, converted, cancelled, price conflict, disabled destination, offline and retry. Verify at 320, 820 and 1366 px with keyboard, focus, reflow, contrast, reduced motion and status announcements. Capture screenshots. Record observed actions for known SKU/customer separately from the unvalidated under-four-tap target. |
| SB8 · load | Record configuration, actual elapsed time, conflict mix, p50/p95 and EXPLAIN ANALYZE for 50 contending intents plus retries and two tenants. Verify bounded paging, tenant throttling, expiry lag and no divergent balances. No SLA inferred. |

Planned commands from BusinessOS after approval, using disposable PostgreSQL, Redis and the existing HTTPS browser fixture. New test paths are proposed. Run contract generation, builds and fixture setup before integration tests.

```powershell
pnpm.cmd --filter @businessos/database db:validate
node scripts/contracts/generate.mjs
node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
node --test --test-concurrency=1 tests/social-bookings/migration.test.mjs tests/social-bookings/native.test.mjs tests/social-bookings/browser.test.mjs
node --test --test-concurrency=1 tests/social-sessions/native.test.mjs tests/social-sessions/browser.test.mjs tests/reservations/native.test.mjs tests/reservations/concurrency.test.mjs tests/reservations/transitions.test.mjs tests/reservations/worker.test.mjs
node scripts/release/sast.mjs
node scripts/security/scan-secrets.mjs
pnpm.cmd audit --audit-level high --json
$env:M0109_BASE_SHA=(git rev-parse origin/main)
node scripts/release/preflight.mjs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -SkipBuild -Check
git -c core.safecrlf=false diff --check
```

Record actual environment, audit gate, commands, failures, retries, skips, screenshots and measurements in implementation evidence and verification. Full SC-02 involving verified partial payment, confirmed order, fulfilment and settlement stays dependency-blocked until the corresponding owners deliver those paths.

## 9. Operations and rollback

Enable only in the synthetic composition after migration reconciliation and expiry-worker health checks. Monitor scoped command outcomes, lock timeouts, stale versions, replay counts, reservation discrepancies, oldest due age, exhausted jobs and verification lag. Correlate by opaque IDs. Alert the existing platform operator on stuck jobs or mismatches. Use the authorized recovery operation after verifying source and current generation. No general administrative override.

If a discrepancy appears, stop new bookings and conversions, hide the gated controls, retain authorized release and existing Inventory expiry, and drain verification. Reconcile HOLD → booking → reservation → allocation, immutable credit and action counts. Keep consumed lines allocated and preserve all history, keys and migration records. Revert only the new wiring and compatible clients. Never revert a consumed hold to ACTIVE. Restore a matched backup in isolation and compare commitments before reopening. Main growth costs are action history, indexes, verification and deadline scans.

## 10. Approval and unresolved dependencies

| State | Decision and owner |
| --- | --- |
| CONFIRMED | SOC-002 and INV-003, stock-led goods, online authority, INR, independent payment and order states, attribution, ADR-001–006, 010, 012–013 and the existing [ADR-024](../../adr/ADR-024.md) toolchain. No change to G-18. |
| PROPOSED · approval required | Founder or qualified reviewer to approve this synthetic scope, owner controls, responsive web, single optional request, deterministic backfill and fixture-only allocation destination. Existing M03.06 allocation representation avoids double counting. A real sale is unavailable until the OMS contract exists. |
| BLOCKED for live use | G-04 Product and external validator when available for TTL and exceptions. G-05 Product, Finance and Security for payment authority. G-06 tax and legal owners for statutory rules. G-12 Privacy and Security for retention. G-16 external validation pending. No live defaults or external approvals inferred. |
| BLOCKED for full integration and release | M05.01–03 own actual order creation, pricing at confirmation and allocation binding. Later financial and fulfilment owners complete SC-02. Independent reviewer must challenge tenant isolation, inventory concurrency, attribution and payment separation before merge. Engineering and merchant operations own RG2 evidence. Product, QA and internal operations own M04 acceptance. No automatic milestone closeout. |

**Stop at Phase A.** Resume this same item only after explicit human approval. No runtime, migration, test, tracker, dependency or M05 change is authorized by this document.
