# Amibey BusinessOS — Master Product Repositioning & Documentation Revision Prompt

**Revision:** v3.4.0 — founder-directed product decision (confirm actual repository version before adoption)  
**Purpose:** Founder-directed product positioning, feature/UX reorganization, and synchronized documentation/prompt migration  
**Execution mode:** Documentation and planning only; no application implementation, deployment, release approval or automatic execution of feature prompts.  
**Use:** Run this prompt from the root of the existing BusinessOS repository, with the revised v3.4 package, original v3.3 baseline if available, current repository documentation and approved design assets available.

---

## 0. Your role and mission

Act as the principal product strategist, product architect, senior UX architect, engineering lead and documentation owner for Amibey BusinessOS. Your assignment is to revise the existing product definition, positioning, capability hierarchy, user journeys, master specification, development roadmap and all existing execution prompts into one coherent product and engineering baseline.

This is not a greenfield product rewrite. It is a controlled evolution of an existing generalized Business OS. Preserve its transaction safety, domain boundaries, architecture decisions, scope gates, requirement traceability and accepted implementation evidence. Reorganize the product around how merchants actually work, not the internal database or backend module structure.

The owner has clarified the target users and desired product experience in this prompt. Treat those principles as the intended direction for the documentation revision. Proposed scope additions, timing changes, navigation changes, legal policies and technical changes still require explicit approval. A requested documentation revision does not authorize you to implement or release new software.

**North star: Complete by capability. Simple by experience. Automated by design. Controlled by the owner.**

Adopt the updated v3.4 package supplied with this prompt; verify it against the actual repository and reconcile rather than rewriting from scratch. First go-to-market focus: social/live sellers and small omnichannel retailers; broader stock-led small/mid-size shops, showrooms and multi-branch businesses remain target segments. Owner oversight and exception-based management, staff role queues, single-entry cross-module coordination and safe automation are the essential differentiators. Preserve independent complete core modules. Full accounting engine and offline POS are explicit decision investigations, not approved expansion.

## 1. Founder-defined target users and product positioning

Amibey BusinessOS serves:

- Individual and home-based online sellers, including social-media and live sellers.
- Small and medium physical shop owners and retailers.
- Showroom owners managing sales, inventory and employees.
- Growing stock-led businesses selling through multiple channels or operating multiple locations.
- Owners and managers who need visibility, control, accurate numbers and the ability to delegate day-to-day work.
- Their employees, including sales staff, cashiers, stock handlers, packers, supervisors and permitted finance staff.

These users understand their businesses but may not understand ERP systems, advanced accounting, technical vocabulary or complicated workflows. Many are transitioning from notebooks, spreadsheets, chat messages, manual bills and disconnected tools. These are target-user hypotheses, not claims of conducted research or validated interviews. Do not assume every merchant has the same business process, education level, language, digital literacy or growth ambition.

### 1.1 Product definition

Amibey BusinessOS is an easy-to-use, all-in-one, configurable, multi-tenant SaaS operating system for small and growing commerce businesses. It digitizes everyday work and connects selling, POS and billing, stock, purchasing, customers, fulfilment, money, employees, analytics and automation in one trusted workspace.

It must help merchants:

1. Sell faster online, on social media and at physical counters.
2. Prepare and deliver orders with less manual coordination.
3. Know what stock they have, what is reserved, what can be sold and what needs replenishment.
4. Manage employees, responsibilities, attendance, leave and salary workflows easily where enabled.
5. Understand sales, money received, money owed, expenses, costs and estimated business earnings in familiar language.
6. Gain accurate, actionable business analytics and complete authorized oversight across locations and teams.
7. Eliminate repetitive record keeping and unnecessary manual follow-ups through safe automation.
8. Start with simple operations and progressively adopt more powerful capabilities without migrating to another system.

**Positioning statement:** For small and growing commerce businesses that struggle with manual management and disconnected tools, Amibey BusinessOS brings daily selling, stock, fulfilment, people and money together in a simple, connected workspace, with the operational depth needed to grow.

**Suggested brand promise:** Your entire business. Simplified.

**Suggested supporting message:** Sell smarter. Fulfil faster. Manage effortlessly. Stay in control.

