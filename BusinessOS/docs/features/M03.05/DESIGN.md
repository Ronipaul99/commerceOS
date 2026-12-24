# M03.05 · Stock movement ledger and projections

**BLOCKED at Phase A · 14 December 2026 IST · HIGH · INV-001/002 · B03 · PROD-034 · RG2**

The [work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M03/M03.05.md) and [execution standard](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/UNIFIED_PROMPT_STANDARD.md) require explicit human approval of this design before code. All proposed behaviour below is for fictional Tenant A/B only. Independent inventory concurrency and security review and human merge authorization remain required. No reviewer or PR assigned.

## 1. Outcome and boundaries

An entitled Owner receives sellable goods once, sees the resulting quantity by SKU and location, and can trace every change to a source. They can record opening stock, issue stock or correct a mistaken entry without replacing history. The system validates authority and quantities, records provenance, refreshes the balance and reports discrepancies. Frequency and usability are hypotheses pending validation.

- [Master §§0.2, 17–18 and INV-001/002](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md), [roadmap](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/ENGINEERING_EXECUTION_ROADMAP.md) and [trace](../../product/FEATURE_TRACEABILITY.csv) constrain this to sellable, stock-tracked variants in configured in-store or warehouse locations. Manual Business Web and the approved opening import are the only sources proposed.
- Checkout at 709a934 with existing local changes. [Checkpoint evidence](../../transition/M02_TRANSITION_READINESS.md) predates the [recorded RG1 confirmation for fd4f25e](../M03.01/VERIFICATION.md). [Live tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv) shows M03.01–04 IN_REVIEW and M03.05 NOT_STARTED. [M03.04 results](../M03.04/VERIFICATION.md) cover synthetic pricing only. No price dependency or change to earlier review states.
- Require existing identity, workspace context, Branch Settings, Catalog, audit, outbox and explicit synthetic inventory entitlement. No new plan grants. No reservation/expiry, write-off, quarantine, threshold approval, counts, transfer, low-stock job or batch reconciliation (M03.06–10). No PO, orders, returns, POS, external API, services, packs, lot/serial, manufacturing, regulated items or offline posting. No changes to pricing, activation criteria or sidebar.
- [Transition disposition](../../transition/M02_RECONCILIATION_PLAN.md) calls for a domain-owned opening path. Full SC-01 and downstream INV-AC1–5 remain dependent on their original owners. Recheck INV-AC6 for this path.

## 2. Owner journey

Use the existing Workspaces entry pattern to open Inventory at `/workspaces/inventory`. Follow [ADS 1.0](../../design/DESIGN_SYSTEM.md), [amendment](../../design/PRODUCT_UX_AMENDMENT.md) and [operational journeys](../../product/PROACTIVE_OPERATIONS_AND_UX.md). Keep approved tokens, logo, typography, SVG icons and Sidebar v1.0.

1. Resolve the current workspace and permitted branch. Default only to an allowed primary location and show it explicitly. Load balance rows and last checked time. Search via the authorized catalog selector, including an active SKU with no movements. Distinguish no stock recorded, no filter matches and no eligible locations. Offer a scoped next action for each.
2. Choose **Receive stock**. Retain the SKU, location and server unit. Enter quantity and a unique document-line reference once. Show current quantities and the signed change. Review the target, use existing passkey step-up when required, then confirm. Show pending and prevent double submission. Cancel before submission discards only the draft.
3. After commit show a persistent receipt with movement ID, reference, quantity after posting and a link to filtered history. Refresh the balances separately. If refresh fails, keep the receipt and mark the previous grid stale. Never present an earlier replay result as the latest balance.
4. Secondary actions are **Record opening**, **Issue stock** and **Correct entry** from an eligible movement. Explain a correction as a full opposite entry. Review the signed amount and original reference. Enter a replacement separately only if necessary. No edit, delete, bulk, automatic approval or cancellation of a committed entry. Show import progress, explicit partial selection and reversal in the existing import flow.
5. Keep inputs on validation and focus the first error. On stale version or insufficient stock show the reason and refresh for explicit review. On lost response retain the frozen request and key for exact retry. After reload check history by reference before retrying. Reuse the same reference to prevent duplicates. Offline disables posting. On denied access or workspace switch clear sensitive state and ignore late responses. Distinguish session expiry, elevation and forbidden access.
6. Mark a mismatch **Stock needs review**, show journal total versus recorded balance where authorized, suppress available quantity and disable posting. Give a request reference and refresh action. Never infer zero for unavailable data or silently fix the projection.
7. Use labelled semantic tables with scoped headers and keyboard controls, compact labelled rows on narrow screens, persistent inline errors, announced pending/result states and focus return after confirmation. Preserve visible focus, text status, reduced motion, AA contrast, zoom and reflow. No success based solely on a toast.

