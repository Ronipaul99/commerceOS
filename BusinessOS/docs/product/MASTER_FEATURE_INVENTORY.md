# Master feature inventory — v3.4

Derived from master; independent product modules, not a sidebar replacement or service decomposition. Complete within approved release scope. All details and exceptions in the master remain binding; the [feature trace](FEATURE_TRACEABILITY.csv) maps every existing execution item.

| ID | Module | Legacy trace / work items | Required capabilities | Daily experience |
|---|---|---|---|---|
| B01 | Order Management (OMS) | OMS; M05.01–M05.03, M05.08, M05.12 | Create/confirm orders; draft, cancellation, line snapshots, allocation, channel/employee attribution, history and separate states | One entry; actionable orders and next steps; no repeated status entry |
| B02 | Product Catalog | CAT / PRC; M03.01–M03.04, M12.04 | Products, categories, typed attributes, variants, SKU/barcodes, media, pricing, lifecycle and imports | Simple add product; advanced attributes/price policies on demand |
| B03 | Inventory | INV; M03.05–M03.10 | On-hand/reserved/available, ledger, reservation expiry, adjustments, quarantine, counts, transfers, valuation and reconciliation | Stock visibility, receive/correct stock, actionable low stock; explainable suggested replenishment |
| B04 | Purchasing | PUR; M04.01–M04.04, M12.01 | Suppliers, PO approval, partial receiving, inspection, supplier bills/payables, landed costs, returns | Receive stock once; draft replenishment suggestions, supplier balances and due actions |
| B05 | Social Commerce | SOC; M04.09–M04.10 | Live sessions, product queue, bookings/holds, expiry, order conversion and attribution | Fast booking from session; no duplicated customer or order data |
| B06 | Point of Sale (POS) | POS; M06.01–M06.03, M06.08 | Registers, scan/cart, hold/resume, discount, mixed tender, receipts, close and variance | Fast keyboard/barcode billing, repeat-submit recovery; online-first |
| B07 | Fulfilment | OMS-004 / OMS-005; M05.04–M05.07, M05.11 | Pick/pack, partial/split shipments, dispatch, tracking, pickup, failed delivery/RTO | Employee work queue, actionable dispatch; bulk operations pending approval |
| B08 | Returns & Exchanges | RET / OMS-007; M05.09–M05.11, M06.07 | Eligibility, RMA, inspection, stock disposition, replacement, exchange, credits/refunds | Find original sale, guided resolution; no double receipt/refund |
| B09 | Payments & Collections | FIN-001–005; M06.03–M06.07, M06.11 | Evidence/verification, partial/advance/split, allocations, settlements, COD, disputes, chargebacks | Paid vs due vs settled clearly distinguished, overdue follow-ups |
| B10 | Accounting | FIN; M06.08–M06.11, M04.04, M12.01 | Operational cashbook, expenses, supplier/customer dues, costs, contribution, reconciliation, exports | Money received/to receive/to pay/spent, daily close and accountant detail; full GL gated |
| B11 | Invoices & Billing | FIN-007 / PRC; M06.09, M03.04 | Receipts, invoices, numbering, credit/debit notes, configurable tax and immutable documents | Generate once from sale; clear tax setup and corrections |
| B12 | Customers (CRM) | CRM; M04.05–M04.08, M12.02 | Profiles, addresses, history, tags, merge, enquiries, quotations, follow-up, balances | Find customer quickly; see history and follow-up next action |
| B13 | Employee Management | WF; M02.09, M11.01–M11.08 | Employee identity, branch, role, attribution, shifts, attendance, leave, gated payroll, future incentives | Task-specific access, own attendance and manager approvals |
| B14 | Analytics & Reports | AN; M07.01–M07.03, M07.09, M12.02 | Business metrics, filters, freshness, drill-down, export and schedules | Answer owner questions; accurate numbers with source links and completeness |
| B15 | Multi-Branch Management | OWN / INV / section 20; M02.02–M02.05, M03.09 | Workspaces, branches/locations/registers, branch grants, transfers, consolidated views | Switch context safely; see permitted branch performance |
| B16 | Integrations & APIs | INT; M10.01–M10.08 | Channel setup, keys/scopes, public reads, gated order ingestion, webhooks, logs and sandbox | Guided integration, permissioned logs, no external authoritative duplicate |
| X01 | Business Workspace & Onboarding | OWN / AN; M02.01–M02.08, M07.02 | Identity, workspace setup, guided import, activation checks, dashboards and quick actions | Essential-first setup and contextual configuration without bypassing gates |
| X02 | Proactive Operations | AUT; M07.04–M07.08, M12.03 | Task/approval center, notifications, automation presets, run history and failure visibility | Delegate routine work and surface exceptions; auditable approved rules |
| X03 | Security, Settings & Data Governance | OWN / §20; M00–M02, M08, M12.06 | RBAC/ABAC, audit, privacy, settings, export, backups and recovery | Clear permissions, explain errors, owner control; no unauthorized access |
| X04 | SaaS Plans & Platform Admin | SAAS; M09.01–M09.09 | Trials, entitlements, billing, usage, support, tenant administration | Clear charges and limits; separate restricted platform console |
| X05 | Mobile and Platform Foundation | §16 / §19 / §21; M01, M08, M12.05–M12.08 | Role-aware mobile, shared APIs, secure infrastructure, quality, scale and release | Fast mobile tasks, reliable state and recoverability |
| F01 | Future Storefront | STR-F; MF.01–MF.03 | Native storefront, builder, checkout, customer account | Deferred; no runtime implementation |