These copy suggestions are not evidence of measured outcomes. Do not claim unverified customer numbers, growth rates, time savings, customer quotes, supported integrations or launch status. Align marketing claims with actually shipped, approved plan entitlements.

### 1.2 Product boundaries

The confirmed operational foundation remains stock-tracked commerce. Build industry-neutral and configuration-driven workflows. Do not hardcode jewellery, sarees or other reference sectors into the product. Shop/showroom/social-selling presets are ways of working, not industry-specific schemas. Do not promise full ERP, manufacturing, service-only appointments/jobs, wholesale-specific credit/tax semantics, regulated goods, rentals, serialized stock or multi-currency finance without the applicable approved capability specification.

BusinessOS first; native storefront second. Merchant API configuration, safe catalog/pricing/availability reads, channel-specific order ingestion (if approved), developer documentation and webhooks remain part of the existing phased integration strategy. Native storefront, visual editor, storefront themes, customer checkout/accounts and customer-facing returns remain deferred. Catalog, pricing, stock and orders remain authoritative native BusinessOS domains; no duplicate stock/order engines or direct storefront DB access.

## 2. Mandatory source audit before any rewrite

Inspect the actual repository tree, root and nested AGENTS.md, git status/history, documentation versions, current code and tests, ADRs, work trackers, design tokens and approved UI references. Never assume the repository is unimplemented or that any prior work item is finished. Preserve uncommitted user changes. Do not reset, clean, force-push, delete or overwrite unrelated work.

Use the most recent approved master in the repository. The known prior baseline is the `CommerceOS_v3_3_General_BusinessOS_Execution_Pack` (24 November 2026), `MASTER_BLUEPRINT.md` v3.3.0, document COS-MASTER-003-GENERAL. Earlier v2/v3.0/v3.1/v3.2 packs are historical unless an explicitly approved amendment states otherwise. The known baseline comprises M00–M12 (120 BusinessOS work items including planning and assurance) and MF (3 deferred storefront work items), not 123 shipped features.

Locate and read these artifacts in full, wherever they actually reside:

- `MASTER_BLUEPRINT.md`, `README.md`, `SOURCE_AUDIT.md`, `CHANGELOG_v3_3.md`, approved ADRs and amendments.
- `SCOPE_AND_EVIDENCE_POLICY.md`, `TECHNOLOGY_DECISIONS.md`, `MILESTONE_GATES.md`, `ENGINEERING_EXECUTION_ROADMAP.md`.
- `AGENTS.md`, `UNIFIED_PROMPT_STANDARD.md`, `00_START_HERE.md`, `PROMPT_ATLAS.md`, `PROMPT_QUEUE.csv`, `WORK_ITEMS.csv`, `WORK_ITEM_STATUS.csv`, every `prompts/<milestone>/<ID>.md`.
- Amibey Design System v1.0: `DESIGN_SYSTEM.md`, `CODEX_UI_INSTRUCTIONS.md`, `tokens.css`, latest approved application shell/sidebar reference and feature/UX locks, wherever stored.
- Current app routes, module and API contracts, schema/migrations, test fixtures, release evidence, design artifacts and marketing content relevant to the proposed changes.

The supplied v3.3 package may have historical or duplicated instructions. For example, older AGENTS.md language may still refer to milestone-sized prompts. The v3.3 unified standard is one work item per saved prompt, with risk-based design approval and independent review. Flag such inconsistencies and resolve them through the master authority/change protocol, not by trusting the latest filename or blindly replacing text.

Produce `docs/revision/SOURCE_AND_IMPACT_AUDIT.md` with actual paths, versions, authority, missing documents, conflicting requirements, implementation/approval evidence, baseline counts and an impact assessment. If an essential source is missing, document the blocker and stop that dependent change; complete unaffected draft analysis where possible. Do not recreate missing binding documents from guesses. No external customer validation is asserted unless actual evidence is supplied and inspected.

## 3. Establish a single authority model

Maintain `MASTER_BLUEPRINT.md` as the single normative product, architecture and delivery specification. Do not create multiple independent sources of truth that can diverge.

Create or update the following companion documents using actual repo conventions (paths below are suggested, not permission to create duplicates):

