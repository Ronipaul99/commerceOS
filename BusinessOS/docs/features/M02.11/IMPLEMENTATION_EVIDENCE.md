# M02.11 implementation evidence

**Scope** Local synthetic merchant exports and privacy-case workflow. [Design](DESIGN.md) · [Approval](APPROVAL.md) · [Verification](VERIFICATION.md)

| Trace | Delivery |
| --- | --- |
| Master §§5 and 20, `OWN-004/005`, `SEC-007` | Catalog, opening-stock and separately entitled customer-name datasets include versioned CSV or JSON and import provenance. The source adapter selects committed, scoped records and preserves exact stock quantities. A report job contains one dataset and, for opening stock, one active branch. [Projection](../../../apps/api/src/import-commit/export-projection.ts) |
| `SEC-001–004` | Elevated verified Owner authorization, checked workspace revision, per-tenant quota, signed cursors, separate name entitlement, and current-session download authorization. PostgreSQL protects job and grant transitions with scope constraints. Export bytes are AES-GCM sealed under a dedicated fixture key. Only a live current-generation proof carried in the request header can redeem the artifact. [Export service](../../../apps/api/src/merchant-export/reports.ts) · [Authority](../../../apps/api/src/merchant-export/model.ts) |
| `SEC-004`, `G-12` | Status-only access, correction, erasure and workspace closure requests. The separately injected reviewer policy binds identity, case, tenant, target, expiry and hold revision. A fixture retention hold blocks closure and leaves source records intact. Controlled actions append redacted evidence through Audit History. [Privacy service](../../../apps/api/src/merchant-export/privacy.ts) · [Audit capture](../../../apps/api/src/audit-history/capture.ts) |
| PostgreSQL and event delivery | An additive migration creates `report_jobs`, `report_download_grants` and `privacy_requests`, source lookup indexes and audit vocabulary. The job row is the durable dispatch record. The existing BullMQ runner dispatches a purpose-bound signed reference to the isolated merchant export queue. Fenced generation and optimistic state prevent stale publication after cancellation or recovery. [Migration](../../../packages/database/fixtures/migrations/20261208000500_merchant_export/migration.sql) · [Worker](../../../apps/api/src/imports/worker.ts) |
| REST and ADS 1.0 | Nine typed operations serve export creation, list, detail, cancel, grant, binary download and privacy case creation, list and withdrawal. Data and privacy exposes portable format selection, async job status, secure download, explicit confirmations and case status in the existing workspace shell. [OpenAPI](../../../packages/api-contracts/openapi.json) · [Business Web](../../../apps/business-web/app/%28owner-auth%29/workspaces/data-and-privacy/merchant-data.tsx) |

## Local enablement and rollback

Use the documented fixture commands to start an isolated database, broker, API and, for browser tests, the production web build behind a local HTTPS proxy. The synthetic composition injects case and export policy functions and separate proof and artifact keys. It requires fixture commit and audit capture entitlements. The route requires the local workspace and `BUSINESSOS_MERCHANT_EXPORT_FIXTURE_UI` flags. Redis gets signed references to PostgreSQL jobs.

Disable admissions and grants, then stop claiming and drain or fence active jobs before a binary rollback. Keep the additive tables, source rows and audit evidence. Maintain the artifact expiry job until retained ciphertext is cleared. For restore, start with issuance and publication disabled, expire restored grants, reconcile stale leases and rotate the worker proof namespace. Restore qualification and retention of business evidence remain separate operational work.

**Signoff** Roni paul accepted the local synthetic implementation after review and testing on 8 December 2026 IST. [Local signoff](APPROVAL.md#local-implementation-signoff)

**Open gates** Independent engineering and security review before merge, G-12 live privacy and retention, G-14 billing continuity, G-11 hosted qualification and RG1. Operational limits in this slice apply to the isolated fixtures.
