# M03.04 · Pricing, tax display and discount controls

**Phase A · Revision 1 · 14 December 2026 IST · BLOCKED pending human design approval**

[Work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M03/M03.04.md) · [Master §§0.2, 6, 16–20, 23–24](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [Decisions](../M00.05/DECISIONS_LOG.md) · [ADS](../../design/DESIGN_SYSTEM.md) · [Experience amendment](../../design/PRODUCT_UX_AMENDMENT.md) · [Operations](../../product/PROACTIVE_OPERATIONS_AND_UX.md)

PRC-001/002 · B02 · PROD-034 · G-06 · M03/RG2 · HIGH. This proposal covers synthetic stock-tracked products only. It grants no production, tax, release or merge approval. Approver, date, decision reference and independent reviewer are pending.

## 1. Baseline and decision requested

The Owner should be able to set one selling price, see when it takes effect, and understand how an authorized discount changes the result. Staff must never gain an override or cost access by changing a request. The proposed demonstration uses fictional Tenants A and B. No merchant validation has taken place.

Inspected feature/M03 at 709a934 with existing uncommitted catalog changes. M02 checkpoint continuation was previously authorized. M03.01–03 are in review. M03.04 is NOT_STARTED. This design depends on those local contracts and does not sign off earlier items.

| Existing implementation | Design consequence |
| --- | --- |
| [Products](../../../apps/api/src/catalog-products/service.ts) and [model](../../../apps/api/src/catalog-products/model.ts) use tenant-scoped variant IDs, product versions and soft archival. Product editing requires an elevated Owner. | Price by saved variant ID. Keep separate price versions. Do not add a writable price to product input, alter SKU history or change activation. |
| [Workspace](../../../apps/api/src/workspaces/service.ts), [branches](../../../apps/api/src/branch-settings/service.ts) and [role policy](../../../apps/api/src/role-administration/policy.ts) | Recheck current workspace authority in the transaction. CASHIER_SALES supports branch sales under register and shift conditions. It contains no pricing grant. BRANCH_MANAGER_STOCK conveys no monetary permission. |
| [Import validation](../../../apps/api/src/imports/validation.ts) uses exact minor-unit strings with injected currency precision. [Onboarding](../../../apps/api/src/onboarding/service.ts) checks version references. | Neither an imported price nor a completed setup step establishes an approved monetary or tax policy. No automatic backfill, policy inference or onboarding edits. |
| [Audit capture](../../../apps/api/src/audit-history/capture.ts) uses allowlisted actions and fields. [Catalog evidence](../M03.03/VERIFICATION.md) covers search and private media. | Add narrowly scoped pricing audit rules after approval. Keep media, product search, generic file handling and existing permissions unchanged. |

**Decision requested from the founder or qualified reviewer:** Approve or amend the synthetic scope, precedence, arithmetic, authorization and reprice rules below. The proposed defaults apply only to tests after approval. Real currency, tax, cost and discount policies remain separately gated.

## 2. Owner and staff journeys

1. In the existing Products editor, select a saved variant. Show its selling price, configured currency, current validity and tax display status together. Empty state says “No price set”. A missing policy shows “Pricing setup required” and prevents publication. Do not substitute zero. A draft can have a schedule prepared. Only active products and active variants qualify for a sales preview.
2. Enter the selling price in configured major units, choose the tax display from permitted choices and review the effective time. Default scope is the workspace. Advanced controls expose the optional branch, channel, comparison amount, cost snapshot for authorized users, and start/end time. Present the configured time zone and UTC offset. Reject ambiguous local times until the Owner chooses an offset.
3. Preview the change against a selected scope. Show the source schedule, previous and proposed values, rounding, any discount and whether the total is final. Confirm before saving. Refresh from the server with the recorded version and next effective change. A separate history view shows who changed what and when, with restricted fields omitted. A correction creates another revision. Cancel before save leaves the old schedule intact.
4. For an active item, preview a quantity with no discount by default. An authorized Owner may request one line or order adjustment within explicit policy limits. An exceptional price override requires a separately authorized action, step-up and a reason. Show both original and proposed unit prices and the resulting difference. A cashier requesting either action is denied. No generic approval queue or new staff grant.
5. Keep unsaved entries after validation or transient failure. Focus the invalid field. During submission announce progress and prevent duplicate submits. Retry the identical command using the same key. For stale pricing show the prior and current authorized values, require a fresh preview and explicit reconfirmation. Never auto-accept a changed amount. On workspace or authority change cancel outstanding reads and clear restricted values.

Use existing ADS tokens, typography, form, notice and disclosure patterns in the [product editor](../../../apps/business-web/app/(owner-auth)/workspaces/products/products.tsx). Keep ordinary price editing visible, advanced conditions collapsed and costs out of unauthorized responses. Use labeled decimal inputs, keyboard-operable controls, inline errors, a live result, visible focus and reflow down to 320 CSS px. Preserve the sidebar. No independent navigation module.

## 3. Proposed evaluation contract

All rules in this section require design approval. The server owns time, authority, policy versions, unit prices, caps and totals. No external side effects while holding database locks.

| Invariant | Evaluation and failure |
| --- | --- |
| Eligibility | Resolve authorized branch and configured internal channel. Recheck tenant status, product, variant, unit scale, policy and effective time using a single database instant. Unknown scope or missing configuration fails closed. No external channel runtime. |
| Schedule | Half-open UTC windows [start, end). Null end is open. Resolve branch + channel, then branch, then channel, then workspace. Only effective windows participate. No same-scope overlap. No price yields PRICE_UNAVAILABLE. An invalid matching policy blocks the quote instead of silently selecting a cheaper fallback. |
| Money and quantity | Single configured ISO currency and exponent. Wire money as unsigned base-10 minor-unit strings. Persist BIGINT. Parse entered decimal strings exactly. Reject excess fractional digits, mixed currency, negative values and overflow. Quantity is a positive decimal string within NUMERIC(20,6) and the approved unit scale. No floating-point math. No unit conversion. |
| Discount | Default deny without an explicit monetary authority and limit. Accept an amount or a percentage as integer basis points. Evaluate caps on the server against the original eligible amount before rounding and again against the applied amount. Never exceed the eligible subtotal. No stacking of order and line discounts, promotions or overrides. Reject duplicate variant lines to prevent cap splitting. |
| Order of operations | Resolve sale price → authorize any exceptional replacement → extend by quantity → round line once to minor units → apply permitted line discount **or** allocate one order discount → evaluate permitted tax treatment → sum rounded lines. Comparison price and raw cost never determine discounts. No negative line or total. |
| Rounding proposal | Use integer ratios with half-even ties for synthetic tests only. For an order discount, apportion by eligible extended line amounts. Floor shares, then award residual units by descending fractional remainder with ascending variant UUID as the tie-break. Reject nonzero discounts on a zero subtotal. Allocated shares must sum to the approved amount. No intermediate floating point or implicit currency scale. |
| Tax display | Record INCLUSIVE or EXCLUSIVE when configured, otherwise UNCONFIGURED. With no approved treatment, show the merchandise subtotal, label tax unavailable and return null tax and payable totals. Never infer tax-free status. Only an explicitly approved fixture policy may supply a synthetic breakdown. Inclusive amounts must reconcile net + tax to gross. Exclusive amounts add the supplied tax once. Missing or mismatched treatment prevents a final quote. No statutory formula or rate. |
| History and cost | Preserve raw cost in minor units and capture time separately from selling price. Unknown stays null. Carry an immutable restricted snapshot reference for the eventual order consumer. No valuation, margin, profit or inventory writes. |

Example synthetic arithmetic for review: a unit price of 501 minor units times quantity 2 gives 1002. A permitted fixed discount of 2 gives a merchandise subtotal of 1000. Missing treatment leaves tax and payable null. With two equal eligible lines and a one-unit order discount, the lower UUID receives the residual unit. These examples set no business threshold.

## 4. Ownership, persistence and concurrency

Pricing owns the following additive PostgreSQL/Prisma records. Every scoped identity includes tenant_id UUID. Use composite references to existing tenant, configured branch, variant and membership/user pairs. IDs are UUIDs, versions positive integers, timestamps TIMESTAMPTZ. Immutable versions retain creator and creation time. Database checks enforce valid ranges and nonnegative monetary values.

| Proposed relation | Fields and constraints |
| --- | --- |
| pricing_policies | Immutable key (tenant_id, version), currency CHAR(3), exponent SMALLINT, rounding rule, approved tax treatment reference/version nullable, effective_from, authority policy reference/version. Trusted synthetic fixture binding only. Deny missing policy. No new policy administration screen. |
| price_lists | (tenant_id, id), branch_id nullable, channel_code nullable, revision, updated_at. Unique scope with NULLS NOT DISTINCT. Validate the branch and allowlisted channel server-side. Workspace list may exist empty. |
| prices | (tenant_id, id), list_id, variant_id, revision, valid_from, valid_until nullable, sale_minor, comparison_minor nullable, tax_display, policy_version, cost_snapshot_id nullable, supersedes_id nullable, creator. Unique list/variant/revision. Resolve only unsuperseded windows. Append replacements and any retained prior interval pieces under lock. Index tenant/list/variant/start DESC and supersedes references. Reject retroactive edits. |
| product_cost_snapshots | (tenant_id, id), variant_id, policy_version, cost_minor, captured_at, restricted actor. Link by tenant and variant. Absent input preserves the previous snapshot. Explicit unknown requires cost-write authority. |
| pricing_commands | Unique (tenant_id, membership_id, idempotency_key), action, canonical request fingerprint, request_id, receipt IDs and revision, occurred_at. Keep privileged override evidence with the authorized actor, branch, original and replacement amounts, policy and restricted reason. Redact public audit summaries. |

First edit creates or obtains the scope under unique constraint. Lock the list before testing overlaps and compare its revision. Use a virtual revision 1 for an absent list to match the existing positive ETag contract. A successful first write publishes revision 2. A first-edit race has a single winner. Under the same transaction append schedule versions, receipt and audit record. Fail all writes on audit failure. Same key and payload returns the recorded receipt after reauthorization. Changed payload conflicts. Read history by descending effective revision and ID with an opaque scope-bound cursor. Never delete historical rows.

For a preview, read consistent effective versions and sign a canonical digest binding actor, tenant, branch, channel, normalized lines, price IDs, selected scopes, policy, authorized adjustments and result. A future order command must call the internal reprice operation in its own transaction at creation and confirmation. Serialize against relevant list creation and replacement via stable, ordered tenant/variant locks shared with schedule writes. Recheck the clock, permissions, competing higher-priority schedules and all inputs under lock. Return either the evaluated snapshot or PRICE_CHANGED. A valid signature alone cannot authorize an old price. No order mutation or public confirmation endpoint here. M05.01–03 own freezing, order audit and outbox. This slice uses authoritative reads with no derived index, external event subscriber, queue or background activation job.

## 5. Proposed internal REST and typed client

Prefix /api/v1/pricing. Require the existing authenticated session and X-Workspace-Context-Version. Use origin and CSRF on POST/PUT, private no-store responses, X-Request-Id, strict field allowlists and generated OpenAPI types. UUIDs are scoped. All times are RFC 3339 instants with explicit offsets. Reject unknown properties, client-supplied tenant, approval, caps, monetary policy, tax amount, computed total or arbitrary unit price in a preview.

| Method and path | Input | Success |
| --- | --- | --- |
| GET /variants/{variantId}/schedule | Optional branchId, channelCode. Exact editing scope. | 200 {revision,currency,exponent,taxDisplayOptions,windows,capabilities}. ETag is the quoted revision. An absent list returns revision 1. |
| PUT /variants/{variantId}/schedule | If-Match and Idempotency-Key. {branchId?,channelCode?,validFrom,validUntil,saleMinor,comparisonMinor?,taxDisplay,costMinor?,replacePriceId?,reason}. Replace only a selected current window or append a nonoverlapping interval. | 200 {priceId,revision,policyVersion,effectiveFrom} and new ETag. |
| GET /variants/{variantId}/history | Same scope, limit 1–100 default 25, cursor optional. | 200 {items,nextCursor}. Items include priceId, revision, effective interval, saleMinor, comparisonMinor, taxDisplay, policyVersion, actor label and recordedAt. Cost only with explicit authority. |
| POST /preview | {branchId,channelCode,lines:[{variantId,quantity,discount?}],orderDiscount?,priorProof?}. Discount is exactly {amountMinor} or {basisPoints}. | 200 {currency,exponent,policyVersion,evaluatedAt,lines,subtotalMinor,discountMinor,taxMinor,payableMinor,taxStatus,proof}. Each line includes variantId, quantity, priceId, revision, sourceScope, unitMinor, discountMinor, subtotalMinor, taxDisplay, taxMinor and payableMinor. |
| POST /overrides | Idempotency-Key. {previewInput,priorProof,variantId,replacementMinor,reason}. Require an unchanged, undiscounted preview and a policy-authorized replacement. | 201 {overrideId,preview}. Bind override to this specific quote input and actor. A retry returns the original receipt. Internal reprice must resolve overrideId from the signed proof, reload its bound receipt and revalidate current authority and limits. No catalog price edit or reusable bearer authorization. |

Window fields are priceId, revision, validFrom, validUntil, saleMinor, comparisonMinor, taxDisplay and policyVersion, plus authorized costMinor. A blank reason, unknown price ID, invalid decimal, multiple discounts, invalid channel, mixed policy or missing branch cannot produce a payable quote. Errors use {code,message,details,requestId}. 400 malformed inputs, 401 expired session, 403 denied action or cap, 404 out-of-scope object, 409 VERSION_CONFLICT, PRICE_CHANGED, WINDOW_OVERLAP or key reuse, 422 PRICE_UNAVAILABLE, invalid policy or quantity, 429 throttled, 503 temporary dependency failure. Return safe field hints only. Allow retry of transient failures and never retry a conflict automatically.

## 6. Authority, protection and failure handling

| Principal | Read | Write and override |
| --- | --- | --- |
| Verified Owner, entitled workspace | Scope-checked schedule, preview and history. Cost requires a separate capability. | Step-up plus pricing edit permission. Separate cost permission and distinct override permission with a configured ceiling, reason and audit. No blanket bypass. |
| Cashier, manager or other member | Existing role templates grant no direct pricing access. Future sale service can request only a scoped projection under separately authorized register/shift conditions. | Deny editing, cost, override and discount. Never map stock quantity limits to money. |
| Wrong tenant, unassigned branch, revoked authority, disabled entitlement | No records or sensitive existence hints. | Deny and record safe outcome. |

Use existing workspace and branch checks plus trusted pricing-specific capabilities. Validate permissions on every replay and before returning costs. Store reasons only in restricted records. Exclude them, proofs, cookies, raw payloads, costs and customer data from operational logs. Use distinct managed signing material. Webhooks, external calls and uploaded files are inapplicable. Reuse request throttling and bounded database timeouts. Proposal for profiling: 50 distinct lines per preview, batched reads, deterministic lock order, 2 s lock and 3 s statement budgets within the existing 5 s HTTP timeout. Fail closed on lock timeout. Measure high-contention list updates before considering finer locks. No new infrastructure or SLA.

## 7. Verification plan after approval

These are future acceptance tests. No runtime evidence or merchant usability result is claimed.

| Case | Fixture and required observation |
| --- | --- |
| PRC01 exact arithmetic | Run unit vectors for exponents 0, 2 and 3, fractional quantity, ties in both directions, allocation conservation, overflow and negative rejection. Exercise inclusive/exclusive fixture responses and missing treatment. |
| PRC02 schedules | PostgreSQL with two tenants, A1/A2 and two allowed internal channel fixtures. Assert each precedence level, exact boundary before/at cutover, history retention, invalid references, overlap rejection and no inherited unauthorized scope. |
| PRC03 authorization | Test missing CSRF, stale workspace, modified price or totals, revoked grant, another tenant's variant, unauthorized cost reads, cashier discounts and cap violations. Assert no mutation and no sensitive response. |
| PRC04 race and recovery | Two edits with one ETag produce one winner. Duplicate a command, change the payload, simulate response loss and force audit failure. Verify one durable change or complete rollback. Reprice after concurrent edit, new higher-priority list, policy change and timed cutover. Require PRICE_CHANGED and renewed acceptance. |
| PRC05 UI | Chromium Owner edits a saved variant, previews, saves and reads prior history. Exercise conflict recovery, unauthorized states, hidden cost, keyboard, focus, contrast, reduced motion and reflow at 320, 390, 430, 768, 1280, 1440 and 1920 px. Capture screenshots and observed completion steps. |
| PRC06 scale and recovery | Rehearse upgrade with seeded M03.03 data, fresh deploy, drift and repeat deploy. EXPLAIN ANALYZE scoped lookups over 10,000 synthetic variants, record cold/warm latency and lock contention across A/B. Test feature rollback and restore. |
| PRC07 downstream | Test the internal quote/reprice contract in Phase B/C. Actual confirmed-order matching, deduplicated consumption and immutable line snapshots require M05.01–03. Record as NOT_RUN until those exist. |

Planned commands include pnpm.cmd lint, pnpm.cmd typecheck, API and Business Web builds, database db:validate, node scripts/contracts/generate.mjs --check --base-ref with the reviewed base SHA, pricing unit tests, node --test --test-concurrency=1 tests/pricing/native.test.mjs tests/pricing/browser.test.mjs, and existing product, role, branch and profile regressions. Run SAST, secret scanning and migration preflight against the resulting change. Proposed pricing test files do not yet exist.

## 8. Operations and approval boundary

Gate via explicit pricing policy composition and matching fixture UI flag, both off by default. Monitor redacted request IDs, latency, reprice conflicts, denials, audit failures and database lock timeouts. Investigate unusual override counts under restricted access. Disable writes and the UI on inconsistent totals or missing audit. Preserve history, receipts and snapshots, roll back compatible images, restore an isolated backup and reconcile revisions before reopening. Budget for history retention, extra indexes and synchronous reads. No destructive migration rollback.

| Decision | Disposition and responsible party |
| --- | --- |
| Stock-led workspace, server authority, minor units, independent review, ADS, approved stack | CONFIRMED by PRC-001/002, ADR-004, ADR-024 and the prompt. Keep G-02/G-15 unsupported capabilities disabled. |
| Synthetic precedence, half-even rounding, residual allocation, permissions, cap enforcement, override proof and schedule correction semantics | PROPOSED for founder/qualified reviewer approval before any code. No default discount limit or real currency is authorized. |
| Live tax treatment, currency and jurisdiction | BLOCKED under G-06 and G-17. Tax accountant/legal and merchant must approve relevant tax treatment. Product, Finance/Legal and Architecture own jurisdiction and currency approval. Keep statutory calculations, issuance and live regional behavior disabled. |
| Valuation, release and order confirmation | BLOCKED for valuation under G-03 (Finance and Product). Raw cost snapshots only. M03/RG2 stock acceptance, G-11 hosted qualification and M05 confirmation evidence remain separate. |
| Human signoff | PENDING. Record reviewer identity, date, revision and explicit scope or requested amendments. Resume only M03.04 after approval. A separate financial/security review is mandatory before merge. |

**Stop at Phase A.** No migrations, API changes, product UI changes, tracker updates or next work item are authorized by this document.
