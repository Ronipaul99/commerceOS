# M02.06 ten-step resumable onboarding

**Status** Scoped to synthetic Tenant A and Tenant B after recorded M02.05 prerequisite acceptance. Requirements `OWN-002`, `OWN-003`, `OWN-007` and `SC-01`. Milestone exit `RG1`. [Work item](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/prompts/M02/M02.06.md) · [Binding blueprint](../../../prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md#5-merchant-onboarding-and-operational-setup-p0) · [Verification](VERIFICATION.md)

## 1. Scope and boundaries

A verified Owner with an active membership selects an existing draft workspace, saves the ten guided steps, resumes from another signed-in session, reviews server-verified readiness and requests activation. Tenant A is a fictional single-branch stock-tracked business. Tenant B is a fictional multi-branch stock-tracked business. They exercise manual trade and explicitly authorized POS setup as applicable. These workflows are hypotheses. External validation remains `PENDING`.

Onboarding owns draft progress, task skips, readiness reports and the activation decision. It calls owning modules for settings and authoritative evidence. The Tenant boundary owns the workspace transition. The Owner and activation permissions are subject to a server-side feature entitlement and active workspace context. Merchant payment providers, statutory issuance, live storefront, external channels, services and regulated item flows remain gated by their owning work items. Draft workspaces are absent from public projections.

M02.05 supplies effective business-profile configuration. M02.07 and M02.08 own import validation and commitment. Item, stock and sample transaction evidence come from the relevant later modules. Their absence is exposed as unavailable readiness evidence. A synthetic automated fixture can exercise onboarding's consumer logic without claiming that the downstream operations ran.

## 2. Primary and alternate journeys

The selected Owner opens `/workspaces/onboarding`. The page fetches the ten steps, outstanding checks and last save metadata. Returning with the same membership after logout loads the latest authorized server draft. Switching workspace clears the previous view and discards late responses. Canceling a form drops unsaved edits. Closing the page or losing a response leaves committed saves intact. Retrying the same command is safe under its idempotency key.

Persist `NOT_STARTED → IN_PROGRESS → READY_FOR_REVIEW → ACTIVE` for the wizard. The tenant begins `DRAFT`. It becomes `ACTIVE` only through authorized activation. Validation establishes `READY_FOR_REVIEW` when machine-verified checks pass. Step 10 then awaits the Owner signature, recorded atomically at activation for that exact evidence version. Changes to draft inputs or observed authoritative evidence invalidate a ready review and return a draft flow to `IN_PROGRESS`. A tenant suspension denies continuation and surfaces the `SUSPENDED` condition. An active tenant can revisit wizard history and settings links. Revisiting cannot repeat activation or rewrite its evidence snapshot.

| Step key | Required completion evidence | Optional path and failure behavior |
| --- | --- | --- |
| `OWNER_BUSINESS` | Verified active Owner, normalized primary contact, trade name and supported business type | Legal registration is conditional. The identity and workspace UUIDs derive from the session. |
| `LEGAL_ADDRESS` | Effective profile carries country, state or applicable administrative area, billing address, business timezone and legal invoicing name | Conditional identifiers follow the approved applicable policy. Link to the profile workflow for changes. |
| `BRANCH_LOCATIONS` | Active first branch, primary stock location and valid fulfilment origin belong to the selected tenant | Extra branches, warehouses and hours are optional. Suspended or foreign locations fail validation. |
| `CATALOG_POLICIES` | Supported stock-tracked item type, SKU policy, typed attributes, units, visibility and safe stock controls | Merchant-defined presets are optional. No vertical template is required. |
| `DATA_IMPORT` | One verified first SKU, or committed catalog and opening quantities backed by accepted validation | CSV import may be skipped when the first-SKU path is satisfied. Rejected rows never count as loaded. Preview and commit authority remains with M02.07/M02.08. |
| `PRICE_TAX_INVOICE` | Configured inclusivity, rounding, invoice policy and tax posture, with documented issuance state | Optional and jurisdiction-specific settings only under applicable gates. Block absent mandatory settings or unapproved attempted issuance. |
| `PAYMENT_COLLECTIONS` | At least one permitted collection method and an authorized evidence and verification policy | External gateway and settlement account are optional. An unverified method cannot satisfy readiness. |
| `FULFILMENT_RETURNS` | Valid delivery or pickup mode, dispatch location, owner and cancellation and return policy | Courier credentials and SLA are conditional. Never invent periods or prices. |
| `TEAM_CHANNELS` | Verified Owner permission and safe explicit manual/POS settings for enabled paths | Staff invites and future channel choices are optional. Disabled channels stay disabled. |
| `GO_LIVE_CHECK` | Owning modules attest a test product, inventory, sample sale, receipt, stock reconciliation and authorized export access. A verified Owner signs the current checklist. | Payment sandbox and notification drill are optional. Signature carries authenticated actor, timestamp, evidence version and limitations. |

Each of the ten required steps reports `NOT_STARTED`, `IN_PROGRESS`, `COMPLETE` or `BLOCKED`. The separate optional tasks report `SKIPPED` once saved. Required steps become complete when the applicable machine checks pass, including any approved alternative. Missing mandatory settings link to the owning screen where available. Draft, saved, skipped, blocker, stale, unavailable, expired-session and forbidden states have explicit text. A lost write response can retry with the original key. On version conflict, loading the latest revision preserves the current edits when the membership is still selected. Use keyboard-operable sections, visible field errors, returned focus and a one-column mobile layout.

After checking readiness, the wizard reloads the progress resource for the same selected workspace. The checklist, step indicators, and progress count use that single snapshot. Unsaved inputs remain in the current form.

## 3. Domain ownership

Onboarding owns `readProgress`, `saveStep`, `validate` and `requestActivation`. Consume membership, profile, branch, stock, import, permissions and transaction attestations through typed trust boundaries. Client-supplied booleans, imported CSV contents and pending profile proposals cannot satisfy a check. Profile publication and maker-checker remain with M02.05. Branch stock and fulfilment locations come from M02.03. The Tenant module owns the `DRAFT → ACTIVE` write through a scoped transaction-bound command. The current service creates drafts and has no such command today. [Tenant design](../M02.02/DESIGN.md) · [Profile design](../M02.05/DESIGN.md)

The activation command rechecks the current selected context, active role, fresh step-up and authoritative eligibility within the commit boundary. Changes to authoritative versions invalidate the review. Commit the wizard activation snapshot and one audit fact with the tenant transition. Any activation event uses the existing outbox in that transaction once an event consumer is declared. No worker, external side effect or new event consumer is required to calculate readiness. Reads come directly from current server state.

## 4. Persistence

| Proposed relation | Shape and invariants |
| --- | --- |
| `onboarding_flows` | `tenant_id uuid` PK and tenant FK, state enum, positive safe-integer `revision bigint`, `policy_revision text`, nullable reviewed evidence digest and timestamps, actor membership, created/updated times. One flow per tenant. Activated snapshot and actor/time are immutable. |
| `onboarding_steps` | PK `(tenant_id,step_key)`, FK to flow, approved step-key check, versioned bounded JSON draft, positive safe-integer step revision, optional skip keys, actor membership and timestamp. Composite `(tenant_id,membership_id,user_id)` membership reference. Progress state derives from saved revisions and current readiness. Draft branch and location references are verified under owning-module locks at save and activation. Storing intents rather than foreign keys on those resources lets the branch module retire settings and makes affected drafts return to review. |
| Activation audit and replay | Keep one immutable activation audit row per tenant with the accepted digest, revision, membership, request correlation and timestamp. The replay ledger is scoped by tenant, actor membership and idempotency key with a canonical command fingerprint. Retries return current progress for drafts and the original activation for a still-authorized Owner. The ledger excludes raw inputs. |

State and revision constraints reject unsupported values. Use direct PK progress reads and the existing indexed tenant/branch/profile authority lookups. Establish flow on the first authorized save. Existing active workspaces have history only where evidence exists. Avoid synthetic status backfills. Apply an additive Prisma migration after the profile migration and qualify it on disposable PostgreSQL. Use the established session → selection → tenant → membership order before flow and step locks. Recheck `If-Match` under lock. Roll back by disabling the feature and returning to previous compatible code, preserving committed activation and audit data. No stock quantity or money is written here. Any displayed evidence uses owning module decimal quantities and integer minor units with configured currency exponent.

## 5. Contracts

All routes use the existing browser cookie transport and `X-Workspace-Context-Version`. Derive tenant, actor and membership from verified context. Write requests use same-origin CSRF checks, an `Idempotency-Key` and `If-Match` with the current flow revision. GET returns an `ETag`. Initial empty progress reports revision `0` and awaits an authorized first save. Versions returned by actual saves are positive safe integers.

| Route | Request and response |
| --- | --- |
| `GET /api/v1/onboarding` | No query arguments. `200` with `{status, revision, tenantStatus, ownerContact, updatedAt, updatedBy, steps, checks, reviewedAt, activatedAt, evidenceVersion}`. Owner contact is masked. Exactly ten ordered steps. Each entry has `{key,status,revision,draft,updatedAt,updatedBy,optionalTasks}`. Drift hides the old review and shows in-progress immediately. Validation persists the revised decision. |
| `PATCH /api/v1/onboarding/steps/:step` | Path is an enumerated step key. Body is a strict union of `{action:"SAVE", draft: StepDraft}` or `{action:"SKIP_OPTIONAL", task: OptionalTaskKey}`. `200` with updated progress and `ETag`. `StepDraft` is keyed by step, for example `{fulfilmentMode:"PICKUP", dispatchLocationId:"<uuid>"}` is accepted only for appropriate step and tenant-bound location. It never contains secrets, provider credentials or a readiness assertion. |
| `POST /api/v1/onboarding/validate` | Strict `{}` body. `200` returns `{status,revision,checks,reviewedAt,evidenceVersion}` with checks shaped as `{step,code,required,state,settingsPath}` and state drawn from `PASS`, `MISSING`, `REJECTED`, `UNAVAILABLE`, `SKIPPED`. Required failures keep the draft in progress. Only a passing decision can establish a review version. |
| `POST /api/v1/onboarding/activate` | Strict `{evidenceVersion, acknowledgment:true}`. A separately authorized exception flow would require an explicit allowlisted exception and bounded reason. No exceptions are enabled by default. `200` with `{status:"ACTIVE",revision,tenantStatus:"ACTIVE",activatedAt}` only after locked revalidation. Same-key same-purpose retry returns the prior committed activation to a still-authorized caller. |

The proposed `SAVE` drafts only hold intent or a reference to an owning-domain object. Every property below is optional while saving a partial draft. Any supplied enum is exact, any ID is a UUID, and any referenced version is a positive safe integer. Omit missing fields instead of sending null. Strings are trimmed and bounded. Referenced values must be confirmed by their owning domain before the step status can become `COMPLETE`.

| Step key | Proposed draft shape and allowed skip keys |
| --- | --- |
| `OWNER_BUSINESS` | `{tradeName?: string (1–120), businessType?: "STOCK_TRACKED_TRADE"}`. `LEGAL_REGISTRATION` is skippable only where optional under the applicable policy. Read verified contact from Identity. |
| `LEGAL_ADDRESS` | `{profileVersion?: integer}`. `ACCOUNTANT_CONTACT` is optional. Read country, address, timezone, legal name and required identifiers from the selected profile. |
| `BRANCH_LOCATIONS` | `{branchReference?: uuid, primaryStockLocationId?: uuid, fulfilmentOriginId?: uuid}`. `ADDITIONAL_BRANCHES` and `BUSINESS_HOURS` are optional. Branch references are validated inside the selected tenant. |
| `CATALOG_POLICIES` | `{catalogPolicyVersion?: integer}`. `MERCHANT_PRESET` is optional. The reference covers approved item, SKU, attributes, unit, visibility and stock policy. |
| `DATA_IMPORT` | `{firstSkuId?: uuid}` or `{committedImportId?: uuid}`, mutually exclusive. `CATALOG_IMPORT` requires a verified first SKU to be skipped. `CUSTOMER_IMPORT`, `SUPPLIER_IMPORT` and `MEDIA_IMPORT` are optional. |
| `PRICE_TAX_INVOICE` | `{pricingPolicyVersion?: integer, profileVersion?: integer, invoicePolicyVersion?: integer}`. Jurisdiction-dependent fields live in owning settings and have no generic skip. |
| `PAYMENT_COLLECTIONS` | `{collectionPolicyVersion?: integer}`. `EXTERNAL_GATEWAY` and `SETTLEMENT_ACCOUNT` are optional where applicable. Raw bank details and evidence uploads remain in owning workflows. |
| `FULFILMENT_RETURNS` | `{fulfilmentMode?: "DELIVERY"\|"PICKUP", dispatchLocationId?: uuid, returnsPolicyVersion?: integer}`. `COURIER_ADAPTER` and `COURIER_SLA` are optional when the selected path supports that. Operational ownership is checked on the server. |
| `TEAM_CHANNELS` | `{manualSales?: boolean, pos?: boolean}`. `STAFF_INVITES`, `SOCIAL_CHANNEL` and `EXTERNAL_CHANNEL` are optional. Booleans describe intent. Only effective authorized owning-domain configuration satisfies readiness. |
| `GO_LIVE_CHECK` | `{reviewNote?: string (1–240)}`. `PAYMENT_SANDBOX` and `NOTIFICATION_TEST` are optional. The activation request acknowledges the exact evidence version. The server records actor and time. |

`400` rejects malformed shapes, unsafe or unknown fields, bad keys and invalid versions. `401` covers expired sessions. `403` covers forbidden callers or out-of-scope resources without confirming their existence. `409` covers stale context and versions, changed evidence, missing activation criteria, and reused keys with mismatched fingerprints. Use existing error envelopes and request IDs. `429` and `503` cover throttling and unavailable required authorities. Update the OpenAPI input and output shapes together and regenerate client artifacts in Phase B. No public routes are proposed.

## 6. Security and privacy

| Actor | Progress | Save and validate | Activate and override |
| --- | --- | --- | --- |
| Verified selected Owner with feature permission | Read own tenant; masked contact | Own tenant through scoped fields; transactional permission recheck | Fresh step-up and separate activation permission. Override requires declared exception authority and recorded reason. |
| Staff, cashier or unselected authenticated actor | No wizard access by default | Deny | Deny |
| Anonymous, expired, suspended or different tenant | No tenant or draft disclosure | Deny | Deny |

Resolve tenant and branch references against active context in the transaction. No caller-selected tenant, membership, privileged fields, external URL, or audit outcome in request bodies. Strict DTOs prevent mass assignment. Readiness cannot override isolation, safe stock controls or verified payment authority. Payment and import webhooks, private file transport and secret encryption policy belong to the owning modules. Onboarding stores evidence references and redacted outcome codes. Use the existing rate-limit, CSRF, privileged identity and redacted logging mechanisms. Session expiry and workspace changes clear sensitive browser state. No anonymous tenant discovery or public draft cache.

## 7. Scale and recovery

Primary access is one fixed worst-case list of ten steps per signed-in Owner with sparse writes. Test two tenants with duplicate saves, competing tabs, stale selection and one activation contention case. Measure query and lock duration on PostgreSQL and document the actual environment. No production SLO, fee or request volume is assumed. Use bounded owner-domain queries with tenant-qualified indexes and fail closed on unavailable evidence. Avoid cross-tenant locks and keep network requests outside commit. Replay a lost response using the scoped key. No background queue, delayed readiness cache or DLQ is required by this slice. Any downstream consumer handles outbox replay using its established idempotent flow.

## 8. Verification plan

| ID | Test and deterministic result |
| --- | --- |
| `M026-01` | Disposable Postgres and typed HTTP. Tenant A saves all ten steps, logs out and signs in again. Its authorized draft and revisions persist. A fixture-only set of trusted attestations allows one activation. Tenant B cannot read or change Tenant A. |
| `M026-02` | Missing required profile, invoice policy, stock readiness or payment evidence blocks activation. An unavailable authority fails closed. Configuring an optional future channel is unnecessary. |
| `M026-03` | Skip the optional CSV path with a valid first SKU. Without a first SKU, step 5 is blocked even when import is skipped. A rejected import row is excluded from readiness by an import-owner assertion. Full `SC-01` uses the actual import modules once available. |
| `M026-04` | Expired cookie, foreign origin, missing CSRF, foreign branch, staff actor, malformed fields and non-elevated activation are denied. Draft tenant never appears in a public projection. |
| `M026-05` | Simultaneous save with the same version, context switch after admission, readiness-source version changes and replay of activation preserve one authoritative transition and audit fact. No stock/money changes occur. |
| `M026-06` | Connected desktop/mobile browser checks keyboard navigation, field errors, save and resume, skipped tasks, stale edits, permission and missing-item links. Run build, strict typecheck, lint, OpenAPI compatibility, redacted security scanning and native migration checks. |

Executed results and gaps are in [verification](VERIFICATION.md). Full `SC-01` includes the validation and acceptance of imported stock, staff access and the checkout/receipt paths. Fixture results cover only the onboarding consumer and its synthetic authority.

## 9. Operations

Use redacted request correlation, tenant/actor identifiers as permitted, step key, outcome and state transition. Track saves, resumptions, readiness failures, authorization failures and activation outcomes. Base alerts on observed errors and measured traffic. Restrict diagnostics to authorized operators and keep draft details out of logs. Enable the feature first in the synthetic composition. Staging requires its approved configuration, assessed migrations and RG1 tenant/security evidence before broader use. On degradation disable editing and activation and restore the compatible reader. Preserve accepted transitions and audit history. No operational cost or hosted load has been measured.

## 10. Decision log

| Decision | Status | Authority and evidence |
| --- | --- | --- |
| Scope, ten steps, lifecycle, draft privacy | `CONFIRMED` | Binding `OWN-002/003/007`, ADR-014 and scope policy. Synthetic stock-tracked evidence only. |
| Toolchain | `CONFIRMED` | ADR-024 existing Next.js, NestJS, PostgreSQL and typed OpenAPI. No new providers or selections needed for design. |
| M02.05 predecessor acceptance | `CONFIRMED` | Roni paul accepted the local implementation as the M02.06 prerequisite on 5 December 2026 IST. Hosted predecessor qualification is separate. See [recorded acceptance](PLANNING_EVIDENCE.md). |
| Tenant activation command and transaction-bound readiness adapters | `PROPOSED` | Architecture, Security and owning work items. Local test fixtures may supply isolated attestations. Live readiness needs actual authoritative sources. |
| Operational `SC-01` readiness sources | `BLOCKED` | M02.07/M02.08 import, M02.09 invite flow and later stock, sale and receipt workflows have separate owners and release gates. M02.06 must not implement those work items. |
| Live payments, invoices, policy and optional channels | `BLOCKED` | Respect G-05, G-06, G-07, G-09, G-12 and G-17 for applicable live behavior. Optional channels can remain disabled. No live policy extrapolated from a synthetic review. |
| Tenant/security acceptance | `BLOCKED` | RG1 Security and QA require real evidence of isolation, role restrictions, privileged authentication and audit before release. |

Persist small wizard drafts and references instead of duplicate domain records. This keeps activation decisions auditable and attached to the current state of the owning modules. Keep synthetic and hosted evidence distinct.