| Artifact | Responsibility |
|---|---|
| `MASTER_BLUEPRINT.md` | Binding product definition, scope, capabilities, requirements, business invariants, architecture, approvals and release gates. |
| `docs/product/PRODUCT_VISION.md` | Founder-approved target users, jobs to be done, positioning, product boundaries, north star, success criteria. Derived from master. |
| `docs/product/MASTER_FEATURE_INVENTORY.md` | Independent business modules, capability IDs, subfeatures, priority, availability, UX and engineering trace. Derived from master. |
| `docs/product/PROACTIVE_OPERATIONS_AND_UX.md` | Merchant workflows, personas/presets, onboarding, navigation, page map, permissions and progressive disclosure. |
| `docs/product/FEATURE_TRACEABILITY.csv` | Every legacy feature/work item mapped to revised product capability, requirements, journey, release band, dependencies and evidence. |
| `docs/product/RELEASE_AND_VALUE_ROADMAP.md` | Customer-value delivery and release readiness, explicitly mapped to engineering milestones. |
| Existing ADS design documents | Binding UX/visual conventions to the extent approved and incorporated by master; add product simplicity rules. |
| Existing roadmap, work items, prompt files and trackers | Derived implementation and verification instructions, never overriding master. |
| `docs/revision/CHANGE_PROPOSAL.md`, `CHANGELOG`, ADR amendments | Change rationale, impact, approvals, rollback and version history. |

If the repository already uses a different canonical structure, use that structure and record a path map. Update approved amendments and the master together. A companion document, AGENTS.md or generated prompt must not independently override approved scope, architecture, tax/payment rules, data model invariants or release gates.

## 4. Preserve independent, complete core business modules

Use the 16 first-class modules B01–B16 plus cross-cutting X01–X05 and deferred F01 in the revised `docs/product/MASTER_FEATURE_INVENTORY.md`. The nine-suite taxonomy is superseded as a mandatory reorganization. Retain current approved navigation and domain ownership. Do not collapse CRM into workforce or invoice into a less discoverable financial feature. All modules remain complete within approved scope. Review the 123-row `docs/product/FEATURE_TRACEABILITY.csv` and per-item §1A overlays.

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
| B15 | Multi-Branch Management | OWN / INV / AccessControl; M02.02–M02.05, M03.09 | Workspaces, branches/locations/registers, branch grants, transfers, consolidated views | Switch context safely; see permitted branch performance |
| B16 | Integrations & APIs | INT; M10.01–M10.08 | Channel setup, keys/scopes, public reads, gated order ingestion, webhooks, logs and sandbox | Guided integration, permissioned logs, no external authoritative duplicate |
| X01 | Business Workspace & Onboarding | OWN / AN; M02.01–M02.08, M07.02 | Identity, workspace setup, guided import, activation checks, dashboards and quick actions | Essential-first setup and contextual configuration without bypassing gates |
| X02 | Proactive Operations | AUT; M07.04–M07.08, M12.03 | Task/approval center, notifications, automation presets, run history and failure visibility | Delegate routine work and surface exceptions; auditable approved rules |
| X03 | Security, Settings & Data Governance | OWN / §20; M00–M02, M08, M12.06 | RBAC/ABAC, audit, privacy, settings, export, backups and recovery | Clear permissions, explain errors, owner control; no unauthorized access |
| X04 | SaaS Plans & Platform Admin | SAAS; M09.01–M09.09 | Trials, entitlements, billing, usage, support, tenant administration | Clear charges and limits; separate restricted platform console |
| X05 | Mobile and Platform Foundation | §16 / §19 / §21; M01, M08, M12.05–M12.08 | Role-aware mobile, shared APIs, secure infrastructure, quality, scale and release | Fast mobile tasks, reliable state and recoverability |
| F01 | Future Storefront | STR-F; MF.01–MF.03 | Native storefront, builder, checkout, customer account | Deferred; no runtime implementation |


### 4.1 Feature inventory format

For every capability and independently deliverable subfeature, record:

- Stable product capability ID and title; legacy requirement IDs (e.g., OWN, CAT, INV, PUR, CRM, SOC, OMS, RET, POS, FIN, WF, AUT, AN, INT, SAAS) and all affected work-item IDs.
- Primary user/role, business problem, user job, observable value, usage frequency and context.
- Default/basic experience; advanced/configurable experience; dependencies; relevant screens/routes/actions, web/mobile/POS availability.
- Main workflow, alternate/exception paths, data and domain ownership; stock/payment/permission consequences.
- Release band (P0/P1/P2/F), applicable G/RG gates, plan entitlement if approved, implementation state and evidence separately.
- UX success criteria, engineering acceptance tests and open decisions.

