# M03.01 Category taxonomy and typed attributes

## 1. Scope and prerequisites

M03.01 delivers CAT-001 and CAT-002 for the stock-tracked baseline. A verified Owner defines the merchant's category hierarchy and the attributes that apply to each category. An empty workspace has no categories, presets or required industry fields. An entitled Owner may export the published definition. Product entry, variants, inventory, pricing, services, non-stock items and external channel setup belong to their own scope.

The user confirmed Security and QA RG1 approval for [PR #4](https://github.com/Ronipaul99/commerceOS/pull/4) candidate `fd4f25e2dcba79375c8a9f1587d2ff3f630b023a`. This records the authorization to start M03.01 alongside the historical M02 results. The feature uses the approved workspace and ADS patterns. Its capability remains limited to opt-in synthetic workspaces.

## 2. Owner journey

Open Catalog categories from the workspace actions, add a category name and code, optionally choose a parent, and save. Advanced settings expose translations, typed attributes and reusable presets. Copying a preset is an explicit action. Categories remain editable without changing their IDs. A draft in the browser has no effect until the Owner saves. A concurrent publish yields a conflict and an explicit reload path. Session, permissions and workspace-context changes fail through existing guards. Show a clear empty state, status, validation feedback and errors. Use the shared workspace controls, native labels, keyboard access and responsive reflow. These workflows are hypotheses until merchant validation.

In the catalog editor, ask for confirmation before actions that discard unsaved category or preset edits. Dismissing that confirmation keeps the draft in place. A clean draft can be closed, switched or reloaded immediately.

## 3. Domain ownership

Catalog taxonomy owns the definition, revision, validation and export. A future product command can consume the category schema and validate against an explicit revision. No product, inventory, import fixture, branch or finance records are written by this feature. There is no asynchronous consumer or external side effect. Revision and definition commit together.

## 4. Persistence

`catalog_taxonomies` holds a tenant revision and preset definitions. `catalog_taxonomy_categories` uses a tenant/category key, same-tenant parent FK, tenant-unique slug and tenant-prefixed parent/path indexes. The API computes the materialized path and rejects cycles and invalid ancestry before persistence. `catalog_taxonomy_commands` records member, user, request correlation, fingerprint, result revision and time for replay and audit. The existing workspace-authority transaction locks the selected tenant before a read or change. Additive migration, no backfill and no historical migration edits. Category deletion is excluded while future references and lifecycle are unspecified. Decimals are validated as strings and never converted to binary floating point or posted to a monetary or stock ledger.

## 5. Contracts

| Method and route | Input | Result |
| --- | --- | --- |
| GET `/api/v1/catalog/taxonomy` | Workspace-context version | Snapshot with revision, categories, presets and edit permission |
| PUT `/api/v1/catalog/taxonomy` | Complete editable definition, context version, CSRF, idempotency key and quoted If-Match | Committed revision, also returned on exact replay |
| GET `/api/v1/catalog/taxonomy/export` | Workspace-context version | JSON attachment with published revision and definition |
| POST `/api/v1/catalog/taxonomy/validate` | Context version, CSRF, category ID, schema revision, stock-tracked kind and attribute values | Validation result and issue codes |

OpenAPI defines the shapes and generated browser client. The bounded aggregate avoids partial updates. A required Decimal can be supplied as `"12.5"` and a required Boolean as `false`. Unknown fields, numeric JSON decimals, duplicate slugs, forbidden markup, orphan or cyclic parents and unsupported item kinds fail validation. Permission and stale revision use existing error envelopes. No alternate tenant or branch selector is accepted.

## 6. Security and privacy

| Actor | Read, validate and export | Publish |
| --- | --- | --- |
| Verified Owner of selected entitled workspace | Allowed | Elevated session required |
| Staff, unauthenticated or unentitled workspaces | Denied | Denied |

Tenant-wide configuration has no branch override. Cookie auth, origin and CSRF handling, request limits and request correlation use the existing transport. Reject noncontract properties and scope selectors. Use parameterized queries, composite tenant keys, no-store responses and plain-text rendering. Receipt data contains actor references and a keyed fingerprint, without taxonomy labels or values.

## 7. Scale and recovery

Expected use is infrequent Owner edits and bounded snapshots. Validate size and breadth before persistence. One tenant lock serializes writes with existing workspace authority changes. A retry with the same key and inputs returns the committed revision even if a later revision exists. Stale new writes and changed-input replays yield a conflict. No queue or external compensating action applies. A transaction error leaves the preceding revision available.

## 8. Verification

Exercise blank creation, nested hierarchy, custom attribute types, preset copy, translations, units, required and invalid fields, two-tenant reads and exports, staff denial, step-up, stale selection, CSRF, duplicate slug, cycle, unsupported kinds, replay and rollback. Verify SQL constraints on applied migrations, client generation, browser reflow and keyboard use. Record actual fixture, native and browser limitations independently.

## 9. Operations

Use the existing transport logging and request correlation and the transactional receipt. Disabled capability and UI flags are the rollback controls. Keep migrated tables and their data during application rollback. Take a restorable database snapshot before an approved release or any later data removal. Export is a direct scoped read. No worker, provider, release toggle or incremental hosting obligation is introduced.

## 10. Decision log

| Decision | Status |
| --- | --- |
| M02 RG1 for the named candidate | Confirmed by user |
| Workspace authorization, ADS component patterns and stock-tracked scope | Confirmed by existing ADRs, G-02 and G-15 |
| Tenant-wide definition, explicit preset copy and bounded editor | M03.01 implementation design |
| Broader product types, industry templates as defaults and production entitlement | Require separate approval |
| Independent human code review and release | Pending after evidence |
