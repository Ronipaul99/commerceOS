# BusinessOS screen plan

16 December 2026 | Product UI review | PROD-034-C, ADS 1.0, master sections 0.2 and 19

[Feature trace](../product/FEATURE_TRACEABILITY.csv) / [Master feature inventory](../product/MASTER_FEATURE_INVENTORY.md) / [Navigation](BUSINESS_WEB_NAVIGATION.md)

[Task layouts](TASK_LAYOUTS.md) / [Connected workflows](WORKFLOW_DESIGN.md) / [Browser evidence](UI_VERIFICATION.md) / [Local gallery](../../UI-Screens/product-ui/index.html)

## Architecture and delivery order

1. Preserve the supplied Amibey identity and the seven working Business Web groups. Keep the workspace selector and account, verified role and local branch controls. Reuse the same title hierarchy, list filters, status labels, empty states, evidence and confirmation patterns.
2. Improve the existing working surfaces first. Preserve every route, form contract, version, draft guard, approval, role restriction and scoped handoff. Offer daily work before administrative setup. Keep the contextual import receipt attached to its job.
3. Preview the planned screens in a separate, explicitly enabled design review. No real data, claims of entitlement, enabled backend operation, server command or mutation. Reference figures, people and identifiers are synthetic. No merchant sidebar link to a planned business operation. Preview navigation is independent of permissions for live resources. No production or milestone approval follows from these designs.
4. Later, implement each real data source, permissions, validation, transitions, recovery and independent high-risk review only under the corresponding work item. Verify authorized and denied journeys before enabling links.

## Existing routes

| Screen | Route | Actor | Work items | Content | Primary path | Exception and recovery |
|---|---|---|---|---|---|---|
| Public home | / | Visitor | M01.01 | Discover product and resources | Log in or register | Keep marketing separate from operational data |
| Register | /register | New owner | M02.01 | Email, verification code and password | Confirm identity then open account | Resend after cooldown without revealing an account |
| Sign in | /sign-in | User | M02.01 | Identity, password and authorized provider | Open account or workspaces | Offer recovery for expired sessions |
| Account recovery | /recover | User | M02.01 | Recovery request and verification | Return to sign in | Expired proof requires another request |
| Account security | /account | User | M02.01 | Contact verification, passkey and sessions | Verify before protected actions | Offer retry without granting access |
| Accept invitation | /accept-invitation | Invitee | M02.09 | Invitation context and contact proof | Accept and choose workspace | Expired invitation returns to the inviter |
| Overview and workspace management | /workspaces | Owner, member | M02.02 | Current business, setup progress or location alerts, quick actions and switcher | Open workspace or create draft | On conflict reload memberships and clear old scope |
| Workspace onboarding | /workspaces/onboarding | Owner | M02.06 | Guided details, billing profile, first location, review and optional tasks | Resume draft or inspect activation record | Explain unmet requirements and preserve progress |
| Branches and locations | /workspaces/branches | Owner, manager | M02.03 | Branch directory, location and register detail | Select branch then configure children | Prevent cross-branch editing and surface version conflict |
| Roles and permissions | /workspaces/roles | Owner, member | M02.04 | Effective access, assignments, limits and history | Review branch grant then confirm change | Recheck revoked access and passkey |
| Business profile | /workspaces/profile | Owner, reviewer | M02.05 | Effective profile, legal fields, proposals and timeline | Review diffs before submitting a version | Conceal restricted fields and reload on conflict |
| Import Center | /workspaces/imports | Owner | M02.07 | Upload, column mapping, validation and row errors | Preview eligible rows | Keep mapping on recoverable validation failure |
| Import review and receipt | /workspaces/imports/commit | Owner | M02.08 | Job-bound selected rows, impact, progress and receipt | Confirm once and inspect result | Resume by receipt and use authorized reversal only |
| Employees | /workspaces/team | Owner | M02.09 | Directory, pending invitations and assignments | Invite employee then review access | Resend or revoke an outstanding invitation |
| Audit history | /workspaces/audit-history | Owner | M02.10 | Actor, action, scope, timestamp filters and event detail | Open permitted history | Reset filters and restrict sensitive payloads |
| Data and privacy | /workspaces/data-and-privacy | Owner | M02.11 M12.06 | Export scope, requests, status and restricted download | Request export then check readiness | Reauthorize expired access. Advanced retention is planned |
| Catalog categories | /workspaces/catalog | Owner | M03.01 | Taxonomy tree, translations, attributes and presets | Publish reviewed structure | Protect unsaved edits and explain duplicate paths |
| Products | /workspaces/products | Owner | M03.02 M03.03 M03.04 | Search list, editor, variants, media, price schedules and quotes | Open product and edit its SKU details | Keep pending uploads and pricing conflicts explicit |
| Inventory | /workspaces/inventory | Owner | M03.05 | Branch and location selectors, stock balances, movement journal and posting form | Choose SKU and inspect availability before posting | Never post from stale data |
| Stock holds | /workspaces/inventory/reservations | Staff | M03.06 | Available source lines, held quantity and expiry history | Hold or release eligible units | Recheck remaining availability after contention |
| Stock adjustments | /workspaces/inventory/adjustments | Maker, reviewer | M03.07 | Position, quarantine lots, journal and approval requests | Review proposed change and authorize disposition | Explain protected commitments and rejected corrections |
| Stock counts | /workspaces/inventory/counts | Counter, reviewer | M03.08 | Count roster, blind tallies and variance review | Resume tally then request review | Recount mismatches without exposing other tallies |
| Stock transfers | /workspaces/inventory/transfers | Branch staff | M03.09 | Source, destination, transfer lines and custody timeline | Pick, dispatch, receive and reconcile | Route shortages or damage for review |
| Stock monitoring | /workspaces/inventory/monitor | Owner, investigator | M03.10 | Low stock list, investigations and reorder points | Set a point or recheck a discrepancy | Keep drift blocked until authorized matching recheck |

