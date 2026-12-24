# M04.04 · Supplier bill and payable groundwork

22 December 2026 · STANDARD · 041/123 · PUR-003, G-03/G-06, PROD-034 B04/B10

[Invocation](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.04.md) · [Master §0.2, §6.4 and SC-05](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [Tracker](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv) · [M04.03](../M04.03/VERIFICATION.md) · [ADR-024](../../adr/ADR-024.md)

## Scope and decisions

- CONFIRMED. Existing M02 transition and M03/RG2 signoffs cover continuation. M04.01–03 are implemented locally and in review. The preceding GRN acceptance exercise passed. This standard item permits one-run implementation under the existing synthetic defaults. Separate financial/security review, explicit human merge authorization and M04 RG2 domain evidence remain required.
- CONFIRMED. Fictional stock-led Tenant A/B only. Existing PO, receipt and Inventory permissions, workspace session, PostgreSQL/Prisma, private API, signed queue and ADS apply. Source evidence is immutable. No new technology or provider.
- PROPOSED implementation choices for synthetic testing. One draft per normalized supplier invoice. Link one to 50 whole unbilled receipts for one PO, once each. Derive supplier, location scope, branch, currency and unit precision. Explicitly enter the invoice date, due date and total. Allow zero quantities for omitted items to expose discrepancies. Partial deliveries remain distinct. A split of one receipt between invoices, multiple POs per bill, charges outside supported fields and post-save correction require later product review.
- BLOCKED outside this item. G-03 Finance/Product valuation and profit, G-06 statutory tax and legal invoicing, P1 settlement, credits, landed-cost allocation, general ledger, services, regulated items and currency conversion. Use only documented supplier amounts and raw PO snapshots. No invented rates, allocation, automatic terms calculation, payment, mark-paid action or vendor communication. G-16 validation remains pending.

## Journey and responsibility

An elevated verified owner opens Operations → Supplier bills or follows a GRN. Select a delivery and optionally other unbilled deliveries for that PO. Copy the supplier reference from evidence when available. Show PO, branch, outstanding units, accepted, rejected and damaged counts, source price, quoted tax and shipping. Seed the normal path with delivered quantities and unit costs. Confirm supplier figures, dates and reference. Leave ambiguous partial tax and charges for explicit entry. Offer a private note. The server previews the same comparison it will save. Review differences, edit or explicitly save the outstanding draft. Discard unposted edits with confirmation. History and source links support follow-up. The saved record is immutable. An error after capture requires supervised investigation with source records preserved.

Expose empty lists, loading, invalid quantities/dates, duplicate invoice, stale receipt set, session loss, permission denial, offline and uncertain response recovery. Preserve the exact key on retry and clear sensitive data on workspace change. No browser storage of financial inputs. Responsive labeled fields and line cards, focus, keyboard, inline alerts, reduced motion and accessible review states follow [ADS](../../design/DESIGN_SYSTEM.md) and [amendment](../../design/PRODUCT_UX_AMENDMENT.md).

## Ownership and consistency

Purchasing reads PO versions, lines and GRNs in the existing tenant transaction. The supplier bill command owns only its append-only draft journal, associations and event. Inventory, PO versions and GRNs stay untouched. A draft records a stated outstanding amount with MATCHED or REVIEW comparison. Neither means approved, settled or posted accounting. No balance is inferred from a promise. No total across currencies. An invoice line quantity compares to selected physical receipt quantities, receiving defects remain visible separately, and ordered less cancelled less received remains open. Compare supplier price to the PO, supplier tax and shipping to raw quoted figures. Partial allocations with nonzero evidence require review without proration. Compare stated total to line extensions plus entered tax and shipping. Use existing PO half-even extension at eight-place quantity scale and integer currency minor units (exponent 0–6). Never derive tax. Save even conflicting evidence for review after explicit confirmation.

Migration 34 adds supplier_bills (tenant/id UUID PK, number bigint, scoped supplier/branch/order/version and member/user/event FKs, dates, currency, exponent, stated bigint, status, encrypted reference/note bytea, keyed reference, command digest and fingerprint, immutable JSONB comparison and timestamp) and supplier_bill_receipts (tenant/receipt PK, bill/order and receipt FKs). Enforce same order, tenant and branch through composite keys, one supplier invoice and one linkage, immutable evidence and required outbox. History by tenant/number and due date. No backfill. Hold workspace authority then PO head lock, re-read eligibility and versions, compare normalized keys, and commit header, links and purchasing.supplier_bill_recorded v1 atomically. Exact replay after fresh authorization returns original identity. Signed verification uses event and aggregate references with inbox deduplication. Read directly from PostgreSQL after commit.

## Private contract under /api/v1/supplier-bills

Cookie and X-Workspace-Context-Version on every route. CSRF and quoted If-Match "POversion-receiptSequence" on preview and create. Idempotency-Key on create. DTOs are closed. UUID identifiers, ISO local dates, quantities as unsigned strings (16 whole, 8 fractional maximum subject to unit), unsigned minor amounts up to 18 digits. Exact generated schemas live in [OpenAPI](../../../packages/api-contracts/openapi.json).

| Operation | Input and output |
| --- | --- |
| GET /receipts | cursor and limit 1–50. Page of unlinked GRN summaries with order, supplier and branch |
| GET /receipts/{receiptId} | PO version, receipt sequence, currency, exponent, quote, ordered/open line data, authorized unlinked GRNs and inspection quantities. Already linked receipts use the journal filter |
| POST /preview | BillInput → comparison with line variances, expected total, flags and status. No writes |
| POST / | Same body → 201 draft id, number and status. Recompute under lock |
| GET / | cursor, limit and optional receiptId. Page of drafts with amount, dates, status, supplier and PO |
| GET /{billId} | Header, actor, source snapshots, private evidence, line comparisons and receipt links |

Example input shape (replace placeholders with authorized UUIDs). {"receiptIds":["<GRN>"],"reference":"INV-12","invoiceDate":"2026-12-18","dueDate":"2027-01-17","shippingMinor":"0","totalMinor":"1500","note":"","lines":[{"variantId":"<SKU>","quantity":"6","unitCostMinor":"250","taxMinor":"0"}]}. A payment flag, supplier override, duplicate line, invalid date or excess precision fails closed. Shared code/message/details/requestId errors. 400 malformed selector/body or key, 401 session, 403 scope/CSRF, 404 invisible object, 409 duplicate or stale, 422 invalid fields, 429 throttle, 503 unavailable. Signed keyset cursor bound to scope and page size.

## Access, reliability and verification plan

Owner requires explicit synthetic supplier bill read or write, PO/supplier and receipt read access plus all selected branch/location/item grants. Other staff including stock reviewers cannot access bills. Recheck reads and replay. Never include raw reference, notes, money, secrets or customer data in logs or jobs. Use the existing request correlation, member and immutable journal as audit evidence. No files, webhooks or external integrations.

Expect a few receipts per order with hot tenant/PO locks. Reuse 120 calls per principal/tenant per minute and 1/3/5 second lock/statement/transaction limits. Limit pages and set-based line reads. Monitor lag, conflicts, duplicate attempts, failures, stuck drafts and lock time. Verification is eventual, five expired dispatch attempts dead-letter. Investigate evidence before operator replay. No external side effects or worker changes to money. Storage grows with immutable snapshots. No production estimates.

- SB01 exact amounts, date/precision and mismatched tax, price, quantity, defects and total.
- SB02 PostgreSQL HTTP SC-05 with two GRNs, matching and discrepant drafts, no change to stock, no paid input, same-key replay, duplicate references, linked receipts, revoked grants, tenant separation and concurrency.
- SB03 migration, rollback on insert fault, signed verification, expired lease, query plan, local latency and recovery.
- SB04 Chromium authorized handoff, mismatch review, retry, history and responsive checks. Run lint, typecheck, builds, contracts, dependency, static and secret scans, local smoke and adjacent regressions. Record exact commands and gaps in verification.

Roll out only in the synthetic composition with BUSINESSOS_SUPPLIER_BILLS_FIXTURE_UI and purchasing dependencies. Roll back by disabling entry and writes, draining jobs and retaining schema and evidence. Restore matching data, keys and queue in isolation. Reconcile unique references, receipt links, draft totals and inbox before resuming. No destructive downgrade or invented compensating payment.

## BC-05 supplier bill regression

24 December 2026 IST · M04.04 only · PUR-003 · G-03/G-06 · PROD-034 B04/B10

**CONFIRMED.** The requester approved “Approve BC-05 for M04.04 only” for the [updated prompt §1A](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.04.md). The [BC-05 plan](../../product/BARCODE_FLOW_PLAN.md#bc-05) calls for supplier bill regression. The [M02 closeout](../../M02_CLOSEOUT.md), [M03 closeout](../../M03_CLOSEOUT.md) and [M04.03 verification](../M04.03/VERIFICATION.md) provide the local baseline. The live M04.04 tracker remains IN_REVIEW. This approval covers regression work. Financial, security and human merge reviews remain separate.

An authorized receiving owner scans a mapped supplier reference or an internal carton label. A scan only identifies a box. After explicit inspection and posting, the authorized billing owner follows the GRN to Supplier bills. The server loads the linked order, authorized GRN and current open amounts. It carries over an available invoice reference and the received quantities. Only a supplier invoice provides the stated amount and dates. Check differences, correct entry errors or explicitly save the disputed draft for supplier follow-up. Reopening the box returns the original GRN. Manual receiving and bill entry remain available.

**Contract and limits.** Retain the original design above and its policies, recovery and rollback. Use existing GET carton lookup, POST carton receive, GET bill source, POST preview and explicit POST bill capture. No new API, client, schema, currency, tax rule, permission, UI or event is proposed. The receipt command owns accepted movements. Only bill capture may append the draft, receipt links and purchasing.supplier_bill_recorded event. Server comparison must run even for direct capture. A typed invoice price can differ from the approved quote and must remain separate. No scanner amount, comparison override, paid field, inferred settlement or automatic valuation is allowed. Existing tenant, position, write policy, CSRF, If-Match and idempotency controls apply. Keep G-03, G-06, P1 and RG2 review boundaries unchanged.

**Checks before completion**

- SB05 with synthetic Tenant A/B and the M04.03 mixed carton fixture. Reject forged scan and receipt costs, totals, mismatched identities and unauthorized bill access. Confirm zero journal entries on scan, receipt, rescan or preview. Compare approved INR prices and receipt splits with a disputed invoice. Verify stored flags, replay and duplicate protection, unchanged quantities and costs, a separate matched carton, one receipt link per draft and one event per save.
- SB06 in Chromium. Enter through the scanner, inspect, open the linked GRN and bill, verify prefilled quantities and cost, explicit invoice total, comparison, outstanding draft and source navigation. Check keyboard, focus, reduced motion, narrow reflow and screenshots. Repeat existing SB01–04, migration, HTTP contracts and security checks.
- Preserve historical evidence. Remove only the new tests and evidence if the regression package needs withdrawal. Any defect that would change approved financial policy requires separate review. Do not advance to another item.