## 3. Authority and quantity

[Catalog](../../../apps/api/src/catalog-products/service.ts) owns lifecycle, immutable SKU and editable one-piece flag. [Branch Settings](../../../apps/api/src/branch-settings/service.ts) owns location membership. Resolve both through their scoped transactional readers. Inventory owns all movement commands, reconciliation and balance/history queries. Other modules cannot mutate these tables.

[Variant storage](../../../packages/database/fixtures/migrations/20261214000100_catalog_products/migration.sql) has no stock unit. Propose a server-only synthetic mapping keyed by tenant and variant ID to one allowed unit and scale (0–8), e.g. EA/0 and KG/3. A missing mapping disables posting. Snapshot unit, scale and one-piece mode in the ledger. Lock the variant across locations and reject conflicting configuration against existing history. Require a Catalog-owned guard against changing one-piece mode after first posting or archiving with nonzero stock. Preserve historical reads after archival. No arbitrary attribute conversion or new catalog UI.

| Command | Input and invariant | Effect |
| --- | --- | --- |
| OPENING | Positive quantity, no prior movement for this position, including reversed openings | Add once at version 1 |
| RECEIPT | Positive accepted sellable quantity, allowed as first entry | Add quantity |
| ISSUE | Positive requested quantity no greater than available | Subtract quantity |
| ADJUSTMENT | Same-position original manual opening, receipt or issue, never an adjustment or previously compensated entry | Derive exact inverse under lock. Unique reversal link. Deny if it violates stock limits |
| Import reversal | Only via original import owner and eligibility rules, no later usage | Append inverse opening and retain both references |

Use exact base-10 strings and scaled BigInt or PostgreSQL numeric. Validate before casting. Reject floats, exponent notation, zero commands, overflow, excessive fractional places and invalid units. Never round. Replay in position version order, independent of effective date. At each version verify contiguous sequence, matching unit, prior balance plus signed quantity equals recorded after quantity and no negative prefix. A one-piece variant requires integral units and total sellable stock across all tenant locations in {0,1}. Lock that variant before checking all its positions.

`onHand = sum(signedQuantity)` over sellable movements. `available = onHand - reserved - allocated`, subtracting active reservations and distinct non-reservation commitments once. Both are zero only in the isolated configuration with no commitment producers. Fail closed on unsupported commitments. Never treat reservations as movements or count damaged stock. Money and currency exponent math are inapplicable to manual quantities. Preserve existing import cost minor units, currency and effective timestamp as restricted metadata without valuation or conversion.

## 4. Opening import compatibility

[Existing targets](../../../apps/api/src/import-commit/fixture-targets.ts) resolve fixture entities and write fixture movements and balances. Their IDs are distinct from catalog variant IDs. Preserve all earlier receipts, reversals and tests. Do not merge by SKU text, backfill historical fixtures or sum the two sources.

For explicitly enabled, clean synthetic tenants only, route new OPENING_STOCK previews and commits through an Inventory port in the [existing import transaction](../../../apps/api/src/import-commit/service.ts). Use active Catalog SKU resolution, a pinned preview binding to tenant, variant, unit, scale and location, and revalidate on commit. Persist the binding and target version with the approved import selection. Block a changed binding, an old unbound pending preview or a tenant with legacy opening history from switching authorities. Do not fall back to fixture writes when the inventory adapter is unavailable. Keep all other dataset handlers unchanged.

