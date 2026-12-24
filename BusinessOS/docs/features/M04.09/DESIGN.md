# M04.09 · Manual social live sessions

SOC-001 · B05 / B01 / B03 · PROD-034 · STANDARD · 046/123

## 1. Preflight and scope
[Invocation](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.09.md), [canonical master](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md), roadmap and traceability agree. [M02](../../transition/M02_TRANSITION_READINESS.md), [M03](../../M03_CLOSEOUT.md) and later requester confirmation of all five roles support continuation. [M04.08](../M04.08/VERIFICATION.md) is implemented and in review. Its historical high dependency findings have since been patched. Existing sales order and native mobile authentication flows are absent. Synthetic Tenant A/B only.

Hypothesis for an elevated owner hosting a manual sale. Start with channel and reference, optionally record a private HTTPS link, queue active SKUs at the branch primary location and attribute each customer action to a verified branch salesperson or the host. Mobile web uses the same authenticated flow. No streaming, external fetches, messaging, scraping, new grants, price promises or payments.

## 2. Journeys
Sell → Live sessions → start as current owner → queue SKU and assignee → find a known customer, choose quantity (default one) and hold. Reuse selected SKU and assignee. Show on hand, reserved and available, visible deadline and an internal note. Allow a different eligible salesperson at entry. Refresh live status and show expiry using the inventory deadline. Close explicitly to stop new entries. Owner oversight includes closure of an abandoned session. Close preserves history and existing holds until inventory releases or expires them. Read cumulative counts and current active, expired, released and consumed totals after closure. No reopen. Invalid or changed access clears private data. On uncertain writes retry the identical command. On stale versions reload and review. Keyboard controls, no drag, labeled fields, visible focus, responsive cards and status feedback.

## 3. Domain boundaries
Session owns metadata, ordered queue and immutable timeline. Inventory alone performs lock, quantity, policy TTL, source uniqueness, reservation, audit, release and expiry under M03.06. Call the same stock operation inside the session transaction with a unique server source. Preserve legacy configured lines and resolve a session hold through its original authorized position for inventory reads and cancellation. Customers resolves original and canonical profile. One social.session_changed v1 per action with signed BullMQ verification and inbox dedupe. No event triggers an order. M04.10 owns social_bookings, conversion, payment requests and the business expiry race. No new lifecycle or worker for expiry.

## 4. Persistence
Migration 39 after quotations. social_sessions keyed by tenant and session UUID with branch, location, host, channel, sealed metadata, version and database start/end timestamps. Append-only social_session_actions keyed by tenant/session/version for START, QUEUE, HOLD and CLOSE. A queue row is the ordered entry. A hold points to it, the original customer, reservation and immutable member attribution. Composite scope FKs, unique event and member/key digest, indexed branch list and session history. Workspace and session locks and expected versions. Exact decimal string quantities checked against inventory scale. No money math or backfill.

## 5. Typed REST
GET /api/v1/social-sessions/options?branchId&query for active branch choices, staff and bounded SKU selection. GET collection by branchId with cursor. GET /{sessionId}?before for current queue, counts and timeline. POST collection {branchId,channel,reference,link}. POST /{sessionId}/queue {variantId,assigneeId}, /bookings {queueVersion,customerId,assigneeId,quantity,note}, /close {confirmed:true}. Example Instagram reference Session A, quantity "1". Writes return id, version, optional reservation ID and deadline. Closed schemas in OpenAPI with generated TypeScript. Require key and CSRF, If-Match for changes. 400 invalid fields, 401/403 auth, 404 hidden resource, 409 stale or unavailable stock, 422 invalid terms, 429 throttling, 503 temporary failure.

## 6. Permissions and privacy
Only enabled, verified elevated owners in active eligible branches. Host controls queue and entry. Staff attribution requires current active non-expired branch sales assignment. No employee CRM rights inferred. Resolve tenant from cookie and context revision. Never accept host, time, price, message or state from client. Seal private metadata and notes. No provider, file upload or webhook. Minimize event and diagnostic payloads. Recheck on access and command.

## 7. Scale and recovery
Bursty writes on last units. Limit per actor and tenant, bound pages and queue, use shared stock locks, transaction and statement timeouts. Prevent ghost promises on concurrent sessions. Reply only after commit. Atomic rollback on audit failure. Replay returns the original result, current status comes from the inventory row. Existing bounded verification retries, dead letters and lease recovery. Watch queue lag, conflicts, expiry latency and lock contention.

## 8. Tests
LS1 closed input and link validation. LS2 PostgreSQL upgrade 38 → 39, schema drift and repeat. LS3 tenant, branch, attribution, race two hosts on the last unit, immutable history, replay, fault rollback, expiry and report, worker, timing and index. LS4 HTTPS Chromium on desktop, tablet and mobile. Run node --test for tests/social-sessions and relevant reservation regressions, lint, types, builds, contracts, security and clean launcher checks. No invented merchant timing.

## 9. Operations
Synthetic SOCIAL_SESSIONS fixture flag and service policy. Stop new entries, reconcile reservation and session IDs, leave inventory expiry running, drain verification, hide the route and revert wiring. Preserve database and keys. Restore matched snapshots in isolation. History retention and multi-SKU stock queries dominate growth.

## 10. Decisions
CONFIRMED SOC-001 stock-led manual sessions, ADR-024 and existing inventory authority. PROPOSED owner host with branch sales attribution, primary location, responsive mobile web. BLOCKED live G-04 policy (Product), privacy/retention G-12, provider approvals, M04.10 handoff and native authenticated mobile integration. Independent stock and security review before merge. No signoff inferred.
