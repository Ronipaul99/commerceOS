# Business Web task layouts

17 December 2026. Start each layout with the task, the object being changed, and its state. The source of data and commands stays in the domain. Keep the approved ADS mark, palette, typography and Sidebar v1.0. The [full inventory](SCREEN_PLAN.md) owns feature coverage. This document supersedes earlier workspace composition sketches.

## Supplied screen revision, 17 December 2026

The [current gallery](../../UI-Screens/product-ui/index.html) pairs working flows with the supplied screen collection. Use these layouts for the following tasks wherever an earlier sketch differs.

| Task | Primary surface | Next action and safety |
| --- | --- | --- |
| Access and switch | Centered account card, workspace selector, collapsible sidebar and contextual top bar | Keep the business visible. Confirm unsaved work before switching. Search only destinations the user can open. |
| Create a product | Dedicated form with first variant, name, category and SKU, followed by the selected product and tabs | Save a draft before activation. Stage variant changes in a drawer and keep pricing and image actions on the product. |
| Manage access | Employee directory with name and status filters, add dialog and invitation drawer | Apply existing branch and role policy. Show access removal separately and require explicit confirmation. |
| Import | Upload, check data, confirm import and results | Preserve mapping, row validation, idempotent submission and receipt. |
| Review stock | Balances, history, holds and adjustments share location context where available | Show receipt, hold and adjustment details beside the task. Release requires confirmation. Preserve the independent review decision. |

## Position and identity

Use the top bar for business context, search and account. Put the task icon, title and purpose at the beginning of the screen. Keep the frequent action in the heading or next to the subject of a form. Put secondary destinations behind Related tasks. Keep status text beside the corresponding record. Make the selected row distinct. Use labeled amounts and units. Keep confirmation, destructive controls and reason entry separate. Use visible keyboard focus, native disclosure controls and ordinary tab order. Never require hover, dragging or a precision target.

| Task | First decision | Layout and shortest path |
|---|---|---|
| Workspaces | What needs attention here? | Start with scoped alerts or setup. Put common tasks in a compact launcher. Keep switching and creation in a smaller management column. |
| Onboarding | What is unfinished? | Vertical checklist beside one question group, completion marks, primary continuation below fields. Preserve optional work and exit. |
| Business profile | What is effective and what needs review? | Current business identity, address, version and protected indicators before proposals. Compare and publish independently. |
| Branches | Which location? | Branch directory with default and status, selected branch inspector with immediate location and register anchors. |
| Team | Who needs access? | Employee directory, visible invite status, add from header and manage one employee. Keep offboarding separate. |
| Roles | Which person and branch? | Assignment history next to the grant form. Personal permissions have their own labeled region. Keep confirmation and revocation distinct. |
| Import Center | What kind of file? | Four handoffs from upload through mapping and preview to review and receipt. Highlight the current step and show constraints before submission. |
| Review import | What will change? | Continue the same progress display with source, scope, evidence, explicit confirmation and durable receipt. |
| Categories | Which rules apply? | Category path, attribute count and focused editor. Promote creation. Keep schema export secondary. |
| Products | Which SKU? | Search or add first. Narrow the list during editing. Give the selected product the largest surface, quick access to variants, prices, images and real balances. |
| Inventory | Which location and quantity? | Shared location toolbar above balances and posting. Show availability beside the selected SKU. Open movements on Stock history and keep correction attached to its source. |
| Holds | Which commitment? | Source and available units, then held quantity and expiry with scoped release. |
| Adjustments | What happened to the stock? | Position summary with availability first, separate new request and review, journal and quarantine evidence below. |
| Counts | Which count is mine? | Show saved progress per row and planning details only to eligible owners. Keep expected balances out of blind count entry. |
| Transfers | Where is it going? | Route shortcuts start the request directly. Put exceptions first and custody evidence below line actions. |
| Monitoring | What needs intervention? | Compact location and view controls above positions. Show availability and reorder point side by side. Keep blocked items and investigation actions distinct. |
| Audit | Which event? | Scope filters and activity results with direct inspection of the selected event. Keep download separate from applying filters. |
| Data and privacy | Which request? | Each request type has its own confirmation and status history. Put the links to existing work before the request forms. |

The public home and account entry routes have a separate identity boundary. Keep login, registration, recovery, verification and invitation work focused on the current proof. No merchant navigation before a workspace is selected. Planned designs remain interactive only in the review library. The seven groups and 68 preview contracts describe their actors, actions, states and handoffs.

## Verification targets

Measure interactions in the synthetic fixture. A stock alert opens its location in one activation. A saved variant opens its stock in one activation. A permitted balance opens the corresponding monitoring view in one activation. Creating a transfer for a displayed route needs one activation before quantities. Test keyboard entry, 320 px reflow and at least one tablet and desktop size. These are path length targets. No measured time saving is claimed without a baseline.