Each selected valid row uses the original commit ID and row number as its stable source. Return the variant and movement IDs for existing provenance. Preserve explicit partial approval, atomic selected-set posting, retry and import completion event. Recheck reversal eligibility for the entire set under ordered locks. Any referenced row blocks the entire reversal. Resolve historical receipts through their recorded target even after flag changes. No silent target switch on rollback. Historical conversion requires separate Inventory and Architecture review.

## 5. Storage, transaction and events

Add one forward migration and update [Prisma fixtures](../../../packages/database/fixtures/schema.prisma). Use UUID IDs, UTC timestamptz(6), numeric(24,8) quantities, integer position versions and restrictive foreign keys.

| Object | Proposed constraints and access |
| --- | --- |
| stock_movements | PK (tenant_id,id). Store branch_id, location_id, variant_id, sku_snapshot, unit varchar(16), scale smallint, one_piece, operation, signed_quantity, quantity_after, version, source_type, source_id text, reference, reason_code, occurred_at, posted_at, membership_id, user_id, request_id, key_digest, fingerprint, reverses_id and optional restricted import cost snapshot. Check allowed operations, reason, sign, scale, finite quantities, nonnegative after, positive version and reversal shape. Prohibit runtime UPDATE, DELETE and TRUNCATE. Reject update/delete by trigger. |
| stock_balances | PK (tenant_id,id), unique (tenant_id,variant_id,location_id). Store branch_id, unit, scale, on_hand, version, last_movement_id, created_at and updated_at. Nonnegative finite exact amount, no row before first posting, retain zero after depletion. Restrict writes to the Inventory posting routine. |
| Scope | Composite FKs to stock_locations(tenant_id,branch_id,id), catalog_variants(tenant_id,id) and tenant_memberships(tenant_id,id,user_id). Unique movement key on tenant, branch, location, variant and id for reversal and last-movement FKs within the same position. Retain branch history and translate blocked removal to existing branch conflict. |
| Uniqueness | Unique (tenant_id,source_type,source_id,operation), (tenant_id,key_digest), (tenant_id,variant_id,location_id,version). Partial uniques for one opening per position and one compensation per original. Manual source ID is the normalized document-line reference. Import source ID is commit UUID plus row. Key digest is scoped to tenant and inventory. Fingerprint includes authenticated actor, route, canonical body and expected version. |
| Queries | Index both grids by tenant, branch, location then variant ID for balances or posted_at DESC, id DESC for movements. Add variant-filtered history index. Use the version index for replay. Compare journal and projection in one snapshot including missing rows on either side, unit, count/version, last ID, signed sum and after values. Never hide orphan rows with an inner join. |

1. Open a PostgreSQL transaction, verify current identity, membership, entitlement, workspace version and elevation under the existing [workspace lock](../../../apps/api/src/workspaces/service.ts). Lock scoped branch/location, product and variant in deterministic order, then affected balances by variant/location. For concurrent first inserts serialize on the parent variant. Use the same ordering for imports and reversals. No external calls inside locks.
2. Recheck current access before returning any receipt. Exact replay returns the immutable original response even if a later movement advanced the version. Changed fingerprint conflicts. A different key with the same source conflicts. Handle unique races by rolling back and rereading under fresh authorization. Check replay before the expected version test.
3. Reconcile the affected position under lock, validate lifecycle, source, expected version and resulting quantity. Treat absent journal and projection together as version zero. Any divergence blocks posting. Use indexed replay for bounded synthetic histories and measure lock duration. Abort on timeout. No automatic repair.
4. Append movement, insert or conditionally advance projection, capture branch audit and insert outbox event in the same transaction. Require exactly one successful projection change and mandatory audit capture. Roll back all effects on failure. Return only after commit. A worker never posts stock again.
5. Extend [audit allowlists](../../../apps/api/src/audit-history/capture.ts) and matching SQL checks with inventory-specific actions and movement kinds. Keep existing fixture actions. Record actor, source, branch, correlation, movement, unit, before/after quantity and reversal reference. Never log raw request bodies, tokens, keys, costs or private references.

