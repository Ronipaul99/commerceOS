# M03.01 Implementation evidence

Original implementation base `a1b349f249f258d5ed607ba50bdcb08d79d1b27b`. References to PR #4 concern the M02 predecessor. PR #5 merged the catalog implementation into `main` at `edef326`. The catalog editor follow-up is based on `709a934` and awaits review.

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| CAT-001 tenant-defined categories | Hierarchy, stable UUIDs, optional parents, tenant-unique category codes and materialized paths. Empty workspaces begin without a template. | [Migration](../../../packages/database/fixtures/migrations/20261209000100_catalog_taxonomy/migration.sql), [CAT01–CAT03](../../../tests/catalog-taxonomy/acceptance.mjs) |
| CAT-002 typed schemas | Category-specific required fields, localized labels, optional decimal units, text, exact decimal strings, Boolean and Choice values, optional reusable presets. Validation reads the published schema at the supplied revision. | [Model](../../../apps/api/src/catalog-taxonomy/model.ts), [API service](../../../apps/api/src/catalog-taxonomy/service.ts) |
| Owner control | Existing workspace session and verified Owner checks, entitlement at API composition and per tenant, elevation on publish, guarded context, CSRF, idempotent publish and tenant-scoped plain JSON export. | [Controller](../../../apps/api/src/catalog-taxonomy/controller.ts), [CAT03–CAT04](../../../tests/catalog-taxonomy/acceptance.mjs) |
| Accessible management | Existing workspace entry and product tokens. Basic category form, progressive attribute and preset controls, error and status announcements, confirmation before discarding unsaved edits, and read-only step-up link. | [Editor](../../../apps/business-web/app/(owner-auth)/workspaces/catalog/taxonomy.tsx), [CAT05](../../../tests/catalog-taxonomy/browser.test.mjs) |
| Contract compatibility | Four additive operations and generated types and client. No event or job contract. | [OpenAPI](../../../packages/api-contracts/openapi.json), [Generated client](../../../packages/api-client/src/index.ts) |

## Deployment and rollback

- The API feature is opt-in in the synthetic composition through `catalogPolicy`. The web route requires `BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI=1` and the existing workspace and Owner fixture UI settings. Google-only staging composition rejects the feature.
- The migration adds three tables and two secondary indexes. PR #5 registered its exact SHA-256 for release rehearsal. The run passed prior-image compatibility, rollback and roll-forward. [Release run](https://github.com/Ronipaul99/commerceOS/actions/runs/49257567235)
- Disable the UI flag and omit the catalog policy to roll back access. Restore the prior API and web images if needed, leaving the additive tables and receipts available for a roll-forward. Keep a testable backup before any approved deployment. A failed write rolls back the definition, revision and receipt together. Verify the prior images with the same migrated database during the release rehearsal.
- Product creation and inventory consumption remain outside this work item. The contract can supply the category schema and validation result to a later authorized workflow. No live inventory, monetary, onboarding, import or identity record is written through the catalog API.
- The editor follow-up can be reverted through the web image or source patch. It adds no persistence or contract change.

See [verification](VERIFICATION.md) for actual checks and remaining gates.
