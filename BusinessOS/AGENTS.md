# BusinessOS repository instructions

For BusinessOS work items, follow the [binding v3.4 execution rules](prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/AGENTS.md), the [canonical Master Blueprint](prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md), and the active work item. The [M02 adoption review](docs/transition/M02_RECONCILIATION_PLAN.md) governs continuation from this checkpoint.

## Frontend development

Read the [Amibey Design System 1.0](docs/design/DESIGN_SYSTEM.md) and its [v3.4 product UX amendment](docs/design/PRODUCT_UX_AMENDMENT.md) before every frontend development task. Follow the [Codex UI instructions](docs/design/CODEX_UI_INSTRUCTIONS.md) and preserve the approved identity, tokens, typography, Sidebar v1.0 and component standards. Soft Premium Modern SaaS is the default visual and interaction standard. Keep the animated marketing theme separate from the authenticated product.

- Use the shared semantic tokens, approved typography and SVG icons, and established page and component patterns. Add missing reusable primitives to the shared component library.
- Prioritize complete authorized workflows, simple frequent tasks, safe coordination, Owner oversight and role-specific actions. Record confirmed existing-screen gaps in the reconciliation plan for individual review.
- Model real business workflows with typed APIs and server-side authorization. Cover applicable loading, empty, error, validation, success, disabled, conflict, and permission states.
- Verify desktop, tablet, and mobile behavior. Target WCAG 2.2 AA and check keyboard interaction, visible focus, contrast, reflow, and reduced motion.
- Record actual functional, visual, accessibility, and responsive evidence against the applicable design-system acceptance criteria before marking a UI feature complete.
- Keep architecture, tooling, feature entitlements, and release decisions within their existing approval scope. [ADR-024](docs/adr/ADR-024.md)
