# Amibey Design System (ADS) 1.0
## BusinessOS · Operational product UI

**Repository status** Mandatory frontend standard per the BusinessOS owner’s instruction on 5 December 2026. The repository instructions link to this specification. Formal blueprint registration and any additional technology selections follow the existing approval process. The binding blueprint governs product scope, API contracts, business invariants, feature entitlements and release gates. [Repository instructions](../../AGENTS.md) · [Master blueprint §19.5](../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md#195-design-system-and-accessibility) · [ADR-024](../adr/ADR-024.md)

The [approved v3.4 Product Experience Amendment](PRODUCT_UX_AMENDMENT.md) governs task hierarchy, role-specific workflow, safe coordination and Owner oversight within ADS 1.0. The approved logo, color tokens, typography, Sidebar v1.0 and component specifications retain their existing design values.

## 1. Intent and scope

Soft Premium Modern SaaS: operational clarity with warm, restrained refinement. Make frequently repeated business tasks effortless. Every screen should look like part of the same product, not a separate template. Prioritize legibility, trust, task completion, data density, responsive behavior and accessibility over visual spectacle.

- Public identity: supplied blue Amibey symbol, bold Amibey wordmark next to the icon, BusinessOS beneath the lockup. Use the approved original artwork rather than redrawing or recoloring it. Keep legal/internal CommerceOS naming intact unless a separate approved rename is requested.
- Business web is the main reference surface. POS, Business Mobile and Platform Admin inherit semantic colors, typography hierarchy, icon system, interaction language and business state semantics; adapt their navigation and density to their different workflows.
- Marketing uses a separate theme: 3D mascot, cinematic scroll motion and expressive blue treatments are allowed there. Do not import them into signed-in operations. Future merchant storefront themes remain separate; do not build the native storefront, direct social connector or other deferred capabilities here.
- Industry-neutral content. No jewellery, saree or other sector-specific default categories, assumed clients, fabricated testimonials, live adoption claims or false performance data. Use fictional synthetic tenants and neutral products only in isolated demos/tests. Empty data in a real workspace must be genuinely empty.
- Default light theme. Dark mode, merchant personalization and alternate themes are future decisions; architecture may support semantic tokens without implementing those themes now.

### Product experience priorities

- Give each authorized role a complete path through its task, including pending work, confirmation, exceptions, recovery and permitted history.
- Put the frequent next action first and keep approved advanced controls available. Reuse saved work and validated inputs from their owning workflow.
- Make approved coordination visible through truthful status, freshness and actionable handoffs. Surface the decisions an Owner or Manager can act on and provide relevant task paths to Staff.
- Show scope and recovery using available authority and verified data. Keep mandatory consent, approvals and validation in the normal flow. Apply the [Product Experience Amendment](PRODUCT_UX_AMENDMENT.md#core-experience) for role and workflow acceptance.

### Design quality rules
1. One obvious primary action per page or dialog; secondary actions quieter. Only destructive confirmation uses destructive primary styling.
2. Blue communicates primary action/selection; status colors communicate actual business meaning, not decoration. Avoid gradients, glassmorphism, glows, ornamental waves, emoji navigation, 3D icons and oversized pill buttons in operational UI.
3. Group by task and information hierarchy, not by gratuitous card nesting. Tables and forms can be flat surfaces. Use consistent left alignment, baseline alignment and whitespace. No random per-screen colors, fonts, radii or shadows.
4. Prefer a useful empty state, real workflow preview or compact SVG icon over stock illustrations. Never hide data or critical actions solely for aesthetic reasons.
5. Responsive behavior must be intentional, not a shrunken desktop. No clipped dialogs, double scroll traps, decorative charts without alternatives or placeholder dead controls.

## 2. Foundations and tokens

Use semantic tokens, not hardcoded color literals in feature components. Reference `tokens.css` as a proposed platform-neutral CSS variable seed; adapt to the approved framework. Use sRGB hex, default light mode. Contrast must be measured for every actual foreground/background/state combination; this palette is not a claim of completed WCAG conformance.

| Role | Value | Use |
|---|---|---|
| Brand primary | #1646F5 | Main CTA, selection, links, data series |
| Brand hover | #1037D2 | Primary hover |
| Brand pressed | #0E2CAD | Primary press |
| Brand soft | #EDF2FF | Subtle selection, tinted icon background |
| On primary | #FFFFFF | Primary button text |
| Text strong | #101828 | Main headings, amounts |
| Text secondary | #475467 | Body/help text |
| Text muted | #667085 | Metadata (verify contrast) |
| Canvas | #F7F8FC | Application background |
| Surface | #FFFFFF | Panels, cards, menus |
| Surface subtle | #F2F4F7 | Table hover, subdued group |
| Border subtle | #E4E7EC | Card/divider |
| Control border | #667085 | Visible input boundary when needed for recognition |
| Focus | #1646F5 | Visible 2px ring with 2px offset |
| Success | #067647 / #ECFDF3 | Confirmed successful state |
| Warning | #B54708 / #FFFAEB | Attention/pending risk |
| Error | #B42318 / #FEF3F2 | Failed, rejected, blocked |
| Information | #175CD3 / #EFF8FF | Informational state |
| Neutral | #475467 / #F2F4F7 | Draft, inactive, unspecified |

Use status text plus shape/icon as needed; never rely on color alone. Semantic color depends on meaning: e.g. payment captured is not settlement received, stock reserved is not stock consumed, order delivered is not always closed. No green upward arrow for a metric where increase is unfavorable. Disabled states must be visibly distinguishable but not used to disguise authorization failures. Chart palette: blue #1646F5, teal #087E83, violet #6941C6, amber #B54708, slate #475467, rose #B42318. Use direct series labels or legends; differentiate line styles/markers when necessary. Do not treat a series palette as automatic semantic status.

### Typography
Inter with system sans fallback; Noto Sans Bengali or equivalent verified Bengali font fallback. Use licensed, approved font assets and avoid unnecessary remote font requests. No fonts bundled in this design handoff. Load only necessary weights. Numeric financial and tabular values use tabular figures (`font-variant-numeric: tabular-nums`). Locale format via Intl or approved shared formatter; no manual string concatenation of currency/amounts. INR defaults only for approved INR workspaces. Use translated strings and logical CSS spacing; allow longer labels and Bengali script without clipping.

| Role | Size / line-height | Weight |
|---|---|---|
| Page title | 28 / 36 | 600 |
| Section title | 20 / 28 | 600 |
| Panel title | 16 / 24 | 600 |
| Primary KPI | 30 / 38 | 600 |
| Body / controls | 14 / 20 | 400–500 |
| Table body | 14 / 20 | 400–500 |
| Field label | 13 / 20 | 500 |
| Caption / metadata | 12 / 18 | 400–500 |
| Mobile input | 16 / 24 | 400 |

Use sentence case. Do not apply tight line heights to localized text. Avoid bolding every label. Numeric columns align right; IDs/status and text align left. Do not truncate critical amounts, identifiers, errors or status meaning.

### Geometry and spacing
Base grid 4px; tokens 4, 8, 12, 16, 20, 24, 32, 40, 48, 64. Card radius 12, large panel 16, controls 8, status chips 6, avatar circle. Base controls 40px, compact controls 32px only in dense desktop contexts, touch controls/hit areas at least 44px where appropriate. Standard table row 52px, dense 44px with user preference where useful. Table headers 40–44px. Standard icon 20px, compact 16px, large 24px, 1.75–2px consistent outline stroke; use Lucide-style SVG system, not unrelated icon families. Icon-only buttons require accessible names and tooltips where helpful. Decorative icons are hidden from assistive technologies.

Surfaces: mostly flat with 1px border; use 0 1px 2px rgba(16,24,40,.06) for selected raised cards and 0 8px 24px rgba(16,24,40,.12) for menus/dialogs. Never combine strong gradients, thick borders and deep shadows. Use z-index tiers: base, sticky, overlay, dialog, toast. Overlay/drawer focus and stacking must follow accessible primitives.

## 3. Shell and navigation

Desktop reference 1440 and 1920, test 1280. Topbar 64px, expanded sidebar 248px and collapsed rail 72px. Desktop content 24–32px padding; tablet 20px; mobile 16px. Responsive layout uses fluid grid and container sizing, not screenshot coordinates. 12-column desktop grid, 8 tablet, 4 mobile concept; gaps 16–24px. Content max width approximately 1600px for overview and form max width 720–960px when appropriate; wide data tables may use available workspace width.

### Sidebar v1.0

Preserve the approved logo lockup, seven parent groups, exact approved labels and order, direct child links and group-level expansion. Keep the fixed header, independently scrolling navigation and fixed subscription-plan footer. Use verified plan data and current role/entitlement rules. Where the exact approved asset or label order is needed for a change, resolve the reference in [the reconciliation plan](../transition/M02_RECONCILIATION_PLAN.md#navigation-reference) first.

The standalone overview and original ADS examples illustrate these domain groupings:
- WORKSPACE: Overview (dashboard), Action Center, notifications accessible from topbar.
- SELL: Sales (Orders, social sessions/bookings, enquiries/quotations where domain-owned, fulfilment/returns, POS entry as enabled), Catalog, Customers.
- OPERATE: Inventory, Purchasing, Money, People.
- GROW: Insights, Automations.
- ADMIN: Settings (business, branches, security, channels/API, subscription only when implemented and authorized).

Keep one active parent and active child when applicable; use soft-blue selection with strong blue text, a slim indicator if desired. Nested navigation can collapse; icon-only rail has labels on hover/focus. Avoid duplicate routes for domain-owned entities: link to canonical page. Feature/role/plan gates determine actual navigation. Do not show a live storefront, marketing campaigns, integrations, payroll or pricing as active if not approved/enabled. Hide unauthorized module content; present legitimate upgrade/enable states only to eligible users with explicit backend capability. Frontend checks never replace API permissions.

Topbar: workspace selector, branch/location context (as permitted), breadcrumb for deeper pages, search or command palette if implemented, notifications, help, profile/session controls. Tenant/branch switch invalidates or partitions cached queries and clears scoped selections, drafts and sensitive screen data; confirm before losing unsaved work. Never expose other tenant data during transitions. On mobile use accessible menu/role-based bottom navigation and a compact header, not the desktop rail squeezed into viewport. Keyboard shortcuts are optional; avoid overriding browser and text entry behavior.

## 4. Standard page patterns

### Overview / owner dashboard
Purpose: what happened, what needs attention, what to do next. Header: page heading/greeting (from real user context), business and branch scope, date range and comparison. Primary quick action only if authorized. Four KPIs when available: net/gross sales explicitly labeled, order count, average order value with definition, customer count or outstanding collections; choose based on approved reporting definitions. Each shows value, unit, period, comparison (only if valid), fresh/stale status and optional small sparkline. No fake increases or dashboard marketing promotions. Order counts and money must use same scope, timezone and period. Avoid presenting total sales as profit.

Second row: Action Center (pending fulfilment, stock exceptions, collection verification, approval tasks based on role) + quick actions; place urgent tasks before nonessential charts. Sales trend and channel breakdown as next row; responsive 7/5 or 8/4 split. Recent orders and stock exceptions below in full or half-width panels as appropriate. Additional sections: payment overview, customer follow-ups, supplier receipts and activity if enabled. No repeated oversized hero. Drill-down links preserve filters/branch scope and resolve to actual routes. Desktop can use 8-column main / 4-column right rail when data supports it; tablet/mobile stack by priority. Dashboard data requests use bounded aggregation/read APIs, not loading entire domain tables client-side. Show stale/cache timestamps, refresh errors and partial data per panel.

### List and workbench
Page title + concise description if useful, primary creation action, summary if actionable, search/filter/sort toolbar, table/board, pagination. Desktop filters may be chips and inline fields, overflow advanced filters into popover/drawer; mobile opens filter sheet with Apply/Clear and active count. Persist appropriate filter/sort/page in URL with safe values; no PII or secrets in query string. Server pagination/filter/search for large datasets; debounce and cancel stale reads; clear selection when scope changes. Selection reveals bulk action bar with scope count and preview; report per-row failures. Use native semantic table unless interactive grid behavior is truly needed. Sticky header only where helpful; bounded horizontal scrolling on small screens for necessary data. Mobile cards or list rows surface primary identity, status, amount and action; allow detail rather than clipping columns. Use column chooser only if useful and preserve critical default columns. Empty filtered results differ from empty database.

### Entity details
Breadcrumb + entity title, ID, independent status chips (order/payment/fulfilment etc.), primary contextual action and overflow menu. Summary/overview + tabs for related data, event timeline and audit history as permitted. Summary panels use aligned label/value pairs. Side panel for actions or related records, not duplicate content. Audit trail chronological with actor/time/operation and authorized reason; never expose restricted fields. Support direct deep links and loading/access-denied/not-found states without revealing unauthorized resource existence. Critical actions show consequences, amounts, affected objects and scope.

### Forms and onboarding
Use visible persistent labels, help text near the field, required indication and validation messages. Placeholder is never a label. Group long forms into logical sections; use one column for reading, two only for closely related fields at desktop widths. Default focus order follows visual order. Use inline error plus summary on failed submit and move focus appropriately; preserve unsaved values on recoverable errors; do not erase when validation fails. Prevent accidental duplicate submissions; use domain idempotency, not button disable alone. Save draft where supported; unsaved navigation warning; server-side validation authoritative. Required field/conditional logic comes from approved business rules. Guided setup: progress, current step, optional versus required, validation, save/resume, import preview, activation checklist and completion criteria. Never skip mandatory steps or mark onboarding complete based on a UI-only flag.

### Modal, drawer and confirmation
Small dialogs for short confirmations, drawer for quick record editing/detail where context matters, full page for long complex transactions. Default desktop dialog 480–640px; drawer 440–560px; larger forms use route. Mobile use full-screen sheet/dialog as appropriate. Focus trapping/restore, Escape where safe, accessible name, no nested dialogs by default. Critical irreversible commands require specific action name, consequences, authorization/reason/approval when domain requires. Do not present undo for finalized financial records or unauthorized mutations. Use explicit cancellation/return adjustment flows.

### Authentication
Use the ADS light gray (`#E4E7EC`) as the canvas behind the shadow-free white auth card. Give fields comfortable horizontal padding inside the card. Apply ADS control colors and states, accessible field feedback, focus and responsive touch targets throughout this flow.

Center account management in a 400–440px card with a subtle border, 12–16px radius and 24–36px padding. Approved compact icon + bold Amibey wordmark, BusinessOS beneath the combined lockup. Email/password sign-in, password reveal, reset and sign-up; email signup then code verification then password creation per requested flow, subject to approved G-01 policy. Only display Google, Facebook or Apple options when approved and working; actual provider buttons follow provider brand/accessibility requirements. No mock login. OTP fields support paste, mobile numeric keyboard and one-time-code autofill, accessible labels, resend countdown derived from real cooldown and real expiry, never log code or expose it in URL; generic error where needed to prevent account enumeration. No invented expiry policy. Transactional email design separately uses compact brand, readable copyable code and verified sender/support details.

## 5. Component library contracts

Reuse the approved shared primitives, composed patterns and domain components. The current web entry points are [semantic tokens](../../packages/design-tokens/src/web.css), [the shared web stylesheet](../../packages/ui-web/src/styles.css), [ADS product primitives](../../packages/ui-web/src/product.css) and the [shared component exports](../../packages/ui-web/src/index.ts). Platform-specific React Native components use shared token definitions within their own platform. Use generated API clients and existing validation boundaries. New tooling or shared components follow ADR-024 and their approved work-item scope.

| Component | Required behavior |
|---|---|
| Button / icon button | Primary, secondary, ghost, destructive; normal, hover, focus, active, disabled, loading; maintain stable width; accessible label |
| Input / number / money / quantity | Visible label, error, help, read-only, disabled; inputmode, formatting and precise approved units; no float-based ledger math |
| Select / combobox / lookup | Keyboard navigation, clear if allowed, loading/empty/error, server search and scoped result list |
| Checkbox / switch / radio | Checkbox for selection; switch for reversible setting; show pending and server rejection; no optimistic critical mutation |
| Date / range picker | Workspace timezone, locale and inclusive/exclusive semantics; explicit custom dates and comparison |
| Badge / status | Domain-specific state mapping; sentence case, accessible text; no status inferred from unrelated state |
| DataTable | Typed columns, sorting, filters, pagination, selection, sticky header if needed, accessible cells and row action menu |
| KPI / chart | Numeric definition, scope, time, units, accessible labels and data table/export where permitted |
| Empty / error / skeleton | Context-specific title, next action if allowed, retry, safe copy; skeleton matches final geometry |
| Alert / toast | Inline persistent warnings for critical problems; transient toast only for noncritical confirmation; screen reader live announcements |
| Dialog / sheet / popover | Focus management, keyboard access, viewport positioning, mobile variant |
| Timeline / stepper | Domain events, current/past/future states, timestamps, reason, accessibility |
| File upload | Approved mime/size, progress, cancel/retry, scan and access state; no public sensitive URL |
| Permission / entitlement | Distinguish unavailable, unauthorized, feature-disabled and loading; never leak restricted values |
| PageHeader / Toolbar / FormSection | Consistent composition slots; responsive title/actions; canonical action ordering |

Component catalogue must demonstrate all meaningful variants and states, mobile/desktop and long localized labels. Avoid creating one-off buttons/tables in features. Shared components expose semantic variants, not arbitrary color props. Domain business logic remains in domain/application layer, not shared UI primitives. No blanket `any` for data contracts. A change to shared primitive requires regression check on consumers.

### Reusable workflow standards

| Shared pattern | Experience requirement |
|---|---|
| Page header and action group | Identify the current approved role/scope when needed. Emphasize one task-appropriate action and keep authorized secondary and advanced actions reachable. Keep labels and focus order consistent across responsive layouts. |
| Form, stepper and checklist | Use existing input and stepper variants. Prioritize unresolved required work, distinguish optional steps, support saved-state resume and link to the owning settings. Keep authoritative completion and activation checks intact. |
| List, status, alert and retry | Map status to the owning contract and retain understandable empty, stale, error, loading and denied states. Offer the safe next action close to the affected task. Preserve valid selections on retry and discard data when scope is lost. |
| Task and oversight compositions | Use existing permitted counts, states and source links. Show what needs review or approval, who can act and how pending or failed coordination recovers. Group or prioritize existing work without adding a new command or permission. |

Reuse semantic variants, tokens, accessible names, keyboard behavior and the established responsive geometry. Changes to shared components require verification of affected consumers. The [Codex UI instructions](CODEX_UI_INSTRUCTIONS.md) record the review and evidence workflow.

## 6. Motion, interactions and visual feedback

Operational motion is subtle: 120–160ms microinteraction, 180–220ms menus and dialogs, 220–280ms drawers/layout transitions. Use opacity/transform where possible; avoid layout shift and bounce. Respect prefers-reduced-motion; no forced scroll animation, 3D scene or autoplay in the signed-in app. Use focus states as robust as hover. No hover-only critical affordance. Avoid skeleton shimmer for reduced motion. Loading feedback should be immediate and honest: no artificial success delays, no fake percentages, no spinner that conceals a recoverable error.

State contract for every data-driven screen: initial loading; empty first-use; empty filter; loaded; background refresh; stale/partial result; recoverable network/API failure; validation failure; conflict or version mismatch; unauthorized/feature unavailable; offline where applicable; mutation pending/success/failure. For critical stock/money/order operations use authoritative server outcomes and idempotent retry; never show success before confirmed. Preserve inputs on safe retry and show explicit pending status for asynchronous commands. No offline authoritative POS or stock mutation until approved. Toast cannot be the only persistent record of failure; provide inline task or error state. Log safe correlation reference where appropriate, never raw stack traces or PII.

## 7. Responsive and platform behavior

Reference checks: 390, 430, 768, 1280, 1440, 1920; include 320px/zoom and landscape where applicable. Suggested breakpoints 640, 768, 1024, 1280, 1536; content behavior is more important than exact values. Desktop full shell >=1280, compact rail/accessible overlay as space decreases, mobile navigation <768. At 768 POS has its own touch-first shell. KPI grid four desktop, two tablet/mobile when legible, one at narrow widths. Tables use intentional overflow or record list. Long labels wrap; avoid forcing ellipsis on primary action. Fixed/sticky UI must not obscure keyboard focus, bottom actions or virtual keyboard. Handle safe areas in mobile, responsive drawer/dialog and 200% text zoom.

Mobile app: native navigation per master §19.3, role-specific home/actions, scan/stock and assigned tasks; share semantics not desktop table DOM. Native touch hit areas and system accessibility labels, offline drafts clearly marked. POS: keyboard/scanner input, prominent item search, cart, tender and receipt; large targets, sticky total/action when safe, explicit terminal/branch, payment processing/retry and shift state; no decorative analytics. Admin: visually distinct privileged shell, strong tenant context and explicit action scopes; no unrestricted payroll browse; destructive controls require master-approved audit/permissions. Do not reuse owner dashboard indiscriminately for cashier/employee/manager/admin.

## 8. Accessibility, performance and security

Target WCAG 2.2 AA as master requires, not a certification. Check normal text 4.5:1 and large text 3:1 contrast, relevant non-text indicators 3:1; validate against actual surfaces including focus/error/selection. Provide visible focus and keyboard navigation, landmarks, heading hierarchy, skip link, accessible names, label/error associations, live regions and reduced motion. Target 44px hit areas for touch; avoid color-only state. Test screen reader flows for login, forms, tables, dialogs, order/payment and onboarding. Test text reflow and zoom, long English/Bengali translations. Provide chart summary and data alternative. No inaccessible custom component when an approved primitive suffices.

Performance: set budgets with G-11 profiling; proposed web target p75 LCP <=2.5s, INP <=200ms, CLS <=0.1, not measured. Route/component split heavy charts, lazy-load secondary views, avoid repeated font/icon assets; use server-side paginated data and query keys including trusted scope. Avoid unnecessary re-renders and large client bundles; do not virtualize unless justified and accessibility tested. Avoid leaking PII in browser cache/telemetry, screenshots, query params or client logs; clear session-scoped data on logout/revocation. Never store API keys or credentials in localStorage; auth architecture follows G-01. No direct DB calls or direct cross-tenant queries from frontend. All permissions are enforced by backend, even if UI hides actions. Avoid unsafe HTML insertion. Use sanitized media and secure file access. Use authorized mock data only in isolated development/tests. No claims that functionality or tests have passed unless observed.

## 9. Engineering implementation sequence

1. Read the master, root AGENTS, active roadmap and work item, approved ADRs and existing UI. Use the blueprint amendment process for formal registration under §19.5 and ADR-024. Resolve scope and stack conflicts before installing dependencies. Advance work items through their existing approval gates.
2. In applicable approved foundation work item, introduce shared semantic tokens, typography, formatting, icon convention and theme mapping; create accessible primitive variants and catalogue/test fixture routes in development only.
3. Establish shell, scoped navigation, responsive layout and permission-aware PageHeader/Toolbar. Use real auth/workspace integration only when dependency delivered; use isolated synthetic stories, never bypass security to show data.
4. Build shared list/form/detail/status/error/empty/loading patterns, then implement dashboard and other screens in original work-item order. Map domain state labels to actual API contracts, not invented UI-only states.
5. Add component tests and screenshots, accessibility checks and E2E role/scoping/keyboard checks. Use approved tooling (e.g. Playwright, axe, Storybook if selected). Store baselines with deterministic viewport/time/locale/synthetic fixtures; review visual diffs rather than blindly updating. Check no visual regression to prior approved screens.
6. Report actual results, outstanding design decisions and blockers. No autonomous merge or next item; high-risk flows require independent review under existing gates.

## 10. Definition of done — every UI feature

Before marking any UI item verified, record evidence for applicable checks (N/A requires justification):
- [ ] Existing master/ADR/work-item scope followed; no unauthorized or deferred module advertised.
- [ ] Approved semantic tokens, typography, components, SVG icon system and layout used; no unapproved dependencies, duplicate components or ad hoc hardcoded visual values.
- [ ] Clear page hierarchy, role-appropriate primary action, coherent spacing, alignment and readable content; no misleading mock metrics in real app.
- [ ] Complete authorized workflow, essential and advanced paths, actionable handoff or recovery, and truthful Owner oversight verified where applicable. Existing required approvals and controls remain reachable.
- [ ] Default, hover, focus, active, disabled, loading, empty, error, stale, conflict and permission states reviewed as applicable.
- [ ] Real data/API definitions, currency/locale/timezone, independent statuses, branch/tenant scope and sensitive field policies verified; no unconfirmed mutation success.
- [ ] Responsive evidence at 390/430/768/1280/1440 and relevant 1920; narrow/zoom checks, long labels, no unintended overflow or clipped controls.
- [ ] Keyboard focus/navigation, accessible names and labels, contrast, reduced motion and meaningful screen-reader checks passed or blockers explicitly recorded.
- [ ] Actual lint, typecheck, build, component, API/E2E and visual regression commands recorded with results; applicable tenant/role tests and critical concurrency/security checks retained.
- [ ] Performance checked on representative devices/fixtures; no unsupported claims. Failed/unavailable tests remain open; no fake PASS.
- [ ] Visual screenshots or reviewed design reference, changed components/files, residual risks and review/approval status attached to work item; human approval before merge.

## 11. Governance and source precedence

The master blueprint remains the product authority. Formal registration as a normative UI annex follows the blueprint amendment process and links the exact version from §19.5 and ADR-024. Raise conflicts with binding scope for review. ADS governs visual and interaction decisions. Screenshots serve as visual references. Update tokens and components centrally and review visual and accessibility regressions. Keep decisions and exceptions documented with rationale and owner. Design examples are illustrative. See the [Codex UI instructions](CODEX_UI_INSTRUCTIONS.md) for work-item use and evidence.
