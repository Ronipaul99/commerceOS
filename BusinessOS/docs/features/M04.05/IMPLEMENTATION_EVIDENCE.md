# M04.05 · Customer profiles and addresses
23 December 2026 · CRM-001 · B12 · PROD-034 · synthetic Tenant A/B

[Design](DESIGN.md) · [Verification](VERIFICATION.md) · [Requested prompt](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.05.md)

| Area | Changed files | Behavior and limits |
|---|---|---|
| Database | packages/database/fixtures/schema.prisma and migrations/20261223000100_customers/migration.sql, infra/release/m02-migration-rehearsal.json | Five additive tables. Current profile with sealed contact and address rows. Append-only actor evidence and private access audit. No rewrite of imports, stock, currency or existing identities. |
| Domain | apps/api/src/customers/model.ts, service.ts | Only an active verified owner in an enabled tenant can search active branches. Name prefix and exact phone/email use tenant-specific HMAC. Up to 6 contacts, 6 addresses and 12 tags. No contact required. Each opt-in needs evidence. Edits append permission snapshots and optional interaction notes. Changed contact values reset consent in the editor. |
| HTTP | apps/api/src/customers/controller.ts, http/transport.ts, workspaces/feature.ts and synthetic.ts | Nine customer routes. Explicit elevation for contact search, reveal, export and changes. Masked summary, hidden private notes and standard session, context, CSRF, idempotency and version checks. Exports are individual JSON downloads with confirmation and committed audit. |
| Contract | packages/api-contracts/openapi.json, packages/api-contracts/src/index.ts, packages/api-client/src/index.ts | Typed options, paged search, detail, paged history, selection, reveal, export, create and update. All under /api/v1/customers. Search uses the POST body. |
| Event | apps/api/src/customers/verification.ts, imports/worker.ts, inventory/verification.ts | crm.customer_changed v1 carries customer ID and action only. Existing signed worker verifies tenant, branch, version, action and correlation against the ledger before inbox completion. |
| Business web | apps/business-web/app/(owner-auth)/workspaces/customers/{page.tsx,directory.tsx,editor.tsx,customers.module.css}, layout.tsx and navigation/{map.ts,context.tsx,shell.tsx,workflows.tsx} | Sell → Customers. Search or choose anonymous, create or edit, review masked timeline and purchase count, explicitly reveal private fields or download. Reuses shared panels, tokens, shell and form patterns. Context changes discard data. Unknown save outcome freezes edits and supports same-key retry. |
| Fixtures | scripts/local/session.mjs, tests/workspaces/fixture.mjs and tests/customers/{migration,native,browser}.test.mjs | Local policy, flag and verification worker. Browser and database fixtures use the existing local branch mirror. Staging composition excludes Customers. |

## Acceptance boundary
A known shopper has a stable UUID within one branch. Selection validates the reference under the current authority. For anonymous selection only the active branch and a null customer ID are needed. No shopper credentials or profile are created. The authenticated owner operates the directory. No new cashier grant is assumed.

The internal linkPurchase command accepts a completed purchase reference from a trusted caller only. CRM2 supplies a synthetic source with the same tenant and branch and verifies one lifetime occurrence on replay. No public purchase endpoint exists. The source remains responsible for proving the sale. Live checkout, invoice rules, a sales adapter and transaction totals are outside this item. No automatic deduplication or merge. The denied merge test exercises absence of the route. No conversion, scheduled follow-up, outbound message, imported identity migration or permission expansion.

## Risks and rollback
- Synthetic only. Review owner-only access, privacy retention, consent evidence, key handling, JSON export custody and staff policy before live use. Lookup indexes expose repeated matches within a tenant. Changing lookup keys requires reindexing. Retain sealing keys with protected backups.
- Confirm tenant lock contention, statement timeouts and prefix index cost under realistic traffic before expanding. Investigate outbox.dead_letter and outbox.dispatch failures using the opaque event and correlation IDs. Never log the request body or plaintext contacts.
- To withdraw, disable BUSINESSOS_CUSTOMERS_FIXTURE_UI and stop new customer requests. Drain customer-verification and inspect unfinished leases before removing the synthetic customer policy and worker. Roll back only these application and generated contract additions. Keep the additive migration, audit, commands and references intact. Restore a matched backup with its keys in isolation if integrity is suspect. Never delete completed evidence or replay a sale to fix a profile.
- No production deployment, release approval, branch policy amendment or other work item change.
