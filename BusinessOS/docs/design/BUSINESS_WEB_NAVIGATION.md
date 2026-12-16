# Business Web navigation and screen map

16 December 2026 | User-requested navigation integration | PROD-034-C, ADS 1.0, master section 19.1

[Inventory](../product/MASTER_FEATURE_INVENTORY.md) and [work-item trace](../product/FEATURE_TRACEABILITY.csv) cover all 123 items. The [navigation reference](../transition/M02_RECONCILIATION_PLAN.md#navigation-reference) specifies seven expandable groups, a fixed logo header, scrolling direct links and a fixed plan footer. No original seven-label asset was found in the repository. The following names and order are a new mapping for review, based on the request to define the sidebar. They do not claim historical design approval.

## Screen ownership

Routes below are relative to /workspaces. The sidebar, search and workspace shortcuts use one route map. Planned screens have no URL. An existing screen needs its route flag, selected workspace and applicable access. Hidden restricted screens cannot be discovered via search. No module is unlocked by this document.

| Sidebar group | Current screens and embedded features | Planned, visible and disabled |
| --- | --- | --- |
| Workspace | /workspaces selection, creation, role and status (M02.02). /onboarding for resumable setup (M02.06). /imports for mapping and dry run with contextual /imports/commit review and receipt only from a valid job or receipt (M02.07-08). | Dashboard, Action Center and approvals, analytics and reports, automations (M07, M12.02-03). |
| Sales & customers | No operational sales screens yet. | Orders, customers, enquiries, quotes, social sessions and bookings, online POS, fulfilment, shipments, returns and exchanges (M04.05-10, M05, M06.01-03). |
| Catalog & inventory | /catalog categories, attributes and presets (M03.01). /products lifecycle, variants, search, media and SKU pricing controls (M03.02-04). /inventory balances, receipts, issues and movement history (M03.05). /inventory/reservations holds, /inventory/adjustments corrections and quarantine, /inventory/counts counts and variances, /inventory/transfers dispatch and receipt, /inventory/monitor low stock, reorder points and investigations (M03.06-10). | Promotions and price books (M12.04). |
| Purchasing | No buying screens yet. | Suppliers, purchase orders, receipts and quality checks, supplier bills and payments (M04.01-04, M12.01). |
| Finance | Existing product price settings remain under Products. | Collections, settlements and COD, refunds, cashbook, expenses, invoices, credit notes, close and reconciliation (M06.04-11). |
| People | /team invitations and access (M02.09), /roles permissions and assignments (M02.04). | Employee records, shifts, attendance, leave, payroll and payslips (M11). Incentive rules remain gated. |
| Settings | /profile business and legal identity (M02.05), /branches branches, locations and registers (M02.03), /audit-history (M02.10), /data-and-privacy exports and existing privacy controls (M02.11). | Subscription and usage (M09), channels, API access and webhook delivery (M10). Advanced retention stays with data and privacy (M12.06). |

The top bar provides navigation search, location in the app, workspace selection via the existing switcher and /account for verification, session controls and sign-out. Notifications remain planned (M07.06). Branch selection stays local to its owning screen. No global branch preference or plan value is inferred.

Public /, /sign-in, /register, /recover, /accept-invitation and the secure /account flow stay outside merchant navigation (M02.01, M02.09). The customer-facing storefront (MF), platform administration (M09.08), native mobile, POS shell, internal support, foundations (M00-01), QA and release operations (M08, M09.09, M12.05-08) are separate surfaces or engineering work. They do not become merchant pages. Unapproved expansion proposals remain excluded.

## Daily paths and safeguards

Owners can open setup, confirm branches and profile, import data, maintain categories and products, then receive and monitor stock. Operators open assigned stock work directly. Adjustments, counts, transfers, audit and security retain their existing confirmation, role and recovery flows. A navigation link never submits a command or asserts setup completion. The home page uses current workspace facts and shortcuts, without sales figures or simulated tasks.

Revalidate context on workspace changes. Abort stale reads, clear scoped navigation and restrict inventory entries by server responses. Keep signed-out recovery, passkey elevation and role-specific denials in the existing screens. Test the default, collapsed and mobile navigation, focus restoration, search, disabled entries, read failures, workspace changes and cross-screen navigation. Roll back by restoring the previous workspace layout and links together. There are no API, migration or event changes.

## Workspace design update

The [screen plan](SCREEN_PLAN.md) traces implemented and planned work to the feature inventory. The [task layouts](TASK_LAYOUTS.md) describe the working surfaces. Use the [gallery](../../UI-Screens/product-ui/index.html) for current visual evidence. Earlier navigation evidence below remains as a historical record.

## Local review

Run from BusinessOS with Docker, Node 22, pnpm, the approved local Playwright Chromium installation and OpenSSL. The browser helper uses the existing M0202_PLAYWRIGHT_MODULE and M0202_OPENSSL settings. If Playwright resolves locally or Git for Windows supplies OpenSSL, the preview can locate them directly. For a fresh checkout build the API and Business Web first.

```powershell
pnpm.cmd --filter @businessos/api build
pnpm.cmd --filter @businessos/business-web build
pnpm.cmd preview:workspace
```

The preview opens a disposable Chromium window signed into a synthetic Owner session using the existing local test harness. Select **Tenant A** for the active SKU, transfer and monitoring workflows or **Tenant A Setup** for editable onboarding. The active workspace's setup record is read-only. The existing short-lived test session and elevation limits apply. Close the initial workspace tab to shut down the preview and dispose of test data. Run again for a fresh session. No production flags, secrets, browser profiles or live tenants are involved.

The preview composes the test policies and synthetic data in [connected-fixture.mjs](../../tests/workspaces/connected-fixture.mjs) with the existing preview, commit, export, reservation expiry, sweep and monitor verification workers in [preview.mjs](../../tests/workspaces/preview.mjs). Product unit mappings, permissions and transfer routes are fixture-specific. Live authentication, providers, employee delivery, all background consumers and merchant activation are outside this navigation check. Do not use the fixture as a deployment configuration.

## Evidence

- The route inventory matches 17 direct destinations including /workspaces and one contextual import route. The 35 planned children have no target. The 123 tracker rows remain unchanged by this work. M04.01 remains NOT_STARTED.
- [Integrated browser test](../../tests/workspaces/navigation.browser.test.mjs) runs against Next.js, NestJS and disposable PostgreSQL. It exercises the seven groups, collapsed rail, disabled entries, search by task, Escape, focus return, mobile drawer, workspace scope, restricted role and a real reorder point saved at 25 available. Denied member capability reads return 403 or 404 and grant no link. An earlier exact Branch label locator was replaced with the stock balances heading. Corrected fixture profile grant names and a group expansion reset during initial context loading. The operator test waits for a confirmed workspace.
- [Desktop home](../../UI-Screens/navigation/workspace-1440.png), [tablet home](../../UI-Screens/navigation/workspace-768.png), [mobile home](../../UI-Screens/navigation/workspace-390.png), [drawer](../../UI-Screens/navigation/drawer-390.png), [search](../../UI-Screens/navigation/search-1440.png), [products](../../UI-Screens/navigation/products-1440.png), [inventory](../../UI-Screens/navigation/inventory-1440.png), [monitoring](../../UI-Screens/navigation/monitor-1440.png) and [setup](../../UI-Screens/navigation/onboarding-1440.png). Home reflow checks cover 320, 390, 430, 768, 1280, 1440 and 1920 CSS pixels. Reduced motion requested in Chromium. Visual review caught a wrapping Planned label which now stays on one line.
- Calculated token contrast against white was 17.75 for strong text, 7.69 for secondary, 4.97 for muted and 6.50 for blue focus. On soft blue the selected text was 9.46 and focus 5.81. Secondary on subtle surfaces measured 6.98. Screen reader, physical device and manual zoom review remain open.
- Human review of the seven labels and final merge remains pending. No external validation or production release is claimed.

### Checks on 16 December 2026

| Command | Actual result |
| --- | --- |
| `pnpm.cmd --filter @businessos/business-web build` | Passed. Next.js included all existing workspace routes. |
| `node --test tests/workspaces/navigation.browser.test.mjs` | Passed on the final build, including opening every direct sidebar destination, draft setup, active stock operations and restricted member navigation. The final run took 81.3 seconds including setup and cleanup. |
| `node --test --test-concurrency=1 tests/workspaces/browser.test.mjs tests/catalog-taxonomy/browser.test.mjs tests/stock-monitor/browser.test.mjs` | All three passed during development before the final draft workspace and navigation refinements. |
| `pnpm.cmd preview:workspace --smoke` | Headless preview startup, Owner session, navigation to low stock, scheduled sweep and cleanup passed. The interactive headed session was not manually exercised. |
| `pnpm.cmd exec eslint tests/workspaces --max-warnings 0`, `pnpm.cmd lint`, `pnpm.cmd typecheck` | Removed an unused fixture import. Final lint passed, zero boundary violations across 284 modules. All 14 typecheck tasks passed, 13 cached. |
| `node scripts/release/sast.mjs`, `node scripts/security/scan-secrets.mjs`, `git -c core.safecrlf=false diff --check` | Passed targeted static analysis on 231 files, the redacted positive control and the 1,562-file Gitleaks scan, and the tracked whitespace check. |

Browser commands used the local M0202_PLAYWRIGHT_MODULE and M0202_OPENSSL setup. NAV_SCREENSHOTS was set to UI-Screens/navigation for the integrated test. API and database business rules were unchanged. The test exercises route handoffs and selected writes. It does not certify all possible business transactions, all role combinations or live integrations.
