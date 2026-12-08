# M02.11 Merchant data export and privacy controls skeleton

**Status** Approved for local synthetic implementation on 8 December 2026 IST. Independent review remains required before merge. Trace master §§5 and 20, `OWN-004`, `OWN-005`, `SEC-001–004`, `SEC-007`, `G-12` and `RG1`. [Approval](APPROVAL.md) · [Work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M02/M02.11.md) · [Master](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [Predecessor signoff](../M02.10/APPROVAL.md#local-implementation-signoff)

## 1. Scope and boundaries

An elevated Owner of a selected synthetic workspace requests a portable extract, leaves the page while it runs, and returns to see status and download it. One dataset and one format per job. The local baseline covers committed fixture catalog products and variants, opening-stock movements, and separately entitled synthetic customer names. Catalog and customers are tenant-wide. Opening stock requires a same-tenant branch. Synthetic Tenant A and Tenant B prove isolation. The experience is a hypothesis pending external validation.

An elevated Owner can register a synthetic customer access, correction or erasure case, or a workspace closure review request. An explicitly granted Privacy/Security fixture reviewer can record verification and a retention assessment. The skeleton records the outcome and preserves the underlying source data. A workspace or customer request does not itself change lifecycle or disclosure permissions.

The fixture supports data produced by the stock-led onboarding baseline. Use the existing import provenance without copying uploaded files, rejected data or unrelated columns. Exclude unsupported item types and channel integrations, and leave real orders, invoices, payments, expenses, supplier exports, employee records, payroll, scheduled reports and live portability to their owning work items and policy decisions. Use a distinct local export entitlement, customer-name entitlement, and privacy-request entitlement. Keep M02.10's Audit history CSV available through its existing scoped interface.

## 2. Primary and alternate journeys

1. **Choose export.** From workspace settings, open **Data and privacy**, select dataset, branch where required and CSV or JSON, then confirm the included fields. Show a customer-name sensitivity note for that dataset. Submit one idempotency key with the current workspace context and CSRF. The job appears as `QUEUED` then `RUNNING`, with accessible status polling and last-updated time.
2. **Retrieve.** `READY` shows record count, snapshot time and expiry. The Owner selects Download and the same session obtains a short-lived grant. Download uses the same-origin generated client. An empty dataset yields the schema and zero rows. A failed read, changed workspace, expired assurance, revoked permission or expired artifact presents a recovery action. An expired artifact requires a new export.
3. **Cancel or retry.** Cancel `QUEUED` or `RUNNING` using the current job version, show `CANCELLED`, and fence the worker. A race with publication presents the latest status. Retry transient faults automatically within a bounded budget. A terminal `FAILED` states whether a new job can be attempted or a smaller dataset is needed. A lost submission response reuses the same key and returns the original job. Show limits before a user retries.
4. **Privacy case.** Select a supported request type and a scoped synthetic customer reference when applicable. The Owner confirms that this opens a review, submits the request, checks status or withdraws it while open. A separately verified fixture reviewer checks the case, source identity, and applicable hold through an internal port. An active hold moves the request to `RETENTION_HOLD`. After a permitted reassessment, a verified case with no active hold returns to `AWAITING_POLICY`. An unverified case stays `AWAITING_VERIFICATION`. Closure without action records the decision and timestamp. Subject access release, actual correction and erasure await approved policy. The merchant export cannot act as a subject-rights disclosure.
5. **Suspension.** A security-suspended workspace or revoked session cannot issue or redeem grants. The fixture tests this through current workspace authority. Billing suspension, notice and export continuity are a separate G-14 policy. Preserve existing data and document the future historical access path. An open closure case never changes workspace status.
6. **ADS.** Reuse the operational shell, tokens and form patterns with labeled validation, empty state, polite updates, visible focus, keyboard controls, protected-action confirmation and reduced motion. Render desktop status tables and equivalent stacked mobile rows. Stop polling on terminal state or inactive tab, and clear state and in-memory proofs on a workspace change. Test reflow at 320, 390, 430, 768, 1280, 1440 and 1920 px. [ADS 1.0](../../design/DESIGN_SYSTEM.md)

## 3. Domain ownership and consistency

| Owner | Responsibility |
| --- | --- |
| Export | Owns admitted scope, request fingerprint, status, projection serialization, encrypted artifact lifecycle, grants, and idempotent job finalization. Accepts closed dataset and format enums. |
| Import target and stock fixture | Own committed products, variants, customer data and opening/reversal movements. Expose a bounded read adapter with typed per-dataset fields. Any branch/location joins are scoped through the owning adapter. Export never writes source entities or stock. |
| Identity and Workspace | Resolve live verified Owner, selected workspace revision, member and session, elevation and branch authority. Provide typed worker reauthorization against stored IDs with no session credential in the job. |
| Privacy | Owns case workflow and status only. An injected same-transaction fixture reviewer and hold authority verify operator, assigned case, workspace, subject verification and hold revision. Data-owning commands and approved processors own any future corrections and disposition. |
| Audit | Owns append-only lifecycle evidence through the M02.10 capture port. Add only bounded export and privacy case actions, typed statuses, resource references and fixed reasons. Preserve existing audit export semantics and records. |

Commit admission, state and redacted audit evidence together. `report_jobs` is the feature's durable dispatch record and follows the M02.08 PostgreSQL claim and BullMQ pattern. Redis receives only a signed, purpose-scoped `tenantId,jobId,generation` reference after the claim commits. A conditional terminal write and single artifact per job are the consumer's deduplication boundary. Emit typed version-1 lifecycle facts in the audit port. The fixture's M01.06 relay validates only its probe consumer. Leave it intact and introduce no outbound notifications or broker publication in the database transaction.

The export reflects a single committed read snapshot at worker generation time. Capture `snapshotAt` and format/schema revision. Revalidate access before reading and before publishing. A successful download consumes its grant before sending bytes. The consumption record proves redemption, and browser delivery can fail independently. A case assessment describes the verified hold state at its recorded revision and time. A later reassessment is a new event.

## 4. Persistence and migration

| Proposed relation | Fields and integrity |
| --- | --- |
| `report_jobs` | Composite PK `(tenant_id uuid,id uuid)`. Scoped requester membership/user/session UUIDs, context revision, dataset and format enums, nullable branch UUID restricted to the stock dataset, idempotency key and request digest, schema version, status, optimistic int version, generation, attempts, due/lease/start/finish/expiry timestamps, safe failure enum, row count, byte count, sealed artifact and key version. Composite requester/session FKs and immutable same-tenant audit branch reference keep historical jobs traceable after a permitted branch removal. Unique `(tenant_id,requester_membership_id,requester_session_id,idempotency_key)` and one active job per tenant through a partial unique index. A ready job requires an expiry, counts and ciphertext. Terminal non-ready states require the artifact to be absent. Index tenant/requester timeline, claim due time and artifact expiry. |
| `report_download_grants` | Composite key `(tenant_id,report_job_id,generation)` and composite report FK. UUID nonce, idempotency digest unique within a job, scope revision, issue and expiry times, optional consumed time. The job pins owner and session. Grant expiry cannot exceed artifact expiry, enforced under the job lock. Only the highest issued generation can be redeemed. Keep up to five issuance rows per job until artifact expiry so retries for superseded keys cannot issue another grant. Derive the proof in memory. |
| `privacy_requests` | Composite PK `(tenant_id,id)`, requester member/user composite FK, type, optional tenant-scoped opaque customer UUID only for customer cases, status, optimistic int revision, creation/update times, key and fingerprint, last assessment time and policy/hold revision. Contact targets are validated through the owning adapter and recorded as historical opaque refs. A sealed document, raw contact value, free-text evidence or attestation does not belong here. Unique request key per tenant, membership and command. Index requester timeline and open case states. |

Use PostgreSQL database time, parameterized scoped queries, row locks for job/grant transitions, and `FOR UPDATE SKIP LOCKED` for bounded claims. Lock current workspace authority before the job, job before its grant, and case before the fixture hold rows when required by the adapter. Capture audit in the same transaction. No transaction holds domain row locks while dispatching to Redis. Preserve stock quantities as exact signed `numeric(24,8)` decimal strings and copy the source unit. Currency math is **NOT_APPLICABLE** because the baseline omits costs, amounts, taxes and currency conversion.

Add tables and new supported audit codes in an additive migration. Seed fixtures separately and preserve existing M02.10 artifacts, migrations and source records. No historical export or request backfill. Test repeated migration and schema parity from the immediate pre-M02.11 schema. Disable new requests and grants before pausing workers, preserve tables/evidence, fence incompatible in-flight generations, and keep scheduled fixture artifact expiry operating. Recovery tests must exercise disposal of expired ciphertext and prevent stale jobs from republishing it.

## 5. REST, events and generated client

Use `/api/v1`, verified workspace cookie, current `X-Workspace-Context-Version`, no-store and closed schemas. All writes use exact-origin CSRF. Creation and grant issue use `Idempotency-Key`. Cancellation, withdrawal and grant issue require `If-Match` with the current version. Tenant, actor, object authority and privileges come from server scope. The UI calls generated client operations only.

| Method and path | Request and successful response |
| --- | --- |
| `POST /exports` | Closed union `{dataset:"CATALOG"\|"CUSTOMERS",format:"CSV"\|"JSON"}` or `{dataset:"OPENING_STOCK",format:"CSV"\|"JSON",branchId:uuid}`. Returns `202 ReportJob`. A matching retry returns the same job ID and current status. |
| `GET /exports` | Optional `limit` 1–50 (25 default), optional signed keyset `cursor`. Returns `200 {items:ReportJob[],nextCursor:string|null}` scoped to the requester and workspace. |
| `GET /exports/{id}` | UUID. Returns `200 ReportJob` and `ETag`. |
| `POST /exports/{id}/cancel` | Empty body and current version. Returns `200 ReportJob` with terminal status. |
| `POST /exports/{id}/download-grants` | Empty body, current version and keyed replay. Returns `201 {proof:string,expiresAt:dateTime}`. Replay reuses the same live grant. A new key supersedes the previous grant. |
| `POST /exports/{id}/download` | Empty body, current CSRF, proof in `X-Export-Grant` only. Returns `200` attachment using fixed server names and `text/csv` or `application/json`. One redemption under a transaction. |
| `POST /privacy-requests` | Closed union `{type:"ACCESS"\|"CORRECTION"\|"ERASURE",customerId:uuid}` or `{type:"WORKSPACE_CLOSURE"}`. Returns `201 PrivacyRequest`; no contact data in response. |
| `GET /privacy-requests` | Same pagination shape as exports. Returns `200 {items:PrivacyRequest[],nextCursor:string|null}` scoped to the requester and workspace. |
| `POST /privacy-requests/{id}/withdraw` | Empty body with current version. Returns `200 PrivacyRequest`. No browser review, hold override or destructive command. |

`ReportJob` contains `id,dataset,format,branchId,status,version,schemaVersion,createdAt,updatedAt,snapshotAt,expiresAt,rowCount,errorCode`. Nullable fields describe lifecycle, and never expose storage or session internals. `PrivacyRequest` contains `id,type,status,version,createdAt,updatedAt,decisionCode,assessedAt`. Reviewer operations are an internal fixture port, accepting a verified case grant and current request version, so no operator API or public case intake is invented.

`CATALOG` columns are record ID, SKU, kind, parent reference, name, unit, import receipt UUID and import row. `OPENING_STOCK` has movement ID, branch, location, SKU reference, kind, quantity, unit, effective time, original movement reference and import provenance. `CUSTOMERS` has fixed record ID, synthetic display name and import provenance for the separately entitled fixture. Exclude customer key, full contact and notes. JSON uses `{schemaVersion,dataset,snapshotAt,rows}`. CSV uses a fixed dataset header with schema version and snapshot time columns, and the response includes schema/snapshot headers even for an empty file. Use deterministic `id` ordering and the shared quoting/formula neutralization for every CSV cell. A neutralized literal remains unchanged in JSON.

For example, A requests `OPENING_STOCK` for branch A1 in CSV and receives a queued job. B's branch ID yields 404, extra `tenantId` or a catalog branch filter yields 400, missing assurance or entitlement yields 403, stale version or mismatched idempotency replay yields 409, live quota yields 429, and unavailable authority yields 503. Missing, inaccessible, superseded and expired download grants return a neutral 404. Asynchronous bounds failures use `FAILED / EXPORT_LIMIT_EXCEEDED` with zero artifact. Versioned audit facts contain actor, operation, status transition, job or case ID and opaque correlation. Never emit customer data or a proof in an event.

## 6. Security and privacy

| Principal | Export | Privacy |
| --- | --- | --- |
| Elevated verified Owner with current tenant capability | Create, list, inspect, cancel and issue or redeem only their own scoped job. Independently recheck branch for stock and synthetic name privilege for customers. Require original authenticated browser session for issuance and redemption. | Create, list and withdraw their own verified-workspace cases for allowed in-tenant fixture subjects. |
| Staff, branch managers, unauthenticated or non-elevated Owner | Deny. A foreign resource or proof stays indistinguishable from a missing one for an otherwise authorized Owner. | Deny. |
| Explicit synthetic Privacy/Security reviewer | No merchant download permission through the reviewer port. | Requires bound operator, case, tenant, purpose, expiry and an independently supplied subject/hold assessment. Can record bounded decisions only. |
| Purpose-bound worker | Read only bounded dataset projection after live reauthorization. Publish encrypted artifact only to its matching leased job. | No permissions. |

Use an injected export-only AES-GCM key with key version, associated data binding tenant, job, format and schema version, and separate credentials for worker and download proofs. Sign grants over tenant, job, requesting member/user/session, live context revision, nonce and expiry. Keep the proof out of URLs, browser storage, queue data and logs. Recheck permission under live authority for all egress, including in-flight publish and redemption. Use short expiry, TLS, no-store, no-referrer, attachment, nosniff and local origin/CSRF controls. Parse a closed query/body schema and validate opaque IDs and cursor scope before data access. Webhooks and external processor calls are **NOT_APPLICABLE** to the fixture.

| Retention class | Local policy exercise and hosted decision |
| --- | --- |
| `TEMP_EXPORT` | Encrypted artifact and proof expire on fixture timers. Clear payload on expiry, including orphaned or failed generations. This is a test engineering bound. |
| `CONTACT` | Minimize output to separately entitled synthetic customer names. Requests undergoing verification, policy review or a hold cause no data mutation. Production processing purpose, notice, disclosure and deletion timing require G-12. |
| `TRANSACTION_EVIDENCE` and `SECURITY_AUDIT` | Preserve source ledger and immutable audit. A workspace closure assessment records an active legal-retention hold if any targeted class is held. Evidence rules and dispositions require G-12 and applicable G-06/G-17 review. |
| `RESTRICTED` | Exclude payroll, bank identifiers, recovery secrets, raw provider payloads and backups from this export. Restore and backup disposition are separately controlled operations. |

Each synthetic hold is case or dataset bound, effective at a deterministic fixture time, and returned with a revision by the trusted fixture policy adapter. A verified erasure or closure case stays held while a matching active hold exists. Missing policy or ambiguous proof fails closed. A confirmed hold does not extend temporary export artifact expiry, which protects a copy rather than the authoritative evidence. Preserve underlying data throughout these local scenarios.

## 7. Scale and recovery

Fixture bounds are 1 in-flight export per tenant, 2 worker slots across the fixture, 1,000 rows and 512 KiB serialized output per job, 5 minutes of artifact availability, and up to five grants valid for up to 60 seconds each. Limits and leases use database time. Query at most limit plus one through an indexed tenant and optional branch predicate. Use one repeatable-read transaction for the bounded source scan and the existing authority and generation locks. Release it before rendering and sealing, and set a 3-second fixture statement limit. A final short transaction checks generation, unexpired lease, current fixture capability and active authority. Measure actual database and worker durations.

Claim due work fairly across active tenants. Bind lease owner and generation, use a lease longer than the worker's bounded read/serialization budget, recover expired claims with capped retries and backoff, and record safe terminal failure when exhausted. A Redis failure leaves PostgreSQL state rediscoverable. Duplicate deliveries and stale generations cannot replace a ready artifact or reverse cancellation. Work delayed beyond authorized download or session life is cancelled or fails closed. A consumed grant with a lost browser response can be replaced while its artifact is still live. Expiry removes payload and invalidates the proof even if cleanup is delayed. A denied request or cancelled job never changes the stock ledger, customer records or tenant state.

Use indexed scoped timelines and due/expiry paths. Test concurrent A/B workload, stale authority during rendering, update-lock contention, delayed cleanup and bounded retry. Preserve actual metrics and EXPLAIN output. No hosted capacity, production retention, bill or SLA is assumed.

## 8. Verification plan

| ID | Planned command and deterministic acceptance |
| --- | --- |
| `M0211-01` | `node --test --test-concurrency=1 tests/merchant-export/native.test.mjs`. Post committed synthetic catalog, stock and customer fixture records for A/B. A observes queued, ready and completed retrieval through BullMQ. CSV and JSON preserve the fixed schema, provenance and decimal quantity. Empty output has a schema and zero records. |
| `M0211-02` | Same native suite. Test B's access to A's job, branch, customer, cursor and grant, plus same-user different session, staff, missing MFA, revoked scope, expired/redeemed proof and CSRF. Verify sealed ciphertext, no PII or proof in status, queue, events, logs or unauthorized data. Assert sensitive contact fields are absent and CSV formula literals are neutralized. |
| `M0211-03` | Same native suite. Verify unverified, valid/no-hold, active-hold, released-hold and untrusted operator cases. Issue an erasure and a closure request with a hold. Confirm held status and unchanged customer, workspace and ledger source rows. Repeat with unavailable policy. Test optimistic withdrawal and reassessment races. |
| `M0211-04` | Same native suite with isolated PostgreSQL/Redis. Run concurrent matching and mismatched keys, worker interruption, Redis recovery, lease replay, cancellation and revoked permission before publish. Verify one final artifact or none on failure, duplicate proof redemption denial, expiry cleanup and tenant fairness. Record a bounded query plan and timings. |
| `M0211-05` | `node --test --test-concurrency=1 tests/merchant-export/migration.test.mjs`. Apply the upgrade twice, verify schema parity, preserve prior M02.10 audit exports, and assert cross-tenant scope FK and immutable audit behavior. Run Prisma validation/generation, generated contract checks, lint and strict typecheck. |
| `M0211-06` | `node --test --test-concurrency=1 tests/merchant-export/browser.test.mjs`. Use the existing Playwright workspace harness to exercise export, empty/failure/expiry, cancel, privacy status, access denial, keyboard focus, contrast, reduced motion and responsive widths. Capture redacted synthetic screenshots. Run applicable HTTP/security and source workflow regressions. |

Native and UI suites are planned. Use dedicated isolated containers and off-by-default composition after approval. Record exact tool versions, named tests, and observed results including skipped checks. Hosted retention, disaster restoration, external subject handling and independent security review require separate evidence.

## 9. Operations

Use structured logs with allowlisted operation and reason codes, server correlation, duration, queued/active counts, stale leases, terminal failure, cleanup lag and redemption denial. Tamper and suspicious cross-scope metrics report counts only. Exclude plaintext rows, proof headers, contact values, query strings and job payloads. Admin actions require an explicit verified case and are audited. The fixture uses private PostgreSQL ciphertext and scoped Redis, with no hosted object provider or notification. Establish storage, worker and cleanup costs only from qualified environments.

Keep synthetic composition and Business Web flags off by default. Have the local runbook cover enablement, queue inspection with redaction, session revocation, hold review and expiry, retries, graceful drain, rollback and post-restore fencing. On restore, disable issuance and publication, expire restored grants, rotate the worker proof namespace and reconcile job generation before re-enabling. Real retention schedule, processors, backlog alerts and numerical hosted limits require owner approval.

## 10. Decision log and approval

| State | Decision, owner and evidence |
| --- | --- |
| CONFIRMED | Binding §§5, 17, 18 and 20, scope and evidence policy, ADR-003/004/021/024, existing M01.08 private download pattern, M02.08 durable fixture claim flow and M02.10 local signoff. No new tool or provider required for the proposed slice. [M01.08 design](../M01.08/DESIGN.md) · [M02.08 verification](../M02.08/VERIFICATION.md) · [ADR-024](../../adr/ADR-024.md) |
| CONFIRMED | Roni paul approved the local synthetic design, including fictional customer names, short-lived encrypted export copies and hold review without destructive effects. [Approval](APPROVAL.md) |
| BLOCKED | Independent engineering and security review and human authorization before merge. |
| BLOCKED | G-12 Privacy/Legal + Security own live retention periods, reviewed deletion and hold policy, subject verification and handling, and processor agreements. G-14 Founder + Legal own billing suspension and historical export continuity. G-11 Platform + Product own hosted deployment, capacity and recovery. RG1 Security + QA remains open. |

Per-dataset exports keep field scope reviewable. A job row supports bounded async recovery with PostgreSQL as source of truth. Header-carried download proof reduces exposure at URL logs. The case workflow can exercise hold precedence and immutable evidence while awaiting the lawful disposition decisions.