Every legacy feature and work item must map to one or more capabilities. Each revised capability has one accountable source-of-truth domain and primary navigation location; cross-module links are allowed, but do not create duplicate data entry or duplicated logic. Do not lose detailed edge cases by reducing requirements to a marketing checklist.

### 4.2 Proposed enhancements — distinguish them from baseline

Assess these against the master and existing code. Classify as (a) already covered, (b) UX refinement of an existing capability, (c) new capability requiring approval, or (d) future/deferred. Provide explicit change proposals and impact estimates where new behavior is needed.

| Candidate | Intended value | Guardrail |
|---|---|---|
| Editable business-mode presets and contextual dashboard | Reduce irrelevant clutter | Multi-select and editable; do not alter data access or hardcode industries. |
| Quick start and contextual setup | First useful action with minimal configuration | Preserve mandatory verification, tax, stock, payment, permission and activation gates. |
| Fast order booking and counter billing | Fewer steps for common sales | Preserve stock allocation, authoritative price, permissions and payment correctness. |
| Bulk packing, dispatch and order actions | Faster fulfilment | Preview, per-order validation, partial success, auditable outcomes; no blanket state bypass. |
| Smart replenishment suggestions | Reduce stock shortages | Start with explainable thresholds/usage; draft suggestion, not unattended purchase commitment. |
| Daily business close summary and money dashboard | Replace manual daily calculations | Separate sales, collections, settlements and due balances; label incomplete cost estimates. |
| Customer/supplier balance view | Replace separate notebooks | No conflation of receivables, payables, store credit or platform subscription. |
| Business health and explainable next actions | Identify problems | Source-linked alerts, severity, freshness and permissions; no invented health score. |
| Ready-to-use automation presets | Avoid technical rule builders | Allowlisted actions, dry run, consent, retry/dedupe, branch/tenant scope and quotas. |
| Contextual guidance and regional-language readiness | Make the product easier to learn | Approved localization scope; no false claim of available translations. |
| Forecasting, AI assistant, loyalty and campaigns | Future growth | Separate business case, consent/security evaluation and scope approval. |

## 5. Redesign user experience without reducing controls

### 5.1 Merchant operating modes

Propose configurable, non-exclusive modes: social/live selling, physical counter/POS, showroom, online/manual order and shipping, multi-location operation, mixed channels. An owner can choose multiple modes and change them later. Build recommendations and defaults only; role, plan, approved business capabilities and backend policy determine access. Do not assume a social seller has no employees or a shop never ships orders.

For each mode, document recommended quick actions, landing widgets, navigation emphasis, setup prerequisites, core workflows, relevant automation templates and reports. Include synthetic Tenant A/B scenarios, not real customer examples. Verify changing preferences cannot delete data, bypass setup checks or reveal restricted data.

### 5.2 Onboarding and first value

Preserve the existing ten-step resumable onboarding contract (OWN-001–007) unless a formally approved requirement amendment changes it. Simplify presentation through an essential-first path, saved progress, optional later configuration, readable validation and contextual setup at first use. The sequence must address verified identity/workspace, legal/business details, branches/locations, catalog policy, opening data, pricing/tax/invoice rules, collection methods, fulfilment/return policy, team/channels and activation checks.

Provide a setup dependency matrix: mandatory to create workspace, mandatory before each transaction capability, optional until needed, and gated by jurisdiction/provider/policy. A workspace may be explored before operational activation only if existing policies permit; no unsafe transaction or unauthorized override. New tenant data starts empty; separately labeled demo/sandbox data only.

### 5.3 Everyday workflow contracts

Document complete user journeys (happy path, alternatives, failure and recovery, permission boundaries, cross-surface handoff and test trace):

