# M02.09 Employee invitations and branch assignments

**Status** Approved for local synthetic implementation on 8 December 2026 IST. Requirements `WF-001`, `OWN-003`, and `SEC-002`. The invitation segment contributes to `SC-01` and M02 release gate `RG1`. [Approval](APPROVAL.md) · [Work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M02/M02.09.md) · [Master blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [M02.08 local signoff](../M02.08/APPROVAL.md)

## 1. Scope and boundaries

An elevated, verified workspace Owner creates a minimal employee record, invites the employee to the selected workspace with one reviewed branch role, and can revoke an outstanding invite or terminate workspace access. The employee signs in with an existing verified BusinessOS identity, accepts once and selects the new workspace explicitly. An employee record can exist without a linked identity. A terminated record remains available to authorized historical readers through its stable employee UUID.

Use fictional Tenant A/B in disposable fixtures. Reuse the existing workspace selection, branch settings, Cashier and Branch Manager templates and passkey step-up. Require an explicit server-side employee-management entitlement and role-grant policy. A cashier can read the scoped branch and registers and use the existing fixture sales permission checks. Nothing in the invite expands the permissions of a reviewed template.

The supported business context is stock-led manual and POS operations. Staff payroll, compensation, attendance, employee self-service, custom roles, owner transfer, identity provider changes, rehire and native storefront features are outside M02.09. The order domain owns order tables, attribution splits and reporting rules. External validation is pending.

## 2. Primary and alternate journeys

1. **Team directory.** Use the selected workspace, allowed branch choices and reviewed role templates. The Owner creates an employee with a display name. The directory shows active or terminated employment, plus linked or pending invitation state. Team setup remains optional in onboarding. Existing activation criteria stay authoritative.
2. **Issue an invitation.** The elevated Owner chooses an unlinked active employee, intended verified email address, active branch, reviewed role, and assignment expiry. Stock approval additionally requires the existing quantity and unit fields. Confirm the branch and role, then issue the invite. Show queued, delivered, delayed, failed or expired delivery. Local tests receive the invitation through an isolated fake mailbox. Confirmed delivery grants no membership by itself.
3. **Accept.** The invite page receives an opaque proof through a URL fragment and keeps it in memory after removing it from the address bar. An invitee who needs to sign in signs in through the existing flow in another tab and returns to continue. The invite page submits the token and the intended workspace UUID in a protected request body. The server checks the signed-in user's current verified email and the exact invitation scope. Acceptance creates a MEMBER membership and the time-bounded grant in the same transaction, links the employee and consumes the proof. It never changes the session's selected workspace. After success, the invitee goes to the existing workspace selector.
4. **Handle expired or unavailable invitations.** Invalid, expired, reused, revoked, wrong-address and wrong-workspace submissions display a single “Invitation unavailable” state. Entering a secret at the wrong workspace or using a different account leaves an eligible invitation intact. The existing Owner session may revoke or explicitly replace a pending invitation. Replacement invalidates the old proof atomically even if old delivery is in flight.
5. **Offboard.** The Owner reviews scope, confirms the destructive action and provides a bounded reason. The transaction marks the employee terminated, revokes any pending invitation, suspends the linked membership, increments its version and revokes all of its active assignments. The next request for that workspace fails for each affected session. A person can still use a separate membership in another workspace. Leave append-only historical attribution intact.
6. **Accessible states.** Use ADS workspace panels and shared controls, a labeled directory with status text, and stacked forms on narrow screens. Keep validation next to each field, preserve nonsecret input on recoverable errors, move focus to the outcome heading, allow cancellation before submitting, and announce state changes. For stale state, reload the authoritative record before attempting a new mutation. On session or workspace change, clear cached scoped rows and actions. [ADS 1.0](../../design/DESIGN_SYSTEM.md)

## 3. Domain ownership

| Boundary | Responsibility |
| --- | --- |
| Employee and invitation | Minimal employee directory, invitation lifecycle, delivery state, recipient proof, private event facts and retained employment history. |
| Identity | Current verified recipient match supplied as a transaction-bound yes/no result, session validation and proof handling. Use the existing canonical address and keyed comparison. No browser access to Identity's verified contact rows. |
| Workspace | Create one verified MEMBER membership on acceptance, preserve its ID and suspend it with revision increment on offboarding. Reject existing owner or member collision instead of merging records. Preserve monotonic session context versions and repeat authorization from live membership. |
| Roles and branches | Validate the Owner role policy at issue and revalidate approved role revision, expiry, branch and limits at acceptance. Assign or revoke through role-domain transaction methods. Effective permission resolution checks current assignment expiry and existing maker-checker and field constraints. |
| Orders | Preserve immutable actor/cashier/selling-employee/approver attribution from its owning command. Ready the stable employee reference for a future tenant-safe FK without creating a production order or attribution table here. |

Publish versioned private facts `staff.invitation.issued`, `staff.invitation.accepted`, and `staff.employee.offboarded` with opaque IDs and revisions. A local signed outbox consumer may deliver the issued fact to the injected fixture mailbox using the private encrypted delivery envelope. Keep recipient, token and employee name outside event payloads. Acceptance and offboarding are immediately authoritative. A delayed delivery cannot revive or authorize an invitation.

## 4. Persistence

| Proposed relation | Fields and invariants |
| --- | --- |
| `employees` | Composite PK `(tenant_id uuid,id uuid)`; normalized bounded display name; `employment_status` ACTIVE/TERMINATED; optional `membership_id,user_id` paired with composite tenant/member/user FK and unique `(tenant_id,membership_id)`; positive bigint safe-integer revision; UTC create/update/termination times; bounded termination reason. Preserve the stable ID and linked membership after termination. |
| `employee_invitations` | Composite PK `(tenant_id,id uuid)`; tenant-safe employee, acting membership/user and branch FKs; reviewed role code/revision FK; paired optional exact stock quantity `numeric(20,6)` and unit code using the existing role rules; normalized recipient keyed digest and sealed address only while needed; unique 32-byte proof digest; expiry and assignment expiry; PENDING/ACCEPTED/REVOKED terminal facts, expiry derived from current server time; accepted member ref and UTC timestamps; delivery state and revision. At most one outstanding invite per employee. Close expired rows under the employee lock before replacement. |
| `employee_invite_delivery` | One purpose-bound sealed payload per invite, composite tenant/invitation FK, finite expiry, delivery state, attempts, due time and lease epoch. Bind encrypted contents to tenant and invite IDs. Erase the payload after delivery, revoke or expiry. The outbox carries the opaque delivery reference only. |
| `employee_commands`, `employee_access_audit` | Tenant-scoped command key fingerprint and durable result reference. For acceptance use the authenticated global user plus invitation identity rather than a membership the invitee does not yet have. Persist only safe IDs, state transitions, actor and reason code with request correlation. Use restrictive FK actions and an append-only audit guard. |
| `role_assignments.expires_at` | Add nullable UTC expiry. Existing assignments preserve the current contract and retain null. New invite-originated assignments require expiry. Effective queries ignore expired rows; a later new grant of the same role/branch closes an expired active row through the role owner under its existing tenant lock before the unique index is reused. Retain historical rows and expose temporal outcome to the Team view. |

Index `employees(tenant_id,id)`, invitation lookups by tenant/employee and digest, dispatch by state/due time and scoped active grants by tenant/member/branch. There are no financial writes. Stock quantity is an exact legacy role limit supplied in the authoritative unit. Currency and payroll rules are **NOT_APPLICABLE**.

Acceptance locks the verified session, target tenant, current issuer membership, employee, invitation and affected membership/branch facts using existing cross-module lock order. Do not lock another party's session while holding a tenant lock. Offboarding removes the target membership's workspace authority across sessions synchronously without altering global auth state or other tenants' memberships. Rehire requires a separately approved transition. Use an additive fixture migration, preserve existing memberships and assignments, and default to no new routes, controls or grants until the synthetic composition opts in.

## 5. Versioned REST and client contracts

All paths below are relative to `/api/v1`. Team routes require the existing browser cookie and `X-Workspace-Context-Version`. Writes require same-origin CSRF and `Idempotency-Key`. Employee and invitation mutations require a strong `If-Match` for the resource named by the route. Read responses use private no-store. Accept uses the authenticated global identity and invitation proof to resolve the only permitted target. Ignore the caller's currently selected workspace for acceptance.

| Method and path | Request and response |
| --- | --- |
| `GET /employees` | Optional `limit` (25 default, 100 max) and opaque cursor. Returns `200 {items: EmployeeView[],nextCursor}`. |
| `POST /employees` | `{displayName}` trimmed 1–120 characters. Returns `201 EmployeeView` plus employee ETag. |
| `GET /employees/{id}` | Returns `200 EmployeeView` plus employee ETag. |
| `POST /employees/{id}/invitations` | Employee ETag, `{email,branchId,roleCode,roleRevision,assignmentExpiresAt,maxApprovalQuantity,approvalUnitCode}`. Returns `202 InvitationView` plus invitation ETag. Replaces a pending invite for the same employee only after explicit revoke, or if it expired. |
| `GET /staff-invitations/{id}` | Returns `200 InvitationView` within the Owner's selected workspace, with invitation ETag. |
| `POST /staff-invitations/{id}/revoke` | Invitation ETag, `{reasonCode:"INVITE_REPLACED"|"ACCESS_REMOVED"}`. Returns `200 InvitationView` with new ETag. |
| `POST /staff-invitations/accept` | `{workspaceId,proof}` with verified signed-in identity, CSRF and idempotency. Returns `200 {workspaceId,employeeId,membershipId,acceptedAt}`. Same actor and exact key can recover an ambiguous response while authorization remains valid. Any different-key replay returns neutral invitation unavailability. |
| `POST /employees/{id}/offboard` | Employee ETag, `{reasonCode:"EMPLOYMENT_ENDED"|"ACCESS_REMOVED",acknowledged:true}`. Returns `200 EmployeeView` with new ETag. |

`EmployeeView` contains `id,displayName,employmentStatus,memberId,invitation,version,createdAt,terminatedAt`. `InvitationView` contains `id,employeeId,branchId,roleCode,roleRevision,status,deliveryStatus,expiresAt,assignmentExpiresAt,version`. Nullable timestamps and unlinked refs use null. Accept proof is 32 random bytes encoded as 43-character base64url. Template codes and limit combinations match M02.04. Assignment expiry is an explicit UTC timestamp applied at authorization time; a proposal for synthetic qualification limits it to a future instant within 90 days and after the invite can be redeemed. Existing branch and role reads remain the canonical pickers. Any new client methods are additive.

Example: invite a synthetic verified staff address as `CASHIER_SALES` revision 1 at Tenant A's branch A1 with both limit fields null. Reject a client-supplied membership kind, arbitrary permission array, owner role, foreign branch, past expiry or recipient proof reused by another account. Use `400 VALIDATION_FAILED`, `401 UNAUTHENTICATED`, `403 FORBIDDEN`, neutral `404 INVITATION_UNAVAILABLE`, `409 VERSION_CONFLICT` or scoped replay conflict, `422 SEMANTIC_INVALID`, `429 RATE_LIMITED` and `503 UNAVAILABLE`. Report request IDs without proofs or addresses.

## 6. Security and privacy

| Actor | Allowed access |
| --- | --- |
| Verified Owner with elevation and entitlement | Own selected tenant's employee records and approved invitation, role and offboarding commands. Cannot confer Owner, platform scope or access to a foreign branch. |
| Verified recipient with valid scoped proof | Redeem once against matching verified address and tenant; receive only own resulting membership references. Requires existing login and the proof. |
| Cashier or Branch Manager | Only existing scoped fields and actions within current grants, including grant expiry. Deny employee directory, role administration and compensation fields. |
| Delivery worker | Claim one allowed sealed fake-mailbox payload through signed purpose-bound reference. Cannot grant access, select a tenant or read unrelated recipient contents. |
| Expired, suspended, unauthorized or foreign actor | No permission and no sensitive object existence disclosure. |

Protect write paths with cookie auth, exact-origin CSRF, strict body schemas, compare-and-consume proof and tenant composite references. Bind proofs to purpose, tenant and invite, use no-store and no-referrer on the invite page and avoid browser storage, query strings and messages containing raw data in operational logs. Rate-limit issue by tenant and verified issuer, and acceptance by authenticated user and coarse network key. Do not rate-limit by raw contact. Use separate safe limiter identifiers. No provider webhooks or external credentials in the local slice.

## 7. Scale and recovery

Qualify two fictional tenants, A with two branches and B with one, and a representative directory of 250 employees. Measure actual request and indexed page-query duration, replay concurrency and lock wait using disposable PostgreSQL. Proposed fixture limits are 10 pending invites per tenant, 10 issue attempts per minute per issuer, 20 accept attempts per minute per signed-in user and three bounded delivery attempts. These values require local policy approval and do not imply production limits.

Use a single conditional accept transition and tenant-scoped idempotency. Preparation and enqueue are recoverable from durable lease/outbox state. Fenced retries recheck status and expiry before synthetic delivery, and reuse a stable fixture mailbox delivery key. Expired or exhausted delivery never links a membership. Offboard and accept serialize to prevent grant resurrection. Superseded proofs cannot accept even when a delivery was already dispatched.

## 8. Verification plan

| Case | Fixture and expected assertion |
| --- | --- |
| `M029-01` | Owner creates unlinked employee, requests A1 Cashier grant with expiry, fake delivery supplies the proof, intended verified user accepts, selects A and reads only A1. Exactly one scoped membership, employee link, assignment and acceptance event exist. |
| `M029-02` | Another verified user with the link, wrong workspace, expired/revoked proof and a different-key replay all fail neutrally. Concurrent exact retries and different-key acceptance prove at-most-once state. |
| `M029-03` | Staff, basic authority, bad CSRF, foreign branches/employees, unauthorized role codes and forbidden fields fail closed. Existing inactive branch or approval revoked after issue prevents acceptance. |
| `M029-04` | At expiry, A1 access is denied. Offboarding suspends the linked member and removes the selected workspace from all affected sessions. A pre-existing Tenant B membership still works. Stable Employee ID and append-only audit remain after termination. No fixture money or stock changes. |
| `M029-05` | Simulate ambiguous dispatch, lost lease and retry exhaustion. Replacement invalidates the first proof. Fresh and upgrade migrations pass schema drift and retention guards. Read an older workspace and a pre-existing nonexpiring role after migration. |
| `M029-06` | Playwright exercises the Owner and invitee sequence, keyboard focus, validation loading/denied/stale states and reflow at 320–1920 px. Measure contrast against actual ADS surfaces, verify reduced motion, inspect captures and record assistive-technology gaps. Validate additive OpenAPI generation. |

After approval use disposable PostgreSQL and Redis with local synthetic identity and delivery fixtures in `tests/employees/`. Run API and web builds, Prisma validation/generation, typecheck, lint, generated contract checks, security regression and Gitleaks. Execute browser and native fixture suites and preserve actual outcomes. Full `SC-01`, a hosted email route, a real order and downstream attribution reporting require separate evidence.

## 9. Operations

Record bounded invite/delivery/accept/offboard outcomes, request correlation and redacted rejection reason. Alert on sustained queue delay, repeated failed delivery and application authorization anomalies; qualify thresholds with observed data. Operators use scoped revoke/replacement and recovery on the existing delivery identity, without obtaining raw codes through logs. Local fixtures and captures use synthetic data.

Roll back by disabling invitation admission and delivery, stopping the worker and fencing leases. Preserve employee, acceptance, role history, offboarding and audit facts. If deployed code starts to rely on timed role grants, retain expiry enforcement on rollback or disable the affected operations fail closed. Keep additive tables compatible with the previous workspace reader. Before any hosted rollout require approved privacy, retention, provider and incident handling policies.

## 10. Decisions and tradeoffs

| State | Decision or owner |
| --- | --- |
| CONFIRMED | Master `WF-001`, `OWN-003`, `SEC-002`, ADR-003/004/006/014/024 and M02.08 local signoff. M02.02/03/04 own context, branches and reviewed permission templates. G-10 payroll decisions are outside this baseline. |
| CONFIRMED | Roni paul approved the local design using existing verified login, a single-use 24-hour invitation, replacement after expiry/revoke, bounded role expiry and workspace-scoped offboarding. [Approval](APPROVAL.md) |
| CONFIRMED | Fake mailbox for isolated qualification with encrypted payloads and existing outbox/Redis. Hosted delivery decisions remain open. [M00.01 evidence](../M00.01/IMPLEMENTATION_EVIDENCE.md) |
| BLOCKED | Hosted G-01/G-18 invitation delivery, actual send budgets and rollout G-11, G-12 employee contact retention, independent security review and RG1. Existing owner signup/reset email and M02.04 staging authorizations have their own scopes. [M02.01 approval](../M02.01/APPROVAL.md) · [M02.04 approval](../M02.04/APPROVAL.md) |

Requiring verified address plus proof prevents possession of the link alone from granting workspace access. Retaining the employee ID preserves future historical attribution. Workspace-wide revocation removes this tenant's authority without interrupting the same user's work for another authorized organization.
