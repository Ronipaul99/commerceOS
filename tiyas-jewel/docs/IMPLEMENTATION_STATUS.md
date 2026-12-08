# Implementation status

## Oracle development storefront deployment - 7 December 2026

- Deployed [dev.tiyasjewels.com](https://dev.tiyasjewels.com/) as the `tiyas-jewel-dev` Docker Compose project on the Oracle ARM64 VM. The API and web run in their own bridge network. Only the web is bound to the private ingress bridge address. The shared Nginx service was validated and gracefully reloaded for the new hostname, and the existing BusinessOS and WBS containers retained their previous identities and start times.
- The native ARM64 image release `20261207-native` uses the existing Tiyas Jewel Neon database with a restricted runtime login and the existing OCI product media. Restored the approved private pre-release backup in a disposable database before applying `20261206001000_billing_profile`. Verified 67 products, six orders, and one admin before and after the migration.
- Verified trusted HTTPS and the HTTP redirect, healthy containers and database, 66 published products, a product detail page and OCI product image, the admin login page and the unauthenticated API guard. Both neighboring hostnames returned HTTP 200 after cutover. The dedicated TLS renewal timer is enabled and the renewal dry run passed. Payments are disabled and Google Places credentials remain pending.

## Google Maps homepage review approvals - 7 December 2026

- The CMS Customer Reviews section loads up to five live Google Places reviews. Admins select reviews in the draft and publish those selections. The homepage checks published approvals against the current Google response and displays the selected reviews with author credit and source links.
- Approval references use the existing homepage document. The application keeps Google review text out of stored CMS documents and shared caches. Changed content needs a fresh approval. Private preview uses the draft selection. The fulfilled-order product review flow stays separate.
- Workspace type checks, web lint, 129 unit tests, and 24 customer-experience integration tests passed. Chromium verified draft, private preview, publication, and removal against a simulated Google listing and disposable PostgreSQL. Live provider credentials and storefront rollout remain pending.

## CMS billing details and SKU publishing - 6 December 2026

- Added **Content (CMS) → Billing Details** for owners and admins. The registered business name, registered address and GSTIN are required. Phone and email are optional. Customer receipts use the current saved profile.
- Fastify blocks activation of products and new or renamed live SKUs until the CMS profile is saved. Drafts, archiving, and edits that leave existing live SKUs in place remain available. Existing live products remain published.
- Applied `20261206001000_billing_profile` to disposable PostgreSQL and verified 57 integration tests, 129 unit tests, workspace type checks, and web lint. Chromium verified draft save before billing, billing updates and reload, publishing, and a guest receipt containing the saved supplier details. The live migration and deployment remain pending.

## Printable storefront receipt and order status - 6 December 2026

- Matched the reference receipt's monochrome logo, serrated edges, bold metadata and totals, and large QR block. The download uses existing order snapshots and shows the configured supplier GSTIN and exact amount in words. It remains an order receipt because checkout records aggregate tax and has no statutory invoice numbering or HSN data.
- The QR and confirmation page's copy action share a signed, status-only link. It shows the order number, dates, and current fulfillment. Supplier details use optional `RECEIPT_*` settings. `SITE_PUBLIC_URL` supplies the production link origin. Existing orders need no migration.
- Verified the download and copied link in Chromium with an isolated checkout, independently decoded the QR, and refreshed the status after fulfillment. Inspected desktop and mobile captures and printed the example to one A4 page. The production web build, workspace type checks, web lint, 129 unit tests, and 41 checkout and customer-experience integration tests passed. Live deployment and the store's actual GST settings remain pending.

## Fulfilled order product reviews - 6 December 2026

- Enabled verified product reviews from the private order confirmation after an admin marks an accepted order **Completed**. COD and online orders follow the same rule. Fastify verifies the token and the purchased product and variant before accepting feedback for moderation.
- `REVIEWS_ENABLED=true` enables private-order reviews. SMTP and the review OTP secret are required only for the separate email verification flow. Existing orders use the same private links and no new database migration is required.
- Workspace type checks, web lint, 127 unit tests and 23 customer-experience integration tests passed. Tests used disposable local PostgreSQL. Chromium checked desktop eligibility and dialog focus, mobile submission, and publication after admin moderation. Deployment and live storefront verification remain pending.

## Desktop product detail redesign - 6 December 2026

- Rebuilt the detail page around the reference layout with a thumbnail gallery, purchase controls, finish photos, size options, product information, reviews, and related products. The header, footer, and page sections use the current storefront and catalogue. Gallery controls, hover zoom, and touch swipe share the same product photos.
- Added optional thumbnails to the product detail API through `linkedVersionImages`. The existing version entries retain their shape, and thumbnail data follows the published product filter.
- Chromium verified the desktop and tablet columns, mobile stacking, photo navigation, zoom, linked finishes, variant pricing and availability, wishlist, and bag. Add to Bag was visible without scrolling at 1366 × 768. The populated review layout, distribution, and sorting were checked with a browser-only fixture. All 127 unit tests and 15 admin integration tests passed. The integration suite used a disposable local PostgreSQL database.
- Simplified the area above customer reviews to one two-column description and specifications section. Removed the tabs, box, and care panels. The service strip links directly to the shipping and returns policy. Chromium verified the simplified layout at 1440 and 390 px, and the web TypeScript check passed.
- Loaded Cormorant Garamond on product pages and lightened the heading weights and specification labels. Chromium confirmed the heading and price fonts load, the mobile layout fits, and Add to Bag remains visible at 1366 × 768.

## Storefront product card widths - 6 December 2026

- Set the shared card's cross-axis alignment to stretch. The older listing layout used start alignment, which let the inner frame and photo shrink to the width of each product's content.
- Chromium verified equal card and photo frame widths for 12 mixed existing and imported products at 1440, 1024, and 390 px, and for 18 homepage cards at 1440 px. Workspace type checks passed.

## QA50 catalogue import - 6 December 2026

- Built a portable staging package with 50 original synthetic products and 62 individually generated studio images. The package contains product JSON, prompts, image checksums, the default homepage content template, and the SKU-by-scenario checklist. Published local coverage includes four jewellery types, eight occasion filters, eight homepage campaign collections, and the three baseline collections.
- Imported through the Fastify admin flow into the dedicated local QA50 database. The first import created 50 products and 62 attached image assets, linked four finish pairs, and published 46 products plus the staging homepage. The second import added zero products, images, or links. Verified 58 public images over HTTP and public rejection of all four draft product routes.
- The scoped tools type check, production web build, and 127 unit tests passed. Chromium verified 22 taxonomy and campaign destinations, six New Arrivals, four populated showcases, search, filters, pagination, desktop hover zoom, mobile swipe and tap zoom, finish switching, wishlist, bag identity, and variant availability and pricing. The ZIP was checked for 50 product files and all 62 image checksums.
- Imported all 50 products and 62 images into the Neon database and OCI storage used by the existing VS Code storefront. Published all 50, including the four local QA drafts, and created seven collection records needed by the current collection pages. The existing catalogue and CMS content were preserved. The database contains 67 products and the storefront shows 66.
- Verified all 50 product responses, all 62 image responses, four reciprocal linked finish pairs, and the current shop, category, collection, and product pages in Chromium. Four transient image-request retries were needed in the full HTTP check. Removed the temporary import files and isolated local QA setup after verification. Payment provider testing is outside this catalogue verification.

## Linked product colours and finishes - 6 December 2026

- Added an additive product version grouping migration and a **Linked versions** editor for linking separate products by name or SKU. Each member has a storefront label and optional colour swatch. Product pages link directly to other published members, show sold-out versions, and keep draft or archived versions private.
- Validated Prisma and applied the migrations on disposable PostgreSQL instances. API and web type checks, web lint, the production web build, 127 unit tests, and 79 integration tests passed. Coverage includes reciprocal links, independent availability and pricing, old client edits, stale targets, and transactional rollback.
- Verified real admin saves and storefront navigation at desktop and mobile widths. Chromium checks covered different images, prices and SKUs, prior variant reset, the selected product in the bag, hidden drafts, and cancelling or saving an unlink.
- Verified a PostgreSQL backup and applied `20261206000000_product_linked_versions` to the database configured for the VS Code storefront. The product list and detail APIs returned HTTP 200 on ports 3000 and 4000. Chromium displayed all 16 published products in the catalogue count and loaded a product detail photo. The database retained 17 products, six orders, and one admin. Workspace type checks and all 127 unit tests passed. Release deployment remains pending.

## Product gallery hover zoom - 6 December 2026

- The product detail gallery now magnifies the photo by 1.8× around the mouse pointer and requests a sharper rendition on hover. Moving the pointer away restores the normal view. The existing click, tap, and keyboard zoom dialog opens the chosen photo.
- The production web build, TypeScript check, lint, and all 127 unit tests passed. Chromium checks on the real product route with isolated fixtures covered legacy and public-media renditions, zoom tracking and reset, thumbnail and variant selection, reduced motion, keyboard focus restoration, and mobile swipe and tap. The 1440 px, 834 px, and 390 px layouts were visually reviewed. Live deployment and production CDN behaviour remain unverified.

## CMS image prompt correction - 6 December 2026

- The shared CMS and product image prompt now requests an original sRGB PNG or high-quality JPEG up to 5 MB. It preserves the placement composition and provides crop guidance for generators with fixed image sizes. The existing Fastify upload pipeline handles WebP conversion.
- Web type checks, lint, and all 127 unit tests passed, including the current PNG/JPEG-to-WebP upload processing tests. An isolated Chromium check verified the desktop and mobile hero prompt previews, the mobile clipboard text, and the downloaded text file. Verification used the shared prompt component without a database or external image generator.

## Storefront coupons, reviews and product discovery - 23 November 2026

- Enabled checkout coupons in the local configuration. Checkout renders the coupon field with its server settings and explains the delivery PIN requirement. Fastify continues to validate coupons and calculate discounts.
- Added a product-page ratings link, a review link for each item in a completed order, and a homepage link to the store feedback form. Product submission requires a verified email from a matching accepted and completed order. Submitted feedback remains pending moderation. The local review secret and feature switches are configured. The running API reports review submission as unavailable because SMTP is missing.
- Added normalized product tags to the admin form, product JSON, and catalogue filters. Homepage category cards match collection assignments or the same tag. Occasion cards match the configured tag, and Shop by Type uses active jewellery categories. Verified a database backup and applied the single additive tag migration. All 16 existing products, three orders and one admin remained. Existing products have no tags yet.
- Type checks, lint, 127 unit tests, 21 focused PostgreSQL integration tests and ten desktop/mobile Playwright tests passed. The browser tests used an isolated database and a test email transport. A second browser check against the running storefront verified the homepage sections, product reviews area and coupon field at 390px and 1440px without overflow or page errors. Live verification email has not been exercised.

## Admin Coupons and Customer Reviews availability - 23 November 2026

- The running Fastify process predated the customer experience routes, and the configured store database was four migrations behind. Verified a private PostgreSQL backup, applied the four pending migrations with `prisma migrate deploy`, and restarted the local Fastify service on port 4000 from the current build. Product, order and admin counts matched before and after the migration.
- Fastify health, the catalog and public experience settings return HTTP 200. Coupons, customer reviews and customer stories each return HTTP 401 without an admin session. Owners and admins can access the management screens at `/admin/coupons` and `/admin/reviews`. Customer-facing feature flags were left as configured.
- The API and web builds passed. Both desktop and mobile Playwright tests passed for Owner access to the two screens and coupon creation using an isolated PostgreSQL database. Test fixtures and services were cleaned up. The regular frontend on port 3000 remains stopped.

## Development image hydration correction - 23 November 2026

- The Turbopack dev log showed SSR using the custom image widths while the browser used Next.js defaults. Development now uses the default optimizer widths on both sides. Production keeps its configured widths, and public CDN images still use explicit rendition manifests.
- Chromium checks at 390px and 1440px passed in development and in a fresh production build. The logo and campaign images loaded, the carousel responded to interaction, and no hydration warnings or image request failures were observed. ESLint and the production TypeScript build passed.

## CDN repository setup - 23 November 2026

- Added an opt-in Fastify gateway for content-hashed public product and published CMS WebP images. Origin requests recheck publication and byte integrity. Cookie, authorization, range, HEAD, error and mixed legacy-upload responses remain outside shared caching. Drafts, order-only images, customer portraits and reel posters keep their existing delivery boundary.
- Added rendition digest backfill and transactional purge events for product, CMS and media changes. The Cloudflare worker rechecks remaining public uses, purges exact rendition URLs, and persists retries. Added staged Cloudflare rule generation and a separate HTTPS Nginx/Compose deployment option.
- All ten migrations applied to an isolated PostgreSQL database. Local production builds, TypeScript, lint, 126 unit tests and 75 PostgreSQL integration tests passed, including cache headers, conditional reads, portrait exclusion, atomic revocation and purge retry. Browser checks confirmed eligible public manifests and 480px/960px WebP selection at 390px/1440px, with no page errors or horizontal overflow. Captures are in ignored `output/playwright/cdn-*.png`. Rule and TLS configuration generation were checked against local fixtures.
- Live activation awaits a real domain and public OCI application origin. Cloudflare rules, DNS, TLS, firewall, provider-side purges, Docker/ARM64 deployment and India-region measurements remain staging checks. See [CDN_ACTIVATION_RUNBOOK.md](CDN_ACTIVATION_RUNBOOK.md).

## Customer experience implementation - 23 November 2026

- Implemented the scoped [customer experience plan](CUSTOMER_EXPERIENCE_IMPLEMENTATION_PLAN.md): product reviews/ratings, separate store feedback, `/happy-customers`, consented stories/moderation, mandatory guest checkout details, admin/checkout coupons, CMS shoppable reels and media renditions. Existing storefront styling, shared product cards, cart/wishlist, payment verification and simple order workflow remain in place. See [setup, API and rollout notes](CUSTOMER_EXPERIENCE.md).
- Fastify remains the sole database/business layer. Three additive migrations add review/challenge/story, coupon/redemption, Instagram Reel and image-rendition data plus reference-safe ownership-scoped deduplication. All nine migrations applied successfully to a fresh isolated PostgreSQL database at implementation time. The store rollout is recorded in the admin availability update above.
- New functionality has independent opt-in flags. No actual customer testimonial, promotion or reel was fabricated or published to the store. Live SMTP delivery, OCI rendition delivery, Razorpay-account qualification, Docker/ARM64 execution, consent/retention policy and owner-approved coupon terms remain release gates. CDN/DNS/TLS/IAM setup remains outside this implementation.
- Production review-build browser checks pass all **8 desktop/mobile workflows**: guest OTP submission and pending privacy, coupon administration, mandatory checkout validation, apply/remove/invalid coupons, persisted discounted COD confirmation, Instagram Reel URL normalization and publication, tagged catalog products, outbound Instagram link and Escape dismissal. Visual review covers happy customers, PDP, checkout, moderation, coupons, reels and CMS neighbour preview at 390/1440px. Responsive checks cover 320/375/390/430/768/1024/1440/1920px. Captures are in ignored `output/playwright/experience-*.png`; test fixtures use isolated `@example.test` identities and local media.
- Static/unit/database verification: **123 unit tests**, **72 PostgreSQL integration cases across the full suite and focused CMS rerun**, TypeScript checks, ESLint and API/web production builds pass. Integration checks cover existing catalog/admin/CMS/checkout, review privacy, coupon concurrency, image aliases, Instagram poster permissions and explicit CMS opt-outs. All nine migrations apply to a fresh database. The installed PostgreSQL driver emits a pg@9 concurrent-query deprecation warning during integration checks.
- The three existing admin browser workflows pass on desktop, tablet and mobile after restoring the original order-reference message. Dedicated Instagram browser checks pass again with the reproducible runner, which shuts down its loopback servers and cleans its test records.
- Image-quality inspection compared a 1000px master (265,746 bytes) with 640px (123,506 bytes) and 320px (38,618 bytes) WebP renditions. Engraving/metal colour remain appropriate at the intended display sizes; zoom retains larger sources. The smaller images reduce transferred bytes, not necessarily total stored bytes. A repeatable localhost production-build comparison simulates old master-only delivery with the same content: on a 390px happy-customer page, image transfer drops from 266,046 to 38,918 bytes. Server-rendering its initial stories/reviews removes the hydration-driven layout shift (final local CLS 0). These DPR-1, unthrottled, cold-browser-cache diagnostics do not establish India-edge performance or field Core Web Vitals. Detailed results are in ignored `output/verification/customer-experience-{performance,image-metrics,visual-results}.json`; the page makes no Instagram requests before the customer follows the link.
- Review implementation decisions: one subject-separated review table rather than duplicated product/store tables; one optional cover image per customer story; private browser-only image revalidation rather than shared caching; dry-run orphan reports and opt-in rendition backfill rather than automatic asset deletion. Customer-uploaded media, automatic review invitations and retention-policy deletion remain deferred as planned.


## CDN implementation guide - 22 November 2026

- Added [CDN_IMPLEMENTATION_GUIDE.md](CDN_IMPLEMENTATION_GUIDE.md) with provider selection, DNS/TLS setup, private OCI origin integration, public/private cache boundaries, ordered Cloudflare rules, versioned media, durable purge/invalidation, optional media/video providers, staging checks, monitoring and rollback. Linked it from the customer-experience media plan.
- Documentation only: no application/configuration code, environment files, DNS, TLS, bucket, CDN subscription or running service was changed. Actual cloud setup and performance remain unverified. Local documentation links, integration paths, formatting and whitespace are checked; application tests/builds are not applicable to this change.

## Customer experience and media roadmap - 22 November 2026

- Added [CUSTOMER_EXPERIENCE_IMPLEMENTATION_PLAN.md](CUSTOMER_EXPERIENCE_IMPLEMENTATION_PLAN.md) covering product ratings/reviews, homepage store feedback, the happy-customer page, mandatory checkout data, checkout/admin coupons, shoppable reels and media delivery/storage optimization.
- This is a plan only. It records the current checkout/image/CMS baseline, proposed data/API/UI changes, moderation/consent, transactional coupon limits, implementation phases and acceptance tests. No application feature, migration, provider configuration or service change is included.
- Documentation validation: checked repository integration paths and relative documentation links; whitespace checks pass. Application tests/builds were not run for this documentation-only change.

## Centered action loader correction - 21 November 2026

- Moved all admin action animation to one viewport-centered circular loader with a screen-reader status label. The final presentation is a full-page translucent background with no loading card, border or shadow, retaining the underlying page while intercepting pointer clicks. Removed inline button/notice spinners, the corner indicator and top progress strip. Buttons keep busy text/disabled states; existing page/image skeletons, actual admin logo and corrected authentication photography are preserved.
- The centered overlay uses a manual native popover in the browser top layer, so it also appears above native confirmation dialogs without closing them or changing focus. Local activity hooks cover JSON reads, clipboard work, confirmations, uploads and whole save sequences in addition to the existing request/navigation tracker. Concurrent-request cleanup and reduced-motion behavior are retained.
- TypeScript, ESLint, formatting, 111 unit tests and the review production web build pass. Controlled-delay browser checks verify exact centering at 320x568, 390x844, 834x600, 1440x900 and 844x390; action overlays also remain centered above confirmations on phone/desktop and during product/CMS saves. No inline button spinner remains, native dialogs stay open while busy, overlays close on failure/success and no page exceptions occur. Expected negative-path 503 responses are confined to the isolated review proxy.
- Visually inspected desktop/mobile captures under `output/playwright/admin-center-*.png`. Changes remain in frontend presentation only; no backend, database schema, store configuration or environment files changed. See [ADMIN_LOADING_STATES.md](ADMIN_LOADING_STATES.md).
- Final overlay-only review at five viewport sizes confirms full-screen translucent coverage, exact centering, transparent/no-card spinner content, pointer shielding and cleanup after a response, with no page exceptions. Captures under `output/playwright/admin-overlay-{390,1440}.png` were visually inspected. These final style checks mock the failed login response locally and write no store records.
- Final production admin regression passes all three desktop/tablet/mobile workflows in 52.2 seconds (exit 0). The normal web build passes with upstream port 4000. The isolated catalog retains 14 products and zero admins/orders/payments/content/assets after cleanup; review browser/web/API/proxy/database services are stopped and ports 3000/3200/3300/4100/4101/5433 have no listeners. The main UI remains stopped. Environment files are unchanged, development type imports are restored and this review's browser artifacts are collected in ignored output.

## Admin logo, jewellery framing and subtle action spinner - 21 November 2026

- Replaced the admin's drawn lotus/text identity with the existing storefront `BrandIdentity` and approved optimized transparent gold logo. Sidebar, login, recovery and invitation screens share the same artwork; the admin label remains contextual text.
- Replaced authentication-page screenshot backgrounds with the existing standalone `/images/campaign/silver.webp` jewellery photograph rendered through Next.js Image. A contained square composition preserves the complete earrings, with a separate mobile thumbnail and a smaller landscape composition. No baked-in reference form or old brand artwork can enter the crop. Kept the compact forms, established colours/density and sidebar behavior.
- Refined the shared action spinner into a small 16px circular ring with a thin current-colour border and restrained one-second rotation. All existing action buttons and progress feedback inherit it; screen-reader labels/busy states remain intact and reduced-motion users see a static ring.
- TypeScript, ESLint, formatting, 111 unit tests and the review production web build pass. Browser checks cover login/recovery at 320x568, 390x844, 600x800, 834x600, 1024x768, 1440x900, 1920x1080 and 844x390. Forms fit, photos are contained, logo/photo areas do not overlap, all images load and no horizontal overflow or page exceptions occur. Verified the actual sidebar logo at phone/tablet/desktop sizes and delayed sign-in ring/reduced-motion behavior. A ring-border assertion was adjusted for browser fractional-pixel rounding under the established density setting.
- Visually inspected login/recovery, landscape, sidebar and pending-button captures under `output/playwright/admin-brand-*.png`. The old screenshot assets remain available for design reference but are no longer used by authentication rendering. No backend, database schema, environment file or configured-store changes were made.
- Final existing admin browser workflows pass on desktop/tablet/mobile: **three passed** in 56.1 seconds, Playwright exit 0. The normal web build passes with upstream port 4000. Cleanup leaves the isolated catalog at 14 products and zero admins, orders, payments, content documents or uploaded assets. Review servers/browser/database are stopped, the main UI remains stopped, and the existing API remains healthy. Development type imports are restored; environment files are unchanged.

## Admin progress, skeletons and centered dialogs - 21 November 2026

- Added a shared accessible activity indicator for admin HTTP requests, links, programmatic navigation/refresh and filter submission. Concurrent jobs settle independently; request cleanup runs after success, network/HTTP failure and response-schema failure. Status labels contain operation descriptions without private paths or payloads. Filtering retains URL query parameters and now navigates without a full-page reload.
- Added local spinner/busy feedback for authentication/OTP, product saves/drafts, uploads, confirmations, CMS draft/publish/unpublish/preview, admin invitations/access changes, JSON reading, prompt copying, logout and error-screen retry. Existing mutation safeguards remain; confirmations cannot be dismissed while their mutation is pending. Synchronous local edits do not display artificial network progress.
- Added responsive route skeletons for the admin shell/dashboard, product/order lists and forms, order details, CMS and users. Keyed Suspense boundaries also handle product/order filter changes and CMS query tabs. Shared lazy admin images keep their dimensions, shimmer during loading, clear on completion and use the existing catalog placeholder on failure. Reduced-motion preference disables loading animations while keeping visible progress.
- Applied fixed viewport centering to all admin dialogs, including archive/delete/completion and JSON confirmations. Unique confirmation title IDs avoid collisions across multiple order actions. Dialogs retain native keyboard/focus/Escape behavior and scroll internally on short screens.
- TypeScript, ESLint, formatting and production API/web builds pass. All **111 unit tests** pass, including overlapping activity, idempotent progress cleanup and network/HTTP/contract failure recovery. Controlled-delay production browser checks pass for login failure recovery, page/filter/CMS-tab skeletons, image skeleton-to-ready without size changes, upload/save disabled states, CMS draft/publish/unpublish, OTP and logout progress. Expected injected 503 responses were limited to negative-path checks; no page exceptions occurred.
- Visually inspected desktop/mobile skeletons, image placeholders, upload feedback and dialogs. Confirmation centering passes at 320x568, 390x844, 834x600, 1440x1000 and 844x390; prompt centering passes at 320/390/834/1440px. Captures are under `output/playwright/admin-loading-*.png`; latency controls and logs remain in ignored `output/verification`. The initial regression exposed ambiguous unscoped status assertions after adding a second accessible progress status; save/archive/delete assertions now select their actual success message.
- See [ADMIN_LOADING_STATES.md](ADMIN_LOADING_STATES.md). This is a frontend-only change; backend rules, schema, environment files and configured-store records are unchanged. Authenticated browser fixtures and latency injection were confined to the explicit local test database and review servers.
- Final production admin regression: **three passed** across desktop/tablet/mobile in 51.7 seconds (Playwright exit 0), covering product uploads/variants, accepted-order access/completion, history deletion safeguards, archive/delete and logout. The unscoped success-status assertions were corrected without weakening the business checks. The normal web build also passes with the API upstream restored to port 4000.
- Cleanup verifies 14 isolated catalog products and zero admins, orders, payments, content documents or assets; the review WebP object was removed. Temporary review web/API/proxy/database/browser services are stopped, and ports 3000/3200/3300/4100/4101/5433 have no listeners. The main UI remains stopped as requested; the existing API on 4000 remains healthy. Environment files were unchanged, generated development type imports are restored and only this review's browser artifacts were moved into ignored output.

## Admin product JSON, image prompts and contextual previews - 21 November 2026

- Added downloadable JSON templates and current-draft exports to create/edit product forms. Templates expose every product field, category/collection slug choices and image/variant/colour examples. Shared versioned Zod validation rejects malformed files, invalid monetary/stock/specification data, duplicate identifiers and unsupported fields. Imports require confirmation, populate the editable form atomically and use existing authorized save endpoints.
- Image descriptions, order and variant-image links can be declared by exact filename, including uploads performed after import. Pending files block saving until attached or explicitly removed. Existing uploads are retained, current reorder edits export correctly, and edit-screen round trips preserve image/variant identities and optimistic stock versions. Unknown catalog slugs leave the form intact.
- Added shared view/copy/download prompt controls for product photos and every image-bearing CMS placement, including static pages. Prompts specify placement dimensions, crop-safe composition, the approved palette, exact-product fidelity and compressed WebP delivery; they acknowledge providers that cannot export the requested format. Hero prompts distinguish desktop/mobile composition, with a dedicated authorized mobile upload that preserves the desktop image.
- Confirmed the existing Fastify upload path already stores compressed WebP for products and CMS. Added processing tests for JPEG, PNG and WebP inputs, metadata removal, aspect-ratio preservation and the 2400px bound. No storage credential or provider change was needed; test uploads used the isolated local adapter rather than OCI.
- CMS Preview saves a private draft and renders the entire selected section plus its nearest visible neighbours using actual storefront components and product data. It opens at the selected section with preceding context visible, supports full-page preview and hidden-section inspection, rejects invalid targets and retains admin authorization. Preview does not publish the draft.
- Final TypeScript, lint, formatting and production API/web builds pass. **106 unit tests**, **52 PostgreSQL integration tests** and all **three production admin browser regressions** pass (49.2 seconds, Playwright exit 0). New browser workflows cover template/prompt downloads, malformed/unknown-category import safety, all-field population, missing-file blocking, reverse-order uploads, filename links, correct persisted prices/availability, current-draft export/reorder and edit round-trip identity, mobile hero persistence, context/full-page preview and anonymous rejection.
- Reviewed product forms, prompt dialogs, CMS editing and contextual previews at 320/390/834/1440px. Final dialogs fit and remain centered with keyboard focus/Escape behavior, no horizontal overflow or page exceptions; all context-preview images load. Desktop/mobile screenshots were visually inspected under `output/playwright/admin-tools-*.png`. A browser automation selector was adjusted to the rendered variant-image combobox after a timeout; the completed flow and subsequent round-trip checks pass.
- See [ADMIN_CONTENT_TOOLS.md](ADMIN_CONTENT_TOOLS.md) for the JSON format and owner workflow. Temporary product/admin/draft/image fixtures were confined to the explicit local test database on port 5433. No configured-store data, schema, environment settings, payment behavior or real OCI objects were changed. External AI generation is a manual owner action; no provider integration or fabricated successful generation is claimed.
- Cleanup verified 14 isolated catalog products and zero admins, orders, payments, content documents or uploaded-asset records. Three review objects were removed through their recorded safe paths. Review browser/web/API/database services are stopped; ports 3000/3200/3300/4100/5433 have no listeners, and the existing API on port 4000 remains healthy. The main UI remains stopped as requested. The normal web build also passes with upstream port 4000; original development type imports are restored and browser downloads/snapshots are collected in ignored verification output.

## Compact admin authentication and scrolling CMS navigation - 21 November 2026

- Reduced login/recovery card width from 860px to 640px before the established 80% density, with smaller headings, icons, padding and form gaps. Both initial forms fit the tested phone, laptop and landscape screens. Longer OTP forms scroll within the card on short desktop screens; mobile uses normal page flow. Retained the supplied photography with a compact, corrected mobile crop.
- Navigation now has its own vertical scroll area inside the fixed-height sidebar, with branding and sign-out outside that scroll area. Removed the old mobile horizontal-navigation layout conflict. CMS is an accessible disclosure on every admin page, with a rotating chevron, `aria-expanded`, linked controls and hidden collapsed links; mouse, keyboard and mobile Escape behavior pass.
- TypeScript, ESLint, 72 unit tests and the existing production admin workflows pass: **three passed** across desktop/tablet/mobile (46.7 seconds), including authentication, product/image management, accepted-order details, completion and logout. The production API and web builds pass. The final authentication-only photo crop is also covered by repeated responsive browser review.
- Reviewed 30 state/viewport combinations: login and recovery at ten screen sizes from 320x568 to 1920x1080 (including 844x390 landscape), OTP at four sizes, and CMS navigation at six sizes. No horizontal page overflow or page exceptions. Short-screen navigation scrolls without scrolling the page, sign-out remains visible, and CMS collapses/reopens by pointer and keyboard both within and outside CMS. Desktop/mobile screenshots were visually inspected under `output/playwright/admin-fit-*.png`; logs are under `output/verification/admin-fit-*.log`. An existing development-only CMS preview-image LCP advisory remains outside this scoped layout fix.
- No backend, database schema, authentication rules or environment settings changed. All authenticated test fixtures and OTP inbox capture used the dedicated local database on port 5433; no test password reset or store content publication was performed. This change does not qualify real SMTP delivery.
- Cleanup leaves the isolated fixture catalog at 14 products and zero admins, orders, payments or content documents. Temporary review browser/database services are stopped. The local preview is available on ports 3000/4000 (HTTP 200); generated development type imports are restored. Final formatting, lint and the web production build pass.
- The Playwright final report and `test-results/.last-run.json` confirm all three admin tests passed with no failed tests. PowerShell marked that redirected launcher invocation nonzero while processing native stderr warnings (`NO_COLOR`/`FORCE_COLOR` and an existing pg deprecation); no browser-test failure was reported.

## Admin design pack and end-to-end CMS - 21 November 2026

- Implemented the supplied seven-screen admin direction in the existing app: burgundy sidebar, compact toolbar, supplied authentication photography, matching outline icons, new product/order presentation, owner-only admin users and a two-pane CMS editor. Preserved DM Sans, 80% density, catalog/image services and accepted-order/manual-completion rules.
- Added PostgreSQL-backed versioned CMS drafts/publication, private storefront preview, section/item ordering and visibility, image uploads, static information pages with SEO and mobile/footer menus. Public APIs expose published content only; drafts and referenced media are protected. Shared schemas reject unsafe links and unknown image sources. No storefront product data is fabricated.
- Added owner/admin/content-manager authorization and SMTP email OTP recovery/invitations per the owner's updated preference. Codes expire, have bounded attempts/cooldowns, are stored as keyed hashes and revoke sessions after use. Live SMTP requires the store's private configuration; no email credentials were provided or changed. See [SMTP_SETUP.md](SMTP_SETUP.md).
- TypeScript/ESLint, both production builds, 72 unit tests and 52 database integration tests pass. Full production regression: **73 passed / eight intentional duplicate-responsive skips** (4.9 minutes). After mobile menu polish, all three affected production admin workflows pass again (52.4 seconds), covering product images/variants, storefront availability, archive/delete safeguards, accepted-order details, repeated completion and logout.
- Production CMS flows pass for upload → saved private draft → preview → publication, replacement imagery on desktop/mobile, persisted edits without altering live content, static-page SEO/escaping, menus and email OTP invitation/recovery. Further UI checks pass for adding/removing sections, persisted banner ordering, draft isolation, page deletion and unpublishing. Content-manager restrictions, logout and owner access after reset pass using an injected isolated inbox; real SMTP delivery remains unqualified until the store's settings are supplied.
- Final production review covers **96 screen/width combinations** across 12 admin/CMS views at 320/390/600/834/1024/1280/1440/1920px, with no horizontal overflow, broken images, page exceptions or console errors. Menu focus wrapping/Escape and the mobile editor reveal pass. Corrected product form width/layout, CMS padding, closed-menu focus exposure, zoom-aware editor scroll and replacement mobile image behavior. Desktop/mobile screenshots were visually inspected; see `output/playwright/admin-design-*-{1440,390}.png` and [ADMIN_REDESIGN_CMS.md](ADMIN_REDESIGN_CMS.md).
- Read-only Prisma/schema comparison reports no difference after explicitly matching native key types and immutable-key foreign-key actions. The dependency audit reports zero vulnerabilities; the compatible Effect patch is pinned for Prisma configuration.
- Applied the additive migration to the configured store after matching runtime/migration targets and checking references. Pre/post checks retain 16 products, one order, one active admin and zero missing product/variant references. No seed/reset, credential changes, test catalog writes or CMS publication were performed on that store; all review fixtures remain isolated on port 5433.
- Final cleanup restores review stock and leaves the isolated catalog with 14 products and zero admins, orders, payments or CMS documents. Temporary browser/web/API/PostgreSQL services are stopped; the requested frontend on port 3000 remains stopped. The normal web build passes with API/upload rewrites restored to port 4000. Environment files are unchanged, original development type imports are restored and this review's browser artifacts are collected in ignored verification output.

## Compact green confirmation and help icons - 21 November 2026

- Reduced the confirmation hero, panel padding, section gaps, status spacing and action spacing. Delivery address/contact details share a compact desktop row; mobile retains full readable details. The approved global font, 80% density, payment behavior and shared ProductCard dimensions remain unchanged.
- Accepted-order headings and the tick now use a dedicated accessible green success token with a pale green seal. Pending/review states retain their non-success presentation; the payment-failed page is unchanged.
- Added a confirmation-specific help block with WhatsApp and mail icons. At the owner's request, contacts remain placeholders labelled "Contact coming soon" and link to the existing contact page. Approved real destinations can be set through `homepageConfig.orderSupport`; no fabricated phone/email is published.
- Final production visual checks at eight widths (320/390/600/834/1024/1280/1440/1920px) pass without page overflow, broken images, clipped/partial product cards or page exceptions. Both help links navigate to the contact page and review-required orders do not acquire green success styling. Compared with the previous three-item captures, height falls from 1866 to 1651px desktop and 2738 to 2484px mobile. Final 1440px/390px screenshots were visually inspected; see `output/playwright/confirmation-density-{1440,390}.png`.
- TypeScript, ESLint, both production builds and all 49 unit tests pass. The existing checkout regression suite passes all nine tests across desktop/tablet/mobile. Logs are under `output/verification/confirmation-density-*.log`.
- Temporary review browser/web/API/PostgreSQL services are stopped. The isolated test database retains 14 products and zero orders/payments/admins; the configured store records and environment files were not modified. Normal preview health on ports 3000/4000 returns HTTP 200. Development type imports are restored and this review's browser artifacts are collected in ignored verification output.

## Payment failure and order confirmation - 21 November 2026

- Built the two supplied outcome references inside the existing storefront: payment illustration, safe retry/method controls, real summary, confirmation seal, persisted order/date/payment/address/items, compact desktop totals, manual fulfillment status, downloadable escaped receipt and shared-card recommendations. Preserved logo, DM Sans, 80% density and existing card dimensions.
- Retry reconciles before restoring an explicit new checkout, carries delivery details only in memory, resolves current product/variant identifiers and requires a fresh quote. Pending/paid/review states retain their existing attempt. Failed/pending orders never display acceptance; COD never claims payment has been collected. Unknown/invalid tokens do not expose customer details.
- Added compatible optional order date fields from existing columns. Pinned the database session timezone to UTC after integration evidence exposed offset normalization in the installed pg adapter; no stored records/schema/environment files changed. No courier workflow, fabricated contact/offer/ratings, address-edit simulation or tax-invoice claims added.
- Final TypeScript/ESLint checks and 49 unit tests pass. All 42 integration tests pass including database-epoch/date verification. The final full production regression after the last fidelity/timezone changes reports **73 passed / eight intentional duplicate-responsive skips** (5.1 minutes). The earlier focused checkout run also passed all nine cases.
- Final production review passes all 41 checks across eight widths (320/390/600/834/1024/1280/1440/1920px), with no overflow, clipped cards or page exceptions. Nine recovery/privacy/shopping checks pass on the final production build, and the completed-order state/timestamp is verified. Clean desktop/mobile captures were visually inspected against both references after correcting summary contrast, carousel containment, panel proportions, the seal and totals-strip composition. See [ORDER_OUTCOMES.md](ORDER_OUTCOMES.md).
- Temporary review services, browser and PostgreSQL are stopped. Review orders were removed and stock restored; the isolated database retains 14 products and zero orders/payments/admins. Environment files and the configured store's records were not modified.
- Normal web/API health responds HTTP 200 on ports 3000/4000. Existing development services remain running. Normal generated development type imports are restored, and review-only browser artifacts/receipts were moved into ignored verification output.

## UI consistency and footer sizing - 21 November 2026

- Increased all shared footer copy, links, headings and captions by exactly 20% through semantic typography tokens. Retained the approved logo, DM Sans, colours and overall 80% density.
- Corrected partial product cards in New Arrivals and collection showcases: tracks fit complete card units, arrows page by whole cards, resized/end positions clamp correctly, overflowing desktop showcases expose controls and keyboard focus reveals complete cards. All placements retain the same fixed card dimensions and two-column mobile grids.
- Kept full-detail material/colour/weight/size bands inside the card. Full-detail variants use existing Quick View; long values and additional colours have compact previews with complete information in Quick View. Corrected product-fact description-list semantics, footer navigation lists/headings, decorative icon handling, form focus and dialog overscroll. Header logo loads eagerly; footer logo stays lazy.
- All 110 responsive page checks pass across 11 widths (320/375/390/430/600/768/834/1024/1280/1440/1920px), including 55 rail navigation/focus checks. Normal-motion smooth paging, touch swipe/snap and resize checks pass. Eight normal/stress detailed-card checks pass, including long facts, 12 colours and unavailable variant protection. No page exceptions, page overflow, partial visible cards or clipped card bodies/actions in the checked states.
- Visual review also corrected left-aligned shared grid tracks, the product-page action colour and stale copy claiming checkout was a later release. Another 44 production grid checks pass across the same 11 widths.
- TypeScript, ESLint, both production builds and all 46 unit tests pass. The full production browser suite reports **73 passed / eight intentional duplicate-check skips**. Following the final alignment/copy correction, both builds pass again and affected shopping/card/collection tests report **seven passed / two intentional skips**. See [UI_CONSISTENCY_AUDIT.md](UI_CONSISTENCY_AUDIT.md) for findings, scope and evidence.
- No backend, schema, environment-file or configured-store database changes. Optional `UI_REVIEW_BUILD=true` isolates review output from the owner's running development preview; normal builds keep their existing output.
- Final clean production captures of home/shop/product/favourites at 390/1440px and expanded mobile/desktop footer details were visually inspected after corrections. Captured views have no broken images, horizontal overflow or page exceptions. Temporary review servers, browser and PostgreSQL are stopped; the dedicated test database retains 14 products and zero orders/payments/admins. Browser artifacts for this review were moved into ignored verification output. The normal local preview was found no longer listening during cleanup, restored with the existing `npm run dev` command, and verified with HTTP 200 health responses through ports 3000 and 4000. Normal development route-type imports are restored.

## Favourites UI refresh - 21 November 2026

- Updated `/wishlist` to the bag/checkout cream-and-burgundy presentation: breadcrumb, heart-led heading, saved count, compact toolbar, sorting, bag link, refined empty state and matching loading/error states. Added page-specific metadata and a restrained collection-discovery footer.
- Reused the existing catalogue API, local wishlist persistence, shared ProductCard/Quick View and Move to Bag. Shared dimensions, two-column mobile layout, 80% density, variant availability and existing checkout remain unchanged. No backend, schema, environment or configured database changes.
- TypeScript, lint and all 46 unit tests pass. Eight-width visual sweep (320/390/430/768/834/1024/1440/1920px) and 13 targeted browser checks pass, including persistence, sorting, removal, Move to Bag, Quick View, missing products, error recovery and retry loading. No page exceptions or horizontal overflow; reviewed captures have no broken images. Desktop/mobile saved and empty states were visually inspected. See [FAVOURITES_UI.md](FAVOURITES_UI.md) for components and screenshots.
- Both production builds pass. All six existing favourites/shared-product-card production browser tests pass across desktop/tablet/mobile. The same ProductCard component, appearance and dimensions are used as homepage/shop/collection cards, with the existing wishlist-mode Move to Bag behavior.
- Final clean production captures of saved/empty desktop and mobile views were reviewed. Temporary preview/browser/database processes are stopped; the test database retains 14 products and zero orders/payments/admins. The normal frontend production build and port-4000 API/upload routing are restored.

## Hero height and autoplay follow-up - 21 November 2026

- Increased only the homepage hero height by 20% at every breakpoint, retaining the site's 80% density. Visible hero height is now 412.8px at 1440px and 489.6px at 390px.
- Diagnosed banner-wide hover pause and persistent manual-navigation pause as reasons the carousel could appear stationary. Autoplay now continues while the pointer rests over the photograph and restarts its five-second timer after pointer/touch navigation. Interactive-control hover, explicit Pause, keyboard-visible focus, reduced motion and hidden/offscreen suspension remain supported.
- TypeScript, ESLint, formatting and all 46 unit tests pass. Seven viewport measurements (320/390/430/768/1024/1440/1920px) confirm exactly 20% more height and no overflow. Seven real-time browser behavior checks pass, including stationary pointer over the banner, manual Next followed by automatic looping, explicit pause/restart, keyboard pause, mobile autoplay and reduced motion; no page exceptions. Final desktop/mobile captures were visually reviewed. Evidence: `output/verification/hero-height-autoplay.log` and `output/playwright/hero-height-autoplay-{1440,390}.png`. The earlier full-suite result below predates this follow-up.
- Used the owner's existing local preview without restarting it. No backend, environment or database changes.

## Site-wide 80% UI scale and hero autoplay - 21 November 2026

- Applied one shared 80% screen-density setting to all storefront and admin routes. Existing design, DM Sans, responsive breakpoints and common product-card proportions remain consistent. Full-height menus/drawers and admin layouts retain viewport height. Desktop cards render at 208 x 320px; at 390px they render at 132 x 320px. Browser/user zoom remains available.
- Homepage's three hero campaigns now auto-advance every five seconds with explicit pause/start, hover pause, keyboard-focus stop, manual-navigation pause, reduced-motion handling and offscreen/hidden-document suspension. No new animation dependency was added.
- TypeScript, lint, both production builds and 46 unit tests pass. The full production browser suite reports **73 passed / eight intentional duplicate-check skips**, including storefront, collections, product-card controls, cart/wishlist persistence, development payment/COD checkout and protected admin product/image/order workflows across desktop/tablet/mobile. Updated the existing shared-card dimension assertions for the requested visible scale.
- Nine page types pass all 54 checks at 320/390/768/1024/1440/1920px with no overflow, broken images or page exceptions; full-height mobile menu checks pass. Dedicated desktop/mobile carousel checks verify ten autoplay and accessibility behaviors. Desktop/mobile captures were visually reviewed. See [UI_DENSITY.md](UI_DENSITY.md) for implementation and evidence.
- Backend, schema, environment files and the configured store database are unchanged.
- Final production desktop/mobile captures were reviewed after correcting screenshot bounds. Normal production build is restored with API/upload rewrites to port 4000. Temporary preview/browser/database processes are stopped; the isolated test catalog retains 14 products and zero orders, payments or admins.

## Bag and checkout reference redesign - 21 November 2026

- Replaced `/cart` and `/checkout` presentation using the supplied bag/checkout reference images: warm ivory and blush surfaces, burgundy actions, silk/jasmine edge artwork, purchase progress, product rows, matching form panels and order summaries. Preserved the existing approved logo/header/footer, DM Sans and shared product-card dimensions.
- Bag supports wishlist, quantity changes, individual/selected removal, actual catalogue recommendations and a delivery-PIN checker. Checkout retains guest validation and the existing online/COD flow. Prices, availability, shipping and tax remain backend-owned; changing cart/PIN invalidates the displayed delivery quote.
- No backend, database, environment or payment integration changes. No fabricated coupon, shipping estimate, saved-address management, order-note persistence, phone/WhatsApp details or guarantees from the mockups were introduced.
- TypeScript, ESLint, both production builds and all 46 unit tests pass. Existing shopping/checkout production browser regression: **46 passed, two intentional duplicate-responsive-check skips**. After the final confirmation-style isolation, the focused checkout suite passes again: **nine passed**, across desktop/tablet/mobile, including simulated online success/failure, COD, accurate totals, persistence and private confirmation access. These are development-adapter tests, not live Razorpay transactions.
- Thirteen additional browser interaction checks pass, including selected removal, PIN validation, stale-quote removal and first-invalid-field focus. Both pages pass the 320/390/600/834/1024/1280/1440/1920px sweep without overflow, broken images or page exceptions. Full-page desktop/mobile screenshots were visually inspected and corrected. See [BAG_CHECKOUT_REDESIGN.md](BAG_CHECKOUT_REDESIGN.md) for components, assets, supported reference features and screenshots.
- Final production captures were reviewed after corrections. Temporary test services are stopped, test orders/payments are cleaned up, and the normal production build with API/upload rewrites to port 4000 is restored. Environment files and the configured store database were not changed.


Operational setup: the user-requested initial owner account has now been created in the configured database using the secure admin creation script. Its active state and generated password were verified with the application password verifier. Credentials were not saved in repository files or environment files. Earlier stage reports describing owner provisioning as pending are historical.

Admin login repair (21 November 2026): the configured database had the first three migrations but lacked the Stage 05 AdminSession/ImageAsset migration. Applied the reviewed 20261120000400_minimal_admin migration after confirming the runtime/migration targets match and order references have no orphans. All four migrations now report applied; 14 catalog products (13 active) and the owner account are preserved. Reloaded only the local Tiyas API after earlier failed attempts exhausted its in-memory login cooldown; authentication and rate-limit policy are unchanged. Browser sign-in through http://localhost:3000/admin/login now reaches the PostgreSQL-backed dashboard with an HttpOnly/SameSite session cookie. Refresh, protected product/order access and logout were also verified; the session API returns 401 after logout. A dashboard capture is saved at output/playwright/admin-login-fixed.png. No password reset, database reset or application code change was required.

Current work: **Complete product data and uniform compact cards**. Stage 05 remains implemented below; no Stage 06 work is included.

## Complete compact cards — 21 November 2026

- Compared card proportions across all nine supplied page references and standardized every shared card placement. Desktop is 260 x 400px; mobile preserves two columns at (viewport - 60px) / 2 and the same 400px height. At 390px cards are 165 x 400; at 320px they are 130 x 400. Fixed image slots, restrained detail typography and paired actions replace the earlier oversized frames. Quick View retains full readable detail.
- Added optional Product.details JSONB, shared validation, Fastify public/admin serialization, admin product-form controls and PDP specifications for subtitle, material, weight, size and named colour swatches. Omitted details remain backward compatible; existing admin clients preserve stored values. Missing facts stay hidden. Ratings/bestseller claims are rejected from this editable contract.
- Applied migration 20261121000500_product_details to the dedicated test database, passed 42 database integration checks, then applied it to the configured catalog. Added the user-approved Premium Kundan Choker Set at 749000/899900 paise with supplied Brass with Kundan, 78g, adjustable 14–16in and four colour swatches. It is assigned to Premium Kundan and remains at zero stock because no quantity was supplied. The configured catalog now has 15 products (14 active); its owner account is preserved. No other product values were overwritten.
- Product images remain explicitly labelled campaign concepts; actual merchandise photography is still required. No mock rating/review counts, sales ranking or invented stock were added. The backend script refuses to overwrite an existing slug. See COMPLETE_PRODUCT_CARDS.md for data provenance and repeatable setup.
- TypeScript, lint, frontend/backend builds and 46 unit tests pass. The production browser run initially reported 68 passed, eight intentional skips, two screenshot/decoding failures and three dependency-blocked admin projects. A sequential rerun passed both affected checks and all three admin projects (five passed). A redundant later run was invalidated by an overlapping rebuild; a separate dev attempt failed during password derivation under load. The final isolated single-process production mobile admin rerun passes (one passed, 21.7 seconds), with no concurrent build or preview services. These infrastructure attempts are not counted as clean complete suites.
- The actual saved product was opened through Fastify/Next.js and measured across Premium Kundan, shop, homepage at 1440/390/320px plus wishlist. Every measured card has the common dimensions with no body/page overflow, and the PDP shows the saved specifications. Desktop/mobile captures were visually inspected. A 320px detail-overflow issue was corrected with a 96px image slot while preserving 400px height.
- Screenshots: output/playwright/product-cards/complete-{premium-kundan,shop,homepage}-{1440,390,320}.png and complete-collection-{1440,390,320}.png. Existing reference sheet: output/verification/all-reference-cards.png.
- Final cleanup: the dedicated test catalog retains 14 products (13 active) and zero test admins, sessions, uploaded assets or orders. Its PostgreSQL process and temporary preview services are stopped. The configured catalog retains the approved new product and original owner. Normal API/upload rewrites are restored to port 4000.

## Product card visual correction — 21 November 2026

- Rebuilt the common card frame and typography against both supplied card references: large rounded imagery, crown/wishlist overlays, centred ruled collection label, bold burgundy heading and price, pale discount pill, warm ivory frame/shadow, custom bag/necklace icons and side-by-side actions.
- Full-detail cards use the material/colour row plus peach weight/size band; essential cards use the taller image and divided material/weight strip. All product placements reuse the same component. User explicitly requested two mobile columns and hidden missing fields; both are preserved. Narrow complete-detail rows stack inside each card to avoid clipped labels.
- Card prices omit .00 only for whole rupees; fractional paise remain visible. Complete verified colour-to-variant mappings default to the first available colour, while size-only products still require selection. Existing backend cart revalidation, wishlist, Quick View, routes and checkout remain intact. No catalog records, backend APIs, schema or production images were changed.
- Complete-reference comparisons use isolated illustrative metadata and existing clean campaign photography, with native link/image adapters for static rendering only. They are not live catalog entries and cannot purchase those fixture products. Screenshot references containing UI were not used as product photos.
- TypeScript, lint, frontend/backend builds and 44 unit tests pass. Relevant homepage/collection/card browser regression: 24 passed, six intentional duplicate-check skips (2.2 minutes). All nine collection designs and eight-width sweeps are covered. Complete-detail visual fixtures also pass 320/390/834px overflow and action-clipping checks. Desktop/mobile live cards and both reference variants were visually inspected after corrections. The final focused interaction rerun passes all three device projects after the narrow detail-row correction (three passed, 24.8 seconds).
- Screenshots: output/playwright/product-cards/reference-{rich,essential}-rendered.png, reference-two-column-{320,390,834}.png and live-{desktop,mobile}-card-review.png. Preview data is clearly labelled illustrative. The first build exhausted local memory while a separate preview dev server and 11 workers were running; the completed build used CIRCLE_NODE_TOTAL=3 for two workers, without changing repository build configuration.
- Final cleanup: normal port-4000 web/API rewrites are restored; the isolated database retains its 14 seeded products (13 active) and zero temporary admins, sessions, uploads or orders. The owned database and preview servers are stopped. The configured store-owner database was not changed by this visual correction.

## Shared product card update

- Reworked the existing ProductCard used by homepage arrivals/showcases, shop/collections, wishlist and related products into one ivory/burgundy design based on the supplied product-card references. All placements share the same markup and skin, including image navigation, genuine featured/sale data, collection/title/description, wishlist, Add to Bag and a working Quick View.
- Added actual size/variant chips and a Quick View selector. Selection updates price, image, SKU and availability; unavailable variants are blocked. Existing backend cart revalidation, local persistence and wishlist move semantics remain in use. No checkout/backend/schema changes.
- Added typed optional material, weight, size, colour and genuine review/bestseller metadata. Current API products do not provide structured material/weight/colour fields, so those stay hidden until verified values are supplied; actual variant names display now. See PRODUCT_CARD.md for the data boundary and component interface.
- TypeScript, lint, frontend/backend production builds and 42 unit tests pass. The full browser regression reports 73 passed / eight intentional duplicate-check skips (4.6 minutes). The final focused shared-card rerun passes desktop/tablet/mobile (three passed, 26.3 seconds) after mobile-heading, provenance-label, touch-target and skeleton refinements. Desktop/mobile cards and Quick View were visually reviewed after correction.
- Screenshots: output/playwright/product-card-{desktop,mobile}-review.png, output/playwright/product-cards/quick-view-{desktop,tablet,mobile}.png and wishlist equivalents. The initial browser startup was corrected to use the isolated database's explicit port 5433; no shared or remote database was used.
- Test fixtures are clean (14 catalog products, 13 active; zero admins, sessions, uploaded assets or orders), and the owned PostgreSQL test server is stopped. The regular web production build is restored to the normal port-4000 API upstream. No remote migrations or deployment are performed.

## Typography update

- Unified the existing body and editorial design tokens on locally bundled DM Sans across storefront, shopping, checkout and admin. Loaded real regular/medium/semibold/bold and regular/medium italic weights, removed serif font imports, added supported font smoothing and made select/textarea controls inherit the family.
- Kept existing layouts, colors, imagery, logo artwork and commerce behavior. Adjusted the collection filter heading to accommodate the new font without clipping its clear action.
- Lint, the web production build with TypeScript checks, and all 38 unit tests pass. Browser font-loading and overflow checks passed for homepage, collections, checkout and admin login at 390/834/1440px. Desktop/mobile screenshots were visually reviewed; captures are under output/playwright/font-{screen}-{width}.png.
- This was a typography smoke check with the API stopped, so collection data loading and protected admin workflows were not requalified in this run. Earlier full regression results below remain historical. The missing favicon request observed on the homepage is unrelated to fonts. No database or backend changes.

## Collection listing update

- Reused all nine supplied reference compositions across All Collections, Premium Kundan, American Diamond, CZ, 1 Gram Gold, Temple Jewellery, Brace Kundan, Silver Replica and Pearl Jewellery. /collections is now the All Collections index; /shop and existing category/collection routes share the new presentation.
- Added collection-specific heroes, thumbnail rails, a blush filter sidebar, active filter chips, grid/list controls, compact burgundy shopping cards and editorial/benefit/newsletter sections. Mobile uses separate image/text hero composition and two-column cards; desktop follows three/four-column reference layouts.
- Reused real Fastify catalog data, precise INR prices, URL filtering/sorting/pagination, existing cart/wishlist/variant actions and the approved More from Tiyas fallback. Unsupported mockup filters, ratings, discounts and business claims are not published.
- Preserved the latest header/logo decisions and homepage, PDP, checkout and admin behavior. No backend/schema/credentials or remote database changes.
- Extracted 49 small, replaceable campaign/navigation WebPs from isolated reference photography; actual product images remain API-owned. Original high-resolution photography remains needed. See COLLECTION_LISTINGS.md and collection-design-assets.json.

TypeScript/lint, both production builds and 38 unit tests pass. The complete final production browser suite reports 70 passed / eight intentional duplicate-check skips (4.5 minutes), including all nine designs at desktop/tablet/mobile and existing shopping/checkout/admin workflows. The eight-width 320-1920px sweep has no broken images or horizontal overflow. The final focused desktop/mobile collection rerun also passed after the Silver Replica crop correction (five checks, one intentional duplicate-width skip; Playwright last-run status passed with no failed tests). Desktop/mobile captures were visually reviewed after card-proportion, toolbar and photo-crop corrections. The normal production build is restored, test fixtures are clean and the isolated PostgreSQL test server is stopped. See COLLECTION_LISTINGS.md for source mapping and evidence.

## Stage 05 delivered

- Seven requested admin routes, a separate responsive burgundy/ivory operational layout, server-side session checks, loading/error states and keyboard-accessible confirmations.
- Secure owner login/logout, salted scrypt password hashing, hashed opaque PostgreSQL sessions, production Secure/HttpOnly/host-only/SameSite cookies, CSRF/origin protection and login rate limiting. No public registration or default admin credentials. Explicit secure initial creation script: npm run admin:create.
- PostgreSQL-backed product/active/new/completed counts and recent accepted orders. Pending, failed and needs-review payments never enter actionable lists/counts.
- Search/category-filtered products, add/edit/archive/delete, SKU/slug/price/stock/variant/collection/featured/active controls and upload/preview/reorder/replace/remove images.
- Backend-owned local/OCI image adapter; file-signature/decode/dimension/size validation, WebP normalization, safe UUID object keys, metadata-only database records and same-origin image delivery. Existing product/concept sources remain intact.
- Product/variant locks and form-version checks prevent stale stock edits. Database foreign keys protect products and variants used by historical orders. Historical order image objects are retained.
- Authorized order detail with accessible phone/address and one idempotent NEW-to-COMPLETED manual fulfillment action, preserving the first completion timestamp. No courier/delivery-verification/refund workflows.
- Fourth migration, API contracts, storage/session environment examples, persistent local image volume and bounded proxy upload routing. No remote database migration, live owner provisioning or deployment is performed.

## Stage 05 verification

TypeScript, lint and frontend/backend production builds pass. There are 38 passing unit tests and 42 passing database integration checks. The full production browser regression reports 63 passed with six intentional duplicate viewport/link-audit skips (4.5 minutes). The final focused admin rerun passes all three projects (39.4 seconds), including keyboard access, 1440/834/390px workflows and 320px product/order checks. Final desktop/mobile layouts were visually inspected after corrections.

All four migrations applied successfully to the dedicated local database, and Prisma's read-only migration/schema diff reports no difference. Secure initial owner creation and duplicate refusal were verified with a temporary randomized account. Test cleanup preserved the seeded catalog and left zero admin users, sessions, uploaded assets or orders. See ADMIN.md and STAGE05_VERIFICATION.md for setup, screenshots and evidence.

The normal production build's API and uploaded-image upstreams are restored to port 4000. The earlier isolated PostgreSQL cleanup was delayed by an approval-review service usage limit. During the collection listing update, fixture cleanup was rechecked (14 products, 13 active; zero admins, sessions, uploaded assets or orders) and pg_ctl successfully stopped the owned loopback test server. No process-cleanup step remains pending.

The configured remote database and real owner credentials were not changed. Apply the migration and explicitly create the owner during setup. Real OCI-bucket operations, production TLS, Docker and ARM64 runtime remain unverified external deployment checks. No live payment qualification is claimed. **Stop after Stage 05.**

## Prior homepage work (historical verification)


## Delivered

- Replaced the sculptural-minimal homepage with the approved burgundy/ivory Indian festive design language, local serif/sans typography, compact commerce cards and a shared sticky header/deep-wine footer.
- Implemented the three-slide festive hero, eight quick collections, three editorial collection cards, API New Arrivals, Brace Kundan campaign, reference-style eight occasions, four alternating collection/product showcases, Silver Replica collection promotion, verified application trust points, Tiyas Story and burgundy newsletter. Removed the announcement strip and, after the subsequent screenshot request, the separate collection-links row from the header. Logo/search/wishlist/bag controls, homepage collection thumbnails and mobile-menu destinations remain.
- Promotion and review carousel components are ready but hidden: no genuine active offer or approved review/rating data exists. No fictional contact details, social accounts, certifications, shipping/return promises or app badges were added.
- Reused existing typed HTTP catalog contracts, current product/card navigation, wishlist/cart persistence, cart resolver, search and guest checkout. No backend API, payment logic, database schema or catalog records changed during this redesign.
- New Arrivals and collection products are server-rendered/streamed from Fastify with one deduplicated parallel request set and reserved loading states. No hardcoded product names, prices or stock in the new homepage.
- User explicitly approved labelled More from Tiyas catalog fallback for the unassigned heritage showcases. Known new collection links resolve to clear frontend previews until real backend assignments exist; unknown slugs retain proper 404 behavior.
- Added manual hero controls/dots/touch, native scroll rails with button/keyboard alternatives, restrained observer reveals, bounded hero parallax, product hover/add feedback and reduced-motion fallbacks. No animation dependency added.
- Fifteen optimized concept campaign/occasion WebPs, including a dedicated mobile hero and the requested pale Silver Replica banner, are saved locally; actual catalog image sources were preserved. Full prompts/paths are recorded in homepage-campaign-prompts.json and homepage-correction-prompts.json. The supplied transparent gold TIYAS JEWELS logo now appears in header and footer.

## Verification - 20 November 2026

| Check | Result |
| --- | --- |
| TypeScript / lint | PASS after the final functional changes |
| Unit/API/schema/storage tests | PASS: 34 tests in eight files |
| API/web production build | PASS in the final browser runner; normal API-origin build restored after the suite |
| Final production browser suite | PASS: 60 passed (2.9m); six intentional duplicate viewport/link-audit skips |
| Existing shopping/checkout | PASS in final run: browsing, filters, variants, search, bag/wishlist persistence, COD/development payment and private confirmation |
| New homepage UI | PASS: campaign controls, navigation, preview fallback, SSR/live products, menu focus, touch swipe, supplied logo, announcement removal, reference-style occasion geometry and Silver Replica promotion |
| Responsive | PASS in final run: 320, 375, 390, 430, 768, 1024, 1440, 1920px with no page overflow or broken images |
| Visual inspection | PASS: final full-page 1440px desktop and 390px mobile inspected against the attached reference after hero clipping, jewellery crop, target-size and banner contrast corrections |
| Backend/database changes | NONE during homepage redesign; dedicated local DB used only for existing regression tests |
| Core Web Vitals / Docker / OCI runtime | Not measured/run; no performance score or deployment claim |

## Assets and data still needed

The approved screenshot attachment was studied directly; the requested design/reference/tiyas-homepage-approved.png file is absent in this checkout. Restore it for future handoff. Campaigns remain explicitly labelled concept art. Production requires approved product/campaign photography, eight collection assortments/assignments, brand usage rules/vector master and approved policy/contact/social data. Offers/reviews remain hidden until genuine approved data is supplied. Newsletter still reports that no email was sent/saved without a real integration.

See HOMEPAGE_REDESIGN.md for component/section/integration details, responsive and animation choices, fallback approval, asset prompts and validation setup. See STAGE03_VERIFICATION.md and STAGE04_VERIFICATION.md for historical implementation results. No live database writes, new migrations, admin features or unrelated backend development were performed for this redesign.

Final review also verified typed desktop search reaching the existing API dialog, successful homepage link destinations, retained metadata, zero collected page/console errors in the shopping interaction smoke, and genuine mobile touch swiping. The complete browser suite was repeated after corrections. Final screenshots are linked from HOMEPAGE_REDESIGN.md and available in output/playwright/. The normal production build is restored and the temporary PostgreSQL test server is stopped after verification.


## Requested homepage corrections

The user first confirmed removing the announcement strip only, then explicitly requested removal of the separate header collection-links row. That row is now removed; the logo/search/wishlist/cart header remains. Header/footer now use the supplied optimized transparent gold logo. Shop by Occasion follows the reference's image-left, label/arrow-right landscape composition at all eight tested widths, with individual occasion imagery and four/two desktop/mobile columns. The new Silver Replica promotion follows the newly uploaded pale-blush reference without copying its unverified starting price. Discount offers/reviews remain hidden pending real data.

Additional browser assertions verify the supplied logo, absence of announcement markup, retained navigation, all eight side-by-side occasion compositions, correct pearl thumbnail, Silver Replica artwork/link and absence of a fabricated starting price. Detailed occasion/promotion screenshots supplement the full-page desktop/mobile captures. No cart, wishlist, checkout, backend, database or payment logic was modified for these corrections.

Final correction verification: TypeScript, lint, 34 unit tests and both production builds pass. The repeated final production-browser run reports 60 passed / six intentional skips (2.9 minutes). Full-page 1440px desktop and 390px mobile screenshots and detailed occasion/promotion captures were visually inspected after the last crop correction. All eight widths pass overflow, image and side-by-side occasion checks.


## Header collection-row removal - 20 November 2026

Removed the eight-link collection row shown in the user screenshot from the shared Header and removed its unused catalog-config import. The homepage quick collection gallery, mobile-menu collection links and all shopping controls remain intact. The existing browser assertion now expects the header collection row to be absent. This follow-up changes no backend or checkout behavior. Validation results are recorded after the focused header review below.

Header-removal verification: frontend production build (including TypeScript), lint and 34 unit tests pass. Focused Chromium checks pass at 1440px and 390px: header collection row absent, supplied logo visible, search/wishlist/bag controls retained, mobile menu and bag drawer open/close, eight homepage quick collection links preserved, no horizontal overflow. Both header captures were visually reviewed: output/playwright/header-no-collections-{1440,390}.png. This focused run did not require database access; the earlier 60-test full-browser result above remains historical.

OCI bucket setup preparation (21 November 2026): user supplied bucket tiyas-jewel-products, US West (Phoenix), namespace axtcpajgp3yi. Updated only OCI_BUCKET, OCI_REGION=us-phoenix-1 and the namespace-specific S3 endpoint in the ignored local .env; environment validation passes. STORAGE_ADAPTER remains local and both OCI credential fields are unconfigured. Bucket existence/access has not been verified from this environment. IAM compartment/group policy and Customer Secret Key setup remain pending; no image files have been transferred and no live upload qualification is claimed.

### OCI upload code review — 21 November 2026

This later review supersedes the configuration snapshot above: the local environment now selects the OCI adapter and has credential values configured. Credentials were not included in review output. Source and compiled server entry points resolve the same project-root `.env`; `.env.example` is not loaded at runtime. Existing process environment variables retain precedence.

Reviewed the admin multipart client, authorization/upload route, image validation, storage adapter, metadata persistence, proxy configuration and central error handler. The adapter supplies the configured endpoint, region, bucket and credential pair to the S3 client, uses path-style addressing and sends validated WebP bytes with their correct content length. S3 access to an existing bucket does not take a compartment parameter; OCI IAM determines resource access. No request-construction fault explaining the provider's current 404 was identified.

Verification: six focused storage/environment unit tests pass, and the API TypeScript check passes. An ignored diagnostic exercised the real image validator and adapter with mocked SDK transport: the supplied 1254 × 1254 PNG validates and converts to a 425048-byte WebP; configured endpoint/region/bucket/credentials and put/get/delete command construction match. These mocked checks do not qualify live OCI permissions. A separate read-only call through the actual source adapter still returns OCI `NoSuchBucket` (HTTP 404). The previously reported direct write probe also failed at the provider; live upload/read/delete remains unverified.

Diagnostic limitation: unhandled storage exceptions become the generic admin message "An unexpected error occurred" in the central error handler. This obscures the cloud failure in the UI but does not cause OCI's rejection. The earlier bucket-read policy addition was a diagnostic permission alignment, not a verified root-cause fix. Existing local uploads also require object transfer before they can be served by the globally selected OCI adapter. No runtime application code, credentials, database records or bucket contents were changed by this review.

### Database configuration recovery — 21 November 2026

After the requested full `.env.example` to `.env` copy, admin server rendering failed with "Admin information is temporarily unavailable." Both the direct API and the Next.js health proxy reported HTTP 503/database down. The template contained a localhost PostgreSQL URL with placeholder credentials; copying it replaced the previously working runtime database URL. Passing environment schema validation alone did not establish database connectivity.

Recovered only `DATABASE_URL` from the most recent applicable VS Code local-history version of this project's `.env`. Verified the recovered connection with read-only queries before applying it: 16 existing products and one active admin were present. Every other runtime setting, including OCI configuration, was preserved. No migrations, seeds, resets or database writes were performed, and no connection strings or passwords were printed.

Environment validation passed. Reloaded only the identified Tiyas API watcher by rewriting its unchanged entry-file bytes; no application source content was changed. The direct API health endpoint returned HTTP 200/database up after reload. This resolves the database outage caused by the configuration copy; live OCI image upload qualification remains separate and unresolved.

### OCI object access verified — 21 November 2026

The user confirmed the bucket was recreated with the original name, `tiyas-jewel-products`. An authenticated bucket metadata check succeeded while object upload failed. The subsequently supplied saved policy contained only the bucket-read statement; the user was instructed to retain it and add the narrowly scoped object create/read/delete statement for `Default/TiyasStorage` in `DevProject`.

After the user saved the object statement and requested another test, live verification passed against the configured private bucket: uploaded a uniquely named 33380-byte WebP under `products/`, read it back and compared the bytes successfully, then successfully deleted only that temporary object. No existing images or database records were modified. This confirms the configured credentials and effective policy now support the storage adapter's required operations. The missing object permission statement explains the tested upload denial; bucket-read permission alone was insufficient.

This qualification covers direct S3-compatible object upload/read/delete using the application's connection settings. An authenticated admin-portal upload and existing local-image migration were not exercised in this final check. Earlier notes describing live OCI access as unresolved are historical and superseded by this result.


### Homepage Google Maps review links (7 December 2026)

The homepage CMS now accepts a label and Google Maps share link for each selected review. Saving a draft keeps the link private, the admin preview renders the draft, and publishing controls what appears on the storefront. Empty review sections stay hidden. The former Places API fetch and credentials were removed from the application and deployment template. Older CMS documents remain readable. Add new share links for any reviews previously selected through the API. The existing JSON document format needs no migration.

Verification passed for type checks, lint, 129 unit tests and 24 experience integration tests against an isolated PostgreSQL database. A Chromium walkthrough verified URL validation, draft privacy, private preview, publication and removal at 1440px and 390px. The test used a synthetic URL and checked its rendered destination without visiting Google Maps.


Deployed the ARM64 API and web images to the existing `tiyas-jewel-dev` project. Both containers reported healthy. Public HTTPS checks passed for the homepage, admin login, API health and the 66-product catalog. The retired Google review feed returned HTTP 404. BusinessOS and WBS container IDs matched the pre-release snapshot. No homepage content was published on the live database during verification.


### Homepage Google review showcase (7 December 2026)

Customer Reviews now has an editorial layout with review cards, a responsive carousel, overall Google rating and review count, an optional star breakdown, and a link to the Google Maps listing. The CMS supports editing existing Google share links to add the original review, reviewer name, stars, date and an approved uploaded photo. The CMS requires all five star counts to sum to the stated total. The storefront uses published content only. Existing link-only entries remain readable, and no database migration or Google API key is required.

Type checks, lint, 129 unit tests and 24 experience integration tests passed. An isolated Chromium walkthrough verified count validation, editing an existing review, photo upload and rendering, draft privacy, private preview, publication, and carousel navigation. The rendered showcase was inspected at 1440px, 768px and 390px. Test content was used only with the disposable database.


The two native ARM64 containers were deployed to dev.tiyasjewels.com. HTTPS checks passed for the homepage, CMS login, public homepage content, API health and the 66-product catalog. BusinessOS and WBS container IDs matched their pre-release values. The supplied Google link was matched to the Tiyas Jewel Maps listing and the visible 3.7-star rating was verified. The accessible Google view did not expose the review count or individual review entries. No new review content was published to the dev database.


### Google review link selection and count (7 December 2026)

The homepage CMS can save individual review URLs without reviewer information and can save the Google business share URL with a total count by itself. Review details sit behind an optional form section. New selections without details stay pending in the CMS. If only the count is published, the storefront shows the count and listing link when configured. The review card and average stars need their corresponding data. Existing complete and labeled entries remain compatible.

Type checks, lint, 129 unit tests and 24 experience integration tests passed. The browser walkthrough verified saving the sample links and count without entering a reviewer name or average rating, draft privacy, publication, and the pending-card behavior at 1440px and 390px. This change is local. Automatic enrichment is pending a provider with an exact Google review match and public display permissions.


### Instagram Reel player and optional covers (7 December 2026)

The CMS accepts Instagram Reel share links and saves their canonical URLs. Cover uploads are optional. Published homepage cards use the stored cover when available or a branded Play tile. Selecting a card opens the public Instagram embed and keeps the tagged products and the link to Instagram available. The migration allows Reel records without a cover and preserves existing covers.

Type checks, lint, 129 unit tests and 24 experience integration tests passed. The migration was applied on disposable PostgreSQL. Two Playwright checks at 1440px and 390px verified publication without an uploaded cover, lazy iframe loading, the canonical Instagram URL, tagged products and modal dismissal. The Playwright checks used a controlled iframe response. The supplied Reel on Instagram displayed its cover and Play button when checked directly. The release was verified locally.


### Direct Instagram Reel links (7 December 2026)

Homepage Reel cards now open the canonical Instagram Reel URL in the current tab. The storefront modal and iframe were removed. Existing CMS publishing and cover behavior carry forward. This navigation change requires no additional database migration.

Type checks, lint and all 129 unit tests passed. Chromium at 1440px and 390px verified CMS publication and same-tab navigation to the canonical Reel URL with an intercepted Instagram response. The Reel section was inspected at both widths. Verification was local.

Staging release at `dev.tiyasjewels.com`: the ARM64 web image `tiyas-jewel-dev-web:reel-links-LYLuYw` (`sha256:80313ecc810fb42610170b0664b15d74eae96911a58835fbe84159a01096b0a6`) layers only the Reel component and its CSS over the existing review showcase release. The staging API and database still use the existing CMS cover requirement. Rollback uses `tiyas-jewel-dev-web:review-showcase` and the private pre-release Compose environment saved under `release-reel-links-LYLuYw`.

The staging web and API containers are healthy. The homepage, admin login, API health, catalog and public Reel endpoint returned HTTP 200. Both public Reel JavaScript assets matched the deployed image checksums. The first rollout automatically restored the previous web image when verification expected a single generated asset. The corrected check verified both assets on the successful retry. The API and neighboring Docker container IDs matched their pre-release snapshot. Staging returned zero published Reels at verification time, so the click-through evidence comes from the isolated desktop and mobile browser checks above.


### Shared product card redesign (7 December 2026)

The storefront uses the new rounded product card across the homepage, shop, collections, wishlist, product recommendations, bag recommendations and order confirmation. It shows the selected product image, short description, published product star rating and review count, and calculated sale price and badges where available. Buy retains the existing bag flow, size and colour selection is available through Quick View, and the wishlist retains Move to bag. Narrow cards place Buy below pricing. The product card uses the existing catalogue response and requires no schema change.

Type checks, ESLint, production builds and all 129 unit tests passed. A focused Playwright run passed 22 storefront checks across desktop, tablet and mobile with two duplicate breakpoint checks skipped. The final visual polish passed the three card-specific checks at 1440px, 834px and 390px. The desktop, tablet and mobile card captures were inspected. Verification used a disposable database with isolated review fixtures and no staging or production rollout.


### Homepage CMS Reel links (7 December 2026)

Shop Our Reels is edited under Content (CMS) → Homepage. Each entry needs its name and a valid Instagram Reel URL. The first entry enables the homepage section in the draft, and the existing preview and publication controls determine what visitors see. The former standalone editor redirects to the Homepage editor. Published cards open Instagram in the current tab. Links use the existing homepage JSON document, and prior published Reel records remain readable through the legacy feed. This change adds no migration.

Type checks, lint, all 129 unit tests and all 24 experience integration tests passed. Desktop and mobile Playwright checks verified the Homepage-only editor, URL validation, private draft preview, publication, same-tab navigation and removal. The old editor redirect also passed on both widths. Editor screenshots were inspected. Verification was local.


### Product cards and Homepage Reel editor on staging (7 December 2026)

Both updates are live at `dev.tiyasjewels.com` on native ARM64 `cards-home-reels-oQuynK` images. API digest: `sha256:ca5719fe17589cd837070631c391eb09213707a8d787967f907ff388413c5ce9`. Web digest: `sha256:a38f009f101697de7ce1016935d7d7a963002197e6ca18c7043b210f501e406e`. The release updates only the two requested features and uses the existing Prisma schema. No database migration or content publication occurred. For rollback, the private Compose environment from before the release is saved in the release directory. It points to API `review-showcase` and web `reel-links-LYLuYw`.

Both containers reported healthy, the API reported the database up, and the homepage, shop, admin login, catalog, public homepage content and legacy Reel endpoint returned HTTP 200. Public JavaScript for both changes matched the running web image. The deployed API image accepted a two-field Reel, canonicalized its URL and rejected invalid and duplicate links in an isolated check. Chromium showed the redesigned live cards, opened Quick View, and found 12 cards and the Buy controls with no viewport overflow at 390px. Admin authentication protected the old Reel URL. The signed-in editor and publication flow were verified in the earlier isolated browser checks. Staging had no published Reels during verification. Neighboring Docker containers matched their pre-release IDs.


### Google-hosted homepage review photos (7 December 2026)

The Homepage Customer Reviews editor accepts an optional HTTPS Google profile photo URL in place of the file upload. Published cards request the image directly from Google and display reviewer initials when it is missing or fails to load. Existing reviews with local photos can still render. The update uses the existing CMS document format and adds no migration.

Type checks, lint, both production builds, 129 unit tests and 24 experience integration tests passed. Focused desktop and mobile Chromium checks passed for Google URL validation, photo preview, draft privacy, publication and fallback initials. The editor and card captures were inspected. The supplied example returned HTTP 200 with a PNG image. Verification was local.


### Instagram Reel covers from public metadata (7 December 2026)

Homepage Reel cards use the cover from public Instagram metadata. The resolver checks Open Graph image fields before `twitter:image`, accepts images on Instagram or Meta media hosts and caches the result for 15 minutes. Covers load directly from the media host. The Play tile is available when metadata or the image is unavailable. The CMS still uses the Reel name and link, and the card opens the Reel in the same tab.

Type checks, lint, both production builds and 132 unit tests passed. The isolated desktop and mobile CMS publication checks passed. Separate desktop and mobile checks loaded and rendered the real cover of the supplied Reel, and the staging host independently returned HTTP 200 for its public metadata page and cover JPEG. The staging application was not redeployed.


### Homepage media updates on staging (7 December 2026)

The Google reviewer photo URL field and Instagram metadata covers are live at `dev.tiyasjewels.com`. The ARM64 release uses API image `home-media-jdB1dF` (`sha256:27d4463e28b2381f8e5c06ecdba61bf22fcda15a858de382bb0654c303f80d09`) and web image `home-media-jdB1dF` (`sha256:f7d8695eec458d1ced70fef072a8f19ce835f26c78051277c0652ed41314a77a`). It preserves the existing staging review fields and Prisma schema. The previous Compose environment is stored privately in the release directory and points to the `cards-home-reels-oQuynK` images.

Both containers reported healthy, the homepage and public API routes returned HTTP 200, and both public JavaScript assets matched the web image. The API image accepted Google-hosted review photo URLs, rejected a lookalike domain and accepted earlier review and Reel payloads. Chromium confirmed that all three existing published Reels load their Instagram covers and retain direct Reel links at 1440px and 390px. Staging had zero published Google review cards. The Google photo editor workflow was exercised on an isolated database; no sample reviews or CMS changes were published to staging. Neighboring container IDs matched the pre-release snapshot.


### Product card Add to Bag and unrated display (7 December 2026)

Shared product cards show Add to Bag as a burgundy pill with an outlined bag icon. The button sits beside the price on wider cards and below it on narrow cards. Products with no published reviews show five outlined stars and Not yet rated. Rated products show their published average and review count. The existing option selection and wishlist actions are available.

The production build, workspace type checks and 132 unit tests passed. Twelve Playwright checks covered the homepage, collections, wishlist and shared product card across desktop, tablet and mobile. The final styling and unrated wording passed six focused Playwright checks across the same devices, and the desktop and mobile captures were inspected. Verification was local.


### Storefront Shop by Our Reels redesign (7 December 2026)

The homepage Reel carousel uses the supplied visual reference with an editorial heading, silk and floral accents, portrait covers, a gold-trimmed Instagram link and five cards across on desktop. The carousel adapts for smaller screens and supports swiping, keyboard navigation, arrows and pagination. Cards use the published Reel title and available Instagram cover metadata, open the Reel directly and show a duration when Instagram exposes it. The CMS name and link fields are sufficient to publish a Reel.

Workspace type checks, lint, both production builds and all 132 unit tests passed. Four focused desktop and mobile Playwright checks covered CMS publication and carousel behavior. Two final desktop and mobile carousel checks passed after the artwork refinements, and the 1440 px and 390 px screenshots were inspected. Browser fixtures used an isolated database. Verification was local and staging remains on the previous release.


### Centered homepage Reel cards (7 December 2026)

The Reel carousel centers cards when they fit within one row. Longer rows start at the first card and retain the existing carousel navigation. Workspace type checks, lint, both production builds and four focused desktop and mobile Playwright checks passed on an isolated database. Desktop and mobile screenshots confirmed the centered single-card layout. Verification was local.


### Compact homepage collection showcases (7 December 2026)

Homepage collection showcases use compact product cards, a narrower campaign banner on wide screens and less spacing between rows. Each showcase can load up to four products, shows three at once on desktop and two on smaller screens, and uses the existing catalogue fallback when a collection has no assigned products. Homepage shopping rails put previous and next buttons beside View all above the cards. View all opens the relevant collection or catalogue listing. Existing collection matching and mobile swipe behavior are available.

Workspace type checks, lint, both production builds and all 132 unit tests passed. The homepage Playwright suite passed 14 checks, with four project-specific skips. The suite covered three desktop cards, top-right toolbar alignment, paging, catalogue links, mobile swipe and eight responsive widths. The CMS-rendered collection and arrivals rails passed local browser checks at 1440 px, 834 px and 390 px using a schema-valid CMS fixture. Screenshots were inspected at all three widths. Verification was local.


### Storefront newsletter section removal (7 December 2026)

Removed Get Jewellery Updates & Exclusive Offers from the storefront homepage and collection listings. The homepage CMS omits the retired block when opening an older draft, and published homepage snapshots with the block continue to load without showing it. The existing CMS input schema accepts older snapshots.

Workspace type checks, lint, the storefront production build and 132 unit tests passed. Both isolated homepage Playwright checks passed. Local Chromium checks also verified the default homepage, an older published CMS fixture and a collection listing at 1440 px and 390 px. The desktop and mobile footer area was visually inspected.


### Storefront shopping bag drawer redesign (7 December 2026)

The shopping bag drawer follows the supplied ivory-and-burgundy reference with a branded header, portrait item images, quantity and removal controls, Move to Wishlist, an itemized order summary, and the checkout and bag links. The drawer uses the existing cart quote and indicates that the delivery PIN, shipping charges and applicable tax are confirmed at checkout. Moving an item stores the wishlist and bag changes together. A full wishlist keeps the item in the bag and displays an error.

Workspace type checks, lint, the storefront production build and all 132 unit tests passed. Eighteen focused Playwright checks passed across desktop, tablet and mobile on a disposable database. Separate Chromium checks verified the drawer position, images, quantity changes and dismissal at 1440 px, 834 px, 390 px and 320 px, plus full-wishlist handling. Desktop, tablet and mobile captures were inspected. Verification was local.


### Whole catalog cards and storefront skeletons (7 December 2026)

Shop and collection grids fit three complete cards across on narrow phones and four at 560�767 px. Larger layouts fill the available content width with flexible columns. Product rails reserve whole-card slots in CSS before hydration and snap to complete cards when paging or swiping. Campaign panels appear below the product grid so they do not interrupt a row. Grid and list placeholders follow the corresponding catalog layout.

The homepage, catalog, shopping bag, checkout and private order views have layout-matched skeletons. Product-card links show a detail skeleton during slow navigation, while missing products continue to return HTTP 404 on direct requests. Loading placeholders respect reduced-motion preferences.

Workspace type checks, lint, the storefront production build and 132 unit tests passed. The broader isolated Playwright run passed 20 tests with four project-specific skips, and the final reduced-motion build passed eight focused tests with four skips. Responsive catalog coverage ran from 320 px to 1920 px. Additional Chromium checks verified complete homepage cards before and after paging, delayed product navigation with reduced motion, and delayed homepage, bag and checkout responses. Mobile catalog and skeleton captures were inspected. Verification was local.


### Staging storefront and CMS release (7 December 2026)

Deployed the pending Tiyas Jewel workspace updates to dev.tiyasjewels.com in the existing isolated Docker Compose project. Native ARM64 release storefront-20261207-d7btps uses API image sha256:c46ea805632284bb2d4e641724eb0caf314aa7c36798dc8deb9ddca4497ae29b and web image sha256:5a663a9ef2ba89a29d3c4660d3dc095b9f1d35767db683f48785b86940f6dce3. The 374-file source archive matched the verified release manifest. The private pre-release Compose environment under release-storefront-20261207-d7btps points to the previous home-media-jdB1dF images.

Applied 20261207002000_reel_optional_poster after verifying a private schema-only backup of the empty Reel table. Verified migration completion and preserved counts of 67 products, seven orders and one admin. The public catalog returned 66 published products. Both services are healthy and the existing BusinessOS and WBS container identities matched the pre-cutover snapshot. Both neighboring public domains returned HTTP 200.

Twenty-four isolated experience integration tests passed. Staging browser checks verified the responsive catalog and matching placeholders at 390, 834 and 1440 px, the redesigned homepage Reels and newsletter removal, and the bag drawer with a real catalog selection using browser-local state. Checkout and View Bag links and the local wishlist action were checked without placing an order. The public homepage CMS payload and admin login responded successfully and the protected CMS API returned HTTP 401 for an unauthenticated request. Signed-in CMS publication was not exercised on staging.


### Homepage carousels, badges and loading polish (7 December 2026)

New Arrivals fits five complete cards at 1024�1599 px on both the default and CMS homepages. Jewellery in Motion fits four Reel cards from 768�1599 px and three on phones, using the published inventory. Wider desktop screens can fit six arrivals and five Reels. Header counters use centred tabular numerals and the bag displays 99+ visually for larger counts while keeping the exact count in its accessible label.

Homepage sections animate once as they enter the viewport, including CMS sections and streamed data. The homepage shell, arrivals, collection showcases, Shop by Type and Reels use layout-matched loading skeletons. Homepage photos use a shimmer while their images load. Reduced-motion preferences keep content visible with static placeholders.

Workspace type checks, lint, the production web build and all 132 unit tests passed. Local Chromium checked both homepage variants at 320, 390, 1366, 1440 and 1680 px, including complete cards, badges, delayed section and image loading, and reduced motion. Laptop and mobile previews were visually inspected. The eight-width homepage regression and both Reel carousel Playwright checks passed against disposable PostgreSQL. Verification was local.

### Homepage scroll reveal correction (7 December 2026)

Homepage sections below the first viewport now rise into place and fade in on first entry, with 30 px of movement on phones and up to 58 px on desktop. The default and CMS homepages both include sections that finish loading after the first render. Content already on screen appears immediately, and reduced-motion preferences bypass the reveal.

Workspace type checks, lint, the production web build and all 132 unit tests passed. Local Chromium measured the transform and opacity before, during and after scroll reveals at 320, 390, 1366 and 1440 px and checked delayed CMS sections, repeat scrolling and reduced motion. Verification was local.

### Three complete homepage product cards on mobile (7 December 2026)

New Arrivals and the collection showcases fit three complete product cards per row below 768 px on both the default and CMS homepages. The cards use the catalog's mobile gutters and compact styling. The initial and streamed placeholders reserve the same three slots, and carousel paging settles on whole cards.

Workspace type checks, lint, the production web build and all 132 unit tests passed. Four targeted Playwright checks passed against disposable PostgreSQL, with two duplicate project runs skipped. Local Chromium matched homepage and catalog card dimensions at 320 and 390 px and verified three complete placeholders with a delayed CMS response. Verification was local.

### Shared DM Sans typography and emphasis (7 December 2026)

Storefront and CMS pages use the existing locally hosted DM Sans family for headings, body copy and controls. The remaining product detail, bag drawer, review, Reel and error-screen font overrides now use DM Sans. Major headings use semibold weights. Key prices, totals and purchase actions use bold weights, and descriptions and supporting copy retain their regular weight.

Workspace type checks, lint, the production web build and all 132 unit tests passed. Nine storefront Playwright checks passed during the typeface update against disposable PostgreSQL. The final build passed four responsive Playwright checks, including the eight-width homepage check, with two duplicate project runs skipped. A Chromium fixture checked the loaded font, heading weights, bold prices and drawer totals at 320, 390 and 1366 px, including the storefront, populated homepage reviews and Reels, and admin sign-in. Verification was local.

### Staging homepage and typography release (7 December 2026)

Deployed web release `storefront-20261207-a4292e2` to `dev.tiyasjewels.com` from revision `a4292e2`. The Oracle VM verified all 375 source files and built the native ARM64 image `sha256:8795062ef9e621d804a5b96757df83e76a0eb42d3a8f0d8c7141f26c2f9d4721`. The candidate passed checks for the homepage, catalog, product details and admin sign-in. The cutover replaced the Tiyas web container and verified the existing API and neighboring container identities. Both Tiyas services are healthy. The private `runtime.pre-release.env` in `release-storefront-20261207-a4292e2` records the rollback image.

Live Chromium at 390 and 1366 px verified three and five whole New Arrivals cards respectively, three whole cards in each of four collection showcases, the three published Reels, scroll translation and DM Sans with semibold headings and bold prices. Product detail, the bag drawer and admin sign-in passed. The public catalog returned 66 published products, and unauthenticated access to protected CMS content returned HTTP 401.
