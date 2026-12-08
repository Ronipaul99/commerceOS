# M02.10 Auditing and permissioned history

**Status** Approved for local synthetic implementation on 8 December 2026 IST. Requirement trace master §§4 and 20, including `SEC-001` to `SEC-005`, plus `RG1`. M02.09 local signoff satisfies the predecessor check. [Approval](APPROVAL.md) · [Work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M02/M02.10.md) · [Master blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [M02.09 approval](../M02.09/APPROVAL.md)

## 1. Scope and boundaries

A verified, elevated workspace Owner opens **Audit history**, filters by time, event category, action and branch, and inspects who changed what, when and why. A separately entitled Owner can export the same permitted history as CSV. Each row identifies its related business record and request or originating operation. A support investigator can view eligible evidence only after receiving a current case-specific grant. Ordinary staff and cashiers have no general-purpose audit access.

The local baseline covers changes from the existing synthetic branch/location/register, branch role, business-profile/configuration, onboarding activation, employee access and fixture import commitment flows. The stock correction scenario uses the real M02.08 opening-stock reversal command in its disposable ledger. No new inventory correction workflow is necessary for this slice. Capture published and rejected settings decisions where the existing profile command provides them. Existing audit history and operational commands retain their existing ownership and API contracts.

Use fictional Tenant A/B only. Live payment and payroll commands, business- or customer-data export, contact retention policy, new support provisioning, production storage and hosted rollout require their owning work items and approvals. Provide a typed capture boundary and negative controls for payment/provider and payroll data, with no fabricated transaction shown in the product. Broad merchant export and subject rights belong to M02.11. No external validation is recorded.

## 2. Primary and alternate journeys

1. **Open history.** From workspace settings the verified Owner enters Audit history. Load the latest seven days by default. The workspace is resolved on the server. Branch, category, action and date filters narrow the directory. Reset starts a fresh query. Use distinct loading, zero records, zero matches, expired assurance, access denied, stale cursor and retryable read states. Workspace selection clears records, filters and any pending download. A safe coverage note discloses that earlier events may exist only in the originating domain history.
2. **Inspect an event.** Select a branch update, role change or opening-stock reversal. Show timestamp, actor reference, reason, safe before/after values, branch, document reference and correlation. On narrow screens show essential fields in stacked rows with a keyboard-operable detail disclosure. Use a link to a related record only when its route exists and its owning authorization can be reapplied. Display a reference for historical, removed or inaccessible records. Workstation locale formats displayed time, and exports use UTC.
3. **Export.** The elevated Owner confirms the current filter, including branch and range. Use one idempotency key for the same request if a response is lost. A bounded local export returns when ready. If the result exceeds the limit, prompt to narrow the dates or filters. Download with the current browser session using the issued short-lived reference. Expiry or access change yields an unavailable outcome and requires a fresh export. Focus the status heading after an outcome and announce it through a live region.
4. **Support case.** An authenticated operator enters through the separately verified platform context with a named case, least-privilege action, provisioned target, time bound and tenant authorization. Proposed local verification only uses an injected platform fixture to assert case-bound reads and denial. No operator self-grant, implicit impersonation, export or cross-tenant selection.
5. **Correct a source action.** Domains continue to use existing correction workflows. A reversal writes a new event linked to the original record and preserves the initial event. Audit history exposes no mutation controls for captured events.
6. **ADS interaction.** Reuse the operational shell, shared form styles, semantic tokens and existing SVG conventions. Label filters and validation messages, preserve nonsecret filters on recoverable errors, use visible focus and minimum control targets, avoid auto-scroll and honor reduced motion. Provide a semantic desktop table and mobile disclosure rows. [ADS 1.0](../../design/DESIGN_SYSTEM.md)

## 3. Domain ownership and consistency

| Owner | Contract |
| --- | --- |
| Originating domain | Determines the actor, resource, branch, authorized transition, source version, correlation and lawful compensation. Emits a typed before/after projection inside the same transaction as the business mutation and existing audit/outbox event. |
| Audit History | Owns append-only `audit_logs`, event-kind registry, actor and document projection, pagination, protected exports and their access audit. Returns metadata only from server-derived scopes. |
| Inventory fixture | Captures synthetic opening and reversal ledger movements from the same M02.08 transaction, including adjustment reason and original movement reference when reversing. Never writes the ledger from the viewer or export. |
| Identity, Workspace and Platform | Resolve verified session, selection, current role and effective branches. Platform owns support case grants. Audit History consumes validated, time-limited grants through an explicit read interface and records their use. |
| Future Money and Payroll domains | Own their facts, external provider validation, authorization, classes and redacted adapters. No live route, provider parser or compensation command is introduced here. |

New writes in the enabled fixture slice must append the audit event or roll back. Keep originating tables and outbox events intact. No audit process mutates another domain's private tables. Use a deterministic source key and canonical digest so exact replay reuses the captured fact. Conflicting reuse fails the enclosing transaction. Record a versioned `AUDIT_EXPORT_CREATED` and `AUDIT_EXPORT_REDEEMED` event. Fixture platform reads emit a minimized `SUPPORT_HISTORY_READ` security event tied to the case; the trusted authorizer supplies verified support facts. Generic capture analytics can follow events asynchronously. The operational audit record is immediately available after commit.

## 4. Persistence and migration

| Fixture relation | Constraints and indexing |
| --- | --- |
| `audit_branch_refs` | Immutable composite key `(tenant_id uuid, branch_id uuid)`. Capture seeds the pair from the authoritative same-tenant branch inside the domain transaction. This retains history after a permitted removal from the branch directory. |
| `audit_logs` | Composite primary key `(tenant_id uuid, id uuid)`. The composite FK to `audit_branch_refs` applies when `branch_id` is present. Classified `category`, `action`, `resource_kind`, `resource_id uuid`, optional `related_kind` and `related_id uuid`, `actor_kind` with tenant membership/user composite FK when applicable, optional opaque operator and support-case refs for vetted platform events, allowlisted `reason_code`, validated correlation UUID or tenant-keyed opaque reference, server-assigned `occurred_at timestamptz`, `schema_version smallint`, typed `changes jsonb` with fixed per-action allowlist, bounded value kinds and payload size, plus source domain, source ID, source version and ordinal. Unique `(tenant_id,source_domain,source_id,source_version,source_ordinal)`. Require paired related-document fields, positive versions and actor-kind constraints. |
| `audit_exports` | Composite PK `(tenant_id,id uuid)`. Owner membership/user and session UUIDs, approved filter digest, row count, encrypted local payload, created and expiry times, redemption timestamp and terminal state. The creation key and fingerprint are unique per acting membership and session in the tenant. Expiry or redemption clears payload through a bounded cleanup path. Audit creation and redemption remain in the append-only log. |

Index tenant timeline `(tenant_id,occurred_at DESC,id DESC)`, branch timeline `(tenant_id,branch_id,occurred_at DESC,id DESC)`, category timeline and export expiry. Preserve historical FKs even when branch or membership access is suspended. Deny audit mutation with restricted runtime grants and explicit UPDATE/DELETE/TRUNCATE rejection. Verify separate migrator and runtime roles. Treat superuser/migration authority and restore permissions as separate operational controls.

The local history captures facts going forward. The existing per-domain tables lack some before/after values and request IDs needed for deterministic historical reconstruction. Preserve them as evidence and show the coverage boundary. No synthetic backfill. Use an additive migration with the previous reader and writer compatibility checked on a disposable upgrade. A rollback can disable the viewer, export and capture cohort while retaining append-only rows. Reconcile capture coverage before re-enabling.

Stock correction before/after quantities are owner-verified exact decimal strings with the authoritative unit. No conversion or rounding. Amount, tax, payment instrument, account and compensation values are excluded from the baseline. Currency-exponent math is **NOT_APPLICABLE** because the slice never computes or persists money.

## 5. REST, events and generated client

All paths are relative to `/api/v1`. Workspace routes use the existing cookie and verified `X-Workspace-Context-Version`. Writes use exact-origin CSRF and a bounded `Idempotency-Key`. Responses and downloads use private no-store. Body/query fields are closed, authorization is resolved before using IDs, and cursor scope embeds tenant, actor, grant revision and normalized filters.

| Method and path | Request and success |
| --- | --- |
| `GET /audit-logs` | UTC `from`, exclusive `to`, optional `category`, `action`, `branchId`, `limit` default 25 max 100 and signed `cursor`. Returns `200 {items:AuditEventSummary[],nextCursor:string|null,canExport:boolean}`. Date range max 31 days in the fixture policy. |
| `GET /audit-logs/{id}` | Scoped UUID. Returns `200 AuditEventDetail`, summary plus typed `changes`. No historical object credentials are issued. |
| `POST /audit-logs/exports` | `{format:"CSV",from,to,category?,action?,branchId?}`. Resolves the same read scope and separate export permission. Returns `201 {exportId,format:"CSV",rowCount,downloadUrl,expiresAt}`. A consistent read during creation materializes at most 500 rows and 128 KiB in the local policy. Results above limits return `422 AUDIT_EXPORT_TOO_LARGE`. |
| `GET /audit-logs/exports/{id}/download` | One purpose-bound signed grant in the query, formerly qualified pattern from M01.08. Require the same current browser session, selection, export permission and allowed branch scope. Redeem once in a transaction. Returns text/csv attachment with no sniff and no store. Invalid or expired artifacts share a neutral 404. |

`AuditEventSummary` contains `id,occurredAt,category,action,branchId,resource,relatedDocument,actor,reasonCode,requestId`. The resource and document use `{kind,id}`, where document can be null. Actor is `{kind,reference}` with an opaque membership, synthetic system or support reference. `AuditEventDetail` adds `changes: Array<{field,before,after}>` with approved field discriminators and null/value unions. Categories in the local contract are `SETTINGS`, `ACCESS`, `INVENTORY` and `AUDIT`. Branch-change fields can include status/default/version and presence flags. Stock fields can include exact quantity, unit and movement type. Payment, profile documents and salary values never appear.

Example: OWNER-A filters `category=INVENTORY` and branch A1 and sees a stock reversal with a receipt/movement reference, signed quantity and reason code. Tenant B cannot read A1 through a direct ID, forged cursor or reused download. Server returns 400 validation, 401 unauthenticated, 403 permission, 404 unavailable scope/object/proof, 409 context or request replay conflict, 422 invalid range or export size, 429 throttled, and 503 unavailable authority/export storage. No audit-edit, audit-delete or public link route.

Exports contain fixed CSV columns and deterministic safe field formatting, including neutral treatment of spreadsheet formula prefixes in all exported cells. This one format and bounded synchronous command exercise the feature without an external storage provider or general file export job. Reuse the M01.08 grant semantics with a purpose-specific proof, no public object URL and no query-string logging. [M01.08 design](../M01.08/DESIGN.md)

## 6. Security and privacy

| Principal | List/detail | Export/download | Mutation |
| --- | --- | --- | --- |
| Live synthetic Owner, selected tenant, active elevation and feature grant | Scope and redacted field allowlist | Requires distinct export entitlement and a live proof bound to the original session, branch/filter and export ID | Existing authorized domain commands only |
| Staff/cashier, basic owner session or foreign tenant | Deny or hide foreign resource existence | Deny | Deny audit mutation |
| Explicitly granted synthetic support case | Required case, operator, tenant, allowed categories, exact branch and expiry. Further reduced projection, with platform-side access evidence | Deny | Deny |
| Runtime append port or migration operator | Least-privilege access for its bound purpose | No inherited browser privileges | Append port inserts only; migration role is separately provisioned and outside normal application flow |

Collect no raw request DTO, free-text reason, name, email, phone, bank/tax identifier, payroll, recovery token, secret or raw provider evidence. Use safe field diff schema before persistence and an independent projection allowlist for all outputs. Record explicitly allowed business IDs and fixed reason codes. Reject unknown shapes, nested foreign scope and unsafe strings before write. Restricted payroll is denied even to a workspace Owner through this general-purpose view. Recheck the live actor, grant and branch at every export redemption. Use authenticated encryption, a purpose-bound proof, short TTL, no-referrer, no-store, and redacted route template logging. Webhooks and external providers are **NOT_APPLICABLE** within the local slice.

## 7. Scale, replay and recovery

Proposed local fixtures use 2 tenants, 3 branches and 10,000 mixed synthetic events to observe scoped keyset reads, indexed filters, concurrent appends and export preparation. Measure wall time, query plans, memory, row bounds and contention. Use append-only inserts and deterministic source identity. Same-key export creation returns the same current artifact while its grant remains valid; reusing a key for another filter is a conflict. If a download is interrupted after its proof is consumed, issue a fresh export. Never treat a proof redemption as evidence that the user's browser received all bytes.

Use descending time/ID keyset ordering with a query watermark and bounded forward reads. A completed write may appear on refresh. Export creation takes one PostgreSQL read snapshot after live authorization and applies the same filters. Plan reasonable fixture timeouts, per-principal read/export throttles, scoped cleanup and a bounded payload. Apply no production SLA or retention duration until observed and approved. Queue replay is relevant for source fixture stock processing. The bounded local audit download path has no independent worker or external dispatch. Hosted delivery and distributed export recovery require separate qualification.

## 8. Verification plan

| Case | Proposed executable assertion |
| --- | --- |
| `M0210-01` | Native API performs a scoped branch edit and existing opening-stock reversal. Owner reads both, filters A1/category/time/action, and sees safe before/after, actor, timestamp, reason and traceable source correlation. Ledger totals reconcile and original movement remains immutable. |
| `M0210-02` | Tenant B, cashier, missing assurance, foreign branch, forged cursor, expired or revoked support case, invalid related scope and direct event lookup all deny. An explicitly granted synthetic support investigator sees only case-permitted redacted rows. |
| `M0210-03` | Use the lower-privilege PostgreSQL fixture role to assert UPDATE, DELETE and TRUNCATE denial. Attack-shaped PII/payroll/provider inputs are rejected before storage or omitted by the approved adapter and do not appear in persisted values, history, exports or logs. |
| `M0210-04` | Replayed or concurrent source commands write one event. Conflicting source binding cannot change existing history. Inject an append failure and prove the owning privileged write commits no partial state. Apply additive upgrade twice and compare existing domain values. |
| `M0210-05` | Export the exact scoped rows, assert deterministic CSV escaping, single redemption, expired/wrong session/branch/tenant denial, authorization revocation, encrypted payload cleanup and no proof/token echoed in captured logs. Limit breach creates no downloadable artifact. |
| `M0210-06` | Chromium verifies filters, pagination, detail, export and permission states with keyboard, focus, live feedback and reflow at 320, 390, 430, 768, 1280, 1440 and 1920 px. Exercise reduced motion and actual contrast. Run schema, native PostgreSQL, M02.03/04/05/08/09 regression, generated-contract, lint/typecheck and security checks. |

After approval run tests from `tests/audit-history/` against fresh disposable PostgreSQL and Redis. Protect private test artifacts and record exact commands and real results in verification. Official hosted review, accessibility review gaps, performance, restoration and staged qualification need separate evidence.

## 9. Operations and rollout

Record low-cardinality capture outcomes, safe event class, request correlation, export row count, grant denied, integrity conflict and purge status. Keep proof, payload, object names and raw request URL out of logs. Restrict inspection of internal counters to authorized operators. Alert policies and numerical thresholds follow measured qualification under G-11.

Initial composition is local fixture only, eligible Tenant A/B, with off-by-default capture/view/export controls and no external storage or provider. Roll back by disabling the viewer/export, stopping issue and redeem, and preserving audit and source history. If capture is already required for a privileged operational flow, disable that flow or keep the compatible capture writer. Restore into an isolated copy and verify per-source coverage, migration-role permissions and exact-once append before re-enabling. No data lifecycle, production capacity or spend claim is established.

## 10. Decisions and approval

| State | Decision and owner |
| --- | --- |
| CONFIRMED | Master §§4 and 20, ADR-003/004/005/008/021/024 and M02.09 local signoff govern the scope. Existing branch, role, settings, employee and M02.08 fixture stock commands are the integration baseline. |
| CONFIRMED | Roni paul approved the local synthetic design, including the change allowlists, transactional capture, distinct Owner read/export permissions, a synthetic granted support fixture and bounded short-lived CSV export. Existing M01.05 and M01.08 architecture supplies the context and private download patterns. [Approval](APPROVAL.md) |
| BLOCKED | Independent engineering and security review remains mandatory before merge. |
| BLOCKED | G-12 Privacy/Legal and Security own hosted audit/contact retention and operator consent. G-11 and RG1 require deployment/recovery and gate evidence. Hosted support, protected financial/payroll integrations and live storage or messaging dependencies require their separate decisions. |

An append-only snapshot of a small approved diff preserves evidence without copying sensitive rows. Transactional capture makes the domain write depend on the audit insert and allows failures to roll back together. A bounded private CSV meets local verification needs and leaves high-volume or merchant-wide exports to their owning work.
