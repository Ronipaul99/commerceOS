# M03.03 · Implementation evidence

[Design](DESIGN.md) · [Verification](VERIFICATION.md) · [Desktop](gallery-1440.png) · [Mobile](gallery-390.png)

Implemented on feature/M03 at 709a934 plus the existing local M03.02 product work. The live tracker still records M03.02 in review. The M03.03 diff depends on that working tree. No approval, PR, merge or deployment is asserted.

| Trace | Files and effect | Control and proof |
| --- | --- | --- |
| CAT-001 / CAT-003 | [SQL](../../../packages/database/fixtures/migrations/20261214000200_catalog_media/migration.sql), [Prisma](../../../packages/database/fixtures/schema.prisma) and [manifest](../../../infra/release/m02-migration-rehearsal.json) | Pending intent and ready media share a stable UUID. Position, digest and publication time become visible together. A separate gallery version preserves product versions. Command receipts include request and actor identifiers. [Migration check](../../../tests/catalog-media/migration.test.mjs) |
| CAT-001 private images | [Controller](../../../apps/api/src/catalog-products/media.controller.ts), [service](../../../apps/api/src/catalog-products/media.ts), [validation and processing](../../../apps/api/src/catalog-products/images.ts), [private storage](../../../packages/file-jobs/src/storage.ts) | Verify Owner, session context, entitlement, elevation on writes, CSRF, digest, signature, tenant and product. No external URL input. No original bytes or metadata delivered. Five private HTTP operations with a generated [typed client](../../../packages/api-client/src/index.ts) and [OpenAPI](../../../packages/api-contracts/openapi.json). [Native tests](../../../tests/catalog-media/native.test.mjs) |
| CAT-003 search | [Product query](../../../apps/api/src/catalog-products/service.ts) and two transactional GIN indexes | Retains existing cursor and filters. The SQL checks literal matches after term filtering and rechecks tenant in every branch. Renaming and archiving affect fresh reads immediately. No separate public index, storefront, event publisher or background consumer. |
| B02 / PROD-034 | [Gallery](../../../apps/business-web/app/(owner-auth)/workspaces/products/gallery.tsx), Products page and product styles | An Owner opens a saved product, describes a local image and uploads it. The first image is primary. Move images and save the order independently. Invalid or unconfirmed uploads keep a recovery path. [Chromium test](../../../tests/catalog-media/browser.test.mjs) |
| Runtime boundary | [Feature composition](../../../apps/api/src/workspaces/feature.ts), synthetic workspace factory and API dependency manifest | The test host injects the scanner, storage, entitlement and a separate 32-byte signing key. The API links the existing pinned sharp 0.35.5 for actual decoding and resizing. Default S3 limit stays 16 KiB. Only a dedicated media instance opts into 2 MiB. [Adapter test](../../../tests/catalog-media/storage.test.mjs) |

## Demonstration and recovery

With the synthetic workspace and media policy enabled, use Products → search by variant → open a saved product → Choose image. Enter alt text, upload two images, move the second earlier, save and reload. Follow a rejected scan with another file. Verify read-only access after archive. Files are still JPEG or PNG, up to 2 MiB and 16 megapixels. The gallery accepts 12 images. These are implementation bounds for the fixture.

To withdraw the feature, disable BUSINESSOS_CATALOG_MEDIA_FIXTURE_UI and remove the optional media policy. Roll back API and web images together to restore the previous search query. Retain existing gallery rows, command receipts, indexes, encryption keys and private objects. Restore the database and storage together from a consistent backup if required, verify object digests before re-enabling reads, and reconcile expired pending intents against unpublished objects before approved cleanup. A timed-out write may have committed. Reload or retry the same command before starting another upload.

Before hosting, Security and Operations must qualify a real malware scanner, private encrypted storage, secret rotation, log redaction, retention and object recovery. Monitor failed scans, digest mismatches, upload duration, storage egress, index build time and write contention. No production scanner or bucket was configured. Release rollback with prior hosted images remains pending.

## BC-02 · Exact variant lookup in Products · 23 December 2026

The requester approved the M03.03 search update only. The repository already contained the BC-01 working tree, including its code registry and generated alias operations. Base `5f3c4ad`. Earlier evidence remains intact. [Design](DESIGN.md) · [Test record](VERIFICATION.md).

| CAT-001/003 surface | Implemented behavior |
|---|---|
| Products and shared UI | `packages/ui-web/src/barcode-lookup.tsx` and its shared export provide the dedicated keyboard and manual entry form. `apps/business-web/app/(owner-auth)/workspaces/products/products.tsx` and its CSS open Variants, focus and highlight one row, show the SKU, distinguishing attributes and code source, and distinguish an alternate match from the primary value. The original text search and gallery remain available. |
| API and client | `apps/api/src/catalog-products/{controller,model,service}.ts`, `packages/api-contracts/openapi.json` and generated types and client. The GET operation accepts only a complete code and returns product detail, variant ID, kind and source. It applies the same current Owner authorization as product detail. No ordering or pagination changes. |
| Database and consistency | BC-01 tenant and normalized code index plus active variant and product joins in the workspace transaction. Ignore reserved, retired and wrong-kind claims. No additional migration, write, event, external dependency or permission. |
| Recovery | An edited code cancels a pending lookup. Invalid input, lost access, unavailable connection and no-match feedback stay with the field. Changing work is subject to existing unsaved-edit checks. No match selects no row. Revert the lookup UI before withdrawing its API route. Leave original product search, media and BC-01 data intact. |

For a local check, open Products with an authorized account. Scan or type an active manufacturer, internal or alternate code and press Enter or choose **Find variant**. Confirm the highlighted variant and SKU. Try an incomplete code, then use the ordinary text search. A keyboard-style scanner can submit only through the focused field. No hardware interaction was claimed.
