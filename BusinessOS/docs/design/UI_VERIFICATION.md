# Business Web screen review

17 December 2026 | Local synthetic environment | Review candidate

[Open the screenshot gallery](../../UI-Screens/product-ui/index.html) ? [Screen inventory](SCREEN_PLAN.md) ? [Task layouts](TASK_LAYOUTS.md) ? [Connected workflows](WORKFLOW_DESIGN.md)

## What to review

The gallery runs offline. Search by a name such as "stock" or a work item such as "M03.05". Each thumbnail opens its PNG at full size. The public home image is explicitly labeled as an earlier capture. The public marketing surface remains separate. Other images come from Chromium with test accounts or preview data. The older top-level UI-Screens captures and navigation evidence remain available.

To try the real feature paths locally, run from BusinessOS with Docker, the installed Playwright Chromium browser and OpenSSL available. The Windows example uses the Playwright installation tested in this workspace. A fresh checkout also needs the API and Business Web builds described in [local review](BUSINESS_WEB_NAVIGATION.md#local-review).

```powershell
$env:M0202_PLAYWRIGHT_MODULE="$env:LOCALAPPDATA/npm-cache/_npx/31e32ef8478fbf80/node_modules/playwright/index.mjs"
pnpm.cmd preview:workspace
```

The browser opens a disposable Owner session. Closing its first tab ends the preview. The workspace switcher always identifies the current business. Some actions still require elevation or independent review. The pilot, sales, financial, employment and external integration gates are unchanged.

| Goal | How to test | What should happen |
|---|---|---|
| Start with a product | In Tenant A choose Manage products, open Clay bowl, then Stock for BOWL | The inventory journal selects BOWL. No duplicate search. The branch and location stay visible above the work. |
| Check a reorder point | Choose Tenant A MAIN and its primary location if needed. Choose Review reorder point and enter 25 for BOWL. Save and go home. | The saved threshold matches the seeded available quantity. The low-stock card identifies BOWL and opens the corresponding location. |
| Review a transfer | Open Stock transfers and choose Use route | A single activation opens quantity entry for that route. Confirming a request is a separate operation. |
| Resume setup | Open Tenant A Setup and choose Workspace setup | Four steps and progress are visible on desktop. Continue with the first incomplete step. Leaving a dirty step asks before discard. |
| Inspect planned work | From Workspaces select Preview planned screens. Search by task or source ID. | Explore the example, switch states, inspect a sample record or move to the next design. There are no business API calls from the library. Operational sidebar entries remain disabled. |

## Evidence by scope

The trace check is structural. It compares IDs against the canonical feature trace and execution status CSV and validates planned destinations, example row shapes and handoffs. It does not grant release approval.

| Check | Evidence |
|---|---|
| Screen coverage | `node scripts/ui/screen-plan.mjs` passed for 123 work items, seven groups, 24 existing routes in the plan and 68 sample designs. These include 35 planned sidebar destinations plus subordinate dialogs, pages and task views. Infrastructure and deferred work are accounted for separately. |
| Connected navigation | [Browser test](../../tests/workspaces/navigation.browser.test.mjs) passed on the rebuilt app. All 17 direct destinations, selected SKU, permitted location, threshold save and resulting alert, transfer route to quantity, guided setup, workspace changes, role visibility and unsaved changes. The API rejected an unauthorized profile read as expected. |
| Placement and keyboard | The Add product control appeared within the first 300 CSS pixels at 390 and 1440. Enter opened Related tasks, Escape closed it and preserved visible focus. Verified mobile drawer, page search and keyboard return. These are interaction checks. No before-and-after speed measurement was performed. |
| Responsive layouts | Workspace checks cover 320, 390, 430, 768, 1280, 1440 and 1920. The connected journey additionally checks horizontal reflow at 320, 768 and 1440 on task screens. The library checks all 68 at 320 and 1440 with five more dashboard sizes. |
| Preview isolation | [Library test](../../tests/workspaces/ui-review.browser.test.mjs) passed. Verified filtering, record dialog, draft check, sample cart, loading, empty, unavailable, stale and denied views, clean page errors and zero business API requests. |
| Access | [ADS browser tests](../../tests/ui/ads.test.mjs) passed across the access flows and workspace settings including reduced motion, focus, validation feedback, theme, fonts, seven widths and 200% CSS zoom. The unchanged POS and Platform Admin shells are included in these checks. |
| Screenshot index | `node scripts/ui/screen-gallery.mjs` generated the local index. Chromium decoded all 171 linked images and checked filtering, category and inventory references, and reflow at 320, 768 and 1440. |

## Local verification results

The disposable connected preview and scheduled check passed with `pnpm.cmd preview:workspace --smoke`. The Business Web build passed with `pnpm.cmd --filter @businessos/business-web build`. Lint passed including dependency boundaries across 294 modules and separate ESLint runs for the UI scripts and affected tests. Type checking passed for 14 of 14 tasks. The whitespace check, targeted static analysis of 237 source files and Gitleaks scan of 1,751 files passed. The secret detection positive control was detected as expected.

All 24 distinct Chromium tests passed across separate runs. The total counts each test once, including the two ADS tests, the connected navigation and preview tests above and the following 20 feature tests. Two early concurrent fixture starts hit database migration timeouts. The affected navigation and settings tests passed on retry with separate fixture setup. Use serial execution on a busy development machine.

| Feature browser tests under `tests/<folder>/browser.test.mjs` | Passed | Examples exercised |
|---|---:|---|
| workspaces, onboarding, business-profile, branch-settings, employees, role-administration | 6 | Workspace switching, setup, independent profile approval, branch access, invitation, offboarding and role revocation |
| audit-history, merchant-export, imports, import-commit | 4 | Activity review, export access, privacy holds, spreadsheet validation, confirmation and receipt |
| catalog-taxonomy, catalog-products, catalog-media, pricing | 4 | Categories, SKU editing, rejected upload recovery, keyboard image order and pricing |
| inventory, reservations, adjustments, counts, transfers, stock-monitor | 6 | Posting, concurrent holds, corrections, counts, partial delivery and location-specific low stock |

## Recovery and approval

The fixture-only review route requires the workspace and UI review flags and rejects the Google stage. Disable BUSINESSOS_UI_REVIEW to remove the review route and its entry point. To roll back the redesign, restore the previous workspace and account presentation, shared UI components and corresponding tests from the pre-change workspace snapshot together. Rebuild the web application. No schema rollback, business-data rewrite or change of API version is required. Preserve any confirmed transaction and use the existing recovery path for an uncertain response.

The browser suite uses local synthetic identities, native PostgreSQL fixtures, test policies and Chromium. The preview templates use sample rows and local interaction only. No production data, customer sessions, real provider delivery, native mobile runtime, independent accessibility certification, user timing study or production release was exercised. Keep human design, keyboard and assistive technology review, independent approvals and production entitlements open. The live work-item tracker was not advanced.
