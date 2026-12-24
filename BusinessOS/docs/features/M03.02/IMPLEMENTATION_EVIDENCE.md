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

## BC-01 · M03.02 only · 23 December 2026

Approved by the requester for variant identity only. Based on `5f3c4ad` with the existing v3.4 prompt edits. [Design decision](DESIGN.md#bc-01--approved-m0302-adjustment-23-december-2026) · [Verification](VERIFICATION.md). The preceding implementation record remains historical.

| Area | Change and verification surface |
|---|---|
| CAT-001 | Product editor and variant fields in `apps/business-web/app/(owner-auth)/workspaces/products`. Enter the manufacturer's label or use Generate barcode on a blank field. Review the proposed code, then save the product. Open Review codes on a saved variant to check its primary label and maintain additional manufacturer codes. |
| CAT-003 | `apps/api/src/catalog-products` and the safe error list in `apps/api/src/http/transport.ts`. The existing workspace lock, authorization and command receipt protect alias changes. The database arbitrates normalized SKU and barcode claims together. |
| Persistence | `packages/database/fixtures/migrations/20261223000700_catalog_variant_codes/migration.sql`, Prisma fixture schema and matching release rehearsal digest. SKU, primary and alias claims share a tenant key. Retired labels cannot move to another variant. Version zero denotes legacy records. Later assignments and retirements carry the product version and timestamp for correlation with command receipts. |
| Contracts | Added GET and PUT under `/api/v1/catalog/products/{productId}/barcodes` and regenerated the typed contracts and client. The existing product payloads and SKU history stay intact. No stock commands, pricing changes, events, external services or background tasks. |

### Deployment and recovery

1. On an authorized isolated copy, run `tests/catalog-products/barcode-preflight.sql` read-only and review results by tenant and variant. Restrict the report to authorized operators. Null labels remain optional. Ambiguous codes get no automatic owner. Existing SKU claims take precedence. Keep original variant details available for review.
2. Schedule the migration before deploying the API and web update. It takes a write lock on catalog variants for backfill. Rehearse on representative volume before release. Compare legacy fields and review counts. Check save and replay, then deploy compatible clients. No live database was upgraded here.
3. For recovery suspend affected edits, verify uncertain responses against product version and command receipt, roll back the web and API builds together and retain the additive registry, migration and trigger. Old writers continue to reserve codes. Do not drop historical claims or reset the database. Investigate blocked values before any separately reviewed data repair.
