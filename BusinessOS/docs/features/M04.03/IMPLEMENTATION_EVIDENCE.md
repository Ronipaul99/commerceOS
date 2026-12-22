# M04.03 · Goods receipt and quality disposition

22 December 2026 · PUR-002 · INV-AC3 · SC-05 · PROD-034 B04/B10

The requester approved the [synthetic design](DESIGN.md) before implementation. Work is local on c2a68f8 with the existing M04.01 and M04.02 changes. [Verification and open gates](VERIFICATION.md) records the measured results. No PR, independent reviewer, merge or release is represented.

## Operational flow

1. An elevated owner opens Operations → Goods receipts or **Receive goods** on an approved PO. The web app checks receipt access independently of navigation. Choose the receiving location, enter the supplier delivery reference and optionally record the invoice.
2. Scan a keyboard SKU or barcode, or find and add an open item. Each line requires an actual delivered quantity and explicit acceptance or inspection. Enter any lot reference. Record damage separately from other defects and explain exceptions. Isolate these goods physically.
3. Review accepted, isolated and outstanding quantities before confirming. Re-enter inspection after a stale order. Retry an uncertain response with the original key. After navigation or reload check the order’s receipt history and compare the supplier reference on the GRN.
4. Open the numbered GRN to print the supplier copy, trace accepted stock back to its ledger movement and inspect current exception decisions. The supplier copy excludes private inspection notes. A different qualified stock manager reviews the inbound discrepancy in Stock adjustments. A rejected or withdrawn review keeps affected units isolated until an authorized re-review.
5. Receive further shipments using distinct references. On short closure only remaining quantities can be released. A fully received order retains its commercial approval history. Physical receipt does not settle a supplier obligation.

## Implementation trace

| Requirement | Files relative to BusinessOS | Impact |
| --- | --- | --- |
| PUR-002, SC-05 | apps/api/src/goods-receipts/{controller,model,read,service}.ts, apps/api/src/purchase-orders/service.ts | Five private operations. Version plus receipt count guards, tenant and supplier scoped delivery deduplication, keyed replay, partial shipments, exact unit splits and PO revision, cancellation and close protections. |
| INV-AC3 | apps/api/src/inventory/{adjustments,adjustment-sources,ledger,queries}.ts | Inventory owns stock and maker/checker review. Trusted GRN references, manual reversal protection, custody for isolated unique pieces and transactional receipt inspection sources. |
| Integrity | packages/database/fixtures/schema.prisma, packages/database/fixtures/migrations/20261222000300_goods_receipts/migration.sql, infra/release/m02-migration-rehearsal.json | Additive migration 33 adds goods_receipts, receipt_lines and receipt_dispositions. Composite keys, unique references, immutable rows and deferred quantity, cost, movement and inspection checks. No historical stock conversion. |
| Coordination | apps/api/src/goods-receipts/verification.ts, apps/api/src/inventory/verification.ts, apps/api/src/imports/worker.ts | One purchasing.goods_received v1 outbox event plus stock and adjustment events in one transaction. Signed BullMQ references and the receipt-verification inbox check event, GRN and accepted movement evidence. The worker never posts stock. |
| Authorization and integration | apps/api/src/workspaces/{feature,synthetic}.ts, apps/api/src/http/transport.ts, scripts/local/session.mjs, tests/workspaces/fixture.mjs | Explicit synthetic policy, existing supplier, PO and stock dependencies, CSRF, workspace revision, elevated owner and position grants. Existing transport redaction and safe conflict codes. No hosted enablement. |
| API contract | packages/api-contracts/openapi.json, packages/{api-contracts,api-client}/src/index.ts | Regenerated browser methods listReceivingOrders, getReceivingOrder, listGoodsReceipts, getGoodsReceipt and postGoodsReceipt. No input for caller-defined tenant, cost, movement or approval. |
| PROD-034 | apps/business-web/app/(owner-auth)/workspaces/ with goods-receipts/{page,inspection,receipts,note}.tsx and quantity.ts, layout.tsx, navigation/{map.ts,context.tsx,shell.tsx,workflows.tsx}, purchase-orders/{orders,review}.tsx, inventory/{page,inventory}.tsx | Scoped Operations entry, PO handoff, exact preview, scanner and manual entry, offline and recovery states, role-specific links, responsive receipt and private print boundary. Reuses workspace and purchase document styles. |
| GR03-01–07 | tests/goods-receipts/{fixture,migration.test,native.test,browser.test}.mjs | Synthetic PostgreSQL, Redis, HTTP and Chromium evidence. |

## Controls and operating limits

- Open quantity equals ordered less cancelled less all delivered units. Delivered equals accepted plus damaged plus other rejected. Only accepted stock enters on-hand. Zero accepted produces no movement. A review changes the quarantine breakdown without adding sellable inventory. Approved cost is preserved in integer minor units.
- Posting locks workspace authority and the PO head, processes variants in stable order and revalidates stock in Inventory. All writes roll back together. Receipts use the existing inventory limit of 120 calls per tenant and actor per minute, a 5-second queue deadline and 1/3/5 second lock, statement and transaction timeouts. The existing 1-second lock limit is stricter than the proposed 2 seconds. Maximum 50 lines. Large deliveries and multiple exception reviews increase work under the tenant lock.
- The immutable header, lines and disposition links preserve actor, membership, event, version, movement and review evidence. Delivery, invoice, lot and inspection text use existing tenant-bound sealing. Keep sealing and lookup keys with matched backups. No new finance postings, external calls, camera dependencies, statutory documents or automatic write-offs.
- Monitor event lag, failed deliveries, unresolved inspections, negative open quantities, stock mismatch alerts and 409/429/503 rates. Five expired dispatch attempts dead-letter the event. Inspect the linked GRN, stock and review records before controlled job recovery. Never resubmit a delivery to repair a verification job.

## Rollback

Disable BUSINESSOS_GOODS_RECEIPTS_FIXTURE_UI and deny receipt writes through the synthetic policy. Drain verification jobs and retain inbox, audit and idempotency evidence. Keep receipt-aware PO and stock guards installed while any GRN exists. A return to older code could release delivered units or double-count stock. Preserve migration 33. Reconcile each PO version, cancelled and open quantities, movements, pending inspection sources and posted quarantine against the GRN. Restore a matched database, queue and keys in isolation if needed. Require independent stock and security review before reopening. Prefer a forward fix. No automatic deletion, reversal or supplier settlement.