Publish internal `inventory.movement_posted` v1 using the standard envelope, aggregate STOCK_POSITION, balance ID and version, tenant, branch, correlation and causation IDs. Payload contains movement ID, variant ID, location ID, operation, signed quantity and unit. No inbound event authorizes a post. [Outbox](../../../packages/database/fixtures/migrations/20261124000500_outbox_foundation/migration.sql) references fixture tenant and branch keys. Verify corresponding scoped fixture parents at setup and fail closed if missing. Never bypass constraints or invent principals. Use an isolated synthetic verification consumer with existing inbox (consumer,eventId) dedupe. Check the persisted movement and acknowledge only. No business projection, notification or external webhook. Delivery may lag or reorder. Use existing bounded backoff, jitter, dead-letter handling and restricted replay of the original event ID.

## 6. Internal contract and security

Prefix `/api/v1/inventory`. Extend [OpenAPI](../../../packages/api-contracts/openapi.json), [types](../../../packages/api-contracts/src/index.ts) and [client](../../../packages/api-client/src/index.ts). Follow [HTTP conventions](../../../apps/api/src/http/contract.ts) and [scoped controller pattern](../../../apps/api/src/pricing/controller.ts). Cookie authentication, X-Workspace-Context-Version, X-Request-Id and private no-store. POST requires valid Origin, CSRF and Idempotency-Key. Calendar instants are ISO UTC. IDs are UUIDs. No public routes.

| Method and path | Strict input | Result |
| --- | --- | --- |
| GET /balances | branchId, locationId, optional variantId, limit, cursor | 200 `Page<Balance>`. Exact eligible variant with no history returns EMPTY version 0. |
| GET /movements | branchId, locationId, optional variantId, reference, limit, cursor | 200 `Page<Movement>` |
| POST /movements | Base + operation OPENING, RECEIPT or ISSUE + quantity | 201 Movement. Exact retry returns original status and body. |
| POST /adjustments | Base + reversesId, reasonCode ENTRY_ERROR. Operation derived as ADJUSTMENT. | 201 Movement with inverse quantity and original ID. No approval or write-off route. |

- Base = {branchId, locationId, variantId, expectedVersion, reference}. Version is a nonnegative integer. Reference is a trimmed uppercase document-line token matching `^[A-Z0-9][A-Z0-9._/-]{0,63}$`. Quantity is a positive decimal string with 1–16 integer digits, no redundant leading zeroes and at most the configured fractional precision. Server derives manual reason from operation, unit, timestamps, actor and sign. No unknown fields, duplicate query parameters, tenant selectors, client balances or source type overrides.
- `Page<T>` = {items:T[], nextCursor:string|null, checkedAt:instant}. Limit 25 by default, 1–100. Opaque authenticated keyset cursor bound to actor, scope, filters and sort. Sort balances by variantId ascending and movements by postedAt then id descending. Recheck permissions each page. Pages reflect separate committed snapshots.
- Balance = {branchId, locationId, variantId, sku, unit, scale, version, onHand, reserved, allocated, available, journalTotal, status}. Quantities are decimal strings. Status EMPTY, MATCHED or MISMATCH. Missing side is null, unavailable quantities and version null when untrusted. Movement = {id, branchId, locationId, variantId, sku, unit, version, operation, signedQuantity, quantityAfter, sourceType, reference, reasonCode, reversesId, occurredAt, postedAt}. SourceType MANUAL or IMPORT. ReversesId nullable. No identity, cost or secret fields in the grid.
- Error = {code, message, details:{field?}, requestId}. 400 malformed input/key/cursor, 401 expired authentication, 403 denied or elevation required, 404 inaccessible object or disabled module, 409 IDEMPOTENCY_KEY_REUSE, DUPLICATE_SOURCE, STOCK_CHANGED, OPENING_EXISTS, INSUFFICIENT_STOCK, ONE_PIECE_LIMIT, ALREADY_REVERSED or STOCK_MISMATCH, 422 invalid quantity, unit or lifecycle, 429 throttled, 503 timeout or unavailable authority. Register safe codes in HTTP transport. Never identify foreign objects.