1. Social seller: start session → find product/customer → reserve/record booking → confirm order and record eligible collection → prepare/dispatch → delivery → outstanding settlement/return.
2. Shop: open register → scan/select product → apply permitted discount → collect mixed tender → complete bill/receipt → update stock → end-of-day close and cash discrepancy review.
3. Showroom: enquiry/quote → sale attribution → customer purchase/order → fulfilment → owner sees sales and employee performance.
4. Stock: low-stock alert → draft purchase suggestion/PO → approval → partial goods receiving/quality check → correct stock and supplier balance.
5. Delivery: filter actionable queue → pick/pack → dispatch → track → delivery/failed delivery/RTO → reconciliation; include split quantities and safe bulk actions if approved.
6. Returns: find original sale → check eligibility → authorize → inspect → correct stock disposition → refund/store credit/exchange and financial evidence.
7. Money: record collection/expense → check dues and supplier balances → reconcile payments/settlements → close day → accountant-ready export.
8. Workforce: invite/assign employee → record attendance/leave → approve corrections → gated payroll preview/finalization → employee sees own payslip only.
9. Owner review: dashboard → action center → drill down to source → resolve permissioned task → verify updated record/report.
10. Automation: select template → preview trigger/action → set threshold/recipient/branch → activate → inspect run or recover failure.
11. External storefront developer (conditional): register channel → scoped credentials → sandbox → public projection → approved partner order ingestion/webhook. No native storefront UI.

The user sees a simple sequence; the system retains distinct order/payment/fulfilment/shipment/return states, transaction boundaries, audit and valid exception paths. Delivery does not mean COD settlement. A payment image or browser response does not establish verified funds.

### 5.4 Application information architecture

Prepare a page/route map, module landing pages, primary actions, tabs, quick actions, contextual links and visibility matrix. Start from the latest approved sidebar and ADS rather than inventing a new shell. The approved seven parent groups (Workspace, Sell, Operations, Finance, Workforce, Growth, Administration) are expandable; child items are direct navigation links. Keep fixed viewport header/plan footer and independently scrollable navigation; no decorative strips or wallpaper. Subscription panel reflects actual plan, not a profile. Use latest approved source for exact labels/layout; if missing, flag the reference instead of assuming exact design.

The 16 core modules are the product taxonomy, not automatically a sidebar replacement. The prior nine-suite concept is optional historical grouping only. Compare existing navigation with proposed changes, show old-to-new mapping and explain usability implications. Keep current approved shell until a navigation change is explicitly approved. Hide or disable gated/unentitled capabilities according to approved policy; do not confuse personalization with authorization. Storefront remains absent from operational navigation until approved release.

### 5.5 UI/UX rules for every work item

Extend ADS 1.0 with mandatory simplicity standards while preserving approved tokens, iconography, typography and components:

- Professional, premium, restrained SaaS styling; signature blue, neutral surfaces, meaningful semantic states, crisp SVG icons. No decorative 3D mascot in operational screens; marketing storytelling stays separate.
- One clear primary task/action in each screen. Use task-oriented landing pages, status queues and contextual actions; expose advanced controls only when relevant.
- Familiar language: “Prepare orders,” “Receive stock,” “Money to receive,” “Money to pay,” “Stock history,” “Employee salary,” “When this happens / Do this.” Retain accurate accounting/legal labels where required and provide explanations rather than mislabeling financial data.
- Fast common flows: search, sensible defaults, recent selections and keyboard/barcode workflows where suitable. Do not bypass safety checks, approvals or evidence.
- Clear required vs optional fields, inline validation, resumable drafts where approved, actionable errors, confirmation for sensitive changes and safe retry/recovery.
- Permissioned and context-aware quick actions; explicit loading, empty, offline/network, permission, limit, error, stale-data, conflict and success states.
- Accessible responsive design (WCAG 2.2 AA target), touch-friendly mobile, keyboard focus, meaningful labels, localization-ready layout, accessible charts and no color-only meaning.
- Default desktop reference 1920px; natural content-driven full-page height and readable native-scale UI, compact ~40px actions where appropriate. Fixed viewport-height navigation/header/plan footer and independently scrolling regions. For design deliverables provide full-resolution native-scale screenshot files, not squashed collages or compressed viewport mockups; test real responsive sizes and actual scroll behavior. Preserve approved ADS values where more specific.
- Use real authorized data, explicit sample/demo labels in prototypes and test fixtures; never manufacture statistics or customer endorsements.

