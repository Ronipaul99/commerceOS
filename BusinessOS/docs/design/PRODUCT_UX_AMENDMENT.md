# ADS 1.0 Product Experience Amendment · v3.4

**Complete by capability. Simple by experience. Automated by design. Controlled by the owner.**

The approved experience amendment applies within the master’s existing scope. ADS 1.0 supplies the visual identity and component contracts. Preserve the approved Amibey lockup, semantic color tokens, typography, SVG icon system, component geometry and Sidebar v1.0. Keep public marketing and signed-in operational surfaces visually separate. Preserve approved providers, tooling, entitlements and release decisions. [ADS 1.0](DESIGN_SYSTEM.md) · [Supplied UX amendment](../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/docs/design/PRODUCT_UX_AMENDMENT.md) · [Master §0.2](../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md#02-product-direction-and-experience-contract-v34-normative-amendment-prod-034) · [ADR-024](../adr/ADR-024.md)

## Core experience

| Principle | Application to approved functionality |
| --- | --- |
| Complete functionality | Make the full role-authorized workflow discoverable, from the first action through confirmation, exceptions, history and recovery. Keep necessary advanced settings, approvals and records accessible through their existing routes. |
| Simple daily operations | Make the next frequent action obvious, use familiar business language and show required, optional and blocked steps. Default to the essential path and reveal advanced controls when they matter. Resume saved work and reuse confirmed data from its owning module. |
| Proactive coordination | Identify what the person does, what the system can safely carry forward and which exception needs attention. Use existing authorized commands/events with actor, policy version, deduplication and audit where applicable. Expose pending work, freshness and recovery before reporting success. |
| Owner oversight | Show accurate authorized status and decisions that need the Owner’s attention. Link to the source or owning workflow for permitted drill-through. Keep material approvals and corrections with authorized people and identify unavailable or incomplete data. |
| Role-specific workflows | Present the relevant actions and data for Owner, Manager or Staff within the selected tenant and branch. Preserve field and action permissions, entitlement checks, and the access/recovery state when context changes. Make a required passkey step, an expired session and an actual denial distinguishable when supported by existing responses. |

Approved automation must preserve domain invariants, authority, consent, quotas and idempotency. Keep work with its owning module and respect gated financial, stock, payroll and external actions. Market positioning, later work queues and future integrations retain their original readiness and authorization requirements. [Operating journeys and approval boundaries](../product/PROACTIVE_OPERATIONS_AND_UX.md) · [Feature inventory](../product/MASTER_FEATURE_INVENTORY.md)

## Sidebar v1.0

The approved pattern retains seven parent groups, group-level expansion, direct child links, a fixed header, independently scrolling navigation and a fixed subscription-plan footer with verified plan data where available. Keep the footer dedicated to plan information and preserve the approved logo, shell behavior and role/entitlement visibility. The existing product surface remains the reference for any in-scope feature change. The exact seven-group reference asset and labels still require repository verification before a sidebar implementation comparison. The standalone overview example has its own illustrative grouping. [ADS shell](DESIGN_SYSTEM.md#3-shell-and-navigation) · [Checkpoint navigation reference](../transition/M02_RECONCILIATION_PLAN.md#navigation-reference)

## Design and verification

Record the persona, intended outcome and frequency, essential and advanced paths, authoritative data, action owner, next action, permissions and recovery. Give each approved handoff an observable status and connect it to the owning command or event. Use the existing shared component states for loading, empty, validation, stale or offline, conflict, retry, permission and success. [Reusable component contracts](DESIGN_SYSTEM.md#5-component-library-contracts)

Verify completed and interrupted workflows on desktop, tablet and mobile with keyboard, visible focus, contrast, reflow and reduced motion. Include scope isolation, permission/entitlement loss, retry/replay, branch changes and source/freshness checks where applicable. Record observed task completion, time, steps, errors, handoffs and Owner interventions when measured. Mark unrun checks and keep synthetic evidence distinct from customer validation. For visual review, capture native-scale layouts with natural scroll, using 1920 px as the default desktop design reference alongside the ADS responsive checks. [ADS acceptance](DESIGN_SYSTEM.md#10-definition-of-done--every-ui-feature) · [Codex UI instructions](CODEX_UI_INSTRUCTIONS.md)

Existing M00–M02 screens are reviewed against their approved scope. Confirmed differences go in the reconciliation plan with evidence and individual approval. Preserve original work-item IDs, acceptance and release gates. [M02 screen review](../transition/M02_RECONCILIATION_PLAN.md#product-experience-amendment-screen-review)