Example POST /movements with a fresh key for a configured KG/3 variant and an empty position:

```json
{"branchId":"11111111-1111-4111-8111-111111111111","locationId":"22222222-2222-4222-8222-222222222222","variantId":"33333333-3333-4333-8333-333333333333","expectedVersion":0,"operation":"RECEIPT","reference":"RCV-7-1","quantity":"1.250"}
```

Expect version 1, signedQuantity and quantityAfter "1.25". An ISSUE of "1.251" at version 1 conflicts. A numeric 1.25, negative input, "1.2501" and injected tenantId all fail without effects.

| Actor | Read and write authority |
| --- | --- |
| Entitled Owner | Only resolved tenant and permitted branch/location. Active workspace for manual commands. Fresh elevation on all writes. History remains readable for retained scoped records. |
| Branch manager | [Existing STOCK_SUMMARY](../../../apps/api/src/role-administration/policy.ts) permits only id, branchId, unitCode, quantity and status. Deny these richer grids and posting. Preserve distinct-maker and approval limits. |
| Cashier, support, unassigned or revoked member | Deny both grids and commands. No direct DB access, inherited grants or field escalation. |
| Import executor | Only authorized selected opening rows under the existing eligible setup/commit context, current actor and branch checks. No general manual permission. |

Resolve tenant from verified principal. Validate resource relationships on every request including retries. Apply existing request size, session and origin controls, bounded page sizes, per-actor/tenant throttling and parameterized SQL. Escape reference display. Keep digest secrets in existing protected configuration. Webhook signatures and new private file handling are inapplicable. Existing import protections remain in force.

## 7. Verification plan

All cases **NOT_RUN**. Create the inventory suites only after approval. Use isolated PostgreSQL 17, real constraints and transactions, Redis/BullMQ, Node 22, pnpm 9.4 and existing Chromium/TLS fixtures. Tenant A has active branches A1/A2 with separate locations, one KG/3 variant and a one-piece EA/0 variant. Tenant B reuses the SKU and reference. Include suspended, unassigned and revoked actors. Test commands refer to planned files under tests/inventory.

| ID and suite | Procedure and required evidence |
| --- | --- |
| INV05-01 arithmetic | Unit-test exact 0.1 + 0.2, smallest 0.00000001 at scale 8, excess precision, overflow, NaN, zero, negatives, unit drift and one-piece fractions. Verify every replay prefix. |
| INV05-02 native | Run the example through HTTP. Assert one immutable movement, one projection, one branch audit and one movement event. GET shows 1.25 on hand, 0 reserved and 1.25 available. Issue 0.25, compensate the issue once and replay to 1.25 at version 3. Reject a second compensation and direct UPDATE/DELETE/TRUNCATE under runtime credentials. |
| INV05-03 concurrency | Race 50 identical requests after dropping a response. One committed movement and identical receipts. Change quantity with same key, then repeat source with a new key. Both conflict. Race independent issues against one EA and race first receipts at A1/A2 for a fresh one-piece SKU. Exactly one winner in each race. Concurrent first openings cannot both post. |
| INV05-04 recovery | Inject failure after append, projection, audit and outbox insertion separately. Assert all-or-none including receipt. In disposable privileged fixtures corrupt a balance, remove a projection and introduce an orphan. Grid detects each mismatch and posting fails. Restore from replay and compare versions and quantities. Crash consumer before acknowledgement and replay delivery without a second movement. |
| INV05-05 contract | Round-trip generated client, pagination, cursor tampering, wrong branch/location pairing, Tenant B IDs, unauthorized reads/writes, stale session, missing CSRF, role revocation before retry, injected fields, unavailable flags, audit redaction and missing outbox parent. Assert no sensitive output or unauthorized effects. |
| INV05-06 imports | Verify legacy receipt and reversal unchanged. New fixture selects one valid opening from mixed rows only after explicit approval. Replayed worker returns one movement, matching provenance and event. Reject ambiguous binding, duplicate opening and unauthorized branch. Prove reversible unused opening and blocked reversal after issue. |
| INV05-07 browser | Run receive → receipt → history → issue → correction, stale conflict, step-up, failed refresh and retry. Capture desktop, tablet and mobile at 1440/768/390 plus 320 CSS px, keyboard/focus, screen reader announcements, zoom, contrast and reduced motion. Record observed time, steps, errors and interventions separately from external validation. |
| INV05-08 migration and load | Rehearse empty and populated upgrade from the 24 local migrations, repeat deploy, drift check and flag rollback. Compare legacy IDs, counts, prices, audit and fixture openings. Verify catalog guard and branch deletion conflict. Run indexed grid and replay plans with 10,000 positions and 10,000 movements on one SKU. |

