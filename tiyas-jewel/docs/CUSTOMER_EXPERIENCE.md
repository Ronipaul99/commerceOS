# Customer experience implementation

Implemented from [the approved plan](CUSTOMER_EXPERIENCE_IMPLEMENTATION_PLAN.md). This document describes application behavior and release requirements; it does not claim live SMTP, OCI, Razorpay, CDN or ARM64 qualification.

## Delivered behavior

- The product page links to ratings and reviews. The private confirmation page lets the buyer review each purchased piece once an admin marks the order **Completed**. Only published reviews contribute to product and card ratings.
- Store feedback uses the email-verified form at `/happy-customers#write-store-review`. The customer stories page has separate feedback filters and paginated consented stories. The homepage review section displays selected Google reviews and the listing rating entered in the CMS, with links to the original Google Maps content.
- Homepage review photos accept an optional HTTPS Google profile image URL, such as a `lh3.googleusercontent.com/a-/…` URL. The storefront loads the image from Google and displays the reviewer’s initials if it is unavailable. Previously published uploads remain readable.
- Administration: OWNER/ADMIN moderation and stories at `/admin/reviews`; coupon list/create/edit at `/admin/coupons`; Reel editing under **Content (CMS) → Homepage → Shop Our Reels**. Existing sessions, CSRF checks, action overlay and responsive shell are reused. CONTENT_MANAGER can edit homepage content, including Reel links, under the existing permissions.
- Checkout: when `COUPONS_ENABLED=true`, the order column displays a coupon field on first render. Enter a delivery PIN before applying a code. Order confirmations, receipts and admin totals retain the backend-calculated discount.
- Reels: each homepage Reel needs a name and a public Instagram Reel URL. The homepage draft, preview and publication workflow controls storefront visibility. Each published card opens its Reel on Instagram in the current tab.
- Images: WebP master plus non-upscaled 160/320/480/640/960/1440/1920-width renditions, responsive source selection, ownership-scoped deduplication and reference-safe deletion. Original image URLs remain usable.

## Product tags and homepage navigation

Create or edit a product and enter up to 20 comma-separated tags. Product JSON import and export support a `tags` array. Tags are lowercase slugs. Spaces become hyphens and duplicates are removed. Older imports and API updates may omit tags to preserve existing values. Save an empty list to clear them.

- **Shop by Category** matches exact collection membership or a tag with the collection slug, such as `premium-kundan`.
- **Shop by Occasion** matches `bridal`, `festive`, `everyday`, `party`, `gifting`, `wedding`, `office` or `traditional`. An occasion card can target a different tag using its CMS link, such as `/shop?tag=wedding-guest`.
- **Shop by Type** lists the active jewellery categories. These links filter by the selected product category.

Existing product tags start empty. Assign an occasion tag to each appropriate product. Collection membership and product categories continue to work with existing assignments.

The schema uses one `CustomerReview` table with explicit PRODUCT/STORE subject keys rather than two otherwise identical review tables. Constraints, verification grants, queries and aggregates keep the subjects separate. Customer stories currently have one optional cover image each; anonymous media submission and automatic feedback invitation emails remain deferred.

Homepage Reel links use `og:image`, with `og:image:secure_url` and `twitter:image` as fallbacks, from the public Instagram page. The storefront caches the cover lookup for 15 minutes and shows the Play tile when the cover cannot load. Earlier homepage documents can still render published Reel records and their uploaded covers through the legacy feed. The first edit of an older Reel list saves the selected names and links in the existing homepage content document.

## Security and lifecycle

Product reviews qualify once the admin marks an accepted order **Completed**, for both COD and online orders. The private confirmation link authenticates the order. Fastify verifies that the selected product and variant belong to that order and records the review as a verified purchase pending moderation. Customers can submit one review per product under their order email. An identical retry returns the original submission.

The optional email flow for product reviews and general store feedback uses codes that expire after ten minutes, permit five attempts and have a sixty-second resend cooldown. Email submission grants are short-lived, subject-bound and single-use. Public responses omit email, identity hashes, order associations and consent evidence.

Real verification email requires `REVIEWS_ENABLED=true`, a private `REVIEW_OTP_SECRET` and working `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD` and `SMTP_FROM` settings. Set `SMTP_PORT` and `SMTP_SECURE` to match the mail service and restart Fastify. The storefront displays a submission availability message while mail setup is incomplete.

With background processing enabled, verification challenges expired for more than 24 hours are removed in bounded batches. Review/story retention and consent withdrawal require the owner's policy: unpublish first and remove references before deleting media. Customer portraits remain `no-store`. The mixed legacy upload route uses `private, no-store`. The opt-in CDN gateway serves content-hashed public product/CMS media with bounded browser and edge TTLs and publication revocation. See the [CDN activation runbook](CDN_ACTIVATION_RUNBOOK.md). No one-year immutable policy is applied to revocable content.

Public catalog, CMS and review responses keep the existing fresh reads so edits and unpublishing take effect on the next request. Shared response caching is deferred until publication and removal can invalidate it reliably.

Coupons use integer paise, percentage basis points and deterministic line allocation. Eligibility, dates, payment method, scopes and usage limits are rechecked under database locks with stock placement. Pending online attempts reserve usage; verified capture redeems once; failure/expiry releases it. COD redeems on accepted placement. Late capture after released reservations is marked paid but unaccepted and `needsReview`, without silently consuming stock or coupon capacity. Per-email limits are guest-email limits, not strong identity verification. Disabling new coupon application does not stop reconciliation of persisted discounted orders.