## Interaction patterns

| Pattern | Desktop | Narrow and keyboard path |
|---|---|---|
| Overview | Scoped totals with a clear reporting period and excluded sources, comparison chart, actionable exceptions | Stack totals and keep the underlying values in a readable table |
| Report | Compare labeled measures with freshness or coverage and source rows | Stack compact values, filter the source and keep partial data explicit |
| Directory and Queue | Search, status or field filter, sortable list, record inspection | Card list with the same labels, native buttons, restore focus on close |
| Record | Source identity, facts, related records and recovery | Read labeled fields first. Keep the action next to the selected source |
| Review | Compare expected and observed facts with a decision and reason | Require an explicit review step. Never imply a decision was submitted |
| Form | Essential fields with a local draft summary, review before any command | Single column with persistent labels, validation and reset. No sensitive values in URLs |
| Board | Work grouped by stage. No drag-only commands | Vertical stage lists, inspect a record by keyboard |
| Schedule | Employee, location, day and assignment together | Stack by day without assuming business hours |
| Register | Item selector, quantities and separate cart summary | Touch targets and stacked basket. No offline posting or payment |

All connected pages must handle scoped loading, empty and filtered-empty, validation, stale, offline, partial, denied, retry, confirmed and conflict outcomes when applicable. On workflow interruption preserve safe edits, re-read authority before retry, reuse the command key after uncertain delivery and clear stale workspace data. For irreversible commands show the effect, source, role and reason before confirmation. Reuse existing guards. A design preview simulates presentation only. Its local state is discarded on change of screen. Live provider, payroll, money, external access and statutory rules remain gated.

## Barcode interactions for design review

The [adjustment plan](../product/BARCODE_FLOW_PLAN.md) applies inside the named screens. These are proposed controls and acceptance checks. Preserve Sidebar v1.0, existing route availability and the preview inventory below.

| Screen | First action and visible identity | Confirmation or recovery |
|---|---|---|
| Products | Scan or search above the list. Highlight exact size, colour, SKU and label status in the variant row. | Assign or reprint for the selected variant. Resolve conflicts before saving. |
| Purchase order editor | Place optional carton assignments beside the PO lines with planned and remaining units. | Print or verify a box label. Mark stale labels after edits. |
| Goods receipts | Lead with Scan carton, Find PO and manual entry. Show box reference, supplier, expected and observed items, authorized INR costs and destination. | Review disposition and post once. Offer accepted-unit labels on the receipt. Resume a posted box without a second receipt. |
| Inventory, Stock counts, Stock transfers and Stock adjustments | Keep location and mode visible above scan entry. Distinguish Find item from Count units and Verify transfer. | Show progress, manual correction and the original review action. Keep blind quantities private. |
| New order, Fulfilment and Pick and pack | Open work by reference or queue. Put current item, remaining units and selected parcel together. | Handle missing items inline. Verify the parcel before explicit dispatch. |
| Shipments, Delivery exceptions and Return inspection | Identify parcel, carrier and last update. Verify the returned item against the original line. | Reconcile with authorized evidence. Inspect before disposition. |
| Point of sale and Counter payment | Focus Scan or search while building the cart. Show the last item and quantity near the basket, with INR total beside payment. | Allow manual quantity edits. Suspend scanning during tender and recover confirmed sales after interruption. |
| Document details and eligible bill | Place Track delivery and a readable reference away from payment or fiscal codes. | Show limited per-parcel progress, unavailable or expired state and a manual support path. |