Proposed local commands after approval, with the existing disposable DB, queue and browser prerequisites configured:

```powershell
pnpm.cmd lint
pnpm.cmd exec eslint tests/inventory --max-warnings 0
pnpm.cmd typecheck
pnpm.cmd build
node --test --test-concurrency=1 tests/inventory/arithmetic.test.mjs tests/inventory/native.test.mjs tests/inventory/concurrency.test.mjs tests/inventory/recovery.test.mjs tests/inventory/contract.test.mjs tests/inventory/imports.test.mjs tests/inventory/browser.test.mjs tests/inventory/migration.test.mjs tests/inventory/load.test.mjs
node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs tests/import-commit/native.test.mjs tests/catalog-products/native.test.mjs tests/branch-settings/native.test.mjs tests/role-administration/native.test.mjs tests/audit-history/native.test.mjs tests/outbox/isolation.test.mjs
```

Record exact environment, commands, failures, skipped dependencies, security scans, generated diff, screenshots and query plans in IMPLEMENTATION_EVIDENCE.md and VERIFICATION.md after implementation. Missing tools block the relevant proof. No measured performance, merchant observations, WCAG certification or production readiness claimed.

## 8. Operations and rollback

- Proposed impact limited to Inventory API/service, workspace fixture wiring, scoped HTTP contract, authorized Catalog/Branch checks, opening target adapter, audit, additive database migration, generated client, Inventory page and dedicated tests. Reuse existing tools and the release migration manifest. No infrastructure or provider selection.
- Start with separate default-off API and UI fixture flags and tenant allowlist. Reject stage/live registration. Enable reads after migration and mapping validation, then test writes with audit and event prerequisites. Restrict legacy target switching even when flags change. Keep old imports readable.
- Synthetic workload hypothesis: 40 parallel reads, 10 writes on a hot tenant and concurrent Tenant B probes. Capture throughput, p50/p95, lock waits, query plans with EXPLAIN (ANALYZE, BUFFERS), pool use and queue age. Test 1 s lock and 5 s manual transaction budgets with bounded admission per tenant. Retain existing import budgets. Reject overload before acquiring locks. Retry only transient failures with the same source/key and bounded jitter. Workspace serialization and replay cost grow with contention and history. Measure before scaling. Storage grows per movement, index, audit and outbox fact.
- Record redacted request/correlation IDs, scoped internal actor and tenant identifiers, operation, latency, replay/conflict/denial counts, mismatch, rollback and queue failure metrics. Alert operators on any divergence, missing mandatory audit or dead letter. Calibrate latency and capacity thresholds from measured evidence.
- On divergence freeze affected writes, retain journal and evidence, isolate a backup, verify sequence, units, source uniqueness, actor, audit and event counts and rebuild a shadow projection from committed movements. Compare every position, investigate any ledger defect and require authorized review before controlled projection replacement and reopening. No public repair endpoint or direct journal edit.
- Rollback disables UI and new commands, pauses opening commits and drains in-flight transactions before reverting compatible binaries. Retain additive tables, history, source bindings and receipts. Verify old readers handle new audit kinds. Never route inventory-backed imports into fixture storage. Restore an isolated backup and reconcile before roll-forward if compatibility fails. Replay only undelivered events using original IDs.