## 6. Make money, accounting and business intelligence understandable

Design the money workspace around familiar questions: what did I sell, what did I receive, what is still owed to me, what do I owe suppliers, what did I spend and what might I have earned? Provide source drill-through and a detailed accountant view/export, subject to permission.

Preserve the authoritative distinctions between gross order value, recognized net sales, collections received, order allocations, settlement, outstanding receivables, supplier payables, cashbook and SaaS subscription billing. Do not sum incompatible measures, double-count refunds/discounts or equate turnover with cash. Define each metric's recognition basis, currency, period/timezone, state filters, costs and completeness. Estimated contribution and operating result must be labelled as estimates; missing costs are not zero, and no claim of accounting net profit is allowed without appropriate reconciliation and approved accounting design.

Retain initial operational accounting scope. Explicitly assess FIN-EXP-01: chart of accounts, journal and balanced postings, subledgers, opening balances, bank reconciliation, financial close, P&L, balance sheet and cash flow; require finance-reviewed accounting design, migration and approved work items before expansion. Evaluate POS-EXP-01 using real connectivity evidence; online-first remains binding.  Full general ledger, statutory accounting/filings, GST/PF/ESI/TDS treatment, automated payouts and additional financial obligations require separately approved specifications and legal/accounting review. No hardcoded jurisdiction rules or unapproved tax rates. Provide an owner view and detailed permissioned finance workflows rather than two separate sources of financial truth.

## 7. Release strategy: customer value versus safe engineering delivery

Retain the existing release classes and their meanings: P0 controlled pilot, P1 first paid launch or before an advertised capability is enabled, P2 expansion, F future storefront, and explicit GATE dependencies. Do not relabel these casually as product phases. In particular, critical fulfilment, returns, purchasing, basic collections/invoices/POS, cash close, audit, dashboard/action center, security and restore tests must not slip beyond the pilot merely because selling is the first user-facing value.

Create a separate, non-conflicting customer-value roadmap:

| Value stage | Goal | Engineering mapping (validate against actual dependencies) |
|---|---|---|
| V0 — Ready to start | Owner can securely create and configure a business | M00–M02; applicable onboarding/security gates |
| V1 — Sell and know stock | Merchant can manage catalog, stock, customers and bookings | M03–M04; authoritative stock and pricing |
| V2 — Run a complete operating day | Orders, fulfilment, returns, POS, money and daily oversight work together | M05–M07; P0 requirements completed before real pilot |
| V3 — Verify readiness | Prove safe integrated operation and recovery | M08 synthetic assurance; external customer validation remains a separate gate |
| V4 — Commercialize responsibly | SaaS billing/entitlements, approved integrations, gated workforce and P1 capabilities | M09–M11, approved G/RG gates; do not advertise unreleased features |
| V5 — Grow and optimize | Advanced reporting, automation, approved optional capabilities and scaling | M12, approved expansion decisions |
| VF — Extend to storefront | Separate future program | MF only after explicit approval; no early storefront runtime |

Maintain dependency-driven engineering order. Identify any early customer-value work that could be moved or split; document prerequisite graph, critical path, migration and test implications, and approval requirements. M11 workforce can move only under approved change with prerequisites preserved. Conditional partner writes remain RG7-gated; payroll RG6-gated. Preserve every other existing G-01…G-18 and RG0–RG7 requirement as actually defined in master. No invented sign-offs or production readiness.

## 8. Update the master blueprint in place

Draft a versioned change proposal (suggested identifier PROD-UX-034; use actual repo convention) with source audit, founder direction, old/new product definition, changed taxonomy, explicit scope impact, migration of requirements, risks and decisions needed.

Revise the master as a coherent whole, not as contradictory appendices. Update executive directive, product positioning and success criteria, user model, feature index/taxonomy, journeys/onboarding, UI/UX contract, capability release table, architecture/roadmap cross-references, ADR/change register and acceptance scenarios. Preserve detailed requirements and their stable identifiers. If section numbers move, repair every reference; prefer stable requirement IDs and retain old-section aliases. Do not rewrite accepted business state machines, tax/financial rules or API schemas merely to simplify UX.

