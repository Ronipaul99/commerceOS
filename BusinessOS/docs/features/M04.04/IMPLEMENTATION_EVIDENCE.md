# M04.04 · Supplier bill and payable groundwork

22–23 December 2026 · PUR-003 · G-03/G-06 defaults · PROD-034 B04/B10

[Design](DESIGN.md) · [Verification](VERIFICATION.md) · [Invocation](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.04.md)

## Demonstration

1. As the authorized synthetic owner, open Operations → Goods receipts → a posted GRN → **Supplier bill**. Alternatively start at Operations → Supplier bills → Unbilled deliveries. The GRN determines the supplier, PO and branch.
2. Select any other outstanding GRNs on the same invoice. Check the quantities, unit prices, tax, shipping, dates, reference and supplier total. Use the supplier document. A note is optional. Zero can represent a line the invoice omits.
3. Select **Check differences**. Review the supplier total alongside the total calculated from entered figures. Check each delivery against billed and accepted units. Resolve transcription errors with **Edit invoice**. The comparison is read-only.
4. **Save draft payable** records immutable evidence, including discrepancies. A saved draft keeps the supplier-stated amount due. Match status describes the evidence only. It cannot confirm payment. The owner must follow up on any discrepancy.
5. Open the draft from Outstanding drafts or its linked GRN. Inspect the linked order and deliveries without re-entering the supplier or items. On an uncertain response retry the same draft. After a reload, check the journal or GRN before trying again.

## Changed areas and effects

| Requirement | Relative paths | Behavior |
| --- | --- | --- |
| PUR-003 | apps/api/src/supplier-bills/{model,service,controller}.ts | Purchasing reuses scoped receipt access. Signed pages, source selection, preview, capture and immutable draft review. Fresh scope and version checks, normalized supplier reference and idempotency. |
| Evidence and consistency | packages/database/fixtures/schema.prisma, packages/database/fixtures/migrations/20261222000400_supplier_bills/migration.sql, infra/release/m02-migration-rehearsal.json | Additive draft journal and receipt links. One association per GRN. Same tenant/order enforced by composite keys, supplier deduplication, append-only triggers and deferred outbox and source checks. No balance, payment or stock changes. |
| API | packages/api-contracts/openapi.json, packages/{api-contracts,api-client}/src/index.ts, apps/api/src/http/transport.ts | Six typed private operations and a safe BILL_CONFLICT response. No paid, status, supplier, tenant, branch, actor or currency override fields. |
| Access and composition | apps/api/src/workspaces/{feature,synthetic}.ts, tests/workspaces/fixture.mjs, scripts/local/session.mjs | Existing owner, supplier, inventory, PO and GRN requirements plus explicit bill permission. Synthetic local launcher, web flag and signed consumer. No hosted activation. |
| Event | apps/api/src/supplier-bills/verification.ts, apps/api/src/{imports/worker,inventory/verification}.ts | Reuse leased delivery and inbox primitives. purchasing.supplier_bill_recorded v1 contains bill and order IDs. The signed verifier checks order, tenant, branch, correlation and receipt count, then acknowledges. No settlement or messages. |
| B04/B10 | apps/business-web/app/(owner-auth)/workspaces/ with supplier-bills/{page,bills,editor,comparison}.tsx, layout.tsx, navigation/{context.tsx,map.ts,shell.tsx,workflows.tsx}, goods-receipts/{note,receipts}.tsx | Role-aware Operations entry, mobile and desktop forms, discrepancy review, duplicate retry, history, receipt handoff and source drill-down. Supplier payments remain planned. Existing components, workspace styles and purchase money formatting reused. |
| SB01–04 | tests/supplier-bills/{fixture,native.test,migration.test,browser.test}.mjs | Synthetic A/B fixtures, unchanged inventory, replay, permissions, worker, PostgreSQL and responsive browser verification. |

## Accounting and access boundaries

