# Barcode workflows and implementation adjustments

**Planning only · BusinessOS v3.4 · BC-01 to BC-12 · Proposal v0.1.0**

[Master Blueprint §0.2](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/MASTER_BLUEPRINT.md) · [Roadmap](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/ENGINEERING_EXECUTION_ROADMAP.md) · [Screen plan](../design/SCREEN_PLAN.md) · [Prompt coverage](#prompt-coverage)

The goal is to scan once to find the right work, verify the physical goods and let the existing business command record the result. Manual selection or entry remains available throughout. The BC references identify proposed changes for review. They grant no implementation, migration, provider or release authority. Preserve the original IDs, risks, dependencies and evidence.

## One shipment through the business

1. A buyer orders 12 small and 8 large units of one product at ₹100 and ₹125 per unit respectively. The approved PO is ₹2,200 before any applicable tax. The buyer can assign two carton labels in advance. A supplier label with a known packing list also works. Without either, the receiver finds the PO and keys in observed contents.
2. Carton A expects 10 small and 4 large. The receiver sees 14 expected units and ₹1,500 in authorized PO cost. They accept 10 small and 3 large and record one large as damaged for quarantine. The receipt makes 13 units sellable. Carton B still expects 2 small and 4 large. Scanning A again shows its receipt. The six remaining units stay open.
3. Products shows a separate barcode for each size. The small units already have a verified manufacturer code. Print three copies of the large variant label if missing on the accepted units. The quarantined unit stays out of the sellable label run. The same large code resolves in stock lookup, picking and POS.
4. A picker opens an allocated order for two large units, verifies both and packs two parcels. Dispatch each parcel independently. After just the first dispatch one unit is still outstanding. A cashier can sell the third available large unit by scan or search at the current selling price. The PO cost never sets that price.
5. The delivery bill carries one **Track delivery** QR. The customer sees both parcels, including one still awaiting dispatch. Carrier updates or an authorized manual action advance only the relevant parcel. The counter sale taken home needs no delivery link.

This is a synthetic acceptance fixture, with no competing stock or other allocations. Repeat with manual entry, different branches and a second tenant. Record actual outcomes only when the corresponding functionality exists.

## Current implementation and gaps

Paths below are relative to BusinessOS. **Web** means `apps/business-web/app/(owner-auth)/workspaces/`, **API** means `apps/api/src/`. File names in the existing areas are inspection points. Future components, tables and operations are design proposals.

| Area | Evidence in the checkout | Gap to close |
|---|---|---|
| Product listing | Web `products/variant-fields.tsx`, `products/products.tsx`, API `catalog-products/model.ts` and `catalog-products/service.ts` list and save. `packages/database/fixtures/schema.prisma` has optional `CatalogVariant.barcode` (48 characters). `packages/database/fixtures/migrations/20261214000100_catalog_products/migration.sql` protects normalized SKU uniqueness. | Existing barcode text can be absent or ambiguous. The list query searches product name, SKU and label. A scan needs an exact variant match and a safe path for existing duplicates. |
| Stock | Web `inventory/inventory.tsx` and `inventory/{adjustments,counts,transfers}/desk.tsx`. API `inventory/queries.ts`, `inventory/ledger.ts`, `inventory/adjustments.ts`, `inventory/stock-counts.ts`, `inventory/stock-transfers.ts`. | Reuse position, tally and custody actions. Separate finding a line from changing quantity. |
| Purchase | Web `purchase-orders/editor.tsx`, `review.tsx` and API `purchase-orders/{model,service}.ts`. Web `goods-receipts/inspection.tsx` matches SKU or barcode within the selected PO. API `goods-receipts/read.ts` loads barcode, open quantity and cost. `tests/goods-receipts/browser.test.mjs` exercises unknown input and a repeated SKU. | Selecting a line does not identify a carton, verify a manifest or assign labels. Existing browser coverage cannot establish physical scanner or printer support. |
| Orders, carriers and counter | [Screen designs](../design/SCREEN_PLAN.md), M05 and M06 contracts and `apps/pos/app/page.tsx` (shell). | These are planned workflows. There is no completed M05/M06 transaction path to retrofit. Use the owning work items and preserve their gates. |

## Identity and scan contract

| Code | Resolves to | Allowed use |
|---|---|---|
| Manufacturer barcode or internal item label | One stock variant and approved unit within a tenant | Many units can share it. Each colour, size or other sellable variant has its own identity. Keep SKU and variant ID stable. |
| Inbound carton | One physical box linked to a supplier, PO and receiving context | Preassigned internal label or a unique mapped supplier reference. A repeating case/product code alone cannot prove a box is new. |
| Work label | One authorized order or pick task | Opens work and asks for the required article. Never counts as an item. |
| Outbound parcel | One package and its packed line quantities | Map separately to carrier account and tracking number (AWB). One order can have several parcels and references. |
| Bill QR | A revocable, read-only view of the eligible delivery for that sale | Show minimal parcel progress. Separate from internal work codes, payment QR, invoice validation and carrier credentials. |

- Preserve raw input as text where needed, including leading zeros. Accept bounded, validated formats and strip scanner terminators only according to the approved format. Apply SKU normalization only on the SKU path. Reserve distinct internal prefixes and validate declared format and context. A manufacturer product code alone supplies no trusted contents, quantity or price. Do not follow scanned URLs or execute encoded commands.
- Resolve in the authenticated task context with tenant, role, branch, location, register or assigned work checked on the server. A proposed typed lookup accepts purpose, code and scope references. It returns the minimum permitted match, a safe no-match, wrong kind, conflict or inactive result. Never return another tenant's existence, supplier cost to a cashier or expected counts to a blind counter. Ambiguous SKU versus barcode requires explicit disambiguation. No first-match selection.
- One input event has one stable operation ID for retries. Two deliberate scans of the same unit code in an enabled quantity mode count twice. A retransmission of one event counts once. A carton or parcel rescan resumes its existing work. Serialize fast input per active draft, ignore stale responses after context change and recover uncertain outcomes by reading the command result before trying again.
- Every write still uses the owning domain's version, permission, idempotency and audit checks. Keep tenant-isolated relations, ledger transactions and outbox/inbox boundaries. Record actor, time, source, method and reason for manual overrides or reprints. No side effects on lookup. Use INR minor units for money and the approved unit precision for quantities.

## Adjustment sequence and code impact

Each heading is a separately reviewable planning reference. For existing work, request a scoped delta against the named item. For future work, apply in-contract checks at its normal milestone and record extra behavior for approval. No automatic execution.

### BC-01

**Catalog identity · M03.02 · first dependency.** In Web `products/variant-fields.tsx` and API `catalog-products/{model,service,controller}.ts`, accept a verified existing barcode or propose an internal code per variant. Give each a primary printable code and allow reviewed aliases. Preserve the optional legacy field and reads. Add a tenant-scoped alias relation in a new additive migration with variant FK, source, normalized value, unit, active/retired state and audit history. Enforce one unambiguous mapping per tenant and protect historical values from silent reassignment. Keep generated codes distinct from manufacturer identifiers.

Dry-run existing values first. Copy unambiguous entries idempotently, report blank, duplicate, SKU-colliding and unsupported values for owner review and retain manual SKU selection. Never rewrite old migrations or regenerate existing labels on import, edit or reprint. Verify duplicate saves under concurrency, archived goods, leading zeros and independent Tenant B reuse in `tests/catalog-products`. **Risk and rollback** — incorrect sale after a collision. Disable alias writes and resolution, preserve assigned history and legacy reads, reconcile before re-enabling.

### BC-02

**Product listing and shared input · M03.02–03 · after BC-01.** Add the scanner field to `packages/ui-web/src` and expose it via `index.ts`. Use it in Web `products/products.tsx` and the variant editor. Show SKU, distinguishing attributes, primary code, source and label status on the selected row. Scan an existing label to find its exact variant. On an unassigned variant, preview the proposed link and require authorized save. Provide generate, print and reprint with quantity and a human-readable SKU. Existing products can be listed before receipt or labelled afterwards without creating another product.

Extend the catalog service with exact lookup alongside existing text search. Provide a purpose-scoped server resolver for operational staff without granting catalog editing or owner list access. Verify search pagination, sibling variants, ambiguous and unauthorized results, keyboard fallback and label round-trip in `tests/catalog-products`, `tests/catalog-media` and `tests/ui`. **Risk and rollback** — focus capture or wrong variant. Disable scan input and retain standard search and SKU editing.

### BC-03

**Inventory · M03.05, M03.07–09 · after BC-02.** Use the stock screens and APIs above. Lookup selects a permitted position. Adjustment still requires quantity, reason and approval. In blind count mode show the operator's tally only, with deliberate correction. Verify transfer source at pick and destination at receipt against open quantities. A case quantity needs a verified conversion and confirmation. For fractional or unknown units request quantity manually.

Test wrong site, rescan, blind tally, short transfer and concurrent receipt in `tests/{inventory,adjustments,counts,transfers}`. Ledger totals must equal manual controls. **Risk and rollback** — duplicate stock posting. Disable scan entry per task and resume saved lines manually. Use approved compensating movements for confirmed errors.

### BC-04

**Carton planning · M04.02 · after BC-01.** Add optional carton rows to the PO editor and review. Record intended contents per PO line and destination. Allocate a unique internal ID per box, print now or at the dock and verify the applied label against that box. An unplanned delivery can start with the PO alone. Tie carton plans to PO version, invalidate unreceived labels after incompatible edits or cancellation, and preserve received history.

Extend API `purchase-orders/{model,service,controller}.ts` with carton identity and expected-line relations. Lock allocations against overplanning. Test multiple mixed boxes, duplicate supplier references, PO amendment, reprint and zero ledger impact in `tests/purchase-orders`. **Risk and rollback** — stale box on a changed PO. Stop allocation, retain printed mappings for reconciliation and allow normal PO-based receipt.

### BC-05

**Receiving and verification · M04.03 with M04.04 regression · after BC-02 and BC-04.** Extend Web `goods-receipts/{receipts,inspection,note}.tsx`, `quantity.ts` and API `goods-receipts/{read,model,service,controller}.ts`. Keep the existing manual receipt contract. Offer three entry paths into one inspection draft.

| Start | Populate | Receiver confirms |
|---|---|---|
| Scan supplier carton | Resolve a unique supplier label to a known packing list or parse an approved structured payload. Preview supplier, PO, carton reference, item variants, units, quantities, quoted unit prices and total if supplied. | Compare declared, ordered, open and actual quantities and permitted INR costs. Flag missing or conflicting data. A bare code with no mapping falls back to manual matching. |
| Find PO manually | Select supplier, approved PO and destination. Key in actual quantities or select lines by SKU. Assign an internal carton label if needed. | Check physical goods and discrepancies. Unknown products require an authorized catalog match before posting. Preserve the original manual route without a printer. |
| Scan preassigned label | Load that specific box and expected lines from the current PO. | Compare actual contents, affix the label to the correct box and scan back or verify the printed reference. Block mismatches and retired labels. |

Preserve existing order and location grants. A supplier declaration is evidence for review. Compute expected totals from authorized PO cost and unit precision. No automatic price updates. Show missing details explicitly. Route cost differences to supplier bill review in API `supplier-bills/service.ts`. Keep overages out of the receipt until the PO is corrected under its existing approval flow.

Bind observed carton contents to receipt lines and the receipt command key. Lock carton and open PO quantities at submit. Balance received against accepted, rejected and damaged quantities, using the approved quarantine handling. Post accepted stock once with the existing goods receipt transaction, evidence and outbox. A partial delivery leaves the remainder open for another box. A second receiver or lost response must recover the earlier result, including when retries use a different request key for the same posted box.

Verify all three routes, an unreadable label, mixed cartons, unknown SKU, forged totals, partial and excess receipt, a race and original SC-05 in `tests/goods-receipts` and `tests/supplier-bills`. **Risk and rollback** — duplicate receipt or cost drift. Pause carton claims, reconcile in-flight receipt IDs and open quantities before resuming manually. Preserve posted documents, movement IDs and variances.

### BC-06

**Unit labels after receipt · M04.03 and M03.02 · after BC-05.** On the posted goods receipt note group accepted quantities by immutable variant ID. Show accepted, already labelled, still needing a label and last print outcome. Reuse a verified manufacturer label. For a missing code let an authorized catalog editor allocate once and confirm the mapping. A receiver without that grant can flag missing labels and continue other work. Never auto-create a new variant during receipt.

For discrete units, suggest one copy per accepted unit still needing a label. Recheck a sample against the variant and let staff correct failed prints. Track label batches by receipt line, code, count, actor and reprint reason in the proposed receipt label history. A printer retry never replays the receipt. Exclude rejected and quarantined goods from sellable labels. A shared variant barcode cannot trace a particular physical unit back to a specific carton after mixing. Unique per-piece serials, lot tracking and automated pack conversions require separate decisions.

Test existing codes, missing codes, concurrent generation, partial print failure, reprint and no stock change. **Risk and rollback** — mislabelling. Stop printing, isolate affected batches, keep code history and verify manually before relabelling.

### BC-07

**Order intake and picking · M05.01–04 · after BC-02 and existing order prerequisites.** In the planned Orders, New order and Fulfilment screens, resolve item scans or manual selections to variant IDs. Use current server quotes, snapshots, booking conversion and reservations. Confirmation creates or exposes scoped pick work. Open by order/task code or queue. Show the permitted location, expected variant and progress. A correct item increments verified quantity within the remaining allocation. Manual verification uses the same limit. Save partial progress, surface missing or damaged items and confirm pick completion before packing.

Target the planned order API, allocation commands, `fulfillment_jobs`, `pick_tasks` and picker views. Audit task ID, actor, version and quantities. Reject wrong variant, excess, cancelled task, stale claim or wrong branch. Verify competing pickers, reconnect, short pick and no on-hand issue during picking. **Risk and rollback** — duplicate allocation or progress. Fall back to the queue with saved picks and recheck remaining reservations.

### BC-08

**Pack, dispatch and return · M05.05, M05.07–09 · after BC-07 for packing.** In Pick and pack, verify items again into a selected package. Bind a unique outbound label to the packed lines. Scan the parcel to review quantities, destination and handoff, then confirm dispatch. Update only those quantities, consume allocation and issue stock once. Show partial progress. Invalidate cancelled labels and prevent dispatch of incomplete or already issued work. In Return inspection, find the original sale or return authorization first, then match item and quantity before inspection.

Use planned package, shipment, dispatch, cancellation and return commands. Test a wrong order's item, double packing, split orders, cancellation racing dispatch, reprint, excess return and repeated dispatch. **Risk and rollback** — duplicate issue or restock. Suspend scan commands, recover package and movement history and resume authorized manual verification. Retain carrier and return links.

### BC-09

**Delivery vendors and exceptions · M05.06, M05.11–12 · after the M05.05 parcel contract.** Shipments binds each parcel to the tenant's carrier account and tracking reference. Use the planned provider-neutral create, label, track and cancel adapter with idempotent outbound requests. A timeout requires provider status reconciliation before rebooking. Maintain an authorized manual delivery path with reason and evidence when no provider is configured. Start with synthetic adapters.

Verify callbacks, scope by account, deduplicate provider event IDs and apply valid ordered transitions only. Reconcile missing, ambiguous or late updates through the existing inbox and operator queue. Project safe per-parcel progress and last verified time. Keep the internal order timeline, failed attempts and return-to-origin (RTO) visible to authorized staff. RTO arrival requires physical inspection. Delivery never verifies collection, COD remittance or refund.

Test invalid callbacks, retry, outage, wrong account, split delivery, failed delivery and RTO in the planned shipping adapter and timeline suites. **Risk and rollback** — false delivery. Pause provider writes, preserve event history and reconcile against authorized manual proof. Retain last confirmed status with freshness shown.

### BC-10

**Counter sale · M06.01–03 · after BC-02 and original register/order prerequisites.** Build within the existing `apps/pos` shell using shared UI, typed client and authoritative order, pricing, inventory and payment APIs. Focus scan entry when the register is ready. Show variant, attributes, SKU, quantity, INR unit price, permitted discounts, tax, availability and line total. One more genuine scan adds one discrete unit. Search by name, enter a SKU or correct quantity manually. Pause scanning during payment, dialogs or session loss. Restore held baskets with fresh prices and availability.

Revalidate at tender, confirm the order and issue the receipt only on the approved domain outcome. Never accept the barcode as payment evidence. Test rapid and replayed scans, register switch, manual parity, cart recovery, competing last-unit order, offline draft, lost response and failed print. **Risk and rollback** — duplicate sale. Disable scan entry, preserve cart and command IDs, reconcile uncertain sales before tender retry and reprint from the original receipt.

### BC-11

**Bill and customer tracking · M06.09 with M05.06 and M06.03 · after BC-09 and approved document issuance.** In Document details and eligible delivery receipt templates, place **Track delivery** beside a readable reference and manual support option. Use a separate opaque revocable token for a minimal read-only delivery view, scoped to that sale's eligible shipments. A bill issued before dispatch may show awaiting shipment. Show parcel progress, exceptions and last update. For a sale without delivery omit the QR. Preserve issued snapshots and numbering. Reprints use the original document. An expired link can be replaced separately after authorized verification.

Plan an isolated status projection and token record with digest, scope, expiry and revocation. Keep raw tokens out of logs and analytics. Apply rate limits, generic unavailable responses and no caching of sensitive views. Exclude names, phone, address, prices, proof images, carrier credentials and internal IDs. No sign-in, order lookup by invoice number alone, payment, cancellation or status mutation through the QR. Obtain privacy, security and applicable document approval before publishing.

Test valid, guessed, expired and revoked links, split shipments, no delivery, inaccessible provider, immutable reprints and visual separation from payment and statutory QR codes. **Risk and rollback** — disclosure. Disable public resolution and new QR placement, revoke affected access and keep issued records intact with manual support.

### BC-12

**Assurance and rollout · M08.02–04, M08.07 and later M12.05.** Test each slice when implemented. Repeat integrated checks at M08. Mobile later reuses the contract and manual path, including denied camera permission and interrupted offline drafts. No dependency on mobile for web delivery.

1. Add contract cases in `tests/contracts`. For approved API changes update `packages/api-contracts/src/index.ts`, `packages/api-contracts/openapi.json`, `scripts/contracts/generate.mjs` as applicable and regenerate `packages/api-client/src/index.ts`. Verify older clients without new fields. Exercise migration twice on synthetic data, ambiguous legacy codes, tenant constraints, permissions and concurrent writes.
2. Run the worked example on desktop, tablet and phone with keyboard and manual controls. Record first-match correctness, task time, corrections, retry outcomes and stock reconciliation. Test focus, announced feedback, visible errors and reflow. Record real scanner, camera and label-printer results separately from simulated input. Mark unavailable checks NOT_RUN with reason.
3. Roll out by approved scope in dependency order. Dry-run lookup and compare against manual resolution before enabling writes. Keep separate switches for lookup, receipt, printing, task scanning, POS, carrier and public tracking. For rollback pause affected writes, resolve pending operations by ID, compare PO, ledger, reservations, order, collection and shipment totals, then resume manual work. Preserve aliases, issued IDs, audit records and history. No destructive rollback.

## Change review

**Proposal BC · 23 December 2026 · version 0.1.0.** Approval date pending for every adjustment. The proposed review owners below describe responsibilities. No reviewer or gate signoff is implied. Each section above covers the intended outcome, compatibility, tests and rollback. Use BC-12 for common deployment safeguards.

| Change | Affected requirements | Proposed review owners | Alternative and reason for the proposal |
|---|---|---|---|
| BC-01–02 | CAT-001–003 | Catalog, Architecture | Free-text codes cannot reliably identify a variant. Keep legacy reads and add validated aliases. |
| BC-03 | INV-001–004 | Inventory, QA | Retain manual selection while reusing the same posting commands to prevent divergent stock histories. |
| BC-04–06 | PUR-001–003, CAT-001, INV-001–002 | Purchasing, Inventory, Finance | A PO number alone cannot distinguish several physical boxes. Keep manual inspection and reconcile supplier claims against the PO. |
| BC-07–08 | OMS-001–004, RET-001, INV-003 | Orders, Warehouse, QA | A single order-wide dispatch cannot represent partial fulfilment. Verify and issue by parcel. |
| BC-09 | OMS-004–005, RET-003 | Logistics, Security | Manual delivery remains available when no approved vendor can provide verified updates. |
| BC-10 | POS-001–003, PRC-001 | Retail, Finance | Retain keyboard entry. One shared pricing path prevents scanner-specific totals. |
| BC-11 | FIN-007, OMS-005 | Billing, Privacy, Security | Manual tracking support remains available. A revocable projection avoids exposing internal order details to the bill holder. |
| BC-12 | Master §§19–21 | QA, Operations, Security | Simulated scans alone cannot confirm hardware behavior or rollback safety. |

## Decisions before implementation

- Product and operations must confirm accepted supplier formats, sample manifests, cost visibility, case conversion policy, internal label format, print sizes and scanner hardware. Default to keyboard input and explicit manual matching for unknown formats. New libraries or device integrations require applicable ADR-024/G-18 review.
- The proposed default is one code per variant, repeated on physical units. A unique identity for every physical piece requires G-02/G-15 approval and a separate serial lifecycle design. A one-piece setting alone does not authorize serialization.
- Preserve stock integrity review including applicable RG2 regression, design approval before high-risk code and independent review before merge. Existing approvals do not cover changed concurrency, tenant, financial or public access boundaries. Preserve G-05 for live carrier choices, G-06 for invoice policy and G-12 for tracking access, retention and revocation. No live vendor or public tracking endpoint is enabled by this plan.

## Prompt coverage

Open the [Amibey v3.4 execution prompts](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/README.md) directly. Check the [live tracker](../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv) for current status. The table maps focused §1A review checks to source prompts. A related BC reference can span several contracts. Execute only the authorized part of one item.

| Work item | Plan | Owning feature |
|---|---|---|
| [M03.02](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.02.md) | [BC-01](#bc-01) | Products, variants and SKU lifecycle |
| [M03.03](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.03.md) | [BC-02](#bc-02) | Product media and search |
| [M03.05](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.05.md) | [BC-03](#bc-03) | Stock movement ledger and projections |
| [M03.07](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.07.md) | [BC-03](#bc-03) | Stock adjustments and quarantine |
| [M03.08](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.08.md) | [BC-03](#bc-03) | Physical counts and cycle counts |
| [M03.09](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M03/M03.09.md) | [BC-03](#bc-03) | Inter-branch stock transfer |
| [M04.02](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.02.md) | [BC-04](#bc-04) | Purchase order drafting, approval and lifecycle |
| [M04.03](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.03.md) | [BC-05](#bc-05) + [BC-06](#bc-06) | Goods receipt and quality disposition |
| [M04.04](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.04.md) | [BC-05](#bc-05) | Supplier bill and payable groundwork |
| [M05.01](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.01.md) | [BC-07](#bc-07) | Orders aggregate and immutable snapshots |
| [M05.02](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.02.md) | [BC-07](#bc-07) | Manual/social order draft and server quote |
| [M05.03](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.03.md) | [BC-07](#bc-07) | Confirmation and reservation allocation |
| [M05.04](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.04.md) | [BC-07](#bc-07) | Pick list and fulfilment workbench |
| [M05.05](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.05.md) | [BC-08](#bc-08) | Packing, parcels and dispatch |
| [M05.06](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.06.md) | [BC-09](#bc-09) | Shipping adapter, tracking and manual delivery |
| [M05.07](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.07.md) | [BC-08](#bc-08) | Partial fulfilment and split locations |
| [M05.08](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.08.md) | [BC-08](#bc-08) | Cancellation, void and authorised override |
| [M05.09](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.09.md) | [BC-08](#bc-08) | Return authorization, receipt and inspection |
| [M05.11](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.11.md) | [BC-09](#bc-09) | Failed delivery, RTO and carrier reconciliation |
| [M05.12](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M05/M05.12.md) | [BC-09](#bc-09) | Order timeline, attribution and controls |
| [M06.01](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M06/M06.01.md) | [BC-10](#bc-10) | POS register and cashier session |
| [M06.02](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M06/M06.02.md) | [BC-10](#bc-10) | POS cart, scan and counter pricing |
| [M06.03](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M06/M06.03.md) | [BC-10](#bc-10) | Mixed tender and POS order confirmation |
| [M06.09](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M06/M06.09.md) | [BC-11](#bc-11) | Invoices, receipts, credit/debit documents |
| [M08.02](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M08/M08.02.md) | [BC-12](#bc-12) | Synthetic full operating-day acceptance suite |
| [M08.03](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M08/M08.03.md) | [BC-12](#bc-12) | Transaction concurrency and load test |
| [M08.04](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M08/M08.04.md) | [BC-12](#bc-12) | Security, privacy and abuse review |
| [M08.07](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M08/M08.07.md) | [BC-12](#bc-12) | Deployment, migration and feature-flag rollout |
| [M12.05](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M12/M12.05.md) | [BC-12](#bc-12) | Mobile workflow depth and performance |
