# M03.04 · Implementation evidence

[Approved revision](DESIGN.md) · [Approval record](APPROVAL.md) · [Verification](VERIFICATION.md)

Implemented against feature/M03 at 709a934 and the existing local M03.01–03 changes. PRC-001/002, B02 and PROD-034 cover the synthetic Owner workflow. G-06, G-17, G-03 and RG2 remain limited to their previously permitted scope. No live policy or provider was introduced.

| Area | Implementation and scope |
| --- | --- |
| PRC-001 effective price | [Schedule service](../../../apps/api/src/pricing/schedules.ts) uses the list revision, collision checks and retained interval segments. A blank UI start sends NOW for a single database timestamp. Explicit dates use UTC. An absent list has virtual revision 1. A replacement keeps its previous cost reference unless an authorized user supplies a new cost or explicitly marks it unknown. |
| PRC-001 data | [Migration](../../../packages/database/fixtures/migrations/20261214000300_pricing/migration.sql) and [Prisma schema](../../../packages/database/fixtures/schema.prisma) add versioned policies, branch/channel lists, immutable prices, cost snapshots and command receipts. PostgreSQL constraints protect tenant relationships. Expand the existing audit resource and domain allowlists. No fixture prices or tax rules are seeded by the migration. |
| PRC-002 money and discount | [Inputs](../../../apps/api/src/pricing/input.ts) and [evaluator](../../../apps/api/src/pricing/evaluator.ts) handle decimal strings and bigint ratios, half-even ties, percentage or fixed adjustments, line/order exclusivity, largest-remainder allocation and exact per-actor caps. An injected synthetic response tests tax display and reconciliation. No treatment means null tax and payable values. |
| Preview and override | [Service](../../../apps/api/src/pricing/service.ts) checks verified Owner authority, elevation and pricing capabilities. It resolves specific branch + channel, branch, channel, then workspace. A proof binds the actor, normalized input, selected revisions and computed result. A separate audited override changes the preview only. Transactional reprice reloads current authority, price, policy and override. Missing treatment prevents a final snapshot. |
| REST | [Controller](../../../apps/api/src/pricing/controller.ts), [OpenAPI](../../../packages/api-contracts/openapi.json) and [generated client](../../../packages/api-client/src/index.ts) provide getPriceSchedule, savePriceSchedule, getPriceHistory, previewPrice and overridePrice. Writes use CSRF, context and replay checks. Preview has no persistence. Signed scope-bound cursors paginate history. |
| Authorization and audit | [Workspace binding](../../../apps/api/src/workspaces/feature.ts) requires synthetic product, branch and audit composition and a dedicated key. The [request guard](../../../apps/api/src/http/scoped.ts) recognizes the exact previewInput.branchId target solely for the annotated override. The authenticated workspace supplies tenant and membership. Pricing validates active branch membership in the allowed set. Existing cashier and stock grants are unchanged. [Audit capture](../../../apps/api/src/audit-history/capture.ts) exposes version changes only. Reasons, original and replacement values stay in restricted evidence. |
| Owner experience | [Editor](../../../apps/business-web/app/(owner-auth)/workspaces/products/pricing.tsx), [quote panel](../../../apps/business-web/app/(owner-auth)/workspaces/products/quote.tsx) and [formatting](../../../apps/business-web/app/(owner-auth)/workspaces/products/price-format.ts) sit within saved Products. A price change does not submit the product form. The screen previews one selected variant. The server supports up to 50 distinct lines. Existing typography, tokens, keyboard controls and sidebar are preserved. |
| Downstream | There is no order, stock, invoice, payment, public storefront, queue or outbox mutation here. Future M05 callers must hold the same transaction through the order snapshot write and consume any override only for the authorized order. |

## Demonstration

Use the synthetic pricing setup in [the fixture](../../../tests/pricing/fixture.mjs) with the Owner, workspace, taxonomy, products and pricing fixture flags enabled. The pricing UI flag is BUSINESSOS_PRICING_FIXTURE_UI. It is off by default. The stage composition rejects pricing.

1. Open Products → Clay bowl. Choose Small. Enter 5.01 in the two-decimal synthetic currency, choose tax added to price and record a reason. Confirm and inspect history.
2. Preview two units with a fixed 0.02 discount. The merchandise subtotal is 10.00. The synthetic adapter returns a fixed two minor units for this fixture, producing 10.02 payable. This value has no statutory meaning.
3. Remove the discount and preview again. Use the separate override control with its reason to replace the unit amount with 4.50. Observe 9.02 payable. Catalog price remains 5.01.
4. Concurrent edits require a refresh and review. On uncertain delivery retry the identical command with the same key. Never resubmit an old quote as a new accepted amount.

## Rollback and operational limits

Disable the pricing UI and remove the optional pricing fixture binding. Stop new pricing writes before restoring the earlier application images. Preserve all additive tables, constraints, actor receipts, audit records and historical price IDs. Do not reverse prior migrations. Restore an isolated backup, verify policy references and receipt counts, then reconcile prices and review any missing audit evidence before roll-forward. Prior software must be checked for handling the two new audit actions before rollback. No production rollback was performed.

Use the existing redacted request telemetry for latency, denials, version conflicts and failed writes. Review repeated overrides under restricted access. List-wide revision locking can increase contention across variants on a shared list. Production capacity, restore, tax treatment, valuation, policy administration and live currency eligibility remain outside this synthetic decision. A separate financial/security review and human approval are required before merge.