## Planned screens

68 design previews including contextual forms and details. The [fixture definitions](../../apps/business-web/app/%28owner-auth%29/ui-review/screens.json) supply the screen contracts and examples. Update this section with `node scripts/ui/screen-plan.mjs --write`.

### Workspace

| Screen | Pattern and actor | Source | Purpose and fields | Primary action and handoff | Exception |
|---|---|---|---|---|---|
| Dashboard | Overview / Owner | M07.01, M07.02, M07.03 | Compare sales and follow up on exceptions. Branch, Orders, Net sales, Freshness | View report / Analytics & reports | Exclude delayed branches from live comparisons |
| Action Center | Board / Manager | M07.04 | Prioritize work by deadline and assignee. Task, Owner, Due, Stage | Assign task / Approvals | Identify the blocking record before reassignment |
| Approvals | Review / Approver | M07.05 | Check justification and authority before deciding. Request, Submitted by, Scope, Status | Review decision / Action Center | Require a separate approver when policy demands it |
| Notifications | Queue / Member | M07.06 | Read updates and manage delivery preferences. Subject, Channel, Time, State | Manage preferences / Action Center | Failed delivery leaves the underlying task unchanged |

### Sell

| Screen | Pattern and actor | Source | Purpose and fields | Primary action and handoff | Exception |
|---|---|---|---|---|---|
| Orders | Directory / Sales agent | M05.01, M05.02, M05.03 | Search orders and review independent payment and fulfilment states. Order, Customer, Payment, Fulfilment | Create order / New order | Requote stale drafts before confirmation |
| New order | Form / Sales agent | M05.02, M05.03 | Choose customer, source and items before server quote. Customer, Item, Quantity, Source | Review quote / Order details | Check stock and prices again on conflict |
| Order details | Record / Sales agent | M05.01, M05.03, M05.08, M05.12 | Review snapshots, employee attribution, allocation and timeline. Order, Source, Allocation, Status | Review order / Fulfilment | Require reason and authority for cancellation or override |
| Customers | Directory / Sales agent | M04.05, M04.06 | Find profiles and duplicate candidates. Customer, Reference, Branch, Status | New customer / Customer profile | Review duplicate candidates before saving |
| Customer profile | Record / Sales agent | M04.05, M04.06, M12.02 | Check addresses, follow-ups, orders and merge history. Customer, Location, Last order, Consent | Review duplicates / Merge customers | Protect private contact and consent fields |
| Merge customers | Review / Manager | M04.06 | Compare duplicate records and select the survivor. Candidate, Reference, Orders, Decision | Preview merge / Customer profile | Preserve historical orders and record the decision |
| Enquiries | Board / Sales agent | M04.07 | Organize leads and follow-up dates. Enquiry, Customer, Follow-up, Stage | Add enquiry / Quotations | Surface overdue follow-ups without sending messages |
| Quotations | Directory / Sales agent | M04.08 | Review versions and validity before conversion. Quote, Customer, Revision, Status | Create quote / Quote editor | An expired version needs a fresh quote |
| Quote editor | Form / Sales agent | M04.08 | Prepare customer, items, quantities and validity. Customer, Item, Quantity, Validity | Review conversion / New order | Reprice before creating a draft |
| Social bookings | Queue / Social agent | M04.09, M04.10 | Review reservations by session and expiry. Booking, Session, Expires, Status | Open session / Live session | Do not convert an expired hold |
| Live session | Board / Social agent | M04.09, M04.10 | Organize the product queue and customer bookings. Product, SKU, Quantity, Stage | Review booking / New order | Check stock before promising units |
| Point of sale | Register / Cashier | M06.01, M06.02, M06.03 | Choose register, scan items and review the cart. Item, SKU, Quantity, Unit price | Review tender / Counter payment | Keep the cart if connectivity drops |
| Counter payment | Review / Cashier | M06.03, M06.08 | Compare mixed tenders with the amount due. Tender, Reference, Amount, Status | Confirm tender / Invoices & credit notes | Do not retry uncertain capture as another payment |
| Promotions & price books | Directory / Owner | M12.04 | Review eligibility, conflicts and effective dates. Offer, Applies to, Period, Status | New offer / Offer editor | Explain stacking conflicts before publication |
| Offer editor | Form / Owner | M12.04 | Choose eligible items, limits and validity. Offer, SKU, Condition, Period | Preview eligibility / Promotions & price books | Require price recalculation on stale versions |
| Booking details | Record / Social agent | M04.09, M04.10 | Review expiry, linked hold and customer before conversion. Booking, Item, Expiry, Status | Review conversion / New order | Revalidate the hold and avoid duplicate drafts |

