# Product definition and decision lock — Amibey BusinessOS v3.4

**Status:** Product direction adopted for this documentation revision on founder instruction, 9 December 2026. Engineering and legal gates remain open until approved. Canonical authority: `MASTER_BLUEPRINT.md` §0.2 and existing detailed requirements. No software or customer validation is asserted.

## Product promise
**Run your business. Let Amibey manage the rest.** **Complete by capability. Simple by experience. Automated by design. Controlled by the owner.**

A proactive, connected operating system for small and growing stock-led commerce businesses. Complete core business capabilities; simple daily work; safe automation by design; owner control at all times. Amibey eliminates repeated data entry and coordinates routine operations, so owners can spend time on customers, selling and growth instead of continuously supervising software. Physical actions and sensitive decisions remain with authorized people.

## Target users and initial wedge
Initial go-to-market priority: social/live sellers and small omnichannel retailers (physical plus social/manual sales). Small shops, showrooms and mid-sized/multi-location commerce businesses remain strategic target segments, not removed scope. Start with the complete supported operating day, not all expansion features at once. Merchant profiles are hypotheses until observed and validated. Do not embed an industry, named merchant or country-specific obligation in the core. Configurable operating modes may coexist and be edited; modes influence presentation only, never grant access or alter records. Real merchant research, adoption and usability remain pending under G-16.

## Decision register
| ID | Decision | Status / implication |
|---|---|---|
| PROD-034-01 | Preserve complete independent core modules and stable domain ownership; no nine-suite consolidation requirement | Adopted product direction; no new architecture or route changes |
| PROD-034-02 | Prioritize social sellers and small omnichannel retailers first | Adopted positioning; validate wedge before paid claims |
| PROD-034-03 | Owner oversight, staff work queues, single-entry workflows and proactive operations | Adopted UX/coordination principle within current contracts; new commands or automation actions require change approval |
| PROD-034-04 | Essential-first onboarding and progressive disclosure; default simple, advanced controls accessible | Adopted presentation principle; existing mandatory activation checks remain |
| PROD-034-05 | Treat accounting as a first-class product module; evaluate a complete accounting engine | Existing operational accounting remains binding; full GL/statutory expansion decision pending FIN-EXP-01 |
| PROD-034-06 | Fast, reliable POS including interruption recovery | Online-first baseline retained; authoritative offline selling pending POS-EXP-01 |
| PROD-034-07 | Preserve current sidebar, ADS 1.0 and role/plan policies | Adopted; exact approved reference to be verified in repository |
| PROD-034-08 | BusinessOS first, storefront later; preserve all existing release gates | Adopted; no change to MF or G/RG gates |
| PROD-034-09 | Complete user journeys incrementally; do not equate complete target product with first release | Adopted; existing dependency order and P0/P1/P2/F classifications retained |

## Experience and operational model
Owner: business health, accurate numbers, exceptions, decisions, optional drill-down and mobile summary. Manager: queues, delegated work, escalation and approvals. Sales staff/cashier: fast selling and billing. Picker/packer: assigned work and clear stock exceptions. Stock staff: receive, count, transfer and correct stock. Accountant: detailed permissioned records, audit and reconciliation. Employee: own tasks, attendance, leave and payslips where enabled. No one must repeatedly enter a business event in different modules.

For every workflow, identify (1) what the human must do, (2) what the domain automatically guarantees, (3) what a configurable automation can coordinate within approved permissions, (4) what requires evidence or approval, and (5) how failures become visible and recoverable. Defaults must be safe and configurable; no automatic purchase commitment, refund, payout, inventory write-off, payroll finalization or unapproved external outreach. Pause merchant automations, show actions/history and allow authorized corrections; do not pause mandatory domain invariants. Explain why an action was suggested and who/what performed it. Maintain idempotency, branch/tenant isolation, audit, dedupe and controlled retries.

## Evidence of customer value (targets to set after baseline)
Observe consenting merchants performing an actual operating day; capture current tools, duplicate entry, time, errors, bottlenecks, manual reminders and missing records. Define target task completion/time, clicks/fields, billing throughput, fulfilment lag, stock/financial discrepancies, owner intervention count, automation failure/recovery rate and daily active staff vs owner oversight use. Compare before/after using actual approved evidence; do not invent metrics or claim market fit. Validate onboarding, accessibility, mobile use, interruptions and language comprehension. Customer acceptance remains distinct from synthetic QA. Measure whether the product replaces manual work and is retained, not simply whether screens exist.