Uploads validate actual content and dimensions. The configured storage adapter holds images and reel posters. PostgreSQL stores reel links and catalog associations. Deduplication shares immutable bytes only within one uploader's ownership scope; separate asset records retain independent permissions. Deleting one reference cannot remove another asset's bytes. Simultaneous first uploads can still produce separate safe copies; maintenance reports these rather than merging ownership automatically.

## Configuration and rollout

1. Back up the target PostgreSQL database and verify the restore procedure before applying migrations. Confirm the target belongs to this store. Do not reset or seed a shared/store database.
2. Build shared contracts and generate Prisma: `npm.cmd run db:generate` and `npm.cmd run build:shared`.
3. Apply the additive migrations with `npm.cmd run db:migrate`. The new migrations are `20261122090000_customer_experience`, `20261122091000_image_deduplication` and `20261122092000_image_alias_guard`. They preserve existing products/orders and replace the old zero-discount-only money constraint.
4. Configure `REVIEWS_ENABLED`, `COUPONS_ENABLED` and `REELS_ENABLED` independently. They default to false. Homepage Google Maps links are controlled by the published CMS section. Set `REVIEWS_ENABLED=true` for private-order product reviews. To additionally enable email verification, set a separate random `REVIEW_OTP_SECRET` of at least 32 characters and configure the SMTP sender. Keep secrets in `.env` or secret storage.
5. In **Content (CMS) → Homepage → Shop Our Reels**, select **Add reel**, enter its name and public Instagram Reel link, then use the homepage **Preview** or **Publish Changes** action.
6. Optionally set `SITE_PUBLIC_URL` to the real HTTPS storefront origin before building web. Without an approved origin, the sitemap is empty and no guessed production hostname is emitted. Existing preview `noindex` remains in place.
7. Approve actual coupon terms/tax/shipping policy, SMTP delivery, genuine feedback/consent and Instagram Reel links before enabling each feature. No example reviews, discounts or reels are inserted into the store by migrations.
8. Older CMS snapshots receive empty-hidden review/reel section slots before newsletter when those kinds are absent. Explicitly disabled sections remain disabled. Normal CMS preview, draft/publish and curated record selection still apply; no automatic CMS publication occurs.

Rollback disables the relevant switch and retains new tables, discounted orders and immutable media. Do not deploy an older zero-discount-only checkout implementation over discounted orders. Original image paths remain the fallback if rendition generation is stopped. CDN activation is separate. See [CDN_ACTIVATION_RUNBOOK.md](CDN_ACTIVATION_RUNBOOK.md).

## API map

All JSON endpoints use `/api/v1` and shared Zod contracts.

| Endpoint                                                      | Behavior                                        |
| ------------------------------------------------------------- | ----------------------------------------------- |
| `GET /experience/settings`                                    | Public switches, including `orderReviews` for private-order reviews and `reviews` for email verification |
| `POST /orders/reviews`                                         | Verified product review using the private order token and the purchased product and variant |
| `POST /reviews/challenges`, `POST /reviews/challenges/verify` | Guest email code and subject-bound grant        |
| `GET/POST /products/:slug/reviews`                            | Published product feedback / pending submission |
| `GET/POST /store-reviews`                                     | Separate store feedback / pending submission    |
| `GET /customer-stories`                                       | Published consented stories, bounded pagination |
| `GET /reels`                                                  | Earlier published Reel records                  |
| Existing checkout quote/place endpoints                       | Optional coupon context; server prices only     |
| `/admin/reviews`, `/admin/customer-stories`                   | Protected moderation and story management       |
| `/admin/coupons`                                              | Protected list, create and version-checked edit |
| `/admin/content?tab=homepage&section=reels`                    | Homepage Reel editor and publication controls   |

Existing `/images/uploads/:uuid.webp?width=...` checks visibility before resolving a rendition; arbitrary transformations and remote URL ingestion are not supported.

## Media maintenance

`npm.cmd run media:images` reports missing renditions, duplicate source groups and aged unreferenced metadata without deleting anything. To backfill, use `npm.cmd run media:images -- --apply --confirm=HOST/DATABASE` only after checking the selected database and taking a backup. Processing is sequential in batches of 25, restartable and retains original masters. The confirmation is a hostname/database label, never a credential. The report does not authorize deletion. Automated aged-object deletion and retention-policy decisions remain deferred; OCI lifecycle policies must not age-delete the product prefix.

## Verification and release limits

The implementation is tested using an explicitly dedicated local PostgreSQL database, test SMTP transport, development payment adapter and local object storage. Browser fixtures use `@example.test` identities and are not real testimonials. Tests cover moderation/privacy/roles, OTP retries, money allocation, last-use coupon races, payment expiry/capture/idempotency, stock regressions, upload visibility, deduplication and deletion safeguards.

Set `E2E_DATABASE_URL` to a migrated and seeded local `tiyas_customer_experience_*` database, then run `npm.cmd run test:e2e:experience`. The runner starts temporary loopback servers and uses a test email transport, local image storage and test fixtures. Final check counts, screenshots and remaining qualifications are recorded in [IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

Local measurements do not prove field Core Web Vitals or India-edge performance. Live SMTP delivery, OCI image delivery, real Razorpay qualification, ARM64 deployment, consent/retention policy, owner-approved coupon terms and CDN deployment remain explicit release dependencies.
