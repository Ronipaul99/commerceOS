# M03.02 Products, variants and SKU lifecycle

## 1. Scope and prerequisites

CAT-001 and CAT-003 permit an entitled Owner to build a stock-tracked product with one or more SKU variants. The M03.01 baseline merged in PR #5 and supplies the category and attribute definitions. This screen manages names, optional plain-text description and brand, tags, variant labels and barcodes, immutable SKU codes, typed category values, and the per-variant one-piece stock setting. Non-stock and service items remain gated under G-02/G-15. Inventory operations, media, advanced search, pricing, bulk edit and orders belong to later work items.

## 2. Owner journeys

Open Products from Workspaces, find an existing product by name, SKU, tag, category or status, or create a draft. Choose a category and enter a product name and first variant. Additional variants, attributes and stock settings are available as needed. Save a draft, resolve validation errors and activate when ready. An active product needs at least one active variant. Archive is an explicit confirmed action and makes the product and all its variants read-only. An individual active variant can be archived while another active variant remains. Existing IDs and SKU codes stay reserved. Preserve an unsaved draft on recoverable or stale errors. Use standard labels, live status, keyboard buttons, responsive layout and passkey step-up patterns.

## 3. Domain ownership

The catalog module owns products, variants, and product commands. The schema references the existing tenant-scoped category. The product write validates live category definitions at the supplied taxonomy revision in the same workspace transaction. No table belonging to orders, pricing, imports or stock is written. Orders will capture their own immutable snapshots in M05.01. This slice preserves the catalog IDs and detail needed to resolve those references. It produces no jobs or external side effects.

## 4. Persistence

`catalog_products` has a tenant/product composite key, category FK, status, optimistic version, name, optional metadata and tags. `catalog_variants` has a tenant/variant key, composite product FK, normalized SKU unique by tenant, lifecycle, one-piece flag and JSON attribute values. Product state, variants and `catalog_product_commands` publish atomically under the canonical workspace tenant lock. The command receipt stores actor, correlation, result version and lifecycle for audit and replay without recording draft content. New categories and variants require no backfill. The one-piece flag is metadata and performs no stock calculation.

## 5. Contracts

| Route | Command or query |
| --- | --- |
| GET `/api/v1/catalog/products` | Scoped listing with optional search, status, tag, category and UUID cursor |
| GET `/api/v1/catalog/products/{productId}` | Product detail with variants, version and write permission |
| POST `/api/v1/catalog/products` | Create a draft with the current taxonomy revision |
| PUT `/api/v1/catalog/products/{productId}` | Update metadata and variants, advance lifecycle, or soft archive at the supplied version |

Writes require an idempotency key, workspace-context version, and CSRF. Updates require a quoted If-Match. A SKU such as ` ring-01 ` normalizes to `RING-01`. Later use of the same normalized code in that tenant conflicts, including after archival. Drafts may leave required category values unset. Supplied values must conform, and active variants require all required values. The activated product and variants cannot return to draft.

## 6. Security and privacy

The chosen tenant comes from the authenticated execution context. A verified Owner in an entitled workspace may read. Publishing requires elevation. Staff and unentitled workspaces have no product access in this fixture. There are no branch overrides for catalog definitions. Composite keys, parameterized SQL, strict input parsing, no-store responses and plain-text rendering preserve the tenant boundary. Rate limiting and request correlation use the existing transport and identity services.

## 7. Scale and recovery

Use bounded variant and tag counts, bounded list pages, and tenant-prefixed product and SKU indexes. Basic name and variant filtering scans only that tenant. Workload-scale search measurements belong to M03.03. An ambiguous response can be retried with the same key and command. The transaction either applies the complete aggregate and receipt or rolls back. After a version conflict the Owner can reload and review before retrying. No queue, dead letter or external compensation applies.

## 8. Verification

Use two disposable workspaces and the existing catalog browser pattern. Verify draft, activation, update, filtering, archive, stable product and variant references, tenant separation, normalized parallel SKU conflict, no SKU reuse, orphan variant prevention, unsupported item kinds, invalid taxonomy values, stale version, duplicate retry and database drift. Verify responsive keyboard use and authenticated browser activation and archive. Exercise catalog reference retention now. The actual historical order read remains dependent on M05.01.

## 9. Operations

Keep the private local synthetic composition behind the catalog and product fixture flags. Disabling the product composition and web surface rolls back access. Roll back the API and web images while retaining additive tables, receipts and catalog references. Use the existing migration digest and disposable rehearsal process before deploying. Existing redacted HTTP telemetry and transactional command receipts provide operational and audit evidence.

## 10. Decision log

| Topic | Disposition |
| --- | --- |
| Scope, tenancy, ADS and technology | Confirmed by CAT-001/003, G-02/G-15 and ADR-024 |
| SKU and archival invariants | Proposed for this work item. Trim and normalize case. Keep SKU identity immutable after creation, use soft archive and retain references. |
| Stock and historical orders | Product metadata only. Stock execution belongs to its inventory milestones. Live order snapshot verification belongs to M05.01. |
| Human review and qualified release | Pending for this work item |