## 9. Decision log and stop

| Decision | Classification and owner |
| --- | --- |
| Append-only ledger, atomic projection, scoped authorization, separate commitments and exact quantities | CONFIRMED by master INV-001/002, ADR-005 and [binding rules](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/AGENTS.md). |
| Existing stack, ADS and tooling | CONFIRMED within [ADR-024](../../adr/ADR-024.md) and G-18 boundaries. New providers excluded. |
| Owner-only manual posting, full compensations, per-variant unit mapping, one-piece cap across locations and catalog guard | PROPOSED for synthetic use. Product, Inventory and Architecture review under G-02/G-15. No new approval policy or real-world unit assumptions. |
| Clean-tenant opening port, fail-closed legacy boundary and verification consumer | PROPOSED for Inventory, Imports, Security and Architecture. Requires approval with this design. Existing fixture history stays intact. |
| Valuation, unsupported capabilities, jurisdiction, real merchant validation and rollout | BLOCKED beyond baseline under [decisions](../M00.05/DECISIONS_LOG.md) G-03/G-15/G-16/G-17. Finance, Product and applicable external reviewers retain ownership. |
| Phase B and Phase C | BLOCKED pending explicit human M03.05 design approval. M03.04 approval covers pricing only. |
| Merge and release | BLOCKED pending separate independent review, human merge approval and applicable [M03/RG2 evidence](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MILESTONE_GATES.md). Engineering and merchant operations own RG2. |

Resume only M03.05 after approval. No automatic progression.

## BC-03 inventory lookup

M03.05 only · 23 December 2026 IST

[Approved flow](../../product/BARCODE_FLOW_PLAN.md#bc-03) · [v3.4 §1A](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.05.md) · B03 / INV-001/002. The earlier design and evidence remain historical.

An authorized synthetic Owner chooses a branch and location in Inventory → Balances. Scan an exact primary or alternate code and press Enter, or type it and choose Find variant. Keep the manual SKU search and movement selection independent. Read the matched product, variant, SKU, unit, location, quantities and check time inline. Rescan to refresh. No quantity inference, drawer, stock command, approval or event follows a match.

1. Use the shared keyboard form and BC-02 GET /api/v1/catalog/products/lookup/barcode?code=000123 with the active workspace context. Reject malformed, missing, ambiguous and inactive matches without disclosing a candidate.
2. Only for an active match, GET /api/v1/inventory/balances with branchId, locationId and variantId. Keep existing cookie, context, permission, rate and unit checks. Require a single matching position and SKU before displaying any match. These are successive reads. No atomic snapshot across services is implied.
3. Preserve server decimals and units. Distinguish empty positions from mismatched stock. Withhold availability on drift. Clear on edits or context changes, cancel superseded reads, announce pending, failure and success, keep keyboard rescan available and wrap on mobile. On expiry or access change clear the view. Retry transient failures manually.
4. Compare repeated reads with the ledger and projection before and after. Exercise empty locations, stale responses, permission denial, manual lookup, reflow and existing receipt, concurrency and recovery paths. There is no application label reprint action to exercise yet. Repeat the no-movement assertion when that path exists.

Reuse both existing contracts and their query ownership. No schema, backfill, permissions, logs, API, events, quantity math or posting changes. Printing, counting, transfers and adjustment workflows remain separate. Roll back by removing the lookup and its mount or redeploying the previous web build. Retain stock history and use manual search. Independent review remains required before merge.
