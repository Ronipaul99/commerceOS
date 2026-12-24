# ADS 1.0 — Codex adoption and permanent instructions

## Repository placement (suggested)

- `docs/design/DESIGN_SYSTEM.md` — copy from this pack.
- `docs/design/tokens.css` — proposed token seed; not a runtime stylesheet until mapped to approved stack.
- `docs/design/CODEX_UI_INSTRUCTIONS.md` — this file.

## Run once: adoption prompt

Read the current root AGENTS.md, MASTER_BLUEPRINT.md (v3.4), TECHNOLOGY_DECISIONS.md, current approved ADRs, roadmap, current feature queue and docs/design/DESIGN_SYSTEM.md. Inspect the actual repository, existing component library and tests. We want Amibey Design System 1.0 as the default operational UI standard. Do not implement the whole application or skip the current work item. Keep BusinessOS independent from the public marketing theme; preserve all feature gates, role/tenant/branch boundaries and backend choices. No sector-specific business defaults.

1. Identify any conflicts with the master §19.5 and ADR-024/G-18. Prepare a proposed amendment and technology selection list. Next.js, Tailwind, shadcn/ui/Radix, Lucide, TanStack Query, React Hook Form/Zod, Zustand and component catalogue/chart/testing libraries require approved selection; do not install unapproved dependencies. If owner approves the design and applicable ADR, record the versioned reference in master and root AGENTS in the same reviewed change. If approval is not recorded, stop at proposal.
2. Propose exact token/primitive/pattern package placement based on the existing monorepo. Map the supplied CSS variables to the approved theme; preserve platform-specific boundaries. Design the common shell, page headers, navigation, forms, tables, status mappings, feedback states and responsive rules before creating isolated screen variants.
3. In the relevant already-approved foundation work item only, implement reusable foundations, accessible primitives and component state examples; build actual application screens only in their approved work-item order. Do not create live API behavior, placeholder navigation, demo metrics in real workspaces, mock authentication or unauthorized data access.
4. Add component, responsive, accessibility, visual regression and E2E checks using the approved tooling. Use isolated fictional fixtures, record observed test outputs, and explicitly flag failures or unavailable checks. Preserve risk-based design and review stops. Report files changed, screenshot evidence and remaining blockers. Stop and await human review; never start the next work item or merge automatically.

## Permanent block to append to root AGENTS.md after approval

```markdown
## Amibey BusinessOS UI/UX standard — ADS 1.0

For every UI-related task, read `docs/design/DESIGN_SYSTEM.md` and the approved UI ADR alongside the normative master blueprint and active work item. The design system is the default visual and interaction contract, not permission to change product scope or implement deferred features. Resolve conflicts through approved amendments.

- Build professional, restrained, light-theme premium SaaS UI using Amibey blue, neutral surfaces, Inter typography, consistent SVG icons and shared semantic tokens. Marketing 3D/mascot styling is excluded from the authenticated product. No sector-specific default merchants, fabricated metrics, testimonials or disconnected demo widgets in production.
- Reuse approved shared primitives and patterns; extend them centrally if required. No random colors, fonts, radii, shadows, duplicated buttons, inconsistent icons or unapproved libraries. Follow the approved shell, responsive behavior, hierarchy and component state contracts.
- Implement complete authorized workflows with real typed API data, loading, empty, error, retry, stale, conflict, success, permission and entitlement states as applicable. Never equate order/payment/fulfilment states. Never show success for unconfirmed critical operations. Backend authorization is mandatory; UI gates only improve experience. Protect tenant-scoped caches and sensitive data.
- Target WCAG 2.2 AA, keyboard access, visible focus, contrast, translated text/reflow, reduced motion and mobile touch usability. Verify desktop, tablet and mobile widths; POS and native mobile use their own task-appropriate layouts and shared semantic tokens.
- Before coding, include UI layout, states, reused components and responsive/accessibility test plan in the feature design. After coding, execute applicable build/lint/typecheck, component, accessibility, visual, API/E2E and security tests. Attach actual evidence and screenshots; do not mark PASS when tests fail or cannot run. Require independent review where the master says so.
- Do not autonomously merge, amend the blueprint, skip a gate or start another feature. If design approval or a technology/business decision is missing, stop and report it.
```

## Reusable invocation for later work items

Execute only the current approved unified feature prompt. In addition to its existing engineering requirements, apply the ADS 1.0 root AGENTS rules. Inspect and reuse existing tokens/components first; document any missing shared pattern and build the smallest approved extension. In your design report specify page hierarchy, responsive variants, screen states and permission behavior. In your verification report include real screenshots, tests and unresolved UI issues. Do not proceed to the next item automatically.


## v3.4 product experience amendment
Read `PRODUCT_UX_AMENDMENT.md` and master §0.2 alongside ADS 1.0. Preserve approved tokens, UI dependencies, scope and existing design locks. Do not substitute simple UI for incomplete modules.

## Scan input for authorized workflows

Follow the [screen map](../../../../docs/design/SCREEN_PLAN.md#barcode-interactions-for-design-review) and [barcode plan](../../../../docs/product/BARCODE_FLOW_PLAN.md). Use one shared labelled input with task-specific purpose, visible branch or register, keyboard submission and an adjacent manual action. Limit scanner input to its active field. Never intercept unrelated typing or let a scanner's Enter submit a receipt, dispatch or payment. Return focus after successful entry only while the task remains active. Keep focus on errors or dialogs until resolved.

Announce item, quantity and progress with accessible text. Show resolving, no match, conflict, denied, stale, disconnected and retry states in context. Preserve manual input on device failure. Check rapid scans, intentional repeats, keyboard-only operation, reflow, visible focus and reduced motion. Report printer, camera and scanner evidence only for devices actually tested.
