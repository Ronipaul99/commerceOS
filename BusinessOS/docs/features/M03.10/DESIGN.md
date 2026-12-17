# M03.10 Low-stock settings and stock reconciliation worker

16 December 2026. Phase A. Standard risk, synthetic scope only. The [active prompt](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M03/M03.10.md) permits continuation in one run. Human review is required before merge.

## 1. Scope and dependencies

INV-005, B03 and PROD-034 apply to thresholds, actionable low stock, scheduled reconciliation and investigation only. See [master sections 0.2 and 6.3](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md), [trace](../../product/FEATURE_TRACEABILITY.csv), [M03.09](../M03.09/VERIFICATION.md) and [M02 confirmation](../M03.01/VERIFICATION.md). M02 RG1 was confirmed for fd4f25e. M03.01-09 are in review. RG2 is open. The current worktree includes their 29 fixture migrations, [movement replay](../../../apps/api/src/inventory/queries.ts), [stock writers](../../../apps/api/src/inventory/ledger.ts) and [worker transport](../../../apps/api/src/imports/worker.ts).

Use only synthetic Tenant A/B and approved stock-tracked variants with configured units. No cost, valuation, date reporting, aging, pack conversion, procurement, messaging, Action Center, automatic reorder or repair. Pricing, currencies, provider secrets, files and external webhooks have no part in these quantities.

## 2. Journeys

An elevated Owner selects a permitted location and active SKU, sees actual available units and sets a reorder point. Blank is unset. Explicit zero means out of stock. A confirmed clear disables that SKU threshold only. Inclusive comparison uses sellable on-hand less active holds and allocated commitments including picks and pending damage. Quarantined goods are excluded. The saved threshold is evaluated immediately. Subsequent changes are sampled on scheduled passes. Normal stock ends a low episode. Later recurrence produces a new alert.

Owner or explicitly authorized branch investigator opens the discrepancy queue and reviews expected journal quantity, projected on-hand, commitments, cause and time. OPEN drift becomes INVESTIGATING on acknowledgement. The operator escalates to Inventory Engineering. Recheck can release quarantine only on clean authoritative replay after separately authorized remediation. A failed comparison retains the block. Scheduling alone cannot release it. No overwrite, automatic correction or write-off.

Use [ADS](../../design/DESIGN_SYSTEM.md), [amendment](../../design/PRODUCT_UX_AMENDMENT.md) and [workflow guidance](../../product/PROACTIVE_OPERATIONS_AND_UX.md). Keep one Inventory workbench with location selection, low stock, investigation and settings. Show check times, next action, loading, empty, offline, permission, paused, failed, stale and success states. Announce errors, preserve inputs for safe retries, require review on conflicts. Clear prior scope on workspace change. Use keyboard controls, text labels, visible focus, reduced motion, responsive stacked layouts and natural scrolling.

## 3. Invariants and ownership

Inventory owns settings, monitor state, facts and schedule. Workspace, Branch Settings, Roles and Catalog authorize access and supply scoped references. Use shared exact replay of every movement prefix and version, balances, reservations, allocations, quarantine and transfer custody under catalog and position locks at one database time. Quarantine is a logical hold on trusted availability, separate from physical damage. Preserve the existing SKU-wide fail-closed behavior for invalid stock. Report only local evidence, never another branch's quantities. Inspect raw replay independently of the persisted block to allow explicit recheck. Monitor events never post movements.

## 4. Persistence

Add migration 30 and matching fixture Prisma models. stock_monitors holds UUID tenant, branch, location, variant and record IDs, unit/scale, nullable numeric(24,8) threshold, exact observed quantities, state, reason, positive version and checked timestamp. Unique tenant/location/variant and tenant/branch/location/state/variant index. stock_monitor_facts stores immutable versioned state changes and member or system evidence with scoped event, request, optional key digest, fingerprint and replay receipt. Composite tenant FKs for position, variant, actor and parent. stock_sweeps has a unique durable schedule per tenant, cursor, generation, attempts, next due, completion and exhaustion timestamps. Use restricted deletes. No stock backfill. Empty settings imply no default threshold. Use bigint scaled decimal strings and reject excess precision, negative, invalid, exponent, overflow or fractional piece inputs.

