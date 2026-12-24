# ADS 1.0 Codex UI instructions · Product Experience Amendment v3.4

## Governing sources

Read the [repository instructions](../../AGENTS.md), [Amibey Design System 1.0](DESIGN_SYSTEM.md), [Product Experience Amendment](PRODUCT_UX_AMENDMENT.md), [canonical Master Blueprint](../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md), applicable [ADR-024](../adr/ADR-024.md) decisions and the active approved work item. Use [the checkpoint plan](../transition/M02_RECONCILIATION_PLAN.md) for existing M00–M02 adjustments.

## Design and implement the authorized task

1. Inspect the existing entry point, shared components, API contract and permissions. Reuse the current logo, colors, typography, SVG assets, interaction patterns and Sidebar v1.0. Keep the signed-in experience within ADS and use the existing shared styles and tokens. [Component contracts](DESIGN_SYSTEM.md#5-component-library-contracts)
2. Specify the persona and business outcome. Choose the standard next action and show the approved advanced, exception and recovery paths. Preserve complete workflows and necessary controls through progressive disclosure. Establish which actions the Owner, Manager, Staff and system can perform.
3. Trace current state and each authorized handoff to its owning API command, event or read model. Show relevant status, freshness and next actions from actual available data. Use typed clients and server authorization. Clear scoped data when the tenant, branch, session or access changes. Keep mandatory checks and regulated or high-risk actions within their approval boundaries.
4. Reuse the existing primitives and variants first. Extend shared behavior only inside the approved change scope and review existing consumers. Preserve the Sidebar v1.0 structure. If the exact approved reference or a conflicting design decision is needed, record the evidence gap and resolve it before making that change. Request high-risk design or tooling approval at the original gate.

## Scan input for authorized workflows

Follow the [screen map](SCREEN_PLAN.md#barcode-interactions-for-design-review) and [barcode plan](../product/BARCODE_FLOW_PLAN.md). Use one shared labelled input with task-specific purpose, visible branch or register, keyboard submission and an adjacent manual action. Limit scanner input to its active field. Never intercept unrelated typing or let a scanner's Enter submit a receipt, dispatch or payment. Return focus after successful entry only while the task remains active. Keep focus on errors or dialogs until resolved.

Announce item, quantity and progress with accessible text. Show resolving, no match, conflict, denied, stale, disconnected and retry states in context. Preserve manual input on device failure. Check rapid scans, intentional repeats, keyboard-only operation, reflow, visible focus and reduced motion. Report printer, camera and scanner evidence only for devices actually tested.

## Review and verify

- For an existing screen review, record which behaviors already meet the amendment. Add supported gaps to the reconciliation plan with the route, affected persona, original work item, source or UI evidence, smallest change, acceptance, risk and rollback. Execute changes only under an individually approved work item or delta.
- For an approved implementation, verify normal, pending, empty, error, denied, conflict, stale, offline and recovery states as they apply. Test permitted and denied roles, duplicate actions, authorized approval and safe retries or handoffs. Check visible keyboard focus, contrast, reflow, reduced motion and relevant mobile, tablet and desktop widths against ADS.
- Report actual functional, responsive, accessibility and visual results, with screenshots where relevant. Label unavailable checks, keep fixture evidence distinct from merchant validation, preserve original review and release gates, and stop after the approved work item or delta.

## Reusable invocation

> Apply ADS 1.0 and the approved v3.4 Product Experience Amendment to the current authorized work item. Identify the existing component, authoritative state, scope and next action. Preserve the current visual and navigation standards. Verify the normal and adverse paths with actual evidence. For review-only work, update the reconciliation plan and stop before implementation.
