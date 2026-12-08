# M02.08 implementation evidence

**Scope** Local synthetic import commitment for `OWN-004`, `INV-002`, `INV-AC6` and the import segment of `SC-01`. The approved design covers create-only fixture products, variants and contacts, plus an append-only opening-stock ledger. [Design](DESIGN.md) · [Approval](APPROVAL.md) · [Verification](VERIFICATION.md)

| Slice | Delivered |
| --- | --- |
| API and security | [Import commit controller](../../../apps/api/src/import-commit/controller.ts) exposes review, approve, receipt, row pagination, cancel, retry and reverse. Uses the signed-in workspace, an active verified Owner membership, CSRF, context revision, optimistic versions and idempotency. Approval, retry and reversal require the existing elevated Owner session. |
| Publication | [Import commit service](../../../apps/api/src/import-commit/service.ts) pins the preview and exact eligible row numbers. It checks source digest, mapping, scanner result and approved display values, encrypts normalized data and persists preparation in chunks of 250. Final publication serializes within the tenant and validates the prepared selection under lock. Rows, effects, append-only audit and the private outbox fact commit in one transaction. |
| Inventory and other fixtures | [Owning fixture adapters](../../../apps/api/src/import-commit/fixture-targets.ts) create records with tenant-scoped keys, check SKU and branch location, post exact decimal stock to an immutable ledger, update the balance and reconcile to receipt rows. Reversal appends a matched negative movement. A reference or reservation blocks reversal and returns a correction handoff. Opening-cost snapshots store minor units without valuation or finance posting. |
| Database | [Additive fixture migration](../../../packages/database/fixtures/migrations/20261208000200_import_commit/migration.sql) and [fixture Prisma schema](../../../packages/database/fixtures/schema.prisma) define receipts, rows, replay keys, audit, entities, movement and balance tables. A PostgreSQL partial index enforces one opening movement per position. Prisma omits that index because partial-index support requires an unapproved preview flag. The SQL migration owns the index and native tests exercise duplicate opening rejection. |
| Worker and event | The separate signed `import-commit` queue uses existing dispatch and execution infrastructure. PostgreSQL leases, generations and retry state support restart. Completion and reversal persist versioned private outbox facts. Fixture tests verify their persistence and scoped payload. Hosted consumer delivery is pending. |
| Web | The Import Center offers a gated review link. The [review and receipt panel](../../../apps/business-web/app/(owner-auth)/workspaces/imports/commit/commit-panel.tsx) presents exact counts, explicit exclusions, confirmation, preparation progress, durable resume, provenance and authorized actions. It reuses existing ADS workspace and Import Center patterns. |
| Contracts and tests | [OpenAPI](../../../packages/api-contracts/openapi.json), generated contract types and the client add seven operations. [Native acceptance](../../../tests/import-commit/native.test.mjs) uses disposable PostgreSQL and Redis. [Browser acceptance](../../../tests/import-commit/browser.test.mjs) exercises the Owner flow and responsive layout through the generated client. |

## Enablement and rollback

Local API composition injects the explicit tenant commit entitlement only into the synthetic workspace fixture. The separate signed worker runs against disposable Redis. Web requires `BUSINESSOS_WORKSPACES_FIXTURE_UI=1`, `BUSINESSOS_IMPORTS_FIXTURE_UI=1` and `BUSINESSOS_IMPORT_COMMIT_FIXTURE_UI=1`. The staging Google composition rejects synthetic workspace adapters.

For rollback, disable the commit entitlement and web flag, then pause the commit worker. When an approval is unpublished, cancellation fences it and discards its temporary payload. Preserve the additive schema and all published movements, receipts and audit. A correction to published stock goes through the scoped reversal command when the owning adapter confirms its safety. Re-enable only after reconciling the receipt rows, movements, balance projection and outbox positions.

## Remaining gates

High-risk independent engineering and applicable Inventory and Security review before merge. Hosted adapters, operating policies, access and retention, and RG1 are pending. User approval in this record authorizes local synthetic verification. No commit or PR is associated with this verification.