## 5. Internal contracts

Use closed JSON, session cookie, workspace context version, CSRF, request ID and required Idempotency-Key on writes. Add generated OpenAPI and client methods under /api/v1/inventory.

- GET /stock-monitor-locations returns permitted location pairs with labels, capabilities and last completed scan.
- GET /stock-monitor?branchId=UUID&locationId=UUID&view=LOW|DRIFT|SETTINGS accepts bounded limit and signed cursor. Return items, checkedAt and nextCursor. Each row has variantId, sku, unit, scale, threshold, version, state, reason, journal, onHand, reserved, allocated, available and checkedAt. LOW and DRIFT are scheduled observations. SETTINGS shows current stock and version 0 when unconfigured.
- POST /stock-thresholds accepts branchId, locationId, variantId, expectedVersion and threshold, for example "2.5" or null to clear. POST /stock-investigations accepts the same position and version with action ACKNOWLEDGE or RECHECK instead of threshold. Return 200 with immutable command result including state, version and check time.
- Unknown fields and malformed cursors give 400, missing session 401, permission 403, concealed objects 404, changed version or conflicting key 409, invalid units 422, overload 429 or 503. Use existing code/message/details/requestId envelope. Bind intent to actor, tenant, operation, target, version and payload. Authorize before exact replay. Never resubmit an uncertain command under a new key.

## 6. Authority

Verify tenant, session revision, active membership, enabled feature and exact active location each time. Owner reads configured branches and requires elevation to write. A named investigator additionally requires current stock.read for that branch and cannot configure thresholds. Reject other members, spoofed scope, forged variant targets and role loss on replay. No cost, identity, token or payload in telemetry. Preserve existing inventory rate limit and transaction budgets.

## 7. Scheduling and failure

PostgreSQL owns due and lease state. Signed Redis/BullMQ references use tenant, job ID and generation. Claim in due order with SKIP LOCKED and one outstanding page per tenant. Bound each page and rotate after committing progress. Revisit newly inserted lower keys on next sweep. Compare positions even without thresholds. Transactionally persist observations, cursor, member/system audit and versioned outbox for changes only. No repeated alert while still low or drifting. Durable generation rejects duplicate delivery. Use existing verification inbox for event delivery. Exponential lease recovery, five-attempt exhaustion and explicit operator recovery. Bound lock, statement and transaction waits. Do not depend on Redis for stock truth.

## 8. Verification plan

Run pnpm.cmd lint, typecheck, API and Business Web builds, Prisma validation, contract generation and compatibility, release and security scans. Use node --test --test-concurrency=1 against tests/stock-monitor and applicable inventory regressions. SM10-01 tests exact boundaries. SM10-02 exercises threshold lifecycle, holds, version races, cursor and tenant/branch permissions. SM10-03 injects projection corruption only on disposable PostgreSQL, verifies quarantine, explanations, dedupe, retry and clean-only release. SM10-04 checks real scheduled delivery, fairness, stale leases and recovery. SM10-05 checks migration preservation and drift. SM10-06 exercises browser setup, investigation, retry, focus and narrow layouts. Measure hot history and index use. Record observed results and skipped checks separately.

## 9. Operations

Use existing synthetic composition behind opt-in inventory policy and BUSINESSOS_STOCK_MONITOR_FIXTURE_UI. Deploy readers and guards after additive migration, before starting schedules. Monitor low transitions, drift, investigation, sweep completion, lease failures and outbox backlog. On outage stop new monitoring commands and workers. Preserve quarantines, facts, audit, cursor and compatible readers. Recover dependencies and replay signed references only. Never roll back to a writer that ignores unresolved quarantine. Compare recovered ledger and snapshots in isolation before cutover. Budget recurring replay and retained facts from measured workloads.

## 10. Decisions

CONFIRMED by the roadmap and ADR-003/004/005/024 under G-18 are the modular monolith, typed internal clients, shared ledger and existing worker transport. PROPOSED fixture parameters include inclusive threshold, bounded polling and configured investigator assignments. No live defaults or new architecture. BLOCKED for release pending human review, Engineering and Operations RG2, Product capability approvals G-02/G-15, Platform G-11 capacity, Privacy G-12 retention and external validation G-16. No automatic advancement.
