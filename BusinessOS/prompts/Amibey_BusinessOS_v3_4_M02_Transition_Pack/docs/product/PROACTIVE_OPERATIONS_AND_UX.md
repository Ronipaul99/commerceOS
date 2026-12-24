# Proactive operations and everyday UX contract — v3.4

Normative through master §0.2. Apply to every applicable work item. Preserve all existing data contracts, permissions, business states, risk classifications and approval gates. Do not invent new workflows or APIs to satisfy a UX requirement; file change proposals for gaps.

| Journey | User action | System coordination | Exception / approval |
|---|---|---|---|
| Social sale | Book known SKU/customer, confirm when eligible | Validate price/stock, reserve and expire holds, convert once, record attribution and approved payment evidence | Stock conflict, expired hold, unverifiable payment; clear retry and alternative |
| Counter sale | Scan/select, tender, finish bill | Confirm atomically, update stock once, issue approved receipt, record collections/attribution and refresh reports | Lost response, duplicate submit, offline status, cash variance; no false success |
| Purchase | Review suggestion/PO, approve if required, receive actual goods | Record accepted quantities/costs and linked supplier records according to policy | Partial receipt, rejected items, missing cost or bill mismatch |
| Fulfilment | Pick/pack/dispatch physical goods | Build permitted queues, track eligible states, release/consume stock at authorized transition, update progress | Missing/damaged item, wrong branch, split shipment or courier failure |
| Return/exchange | Locate sale, request and inspect | Validate eligibility, route disposition and permitted financial resolution | Refund evidence/approval, damaged stock, partial return/retry |
| Collections | Record/verify money or investigate settlement | Derive due/paid/settled separately; approved reminders, reconciliation queue | Duplicate or forged evidence, chargeback, overdue or unmatched settlement |
| Daily close | Review exceptions, approve corrections | Produce reconciled daily summary using authorized sources and freshness indicators | Missing cost/fee, open register, unmatched balances; no false net profit |
| Workforce | Invite/assign, staff check in, review requests | Track authorized attendance/leave, role-specific work and attribution | Conflict, correction approval, payroll privacy and compliance gates |
| Owner oversight | Open summary, resolve exceptions or drill into details | Refresh read models, surface actionable status and approved notification summaries | Stale data, missing entitlement, escalation or failed automation |
| Integration | Configure authorized channel and test sandbox | Scope credentials, validate events, retry safely, track provider failures | Revocation, replay, malformed event, wrong tenant; no arbitrary stock/payment mutation |

## Scanning during daily work

Apply the [barcode plan](../../../../docs/product/BARCODE_FLOW_PLAN.md) to the purchase, counter sale, fulfilment and return journeys during design. A receiver sees expected versus observed goods, a picker sees remaining work, and a cashier sees selling price and stock. Keep the current branch and task visible. Provide manual recovery beside scan entry. Never require retyping known details or silently apply untrusted data.

Route an unresolved label to authorized catalog review, cost variance to purchasing and delivery exception to shipment review. Show the owner the source, discrepancy and permitted next action through the owning workflow. Routine matches need no extra approval. Retain existing controls for posting, corrections and overrides. Public bill tracking reveals only verified delivery progress.

## Acceptance standard for every applicable item
Design: name persona, business outcome, frequency, default path, advanced path, human/system split, source of truth, next action, exception/recovery and access checks. For each routine handoff identify approved command/event, actor, idempotency, policy version and visible status. UI: familiar business language, one primary action, keyboard/scanner support where relevant, progressive disclosure, empty/loading/stale/offline/conflict/error/permission states, accessible native-scale layouts and clear recovery. Do not hide necessary control or required data. Automated actions use approved policy, authorization, consent, quotas, dedupe and audit. No unauthorized financial/stock/payroll action, no unapproved provider or fake data.

Verify: main and adverse scenarios, human handoffs and cross-module side effects (where relevant), duplicate/replayed events, permission/tenant/branch, no double entry or double posting, observable failure/recovery, correct drill-through and freshness. Track task completion/time/clicks/errors/manual handoffs and number of owner interventions; set targets after baseline with product approval. Synthetic checks are not external customer usability. Preserve existing required checks and stop for high-risk design approval. For platform/audit work explain N/A for UI, but demonstrate that infrastructure supports the relevant reliability, privacy or traceability requirement. MF remains deferred.

## Owner control and automation governance
Mandatory domain invariants run regardless of user preference. Merchant-configurable rules operate only in their allowed domain, plan, branch and recipient scope; display why action occurred, linked source and failure status; provide pause and history. System may propose a task/draft/suggestion without making an unauthorized commitment. Physical and high-risk decisions remain human-led; corrections go through authorized domain operations. No automation failure can create duplicate money, stock, orders or payroll. New automation triggers/actions beyond the master require approval.

## Presentation and design lock
Use approved Amibey Design System 1.0, not marketing visuals. Retain approved seven parent sidebar groups and direct child links; current shell remains until explicit approval; verify exact labels and reference in actual repository. Header and actual subscription-plan footer fixed, nav scrolls independently; no profile/decorative strip. Provide full-resolution natural-height native-scale designs (1920px desktop default). Work queues and role-specific landing pages expose relevant functions; full functional depth remains discoverable. Localization-ready plain language, not inaccurate simplification of financial labels.