### Operations

| Screen | Pattern and actor | Source | Purpose and fields | Primary action and handoff | Exception |
|---|---|---|---|---|---|
| Fulfilment | Board / Warehouse staff | M05.04, M05.05, M05.07 | Pick and pack assigned orders by location. Order, Location, Units, Stage | Open pick list / Pick and pack | Show split quantities and unpicked items |
| Pick and pack | Record / Warehouse staff | M05.04, M05.05, M05.07 | Verify SKU quantities, parcel contents and dispatch location. SKU, Required, Picked, Parcel | Review dispatch / Shipments | Leave shortages outstanding for authorized resolution |
| Shipments | Queue / Dispatcher | M05.05, M05.06, M05.11 | Track each parcel and delivery attempt. Parcel, Order, Carrier, Status | Review tracking / Delivery exceptions | Separate manual proof from carrier status |
| Delivery exceptions | Review / Manager | M05.11 | Reconcile failed delivery and return to origin. Parcel, Reason, Custody, Status | Review receipt / Returns & exchanges | Wait for physical receipt before disposition |
| Returns & exchanges | Queue / Service agent | M05.09, M05.10 | Locate the original sale and eligible returned quantities. Return, Order, Type, Status | Inspect return / Return inspection | Prevent duplicate receipt or excess returned quantity |
| Return inspection | Review / Manager | M05.09, M05.10, M06.07 | Inspect goods and choose replacement, credit or refund. Item, Quantity, Condition, Disposition | Review resolution / Refunds | Keep stock disposition separate from money settlement |
| Suppliers | Directory / Buyer | M04.01 | Find suppliers and check payment terms. Supplier, Code, Terms, Status | Add supplier / Supplier profile | Review matching records before creation |
| Supplier profile | Record / Buyer | M04.01, M12.01 | Check agreed terms, deliveries, bills and returns. Supplier, Open orders, Last receipt, Status | Draft order / Purchase order editor | Require confirmed terms before submission |
| Purchase orders | Queue / Buyer | M04.02 | Track approvals and remaining units by supplier. Order, Supplier, Open units, Status | New purchase order / Purchase order editor | Prevent receipt beyond approved quantity |
| Purchase order editor | Form / Buyer | M04.02 | Choose supplier, receiving location and item quantities. Supplier, Location, SKU, Units | Request approval / Approvals | Check changes to supplier and prices before approval |
| Goods receipts | Review / Receiver | M04.03, M12.01 | Match delivered lines and inspect quality before stock entry. SKU, Ordered, Received, Quality | Review receipt / Supplier bills & payments | Split rejected units and preserve outstanding quantities |
| Supplier bills & payments | Queue / Finance staff | M04.04, M12.01 | Match bills to receipts, costs and supplier balances. Bill, Supplier, Receipt, Status | Match bill / Supplier payment | Flag quantity and landed cost differences |
| Supplier payment | Review / Finance reviewer | M12.01 | Review payable allocations and payment evidence. Bill, Outstanding, Proposed, Status | Review payment / Cashbook | Recheck posted evidence after an interrupted payment |
| Purchase returns | Record / Buyer | M12.01 | Link a return to the original receipt and cost basis. Receipt, SKU, Units, Status | Review return / Supplier bills & payments | Do not return more units than received |

### Finance