Use the latest approved architecture. Prior baseline: Node.js/NestJS/TypeScript modular monolith, PostgreSQL/Prisma, Redis/BullMQ, transactional outbox/inbox, REST/OpenAPI with generated clients, Expo React Native, separate web/mobile/POS/admin and workers. Preserve tenant-scoped transactional inventory, verified payment authority, branch-aware RBAC/ABAC, idempotency, audit, immutable finalized invoices/payroll, currency-safe money and quantities. Do not introduce new stacks or treat proposed frontend/test/provider tools as approved; inspect ADR-024/G-18 and other actual decisions. Keep security, privacy, reliability, SLO measurement, backup/restore, scaling and cost controls intact. No application code changes as part of this revision.

## 9. Synchronize the development roadmap and every execution prompt

Use the existing work-item pack as the base. Do not discard it, compress it into generic prompts or restart at M00. Preserve IDs, dependency order, milestone gates, domain constraints, risk classes, exact technical contracts and independent review requirements. The 120+3 count is the prior baseline, not a mandatory cap; any additional/split/retired work item must have explicit trace and approval. Never recycle an ID, silently remove one or shift work into MF to hide omissions.

For EACH existing work item, inspect its actual prompt and tracker entry. Classify its impact as `UNCHANGED`, `DOC_REFERENCE_UPDATE`, `UX_REFINEMENT`, `SCOPE_CHANGE_PENDING`, `REVALIDATION_REQUIRED` or `SUPERSEDED_WITH_APPROVAL`. Preserve accepted status, evidence, test links, commits and approvals as historical truth. Do not reset completed items or upgrade unfinished statuses. If changes affect an accepted feature, create a linked delta/revalidation task (pending approval where necessary); keep original evidence and explicitly state which claims no longer suffice. Synchronize all tracker views without inventing progress.

Update the existing `ENGINEERING_EXECUTION_ROADMAP.md`, `WORK_ITEMS.csv`, `WORK_ITEM_STATUS.csv`, `MILESTONE_GATES.md`, `PROMPT_ATLAS.md`, `PROMPT_QUEUE.csv`, `00_START_HERE.md`, `UNIFIED_PROMPT_STANDARD.md`, `AGENTS.md`, `README.md`, `SCOPE_AND_EVIDENCE_POLICY.md`, `TECHNOLOGY_DECISIONS.md` and each affected saved prompt, plus relevant documentation and links. Update `SOURCE_AUDIT.md` and changelog; archive original baseline using repo version history or a non-conflicting archive policy. Do not alter locked technical choices in the technology decision file without approval. If all prompts need a new shared instruction, update the common standard and each prompt's version/reference while preserving its unique feature contract.

### 9.1 Mandatory structure of each revised execution prompt

Each prompt remains individually invocation-ready for Codex and contains:

1. Stable ID, title, source version, business module/capability and requirement trace, release band, dependencies, risk level, applicable gates and status preflight.
2. Exact feature objective, user/role, business job, business outcome, in/out scope, default and advanced experience, web/mobile/POS/admin surfaces as applicable.
3. **Phase A — Design:** actual repo inspection; workflow states and alternative/failure paths; UX layout and copy, validations, permissions and ADS; domain ownership, data model, API/DTO/event contracts, transaction and idempotency rules; migration compatibility; threat model; scalability/observability; test plan. Block on unresolved dependencies and mandatory approval.
4. **Phase B — Implement/produce:** smallest complete vertical slice, approved only; real server policies, constraints, migrations, workers and UI where relevant. Reuse common components. Planning-only/audit/deferred items must not become runtime tasks. Require feature flags where needed, safe rollback/compensating operations and no unrelated refactoring.
5. **Phase C — Test and verify:** lint/typecheck, unit/integration/contract/E2E and applicable tenant-isolation, authorization, money/stock concurrency, retry, privacy, load, accessibility and visual checks. Real commands/results and screenshots where relevant; synthetic fixtures clearly labeled. Include main workflow, adverse scenario and recovery evidence.
6. Acceptance criteria, artifact locations, residual risks, exact blockers, review and release status. STOP at the end of this item; never execute the next prompt automatically.

For standard items, a single prompt may combine design/implementation/verification if prerequisites permit. For high-risk items, stop after Phase A until explicit authorized design approval, then resume the same item; independent review and human merge authorization remain mandatory. M00 remains documents/review, M08 assurance remains measured synthetic/internal evidence, MF remains deferred. No “all tests passed” claims without actual runs.

