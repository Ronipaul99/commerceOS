# M02.07 Import Center mapping and dry run

**Status** Proposed for local synthetic Tenant A and Tenant B. Implementation is blocked pending recorded M02.06 prerequisite acceptance and the G-18 parser decision. Requirement `OWN-004`. Milestone exit `RG1`. [Work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M02/M02.07.md) · [Blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md#5-merchant-onboarding-and-operational-setup-p0) · [Planning evidence](PLANNING_EVIDENCE.md)

## 1. Scope and boundaries

A verified workspace Owner prepares a batch by downloading a template, staging a CSV or XLSX file, mapping its columns, reviewing a dry run, and downloading rejected-row diagnostics. Cover stock-tracked products, variants, opening stock, customers, and suppliers. The baseline has one purpose per file and one input sheet per workbook. File rows, prices and quantities are proposals during dry run. Catalog writes, contact writes, import commitment, authoritative inventory movements and compensation belong to later work items. No provider, merchant, vertical template, tax treatment or live data is assumed.

Require an explicit Import Center entitlement in the synthetic composition. The selected Owner can use tenant-wide validation of catalog and contacts. Opening stock also requires authority to the selected branch and its location. Draft workspaces may prepare imports with authorized access. A passing dry run cannot activate onboarding or satisfy a committed-import fact. [Onboarding design](../M02.06/DESIGN.md)

## 2. Primary and alternate journeys

1. Open `/workspaces/imports` and choose the data kind. Show template download, accepted files and limits. When staging opening stock, select an eligible branch from the existing branch list.
2. Create an upload intent and transmit bytes. Show upload progress, then poll the durable job for quarantine and header inspection. An unavailable scanner keeps the upload inaccessible. An unsafe or unsupported file gets a safe reason and a fresh-upload action.
3. Map safe column labels by position to the selected kind's target fields. Offer exact matches as editable suggestions. Keep one source position per target and require all mandatory targets. Start the dry run against the inspected file version. Preserve the current mapping on a retry and reload the version before resubmission after a conflict.
4. Poll at a bounded interval and pause when hidden. Show accepted, accepted-with-warning and rejected counts with paginated row diagnostics. Export a rejected-row report when there are rejected rows. Owner can remap from the same immutable source to create a fresh result version. Switching workspace or expiring the session clears the current private view and cancels pending browser requests.
5. Cancel a nonterminal job. Stop results from a cancelled or superseded attempt from being published. Expired files require a new intent. If no rows pass, show the errors and recovery action. An empty file or a header-only sheet gets its own error. Closing the page leaves saved mapping and job status recoverable by the same authorized user through the job URL.

Use ADS form labels, one primary action per phase, text status with icons where useful, field-specific mapping errors, status announcements, focus on relevant errors, and a compact row list on mobile. Check keyboard and touch targets, reduced motion, and desktop, tablet and mobile reflow. [ADS 1.0](../../design/DESIGN_SYSTEM.md)

## 3. Domain ownership

Import Center owns staging intents, quarantine state, versioned mappings, dry-run outcomes and rejected-row reports. Reuse the existing private storage port and scoped worker reference patterns. The M01.08 plain-text upload/scan contract is limited to 16 KiB and cannot receive spreadsheet bundles. Add an import-specific upload and scan binding that preserves the existing file routes. The scanner only emits verdict codes and the worker checks staged bytes against the pinned digest before parsing. [M01.08 contract](../../../packages/file-jobs/src/contract.ts)

Use read-only versioned authority queries for catalog keys, customer or supplier matching, eligible stock locations and workspace currency. Use bounded synthetic implementations only where owning domains have yet to provide a reader. A scoped tenant lookup may report `REFERENCE_INVALID` for a nonexistent, inactive or foreign location or SKU without confirming which condition applies. Missing authority reports `REFERENCE_UNAVAILABLE` and cannot produce a passing check.

An import job row is the durable dispatch record. BullMQ receives an authenticated M01.05-style reference with kind and generation, and processing reads tenant and branch from the durable row. No merchant domain events are published and no domain-private table is written by the import service. SQL is authoritative for status. Redis can lag or replay a dispatch. [ADR-014](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md#232-new-v3-planning-decisions)

## 4. Persistence

| Relation | Proposed fields and constraints |
| --- | --- |
| `import_jobs` | Composite `(tenant_id,id)` key, UUID, actor membership and user composite FK, nullable branch constrained to `OPENING_STOCK` with `(tenant_id,branch_id)` FK, import kind, declared format and length, pinned SHA-256, pinned private storage object reference, normalized header labels, timestamps, expiry, state, positive `version bigint`, current mapping version, safe error, attempt generation, attempt count, due time and lease expiry. Validate allowed state and lease combinations. |
| `import_mappings` | Immutable `(tenant_id,job_id,version)` PK, job composite FK, validated field-to-column mapping JSON, schema revision, creator and UTC timestamp. Each preview references exactly one revision. |
| `import_rows` | PK `(tenant_id,job_id,mapping_version,attempt_generation,row_number)`, mapping composite FK, row classification, bounded structured issues and minimal display values. Index the same scope with `(status,row_number)` for reject paging. Only the promoted attempt is readable. |
| Replay records | Use established idempotency storage where the scope fits. Key by tenant, actor membership, operation and idempotency key. Store a canonical fingerprint and the committed response reference. Exclude raw rows and contents. |

Lock the selected membership and job for admission, revision changes and result promotion. Store attempted rows in bounded batches and make final counts, attempt ID and state visible to readers in one transaction. A stale worker lease, remap, cancellation or expired session cannot approve a new write. Reuse tenant-qualified read indexes and add a due index for pending claims and a lease index for expired attempts. The migration is additive after onboarding, with no backfill. Disable admission then stop and fence workers before rolling back app binaries. Preserve rows and encrypted blobs subject to the approved lifecycle. Staged quantities and costs never enter authoritative storage.

Use exact positive decimal quantities checked against the configured unit scale. Parse price or cost decimal text only with the workspace's verified ISO currency and exponent. Reject excess precision, currency mismatch, negative cost, unsupported scientific notation and unsafe numeric coercion. Normalize valid amounts as decimal-string integer minor units so the API precision is preserved. Parse opening stock's `effectiveAt` as an explicit ISO UTC timestamp. Import commitment owns the effective movement and approver.

## 5. Contracts

Use the existing private JSON error envelope and strong numeric `ETag`. Derive scope from the verified session and `X-Workspace-Context-Version`. Require same-origin CSRF on writes, `Idempotency-Key` on intents and preview commands, and `If-Match` on revisions. Upload retries are additionally bound to the pinned digest. No path or body chooses a tenant.

| Method and route under `/api/v1` | Request and outcome |
| --- | --- |
| `GET /imports/templates/{kind}` | Valid kind enum. `200 text/csv` UTF-8 header-only template with fixed attachment name. |
| `POST /imports/uploads` | `{kind, format: "CSV"\|"XLSX", filename, sizeBytes, branchReference?}`. Branch reference required for opening stock and forbidden for other kinds. `201 {id, status:"AWAITING_UPLOAD", version, expiresAt}`. |
| `PUT /imports/{id}/content` | Bounded `application/octet-stream` body. `202` with scoped job status and updated version. Scope, length and content fingerprint must match this intent. |
| `POST /imports/preview` | `{importId, mapping:[{columnIndex, field}]}`. Zero-based positions from inspected headers. `202` with job status, new version and mapping revision. |
| `GET /imports/{id}` | `200 {id, kind, format, status, version, columns, mapping, mappingVersion, counts, errorCode, expiresAt, updatedAt}`. Status covers upload, quarantine, mapping ready, preview queued and running, ready, rejected, failed, cancelled and expired. `columns` are `{index,label}`. `counts` are `{accepted,warnings,rejected}` on ready results and `null` otherwise. |
| `GET /imports/{id}/rows` | `limit` defaults to 25 and tops out at 100, opaque scope-bound `cursor`, and allowlisted `status` filter. `200 {items,nextCursor}` only for a completed result. Each item is `{rowNumber,status,values,issues}` with issues `{field,code,severity}`. |
| `GET /imports/{id}/errors` | `200 text/csv` with `row_number`, `field`, `error_code` and safely encoded permitted display columns. Stream final results in deterministic order. A source file is never downloaded by this route. |
| `POST /imports/{id}/cancel` | Empty JSON object plus version. `200` with cancelled job status. Identical cancellation replay stays cancelled. Terminal results and old versions cannot be changed by this action. |

| Kind | Required template fields | Optional inputs |
| --- | --- | --- |
| `PRODUCTS` | `sku`, `name`, `unit` | `description`, `unitPrice`, `currency` |
| `VARIANTS` | `parentSku`, `sku`, `name` | `unitPrice`, `currency` |
| `OPENING_STOCK` | `sku`, `locationRef`, `quantity`, `effectiveAt` | `unitCost`, `currency` |
| `CUSTOMERS`, `SUPPLIERS` | `name` | `reference`, `email`, `phone` |

For example, map the columns `Item code`, `Display name` and `Unit` at indices 0, 1 and 2 to `sku`, `name` and `unit`. A duplicate position, unknown field, missing required field, bad UUID, mismatched kind or invalid enum fails validation. Use 400 for malformed contracts, 401 for expired sessions, 403 for absent feature/role/CSRF, 404 for inaccessible resources, 409 for stale version or fingerprint mismatch, 413 for limits, 415 for unsupported format, 422 for semantic mapping validation, 429 for quota and 503 for unavailable infrastructure. Files and reports are private and non-cacheable. Add typed OpenAPI and generated client methods for this surface. No commitment route is part of M02.07.

## 6. Security and privacy

| Actor | Allowed operations |
| --- | --- |
| Verified selected Owner with Import Center grant | Create, read, map, cancel and request errors for own eligible job and branch. Require a current grant and membership at every HTTP operation. |
| Another tenant, ungranted branch, inactive Owner, Staff without the required Owner authority, anonymous or expired session | Deny. Use a scoped lookup and avoid exposing a foreign object's existence or fields. |
| Purpose-bound worker | Read its immutable source and publish results only for the admitted tenant, branch, job and attempt generation. Recheck entitlement and owner/branch availability on publication. No permission to mutate other domains. |

Pin immutable bytes and scan before any header or row is published. Fail closed on scanner or storage errors. Check filename and sniff actual content independently of MIME. Decode CSV as strict UTF-8 with optional BOM, allow supported quoting and record endings, preserve data row numbers, and bound fields and records. Reject invalid encoding or an untrustworthy structure. In XLSX, inspect a bounded package and consume only the safe input worksheet. Reject formula cells, external relationships, macros, executable or embedded objects, encrypted workbooks, duplicate archive parts and unsupported workbook structures. XML parsing prohibits DTDs and user-defined entities. Never extract entries to paths or evaluate spreadsheet formulas.

Normalize input text before checking formula-like prefixes and reject affected cells with `FORMULA_NOT_ALLOWED`. Strict numeric fields accept only their decimal grammar. Surround CSV fields with quotes, double interior quotes, and neutralize spreadsheet-active prefixes after leading whitespace/control normalization even if a rejected value slips into the report. Export redacted diagnostics for sensitive contact fields. No raw spreadsheet bytes, row contents, sensitive fields, filenames or object keys in logs. TLS, private encrypted storage, expiring staged objects and scoped downloads are required. Webhook signatures are not applicable to this HTTP and worker flow.

## 7. Scale and recovery

Proposed synthetic limits are 4 MiB per staged file, 10,000 data rows, 32 columns, 2,048 characters per cell, 16 KiB per CSV record, and 24 MiB across inflated XLSX parts with at most 128 entries. Check declared and actual expansion and stop processing at the first excess. Stream archive parts and rows, batch reads and database writes, and cap concurrent jobs at two per tenant and two per worker. Confirm these limits against the 10k fixture and measured resource use. Production quotas and cost are pending operational validation.

Claim due jobs with `FOR UPDATE SKIP LOCKED` and fair bounded tenant scheduling. Make checksum verification and parser/scanner work run outside database transactions, with deadlines and backpressure. Retry retryable faults within a fixed attempt budget. Recover expired leases from durable state and fence final promotion by lease and generation. A cancelled job or expired blob cannot return to ready. Failed workers leave unpublished staging rows that a later scoped cleanup can remove. A remap or cancellation does not affect inventory, money, contact records or activation state. Measure p95, peak memory and SQL query plans in the fixture environment without projecting hosted capacity.

## 8. Verification plan

| ID | Fixture and expected proof |
| --- | --- |
| `M027-01` | Import CSV and standards-conforming XLSX through HTTP and worker, map reordered columns, verify all five kinds and row classifications, paginate and download diagnostics. |
| `M027-02` | Reject malformed UTF-8, invalid workbook/container structures, spreadsheet formulas, disallowed attachments, and clean-to-unavailable scanner transitions. Assert stored and exported inert, escaped output. |
| `M027-03` | Use Tenant A and Tenant B plus a foreign branch and location. Assert guessed job IDs and cursors do not disclose information, stale contexts fail, and scope and CSRF checks apply at every write. |
| `M027-04` | Mix malformed rows, duplicate/colliding SKUs, invalid quantities/currencies, and foreign references into a 10,000-row preview. Assert exact totals, stable row numbers, bounded memory and measured query plans. Check domain record counts before and after. |
| `M027-05` | Exercise overlapping upload retries, stale mapping writes, cancelled jobs, worker replay and Redis loss/recovery against disposable PostgreSQL and Redis. Confirm one promoted result for the active version. |
| `M027-06` | Use desktop and mobile Playwright with keyboard flow, mapping validation, retry, status announcements, preview, redacted download and expired session. Check lint, strict types, migration parity, OpenAPI generation and dependency/source scans. |

Commands and actual results are recorded in [verification](VERIFICATION.md). Runtime tests above remain planned at the design stop.

## 9. Operations

Use correlation IDs, permitted scoped identifiers, format, kind, counts, duration and stable reason codes. Record retry, rejection, time to readiness, scope denials and backlog metrics. Establish alerts from real samples with Security and Platform. Restrict cleanup and operator access by least privilege and log lifecycle actions. Synthetic tests use only fictional rows, isolated buckets/adapters, loopback PostgreSQL/Redis and an injected scanner. Hosted staging needs approval for the scanner, storage and retention configuration and for actual authority queries. Restore using a compatible signed worker and staged schema, then replay due jobs by generation. No production usage or bill has been measured.

## 10. Decision log

| Status | Decision and authority |
| --- | --- |
| `CONFIRMED` | `OWN-004`, ADR-014 and ADR-024 govern preview, repository architecture, existing browser conventions and review. `M02.08` owns import commitment and ledger writes. |
| `BLOCKED` | M02.06 local prerequisite acceptance remains unrecorded. The prompt pack requires human approval before advancement. [M02.06 verification](../M02.06/VERIFICATION.md) |
| `PROPOSED` | Approve CSV decoding with `csv-parse` and bounded ZIP and XML reading with `yauzl` and `saxes` under G-18. Pin reviewed versions and audit their dependency tree before use. Byte and structure limits are enforced by the import layer. [CSV parser](https://csv.js.org/parse/options/) · [ZIP reader](https://github.com/thejoshwolfe/yauzl) · [XML parser](https://github.com/lddubeau/saxes) |
| `PROPOSED` | Use private binary staging and read-only domain authority adapters in the synthetic composition. Keep the existing M01.08 plain-text contract separate. |
| `BLOCKED` | Hosted qualification needs approved storage/scanner and retention under G-11/G-12/G-18, authoritative validations from owning modules, and RG1 evidence. External validation remains pending. |