## Barcode workflow across modules

[Proposed adjustments and acceptance checks](BARCODE_FLOW_PLAN.md) refine the journeys below. This crosswalk retains the existing feature inventory and release scope.

| Modules | Operator outcome | Review references |
|---|---|---|
| B02 Product Catalog, B03 Inventory | Find the exact variant, reuse or issue a label and verify stock at the permitted location | BC-01–03 |
| B04 Purchasing, B02 Product Catalog | Receive by supplier carton, preassigned box or manual entry. Reconcile costs and label accepted units | BC-04–06 |
| B01 Orders, B07 Fulfilment, B08 Returns | Verify the right items, dispatch individual parcels and recover delivery or return exceptions | BC-07–09 |
| B06 POS, B11 Invoices & Billing | Scan or key in a sale, recover a receipt and track an eligible delivery separately from payment | BC-10–11 |
| Cross-module assurance | Compare manual and scan outcomes, isolation, recovery and later mobile behavior | BC-12 |

## Existing checkpoint coverage

The [M00–M02 assessment](../transition/M02_RECONCILIATION_PLAN.md) records what the current implementation and tests substantiate. The [live tracker](../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv) remains the status source. Module entries describe target capabilities and their approved delivery boundaries.

## Scope changes under review (not added to execution queue)
| Decision | Candidate | Boundary / next evidence |
|---|---|---|
| FIN-EXP-01 | Complete accounting engine: chart of accounts, journals, balanced postings, subledgers, cash/bank accounts, bank reconciliation, financial periods, P&L, balance sheet, cash flow and accountant controls | Design accountant-reviewed recognition/cost/tax, opening balances, corrections, reconciliation, migration and controls; separate approved ADR and work items; no double-entry claims today |
| POS-EXP-01 | Authoritative offline POS | Evaluate actual shop connectivity; model conflict-safe stock, offline money proof, reconciliation and recovery before approval. Online-first remains baseline |
| UX-EXP-01 | Editable mode presets/contextual dashboards | Validate personalization and role/entitlement isolation; no new access or hardcoded sector |
| OPS-EXP-01 | Automated task assignment, advanced replenishment suggestions, bulk pick/dispatch | Assess exact overlap with baseline and approved automation allowlist. New behavior needs change proposal, per-record authorization, preview, partial-success handling, dedupe and audit |
| UX-EXP-02 | Daily cross-domain close, unified balances, business health | Compose truthful existing data and source links; new metrics/actions require approval and reconciliation |
| UX-EXP-03 | Regional languages and guided contextual assistance | Validate actual localization scope; no claims of shipped translations |
| GROWTH-EXP-01 | Forecasting, AI assistant, loyalty/campaigns | Expansion/future, separate approval and evaluation |

Existing conditional payroll, partner writes, statutory tax and other gates remain as defined. No new capability is approved for release by listing it here.