### 9.2 Measurable usability acceptance

For each applicable feature define representative user task, completion criteria, expected steps and validation target; distinguish proposal from observed result. Include usability checks for first order, quick bill, receiving stock, packing/dispatch, finding outstanding money, daily close and inviting employee. Measure task completion, time, clicks/field count, errors/recovery, accessibility and comprehension of numbers/statuses. Establish targets with owner approval after a baseline; do not fabricate measured outcomes or force unsafe click limits. Synthetic engineering tests do not replace real merchant usability validation.

## 10. Controlled revision workflow and required artifacts

Execute this assignment in the following reviewable phases. Do not run the application development roadmap during this task.

**A. Audit and diff.** Inventory actual sources, identify conflicts, map legacy requirements, inspect existing work-item status and current UI. Produce audit and old/new mapping. Document missing sources or unverified assumptions.

**B. Product revision draft.** Produce revised positioning, target-user jobs, feature module classification, workflow/page map, capability-gap register, UX standards amendments, value roadmap, master change proposal and decision register. Classify founder-directed product principles versus UX-only proposals versus new behavior/scope/dependency changes. Generate a reviewable diff. Stop binding promotion of any change needing approval; write proposed versions in a draft revision area if necessary.

**C. Synchronization.** For approved changes, amend the canonical master and dependent files together in a reviewable change set; prepare all unapproved dependent changes as drafts only. Preserve existing accepted work; keep open gates pending. Update every affected work item/prompt reference and tracker. Produce a package manifest, path map, traceability and migration/revalidation plan. Do not commit, merge or push unless explicitly authorized by repository policy and user request.

**D. Verification.** Run documentation-only validation using actual repository tooling or a small read-only check script. Verify all source requirement IDs retained or formally dispositioned; every baseline work-item ID and prompt is accounted for; no orphan/duplicate IDs; CSV schema/row integrity; valid dependency graph; queue/atlas/roadmap/status agreement; all referenced prompt paths exist; applicable gates/risk classes retained; MF remains deferred; all open decisions preserved; no false external evidence; no application code changes. Report exact command, result, limitations and unresolved items. Do not claim application tests were run for documentation changes.

**E. Handover.** Provide a concise product-owner review summary and a precise next eligible prompt based on actual tracker/dependencies/gates (or state why blocked). Do not auto-start it. If founder approval is required, list specific decisions with recommendation and impact, not an ambiguous request to approve everything. When the revision is approved, publish the updated canonical pack and a versioned archive/ZIP if requested, containing the complete synchronized documents and prompt files rather than just the delta.

## 11. Required final deliverable report

Return:

- Revised product definition and positioning, and what changed versus v3.3.
- Legacy feature/work-item to 16 independent core modules and cross-cutting capability mapping, including platform capabilities.
- Feature coverage/traceability table with baseline counts, retained/new/pending/deferred items, missing or blocked requirements and source evidence.
- Final proposed navigation/page architecture and the distinction from currently approved sidebar.
- Updated priority and release mapping; explicit handling of enhancements, accounting scope, social integrations, workforce and storefront.
- Files created/modified/drafted, exact version, diff summary, validation results, and evidence of preserved work history.
- Open approvals, blockers, limitations, next eligible execution prompt and any revalidation tasks.

**Definition of done for this revision:** The documentation is internally consistent, the master remains authoritative, no prior requirement or work item is lost, product language reflects the actual target users, daily workflows are simple and robust, every prompt has the correct trace and UX obligations, no scope change is silently approved and no unverified implementation/release claim is made. If a gate or source blocks this outcome, report partial completion truthfully.

Do not begin application implementation. Begin with Phase A using the actual repository and the supplied revised package. Verify or adapt the supplied documents and all 123 prompts, retain current implementation history, synchronize approved changes only, and report actual differences. Do not run the next work item automatically.

## Existing repository reported complete through M02
Use `M02_CHECKPOINT_MASTER_PROMPT.md` as the checkpoint-specific entry point; its Prompt 01 performs documentation adoption and Prompt 02 assesses/applies approved deltas separately. Preserve the original technical and approval requirements.
