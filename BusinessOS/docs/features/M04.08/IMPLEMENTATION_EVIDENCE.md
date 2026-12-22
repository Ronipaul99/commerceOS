# M04.08 · Implementation evidence

23 December 2026 · CRM-003 / G-04 · B12 / PROD-034 · [Design](DESIGN.md) · [Verification](VERIFICATION.md)

## Review map

| Area | Files and behavior |
|---|---|
| Data | [Migration 38](../../../packages/database/fixtures/migrations/20261223000400_quotations/migration.sql), [schema](../../../packages/database/fixtures/schema.prisma), [rehearsal manifest](../../../infra/release/m02-migration-rehearsal.json). Quotations point to tenant/branch scoped customer and primary pickup location. Immutable revisions, lines and actions preserve the original price, actor, exact accepted terms and unique conversion command. No historical rewrite. |
| Domain | [Service](../../../apps/api/src/quotations/service.ts), [input](../../../apps/api/src/quotations/model.ts), [pricing](../../../apps/api/src/pricing/service.ts). Only server-selected active stock items. Quantity precision must satisfy both stock and pricing. Half-even INR calculations stay in pricing. A new transaction-aware pricing method uses the existing policy and locks. Missing tax treatment leaves a provisional subtotal and blocks final acceptance. No new tax policy. |
| Contract | [Controller](../../../apps/api/src/quotations/controller.ts), apps/api/src/http/transport.ts, [OpenAPI](../../../packages/api-contracts/openapi.json), packages/{api-contracts,api-client}/src/index.ts. Seven typed operations. Workspace, CSRF, idempotency and version headers. Tenant derived from authentication. Closed request fields. Original profile ID stays intact and canonical customer is resolved on read and conversion. |
| Events | [Verifier](../../../apps/api/src/quotations/verification.ts), apps/api/src/{inventory/verification,imports/worker}.ts. Same-transaction audit and crm.quotation_changed v1. Payload is quotation ID, action and revision. Leased, signed BullMQ delivery verifies event, action, revision and causation. Inbox replay cannot execute an order. |
| Enablement | apps/api/src/workspaces/{feature,synthetic}.ts, scripts/local/session.mjs and tests/workspaces/fixture.mjs. Requires explicit quotation policy plus customer, pricing and inventory dependencies. Existing owner access only. No stage or production enablement. |
| UX | [Quotations](../../../apps/business-web/app/%28owner-auth%29/workspaces/quotations/quotations.tsx), [editor](../../../apps/business-web/app/%28owner-auth%29/workspaces/quotations/editor.tsx), route page, workspace layout and navigation/{map,context,shell,workflows}. Sell → Quotations. Existing customer lookup, line editor, validity, optional deposit request, tax and pickup breakdown, explicit acceptance, revision history and handoff receipt. Next open enquiry shown when authorized. |
| Tests | [Upgrade](../../../tests/quotations/migration.test.mjs), [fixture](../../../tests/quotations/fixture.mjs), [domain and integration](../../../tests/quotations/native.test.mjs), [browser](../../../tests/quotations/browser.test.mjs). Fictional Tenant A/B only. |

## Conversion boundary

The owner records the customer's acceptance of the displayed revision. Revision resets acceptance. On conversion the service locks the workspace, quotation and stock variants, checks active pickup location and current customer, reconstructs available inventory including holds and allocations, and calls pricing under the same transaction. Any changed price identity, line, unit, policy, tax or total requires a revision. No override. The final validity check uses the database clock.

One immutable CONVERT action stores a CREATE_ORDER_DRAFT instruction with command ID, accepted revision, actor, original and canonical customer, branch, location, source, channel, terms and check time. The application reports **order creation pending**. This completes the M04.08 command producer. No order aggregate, payment, outbound delivery, PDF, confirmation, stock allocation or movement is introduced. Several unconfirmed commands can reference the same stock. M05 must deduplicate command IDs, recheck current authority, validity, pricing and inventory and allocate atomically before confirmation. End-to-end oversell prevention at confirmation remains unverified until that consumer exists.

The ordinary local launcher configures no tax treatment. It supports provisional drafts. The test harness injects the existing explicit sample pricing treatment to exercise acceptance and conversion. No amount is collected, and the sample treatment has no statutory meaning.

## Rollback and recovery

Disable quotation writes in synthetic policy and turn off BUSINESSOS_QUOTATIONS_FIXTURE_UI. Preserve any unprocessed command IDs. Drain or reconcile leased quotation verification jobs before removing the worker. Compare tenant, quotation, revision, command, event and inbox IDs. Only retry the original idempotency key after uncertain responses. Never recreate commands from event notifications. Monitor stale prices, insufficient stock, 409/503 rate, lock waits and verification lag.

Revert the M04.08 route, client, policy, service and worker wiring together. Keep the additive migration, history, commands and keys. Restore matched database and key snapshots in isolation and verify counts, command uniqueness and scope before re-enabling. No destructive downgrade. No new dependency or ADR.
