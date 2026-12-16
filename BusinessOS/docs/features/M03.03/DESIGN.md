# M03.03 · Product media and search

## Scope and decisions

CAT-001/003, B02, PROD-034. CONFIRMED by the v3.4 master §§0.2, 6, 16-20, ADS file upload contract and [work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M03/M03.03.md). M02 checkpoint previously authorized. The existing M03.02 working tree supplies the product lifecycle and verified Owner context. Its human review remains separate. STANDARD, review before merge. Only synthetic, stock-tracked workspace products. No storefront, public index, pricing, stock, employee role, third-party import or order behavior.

An Owner finds a product by name, variant or SKU, opens its saved detail, selects a local still photograph, describes it and uploads. The system checks it, prepares a private preview and adds it last. The first image is primary. Owners can correct descriptions and move images earlier or later using keyboard-accessible controls. Saving the gallery is independent of editing the product. No additional approval task. Unverified permissions fail closed. Archived products retain read-only media. No changes to the activation rules. Ordinary product creation stays unchanged.

## Contract and consistency

The existing GET /api/v1/catalog/products uses literal case-insensitive matching, category, tag and status filters and ascending UUID keyset pagination (1–50). Transactional GIN expression indexes on overlapping three-character terms narrow candidates before exact matching. Shorter searches retain literal semantics. No public or eventually consistent copy. A new search immediately observes committed renames and status changes. Restart from page one for mutations between pages.

Relative to /api/v1/catalog/products/{productId}/media, cookie session, workspace version and tenant entitlement are required. Mutations additionally require verified elevated Owner, origin and CSRF. Branch is inherited from the current authorized workspace context. Catalog records are tenant-wide. No caller-supplied scope, paths, filenames or remote URLs. Strict object shapes and generated OpenAPI client.

- GET returns {version,items:[{id,alt,grant}]}. A grant signs the private content URL for a particular actor, workspace context, product and image for 60 seconds. GET /{mediaId}/content?grant=… rechecks authorization and grants a no-store binary WebP response. Unknown or invalid references return 404.
- POST /intents with Idempotency-Key and {alt,mediaType,sizeBytes,sha256} returns {id}. Example alt "Side view of blue mug". Valid for ten minutes. Retry an unchanged command with the same key. Reusing a key with changed input conflicts.
- PUT /{mediaId}/content accepts only the declared raw bytes. Identity plus input digest makes the upload replayable. Return {id} after a clean scan, successful re-encode and verified private write. A failed scan, type mismatch, external URL field or blank alt cannot publish. No original is persisted.
- PUT with If-Match, Idempotency-Key and {items:[{id,alt}]} replaces only ordering and descriptions for the exact ready set. Returns {version}. Stale versions and archives conflict. Reload before retrying conflicts. Authentication, validation, conflict, throttling and availability use the existing 401/403, 400/422, 409, 429 and 503 envelope.

## Persistence, failure and security

Catalog owns catalog_product_media (tenant, product and media UUIDs, membership/user, input MIME, byte length and SHA-256, alt, nullable position and output digest, timestamps). Pending rows have no position. Unique tenant/product/position and composite foreign keys prevent duplicate placement and cross-tenant links. catalog_media_commands keeps per-membership command keys, request correlation, fingerprints and receipts. A separate integer media_version on products starts at 1. Workspace locks serialize short transactions and the gallery version protects stale edits without overwriting product changes. No quantity, currency, ledger, event consumer or downstream side effect.

PROPOSED fixture safety bounds, not commercial limits: JPEG/PNG, 2 MiB input, 16 million pixels, one frame, 1280px maximum edge, 12 images per product. Use the existing private storage interface, encrypted conditional writes, server UUID keys and mandatory injected scanner. Scan and resize outside locks, recheck authorization and archive before publishing. Limit parallel processing, respect request deadlines, fail closed on scanner or storage errors. Retry a lost receipt with the same bytes. Cancel stops client transfer, refresh to resolve uncertain completion. Reconcile abandoned, expired intents and orphan objects under operator retention approval. No asynchronous queue or dead-letter process for this bounded synchronous command.

## Verification and operations

Run native PostgreSQL and Supertest with synthetic A/B accounts, replay, invalid content, scanner outage, conflicting reorder, archive, wrong workspace and grant tampering. Exercise selective and broad searches on 10,000 synthetic products with EXPLAIN and timed requests. Run Chromium upload, order, search, focus, mobile reflow and failure recovery. Record outcomes, check styles, generation, migration drift, builds, lint and regressions. No merchant usability claims (G-16).

Roll out only with explicit media composition and fixture UI flags. Observe existing route duration/status and request IDs. Monitor scanner/storage failures, throttles, orphan counts and index costs without logging payloads, grants, queries, filenames or object contents. BLOCKED for hosted use pending operator/security qualification of scanner, S3 encryption, signing secrets, retention, capacity and restore. Back up database and objects together. Disable media, restore previous images, retain additive schema and objects, reconcile by digest before roll-forward. Build indexes during a monitored migration window because writes can wait. No new provider decision or launch approval.
