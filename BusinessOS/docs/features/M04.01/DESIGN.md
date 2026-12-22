# M04.01 · Supplier directory and payment terms

22 December 2026 IST · STANDARD · PUR-001 · PROD-034 B04/B10 · [Prompt](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.01.md) · [Blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md#64-purchasing-and-supplier-management)

## Authority and scope

The requester confirmed the [M03 closeout](../../M03_CLOSEOUT.md) for 580f601 covered Product, QA, Internal Operations, Engineering and merchant operations, resolving the role coverage question for progression. The original tracker and review records describe their earlier checkpoints. This invocation authorizes the M04.01 synthetic slice only. No external merchant evidence, independent review, release or merge is inferred.

A verified Owner in an active, entitled stock-led workspace maintains reusable supplier records. No new roles, integrations or pricing entitlements. The approved role templates provide no supplier permission for a cashier or a stock manager. Members have no direct access. A standard Owner can read directory summaries and use purchase lookup. An elevated Owner may view private details, maintain records and export. Recheck session, workspace revision, tenant status, membership, branch and elevation within each transaction. Do not confer access via a branch selector. Hosted enablement stays closed.

## Journey and dependencies

Operations → Suppliers opens a searchable list. Filter by branch and status or check the active choices for one purchasing branch. Select a vendor to review contacts and terms. New supplier requires a distinct workspace code, name and at least one active branch. Optional contacts, agreed terms, lead days, opaque tax ID, bank suffix and notes can be added together. No default due date or credit policy. Use an explicit duplicate warning and require confirmation to save a separate same-name record. Code conflicts always block. Archive removes a supplier from lookup without destroying history. Re-enable via edit. Cancel drops the draft after confirmation. Retry uncertain writes with the same key. Reload stale data before editing again. Loss of scope clears sensitive state. Use ADS panels, keyboard controls, visible focus, responsive reflow and inline status.

The supplier module owns the directory and reads branch identity/status. Stock, money, receipt quantities, settlement, approvals, integration jobs and purchase documents have no transition here. No dependency on a PO, GRN, payable, public API or worker. Those handoffs start in later prompts. The existing M02 import fixture is a dry-run/commit target with a separate lifecycle. Do not promote historical fixture rows without validated identity, branch mapping and explicit adjudication.

## Persistence and contracts

Add suppliers, supplier_branches and supplier_events in the fixture schema. UUIDs and composite tenant foreign keys fence records and actors. A normalized name index supports duplicate checks. Codes remain unique after archive. Seal contacts, tax ID, last four digits and notes with the existing secret and associated record identity. Never accept a full bank field. Use a versioned journal as the transactional audit and replay receipt, with no secrets or record values. Synchronize workspace writes under the existing authority lock, recheck active branches under shared locks and require the current row version. Commit record, links and journal together. Read fresh PostgreSQL state. There is no downstream event consumer to dispatch.

All routes are under /api/v1/suppliers. Require the existing session and X-Workspace-Context-Version. Writes require CSRF and Idempotency-Key. Replays match the normalized payload and precondition. Scope cursors to membership, filters and revision. See the [typed specification](../../../packages/api-contracts/openapi.json) for closed schemas.

| Method and suffix | Input | Result |
| --- | --- | --- |
| GET /options | none | Branch choices and management capability |
| GET collection | optional q, branchId, status, limit, cursor | Page of supplier summaries |
| GET /lookup | required branchId, optional q, limit, cursor | Active suppliers linked to the active branch only |
| GET /{supplierId} | UUID | Supplier detail with masked bank reference |
| POST collection | SupplierWrite | 201 ID, version and status |
| PUT /{supplierId} | SupplierWrite and If-Match | 200 updated receipt, including archive and restoration |
| GET /export | directory filters | Private CSV of matching operational summaries, no private fields |

Example input uses code NORTH, name North Supply, branchIds containing an active Tenant A branch UUID, status ACTIVE, contacts with name, email and phone, leadTimeDays 3 and paymentTerms “By agreement”. Reject unknown fields, duplicate branch IDs, inactive or foreign branches, invalid contacts and out-of-bounds values. Errors follow the shared code, message, details and requestId envelope. Use 400/422 for malformed input, 401/403 for authentication/authorization, 404 for unavailable records, 409 for conflicts, 429 for throttling and 503 for transient storage faults.

## Verification, operations and decisions

- CONFIRMED · Existing M01 contracts, M02 session and branch controls, M03 stock signoff, ADR-024 and ADS 1.0. Synthetic Tenant A/B only. Use a gated local composition and an independent UI flag. No schema backfill. Roll back UI and API together and retain data and journal for audit.
- PROPOSED for synthetic testing · Owner-only policy, reversible archive, bounded direct CSV and name warning. Index directory and branch reads. Profile representative reads and same-key contention on disposable PostgreSQL. No production SLA or cost claim. Enforce per-user tenant limits and lock/statement timeouts. Inspect redacted HTTP telemetry, latency, 409/429/503 rates and request IDs. Investigate contention before retry. Restore from a verified backup in isolation if storage is lost. No queue, external side effects, currency, tax calculations or financial state.
- BLOCKED for release · Product and Security own delegated supplier permissions and hosted activation. External validation and human review pending. G-17 applies to any later statutory interpretation.
- S1–S4 · Exercise closed inputs and CSV safety, database constraints and duplicate/replay races, Tenant A/B and branch/actor isolation, and the connected create → search → lookup → edit → archive journey. Run strict builds, generated-client compatibility, scoped lint, PostgreSQL migration and browser checks. Record failures and measurements in verification.
