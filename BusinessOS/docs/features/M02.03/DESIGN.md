# M02.03 Branches, stock locations and registers

**Status** Local synthetic scope. This design covers requirements §3 and OWN-003 step 3. M02 exits through RG1. [Work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M02/M02.03.md) · [Master](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [Preflight](VERIFICATION.md)

## 1. Scope and boundaries

A verified workspace owner configures the first branch, its primary stock location and fulfillment origin, then adds branches, warehouses and optional registers when the tenant's current entitlement allows it. A cashier reads the assigned branch and its register directory. Use fictional Tenant A and Tenant B only. No default operating hours are assigned. The branch configuration serves the stock-tracked manual, social and POS baseline. Services, stock movement, till opening, cash, invoice series, legal settings, invitation/grant administration, onboarding activation, and storefronts require separate work items. External validation remains pending.

Reuse M02.02 session workspace selection and transactional recheck, M01.03 REST and generated types, M01.05 execution context, and M01.10 telemetry. The module consumes a current entitlement decision and a current branch-read assignment through server-side interfaces. Synthetic authority can exercise both allow and deny decisions. Live plan quotas and eligibility remain under G-07, and generalized role assignment belongs to M02.04.

## 2. Journeys

1. An elevated owner opens **Settings → Branches and locations** from the selected workspace. The empty state offers **Add first branch** if permitted. Submit branch code/name, an initial stock location and the explicitly chosen same-branch fulfillment origin. The first active branch becomes the default in the same transaction. No register or opening hours is assumed.
2. Add a second branch, then add a warehouse and an optional cashier register mapped to an active location within that branch. Update the primary location, fulfillment origin and optional merchant-entered operating settings. Set a different active default through an audited explicit action. None of these steps makes the tenant active or creates stock.
3. An assigned cashier sees the authorized directory with a read-only state. The server denies a direct write attempt, including a request naming another branch. Unassigned branch details look unavailable. Membership revocation or a workspace switch clears the client view and cancels in-flight reads. Responses for the old workspace version are discarded.
4. An owner can edit, archive or delete from the relevant detail view. Deleting a referenced resource or the default branch fails, with guidance to resolve the dependency first. Archive is reversible only after current entitlement and relationship checks. Canceling a form has no effect. Retry an uncertain save using the original key and payload. A stale version prompts the owner to reload before resubmitting.
5. Use keyboard-operable labeled forms, field-level errors and status announcements, visible focus and text labels for default/archived/forbidden states. At phone widths stack the branches and resource lists and keep destructive actions explicit. Distinguish empty, pending, denied, unavailable, conflict, validation and success.

## 3. Ownership and consistency

Workspace Configuration owns the branch directory, stock-location and register configuration, default selection and working settings. Identity and Access Control own the session, membership and branch authorization decision. Entitlements own eligibility. Inventory owns transfers, stock changes and their source and destination evidence. POS owns shifts and money movements. Each consumer obtains the directory through its authorized contract and owns any references it introduces. The module does not write into the other modules' private tables.

Queries read current state from PostgreSQL through the selected tenant, with no shared response cache. A committed mutation and its audit record become visible together. Reconcile after reconnect or stale writes by fetching the current scoped view. There is no asynchronous side effect or consumer in this proposed slice. If a later work item needs directory events, register a typed, versioned event and use the existing outbox within that item's scope.

## 4. Persistence

| Proposed relation | Keys and rules |
|---|---|
| `branches` | UUID `id`, UUID `tenant_id` referencing M02.02 `tenants`, stable `code` varchar(32), `name` varchar(120), `status` ACTIVE/ARCHIVED, boolean `is_default`, UUID `primary_location_id` and `fulfillment_origin_id`, nullable typed `operating_hours` JSONB and nullable IANA `hours_timezone`, positive integer `version`, UTC update timestamp. Unique `(tenant_id,id)` and `(tenant_id,code)`. A partial unique index permits at most one default per tenant and a check requires that default to be active. Scoped deferrable `NO ACTION` FKs on both location references target `(tenant_id,branch_id,id)` for atomic creation and safe removal. |
| `stock_locations` | UUID `id`, UUID `tenant_id`, UUID `branch_id`, stable code, name, kind WAREHOUSE/IN_STORE, and version/update timestamp. Unique `(tenant_id,branch_id,id)` and `(tenant_id,branch_id,code)`. Scoped restrictive FK to branch. |
| `cash_registers` | UUID `id`, tenant, branch, UUID `stock_location_id`, stable code, name, version and update timestamp. Scoped restrictive FKs to branch and mapped stock location. Unique branch-scoped code and ID tuples. |
| `branch_configuration_commands` | Tenant and actor membership, bounded key, command fingerprint and recorded result. Uniqueness over tenant, actor and key. Retain for the configured retry window under the existing data-retention policy. |
| `branch_settings_audit` | Append-only UUID, tenant, membership, actor, branch and resource IDs, bounded action, resource version, UTC timestamp and request correlation. No raw address, credentials, request JSON or operating-hour values in logs. |

Preserve fixture `fixture_branch` separately. It belongs to M01 plumbing tests and is independent of M02.02's durable tenant identity. Serialize first branch/default selection, entitlement-sensitive creation, archive/delete and associated resource changes using the tenant row. Lock named branch, then location/register rows in consistent key order. Recheck eligibility, default and active-state invariants under that lock. FK restrictions and domain checks keep primary/origin locations active and block removal of referenced resources. Later business references use restrictive composite FKs. Never cascade operational history. Stable keyset read indexes begin with tenant and, for child lists, branch. Index membership and audit lookups at their scoped keys. Quantity and currency arithmetic are **NOT_APPLICABLE**.

Use an additive migration after M02.02, leaving existing tenants without branches until explicit setup. Exercise clean and incremental migration and Prisma drift. Roll back by disabling the settings composition and restoring the previous build. Preserve configuration and audit evidence for an approved recovery or later re-enable. Avoid destructive down migrations.

## 5. REST and client contract

All paths have prefix `/api/v1/settings`. Require verified session and `X-Workspace-Context-Version`. Tenant and actor come from server selection. Reads scope filter before paginating, default 25 and maximum 100, and return `{items,canManage,nextCursor}` with membership- and collection-bound cursors. Use closed JSON DTOs. UTC timestamps use RFC 3339. Every mutation requires an idempotency key. Updates, default selection and removal also require `If-Match` with the target resource version. Reauthorize replay before exposing its result.

| Operation | Input and result |
|---|---|
| `GET /branches`, `GET /branches/:branchId` | Return visible branch summaries/details. Detail fields are `id,code,name,status,primaryLocationId,fulfillmentOriginId,isDefault,operatingHours,hoursTimezone,version,updatedAt`; return ETag for detail. |
| `POST /branches` | `{code,name,initialLocation:{code,name,kind}}`, where initial location is knowingly selected as both primary and origin at creation. Return 201 branch detail with both links and its ETag. |
| `PUT /branches/:branchId` | `{name,status,primaryLocationId,fulfillmentOriginId,operatingHours,hoursTimezone}`. Return 200 detail. Operating hours may be null or use up to 28 ISO weekday/start/end entries in local 24-hour time with start before end and no overlap. Require timezone with a schedule. Overnight hours use two intervals split at midnight. |
| `POST /branches/:branchId/actions/remove` | Empty JSON object. Return 200 with `{id,version}` for a nondefault branch with no registers or business references on the branch or its locations. Delete its unused directory locations and the branch in one transaction. Return 409 when a reference blocks deletion. |
| `POST /branches/:branchId/actions/set-default` | Empty JSON object. Return 200 with the active default's details. The serial transaction clears the previous default and updates both affected row versions. A stale context or unavailable branch fails. |
| `GET/POST /branches/:branchId/locations`, `PUT /branches/:branchId/locations/:id`, `POST /branches/:branchId/locations/:id/remove` | Create `{code,name,kind}`; edit `{name,kind}`. Return typed ID/code/name/kind/version/timestamp, 201 on create and 200 `{id,version}` on eligible removal. Reject removal of a primary, origin or register-linked location. |
| `GET/POST /branches/:branchId/registers`, `PUT /branches/:branchId/registers/:id`, `POST /branches/:branchId/registers/:id/remove` | Create `{code,name,stockLocationId}`; edit `{name,stockLocationId}`. Return typed ID/code/name/stockLocationId/version/timestamp, 201 on create and 200 `{id,version}` on eligible removal. Reject references outside the parent branch or tenant. |

Examples use fictional codes `BR-A1` and `LOC-A1`. A UUID belonging to Tenant B for Tenant A's `stockLocationId` returns the same 404 as a nonexistent ID. A register from one own branch cannot adopt another own branch's location. Codes use uppercase letters, digits, underscore or dash. Normalize trimmed names to NFC. Codes and ownership identifiers are immutable. Map bad input to 400, missing session to 401, forbidden action to 403, hidden/missing resource to 404, stale/duplicate/replay mismatch/active references to 409, throttle to 429 and missing dependencies to 503. Use the standard error envelope and generated client. The settings path is internal and enabled only in the isolated workspace fixture composition.

## 6. Security and privacy

| Actor | Read | Write and field controls |
|---|---|---|
| Verified owner of selected tenant | Own workspace directory, settings and defaults, including when write entitlement is absent | Scoped configuration requires fresh elevated assurance and current entitlement. Tenant reassignment, grant changes, ownership, stock, money and billing writes are outside the contract. |
| Assigned cashier | Active assigned branch plus its locations and registers | No attach, edit or delete. A forged ID cannot select another branch for reads or writes. |
| Unassigned member, different tenant, revoked membership or support principal | Deny protected reads | Deny. A guessed ID does not confer rights. |

Resolve permissions from the current session and recheck in the transaction before duplicate replay or writes. Reject tenant, principal and role selectors in body/query/headers. Apply same-origin, CSRF and secure-cookie controls. Return private, non-cacheable responses. Scope throttling to actor and tenant through the existing transport. Webhook verification, private file storage and provider credentials are **NOT_APPLICABLE**.

## 7. Scale and recovery

Expect read-heavy settings traffic with low-frequency owner edits. Use database timeouts and bounded cursors from the existing platform. Measure concurrent owner creation vs reads, default selection races and same-tenant lock waits with separate transactions. Different tenants do not share configuration row locks. Keep required state strongly consistent at commit. No queue, DLQ or replay worker is needed. Retry a transport failure only with the same mutation key and input; retry a stale edit after reloading and confirming intent. Performance and hosted capacity remain unmeasured.

## 8. Verification plan

| ID | Proposed runnable proof |
|---|---|
| M023-01 | Disposable PostgreSQL/HTTP with two fictional tenants. Elevated owner creates two branches, warehouse, cashier register and settings, then changes default and checks authoritative rows. |
| M023-02 | Cashier sees only assigned branch. Register attachment attempt returns 403 and leaves rows/audit unchanged. Invalid location IDs and cross-scope child relationships fail at API and PostgreSQL FK layers. |
| M023-03 | Deny reference deletion/default removal, stale writes, entitlement loss and old-context replay. Duplicate and concurrent commands leave one semantic change and one audit effect. |
| M023-04 | Apply and reapply migration, validate Prisma schema and drift, typecheck/lint, OpenAPI validation and generated-client comparison. |
| M023-05 | Playwright on desktop and mobile for authorized/denied, loading, empty, stale, retry, validation and keyboard/focus behavior. Separately test scoped dependency outage and conditional rollback. |
| M023-06 | Run a recorded local contention burst against disposable PostgreSQL; inspect scoped query plans and durations. Run sustained load only with an available approved environment. |

The native and browser suites are under `tests/branch-settings`. Run them with the existing lint, typecheck, PostgreSQL migration suite and OpenAPI generator. [Commands and results](VERIFICATION.md)

## 9. Operations

Record bounded operation, outcome, latency and denied/conflict counts without tenant labels as metric dimensions. Preserve private audit references and request correlation for investigation. Health and logs reuse M01.10. Deploy only behind the authorized workspace composition, smoke-test a synthetic tenant and retain the previous artifact. A platform operator can disable admission via deployment rollback; facilitator/admin access confers no data-plane authority. Observe lock pressure and scoped DB health before setting numeric thresholds or sizing. Hosted operational acceptance, alerts, costs and recovery measurements remain unverified.

## 10. Decisions

| State | Decision and owner |
|---|---|
| CONFIRMED | Product/Architecture defined branch → location/register, verified workspace and scoped linkage under §3/OWN-003. ADR-024 covers existing toolchain. |
| CONFIRMED | Recorded M02.01 and M02.02 synthetic signoffs provide evidence within those scopes. Independent review and hosted RG1 remain distinct. |
| PROPOSED | Product/Architecture adopt this vertical slice and use the existing workspace scope with synthetic branch-read assignments and synthetic entitlement responses for local tests. G-07 and M02.04 govern live entitlement limits and generalized grant administration. |
| CONFIRMED | The saved M01 closeout at commit `7d06173`, based on `b1db40a`, records milestone acceptance. The current branch lacks this documentation commit. |
| BLOCKED | Hosted RG1 and human review are required before release. Any live branch quota requires G-07 approval and configured authority. |

Composite keys and one tenant-scoped mutation lock favor straightforward correctness over maximizing parallel settings writes inside one workspace. An explicit initial location avoids partial branch state. Additional operating settings are opt-in.
