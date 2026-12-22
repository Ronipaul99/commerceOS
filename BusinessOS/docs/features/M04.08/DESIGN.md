# M04.08 · Versioned quotations and conversion

23 December 2026 · STANDARD · CRM-003, G-04 · B12 / PROD-034

## 1. Scope and evidence
[Invocation](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.08.md) and [canonical master](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) match row 045. Checked [M02](../../transition/M02_TRANSITION_READINESS.md), [M03](../../M03_CLOSEOUT.md), the live tracker and [M04.07](../M04.07/VERIFICATION.md). M04.07 is implemented and in review. Existing synthetic pricing, inventory, customers and workspace entitlements are prerequisites. The M05 order aggregate is absent. This item owns the validated draft-order command, never order execution or confirmation.

Hypothesis for fictional Tenant A/B. An active elevated owner quotes active stocked SKUs for an existing branch customer, revises expired terms and records actual acceptance once. Explicit branch policy, pickup at primary stock location, DIRECT channel, no delivery charge. No shipping calculation, override, discount, service items, PDF, communication or deposit collection. Optional deposit is a requested amount within the payable total. G-04 requires explicit validity, no default period.

## 2. Journey
Sell → Quotations → select branch and customer once, choose SKUs and decimal quantities, set validity in device time and optionally request an INR deposit. Save DRAFT at current server prices. Review line, tax, pickup and total snapshots. An unavailable tax treatment allows a provisional draft only. Explicitly record customer acceptance for the current revision. Convert ACCEPTED once after fresh checks. An expired draft or acceptance becomes EXPIRED at the database deadline. Revise creates a new DRAFT and invalidates prior acceptance. Cancel editing without writing. HANDOFF is terminal. History keeps the accepted revision and actor. No cancellation or reversal of a downstream order here.

Use ADS shell, labels, visible focus, keyboard controls, responsive cards, concise state text and an explicit primary action. Loading, empty, unavailable, access loss, errors, offline, exact retry on unknown outcome and refresh after conflict. Show customer follow-up through authorized existing read if enabled. No CRM status writes.

## 3. Ownership and consistency
Pricing evaluates current branch terms and validates its signed preview in the same transaction. Inventory locks active SKUs in deterministic order and reconstructs sellable balances at conversion. Customers resolves the original ID to the current canonical profile. One immutable quotation action per command, transactional crm.quotation_changed v1 and signed verification inbox. Acceptance never allocates stock. Conversion records one durable MANUAL draft-order instruction referencing the accepted lines and current customer with actor and channel. This is validation at a point in time. Multiple drafts may reference the same inventory. M05 must revalidate and atomically allocate before any sale. No autonomous execution.

## 4. Persistence
Expand after migration 37. Quotations hold UUID scope, customer, location, latest revision, state and optimistic version. Append-only quotation_versions hold validity timestamptz, deposit, shipping, policy and pricing snapshot. quote_lines hold SKU, variant, price, unit and exact quantity per revision. quotation_actions record member, request, digest, fingerprint, action, revision, event and optional unique handoff command. Composite tenant FKs and branch indexes. Workspace and row locks serialize competing writes. INR integer paise, quantity strings checked by inventory precision and pricing (up to six decimals). No backfill.

## 5. REST under /api/v1/quotations
GET /options returns branches with location and eligible SKUs. GET collection takes branchId, optional customerId and signed cursor. GET /{quotationId} takes optional before for history. POST collection takes branchId, customerId, validUntil (UTC), depositMinor (nullable digit string), lines of variantId and quantity (e.g. "1.25"). POST /{quotationId}/revisions takes changed terms and lines. POST /{quotationId}/accept and /convert require explicit confirmation. Return id, revision, version and nullable commandId. Generate typed client from the closed OpenAPI schemas. Reject injected tenant, price and paid fields. 400 malformed, 401/403 access, 404 hidden targets, 409 stale/expired/stock/key conflicts, 422 invalid terms or unavailable pricing, 429 limit, 503 retry.

## 6. Security
Verified workspace cookie, revision, CSRF and Idempotency-Key on writes, quoted If-Match on changes. Active elevated owners only with branch and feature access. Staff and foreign IDs denied. Actor-scoped replay after scope check. No contact details or secrets in events or logs. No files or public links. Recheck access on focus and clear after workspace switch.

## 7. Scale and recovery
Expect small branch pages, rare conversions. Keyset pages, bounded lines and history, scoped request limit, two-second lock, three-second statement and five-second transaction budgets. Monitor workspace lock contention and per-SKU replay cost. Roll back all effects on conflict. Outbox verification uses existing bounded retry, lease recovery and inbox dedupe. No network call inside transaction.

## 8. Checks
QT1 reject malformed terms. QT2 migrate PostgreSQL 37 → 38, drift and repeat deployment. QT3 synthetic Tenant A/B, expire, revise price, accept, stale repricing, unavailable stock, concurrency, replay, injected rollback, worker recovery and measurement. QT4 Chromium customer lookup, keyboard, snapshots, acceptance and handoff on responsive views. Run node --test against tests/quotations, lint, builds, typechecks, contracts, security and smoke checks.

## 9. Operations
Synthetic composition and QUOTATIONS fixture flag only. Investigate 409/503 and queue lag by request and command IDs. Disable new writes, drain verification, retain commands and schema and revert feature wiring. Recover matching keys and database in isolation before replay. No destructive down migration. Storage grows with retained revisions.

## 10. Decisions
CONFIRMED stock-only, INR, ADR-024 and no automatic hold. PROPOSED synthetic primary-location pickup and owner-only access. BLOCKED live G-04 validity and exceptions (Product), G-06 tax and collection (Finance), G-12 retention (privacy), PDF approval and actual order execution (M05). No external signoff, financial posting or new role grants. Human review before merge.