| Screen | Pattern and actor | Source | Purpose and fields | Primary action and handoff | Exception |
|---|---|---|---|---|---|
| Payments & collections | Queue / Cashier | M06.04, M06.05 | Verify payment evidence against customer dues. Payment, Customer, Amount, Status | Review collection / Payment allocation | Check provider outcome before resubmission |
| Payment allocation | Review / Finance staff | M06.04, M06.05 | Allocate verified funds across outstanding orders. Order, Due, Allocated, State | Review allocation / Payments & collections | Do not allocate above the verified amount |
| Settlements | Review / Finance staff | M06.06 | Match provider and cash-on-delivery statements. Batch, Expected, Received, Status | Review variance / Reconciliation | Keep captured and settled balances independent |
| Refunds | Queue / Finance reviewer | M06.07 | Review disputes, refund evidence and store credits. Case, Source, Amount, State | Inspect refund / Reconciliation | Do not duplicate an uncertain refund |
| Cashbook | Directory / Cashier | M06.08 | Inspect opening float and register movements. Movement, Register, Amount, Type | Review close / Register close | Require a source for each cash movement |
| Register close | Review / Manager | M06.01, M06.08, M06.11 | Check expected cash against counted cash. Register, Expected, Counted, Status | Review close / Reconciliation | Explain differences and preserve the close record |
| Expenses | Directory / Finance staff | M06.08, M06.10 | Review costs by location and business purpose. Reference, Category, Amount, Status | Record expense / Expense entry | Validate evidence and reject duplicate references |
| Expense entry | Form / Finance staff | M06.08 | Enter source, category, branch and amount. Reference, Category, Branch, Amount | Review expense / Expenses | Preserve incomplete entries for correction |
| Invoices & credit notes | Directory / Finance staff | M06.09 | Locate issued documents by sale and type. Document, Order, Type, State | Inspect document / Document details | Use linked adjustments for issued documents |
| Document details | Record / Finance reviewer | M06.09 | Inspect immutable lines, totals, series and source. Document, Series, Source, State | Review correction / Invoices & credit notes | Require approved numbering and tax configuration |
| Reconciliation | Queue / Finance reviewer | M06.11 | Investigate unsettled money and register exceptions. Reference, Source, Variance, State | Review exception / Settlements | Keep unresolved differences open |
| Contribution report | Report / Owner | M06.10 | Review sales, cost coverage and contribution by item. Product, Sales, Known costs, Coverage | Inspect costs / Expenses | Do not infer profit when cost data is incomplete |

### Workforce

| Screen | Pattern and actor | Source | Purpose and fields | Primary action and handoff | Exception |
|---|---|---|---|---|---|
| Employee records | Directory / People manager | M11.01 | Find employment records by role and branch. Employee, Role, Branch, Status | Open employee / Employee details | Require separate permission for confidential fields |
| Employee details | Record / People manager | M11.01, M11.08 | Review employment history and attribution. Employee, Team, Assignment, Status | Review assignment / Shifts | Keep payroll private and incentive computation gated |
| Shifts | Schedule / Manager | M11.02 | Plan staffed locations, leave and holidays. Employee, Location, Day, Shift | Plan shift / Attendance | Resolve overlapping assignments before publication |
| Attendance | Queue / Employee | M11.03 | Review clock events and correction requests. Day, Clock in, Clock out, Status | Request correction / Approvals | Preserve original clock events on correction |
| Leave | Directory / Employee | M11.04 | Check own requests, balances and pending decisions. Request, From, Until, Status | Request leave / Approvals | Revalidate available balance and overlap |
| Payroll & payslips | Queue / Payroll reviewer | M11.05, M11.06, M11.07 | Review pay periods, exceptions and correction batches. Run, Period, Exceptions, State | Review payroll / Pay run review | Block finalization on unresolved inputs |
| Pay run review | Review / Payroll approver | M11.05, M11.06, M11.07 | Check salary inputs, attendance and correction links. Input, Period, Records, Status | Review finalization / Payroll & payslips | Separate reviewer and maker. Issue linked corrections only |
| My payslips | Record / Employee | M11.06, M11.07 | View only issued personal statements. Statement, Period, Version, State | Open statement / My payslips | Reauthorize each private download |

### Growth