The journal row is the authoritative **draft**. The PO, GRNs and stock ledgers retain ownership of their original facts. Variances preserve both quoted and submitted values and a comparison snapshot, including quantity open at capture. The supplier total may differ from the recomputed total. In that case it remains visible with a review flag. No payment promise, matching label or stock movement changes a payment state. No COGS, profit, final liability, tax validity or statutory claim.

One bill can combine up to 50 whole unbilled receipts for a single order. The UI shows the chosen receipt and up to 49 others. The workflow does not split an individual GRN between invoices. Every selected variant is represented once. An unrecognized bill item, multi-order invoice or post-save correction needs separate review. No silent cost allocation on partial receipts.

Invoice reference and note use existing tenant- and bill-bound sealing. Keyed digests deduplicate supplier references and bind replay to actor, body and version. The authorized draft journal displays the supplier reference. Private notes stay on the detailed record. Authentication, workspace version, CSRF and current inventory grants apply even after a successful save. Reference text and costs stay out of URLs and queue payloads.

## Rollout and recovery

Use BUSINESSOS_SUPPLIER_BILLS_FIXTURE_UI only with the synthetic workspace, supplier, PO, receipt, inventory and adjustment flags. Disable entry and bill writes to roll back. Keep migration 34, journal, links, receipts, lookup and sealing keys. Drain signed verification jobs. Check outbox, inbox and dead-letter evidence against the bill ID and linked order before replay. Never recreate a bill to repair a job. Restore a matched backup in isolation, reconcile draft totals per currency, unique invoice keys and receipt associations, and require financial/security review before reopening. Prefer a forward correction. No deletion, automatic credit, transfer or stock reversal.

## BC-05 · Supplier bill regression

24 December 2026 IST · M04.04 / PUR-003 / PROD-034 B04 and B10 · [Approval and design](DESIGN.md#bc-05-supplier-bill-regression) · [Test results](VERIFICATION.md#bc-05-supplier-bill-verification)

The [v3.4 task](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.04.md) requires proof that a scan cannot authorize a financial change. The [carton workflow](../../product/BARCODE_FLOW_PLAN.md#bc-05) identifies M04.04 as regression coverage for receiving. The change adds two test files to this work item and preserves existing acceptance evidence.

| File | Purpose |
| --- | --- |
| [carton-billing.test.mjs](../../../tests/supplier-bills/carton-billing.test.mjs) | SB05 exercises the actual NestJS routes with PostgreSQL. Compare saved costs, quantities, receipt links, journal count and outbox count before and after scanning, receiving, previewing and explicitly saving drafts. Include cross-tenant denial, revoked positions, CSRF, stale versions, forbidden overrides, retry, duplicate reference, a disputed draft and a clean match. |
| [carton-browser.test.mjs](../../../tests/supplier-bills/carton-browser.test.mjs) | SB06 follows the synthetic owner from supplier scan to posted receipt, supplier invoice comparison and outstanding draft. Reopen the receipt and bill, then verify the PO source. Check keyboard access, visible focus, narrow reflow and automatic prefill without assuming a supplier total. |

**Existing ownership.** [Receipt posting](../../../apps/api/src/goods-receipts/service.ts) rejects extra amount fields. The [invoice editor](../../../apps/business-web/app/%28owner-auth%29/workspaces/supplier-bills/editor.tsx) seeds received quantities and PO prices from the authorized GRN handoff. [Bill source and capture](../../../apps/api/src/supplier-bills/service.ts) read the current PO and linked physical quantities and run the [server comparison](../../../apps/api/src/supplier-bills/model.ts) on each preview and save. The [review screen](../../../apps/business-web/app/%28owner-auth%29/workspaces/supplier-bills/comparison.tsx) distinguishes stated and calculated amounts, review reasons and original documents. An authorized entry may record a price difference for review. It cannot change the PO, stock cost or payment status.

**Impact and rollback.** No production file, migration, OpenAPI operation, client, screen, permission, event or dependency changed. Withdraw the new tests independently if necessary and retain the evidence. There is no database rollback. If a future regression is detected, stop affected bill writes, reconcile the PO, GRN, supplier reference, draft and verification event, and preserve the original records for review. Never repeat stock receipt or infer payment to repair a discrepancy.
