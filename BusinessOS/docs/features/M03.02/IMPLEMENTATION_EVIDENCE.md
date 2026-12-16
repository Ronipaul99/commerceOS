# M03.02 Implementation evidence

Base `709a934` on `feature/M03`. The implementation uses the M03.01 taxonomy merged in PR #5.

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| CAT-001 products and variants | Products and variants with independent draft, active and archived states, a tenant-scoped category, typed attribute values, label, optional barcode and one-piece metadata. | [Product API](../../../apps/api/src/catalog-products/controller.ts) · [Owner screen](../../../apps/business-web/app/(owner-auth)/workspaces/products/products.tsx) |
| CAT-003 lookup and SKU identity | Scoped listing with basic name, variant, SKU, status, category and tag filters. Normalized SKUs are unique and remain reserved through archival. | [Migration](../../../packages/database/fixtures/migrations/20261214000100_catalog_products/migration.sql) · [Native checks](../../../tests/catalog-products/native.test.mjs) |
| Historical protection | Soft archive retains product and variant IDs, definitions and SKU codes. Archived records are read-only. Future order snapshots are owned by M05.01. | [Lifecycle commands](../../../apps/api/src/catalog-products/service.ts) |
| Authorization and retries | Existing verified Owner and passkey elevation for writes, tenant-scoped foreign keys, context/CSRF checks, optimistic version and transactional command receipts. | [Native checks](../../../tests/catalog-products/native.test.mjs) |
| Client and workflow | Four additive OpenAPI operations with generated client. The Owner distinguishes drafts and active records and confirms archive. | [OpenAPI](../../../packages/api-contracts/openapi.json) · [Chromium workflow](../../../tests/catalog-products/browser.test.mjs) |

## Rollback

- The API requires the explicit synthetic `productPolicy` and an entitled taxonomy workspace. The web page also requires `BUSINESSOS_CATALOG_PRODUCTS_FIXTURE_UI=1` with the existing workspace and catalog fixture flags.
- Disable the product policy and web flag to withdraw access. Restore the previous images if needed. Leave the additive catalog tables and command receipts in place for roll-forward and preserve a restorable database backup. This migration creates three new tables and adds no backfill.
- The rehearsal manifest binds the exact new SQL. Hosted prior-image and rollback rehearsal remains part of the existing release workflow.
- Prices, stock quantities and orders continue to belong to their respective features. There is no product-side worker or transactional outbox consumer in this slice.

See [verification](VERIFICATION.md) for the actual checks and release conditions.