| Screen | Pattern and actor | Source | Purpose and fields | Primary action and handoff | Exception |
|---|---|---|---|---|---|
| Analytics & reports | Report / Owner | M07.01, M07.03, M07.09, M12.02 | Inspect reconciled measures and data freshness. Report, Scope, Updated, Status | Schedule report / Scheduled exports | Show partial coverage before export |
| Scheduled exports | Queue / Owner | M07.09 | Review report schedules and deliveries. Report, Frequency, Format, Delivery | New schedule / Notifications | Revalidate recipient permissions on every delivery |
| Automations | Directory / Owner | M07.07, M07.08 | Review allowed presets and recent runs. Rule, Trigger, Last run, Status | Configure rule / Rule editor | Pause failures and inspect run history |
| Rule editor | Form / Owner | M12.03, M07.07 | Check trigger, conditions and permitted action. Rule, Trigger, Action, Status | Preview rule / Run history | Reject unsupported actions and approval bypasses |
| Run history | Queue / Owner | M07.07 | Trace each execution to one source event. Run, Source, Duration, Outcome | Inspect run / Automations | Do not expose an unsafe replay control |
| Report schedule | Form / Owner | M07.09 | Choose report, frequency and authorized audience. Report, Scope, Frequency, Recipient | Check audience / Scheduled exports | Remove recipients who lost access |

### Administration

| Screen | Pattern and actor | Source | Purpose and fields | Primary action and handoff | Exception |
|---|---|---|---|---|---|
| Subscription & usage | Report / Owner | M09.01, M09.02, M09.03, M09.04, M09.07 | Check plan state, limits, trials and usage sources. Resource, Used, Limit, Status | Review usage / Billing history | Display only server-issued plan rules |
| Billing history | Directory / Owner | M09.05, M09.06 | Inspect subscription invoices and overage explanations. Invoice, Period, Usage events, State | Review charges / Subscription & usage | Challenge disputed usage with source references |
| Sales channels | Directory / Owner | M10.01, M10.03, M10.05 | Review channels, installations and public projection health. Channel, Access, Sync, State | Review scopes / API access | Partner writes remain gated separately |
| API access | Directory / Integration admin | M10.02, M10.04, M10.07, M10.08 | Review credential scopes, budgets and sandbox access. Client, Scope, Environment, State | Review access / API monitoring | Never display reusable secrets in lists or history |
| API monitoring | Report / Integration admin | M10.04, M10.07, M10.08 | Inspect request budgets, rejections and partner certification. Client, Requests, Rejected, Status | Inspect requests / API access | Hide sensitive payloads and tenant identifiers |
| Webhooks | Queue / Integration admin | M10.06 | Inspect signed deliveries, attempts and failures. Event, Endpoint, Attempts, Status | Review attempts / API monitoring | Retry only eligible deliveries with duplicate protection |
| Privacy requests | Queue / Owner | M12.06 | Review data requests, scope and retention exceptions. Request, Scope, Reviewer, Status | Review scope / Privacy requests | Respect retention holds and reauthorize downloads |
| Integration sandbox | Form / Integration admin | M10.08, M10.03 | Inspect example read-only projections and certification requirements. Client, Resource, Scope, Mode | Inspect contract / API monitoring | Never use production credentials or customer records |

## Separate surfaces and non-screen work

- M00.01, M00.02, M00.03, M00.04, M00.05, M00.06 / Capability hypotheses, domain ownership, state models, threat review, policy gates and QA design apply to every UI. No merchant menu.
- M01.01, M01.02, M01.03, M01.04, M01.05, M01.06, M01.07, M01.08, M01.09, M01.10 / Platform shells, APIs, isolation, jobs, security and telemetry back all screens. Separate POS and Admin shells remain restricted.
- M08.01, M08.02, M08.03, M08.04, M08.05, M08.06, M08.07, M08.08 / Release assurance, recovery, security, operations and external validation are verification work. No merchant console.
- M09.08 / Platform Admin only. Restricted tenant search, plan and usage history, support access review and audit. Require operator authentication. Deny confidential employee data.
- M09.09 / Paid launch requires legal, security and finance approval outside merchant screens.
- M12.05 / Native mobile uses task-oriented Home, Orders, Scan, Tasks and More. Preserve branch selection, role-specific lookup, offline drafts and reauthentication. Web previews do not implement native mobile.
- M12.07 / Capacity and tenant fairness are internal operational requirements.
- M12.08 / Release governance and backlog evolution remain process work.
- MF.01, MF.02, MF.03 / Deferred storefront contracts, builder and customer checkout remain outside the product UI until approved.
