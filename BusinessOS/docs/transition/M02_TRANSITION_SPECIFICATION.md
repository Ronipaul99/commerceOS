# M02 transition and compatibility specification

**Baseline:** v3.3 work-item pack → v3.4 PROD-034. **Checkpoint:** founder reports M00–M02 completed. The supplied documentation does not verify the actual repository, code, gates or test evidence. This is a transition overlay, not a new business scope, product version or release gate. The canonical master and approved amendments retain authority. Do not import sample status files into the live tracker.

## Objective
Retain the completed build and move to the proactive BusinessOS direction: 16 complete first-class modules, simple daily work, owner oversight, role-specific execution, single-entry coordination, approved automation and accurate numbers. Initial market focus social/live sellers and small omnichannel retailers; broader small/mid-size stock-led businesses remain supported within approved scope. Use the existing ADS 1.0 reference. The exact seven-group sidebar asset is pending confirmation in this checkout. See the [navigation evidence](M02_RECONCILIATION_PLAN.md#navigation-reference). No wholesale UI replacement or stack migration.

## Checkpoint plan
| Stage | Inputs | Deliverable | Stop condition |
|---|---|---|---|
| T0 inventory | live git, master, ADRs, 27 historical IDs, tests, current UI | actual repository audit, source/version manifest, baseline test results, conflict and risk register | no destructive change; missing source or blockers flagged |
| T1 documentation adoption | v3.4 package, live docs and amendments | synchronized master, product/UX docs, roadmap, all prompt references, trace map | owner review; no runtime changes |
| T2 M00 revalidation | six planning items | updated product hypotheses, responsibility map, invariant and decision/QA trace | planning only, review required |
| T3 M01 revalidation | ten foundation items | verified platform contracts and only necessary approved deltas | high-risk design approval and independent review; no unnecessary rebuilding |
| T4 M02 revalidation | eleven identity/setup items | guided existing workflows, verified role/tenant/branch scope, import/recovery, actual screenshots/test results | one approved delta at a time; no later-module implementation |
| T5 continuation review | all actual evidence | 27-row disposition, unresolved gaps, RG0/RG1 applicable evidence, next eligible prompt | owner/reviewer decision; do not auto-run M03 |

## Classification and preservation rules
For each historical item classify `RETAIN_VERIFIED`, `DOC_ONLY`, `UX_DELTA`, `ENGINEERING_DELTA`, `REVALIDATION_ONLY`, `BLOCKED`, or `NOT_APPLICABLE_WITH_REASON`. Distinguish reported completion from observed implementation and current approval. Preserve original IDs, original completion status, commits and historical evidence, even if further validation is required. Create linked `TR-M02-###` delta proposals only for confirmed differences. Each proposal records legacy IDs, concrete observed gap, intended behavior, exact files/contracts/migrations, risk, prerequisites, approved design, acceptance, rollback, evidence and reviewer. A new delta is pending until approved; a previous DONE is not permission to implement unapproved changes. Do not fabricate or bulk reset statuses. If old tests fail, record and triage separately; never silently weaken assertions.

## M00–M02 review coverage
The accompanying CSV covers all 27 IDs from the original execution inventory (6+10+11), including exact legacy requirement traces. Its review criteria are conditional: inspect actual code and reuse compliant behavior. No assumed screens/routes, missing features, provider choices or database changes. M00 is documents only. M01 foundation changes only if evidence establishes a gap; M02 is the likely UX refinement area, not an assumption of defects. If already compliant, retain without rewriting.

## M02 everyday experience requirements
- Existing approved registration/verification/recovery: clear next action, error/retry, no changed security policy, no fabricated OTP or new provider.
- Workspace setup: current tenant creation and switching, legal/business settings, first branch/location and owner identity; show what is required, optional and blocked. Use only actual authorized workspace data. Prevent stale scope after switching; no fake plan or metrics.
- Onboarding: keep all ten existing server-backed steps and readiness checks. Present essential-first, progressive disclosure, meaningful progress, saved drafts, resume, conditional optional skip and links to fix blockers. No premature operational activation, no bypass of mandatory stock/payment/tax/invoice requirements. Optional business-mode personalization remains pending UX-EXP-01 if new behavior is required.
- Data import: preview, understandable errors, rejected-row download, explicit commit/partial acceptance, resumability and no duplicate authoritative records. Do not invent the M03 ledger if not present; identify dependencies and block affected readiness claims until verified.
- Team: role templates, assignment, branch scope, invite/revoke, plain language and audit; no attendance or payroll runtime before its work items.
- Shell: retain the approved ADS and current navigation. Assess the supplied sidebar criteria when Product and Design confirm the exact asset and approved scope. Unreleased pages must not pretend to work; follow existing visibility/entitlement rules and use honest empty/disabled states where authorized.

## Verification before continuation
Run actual repo commands, not guessed scripts. Capture pre/post lint, typecheck, builds, unit/integration/contract tests and applicable browser E2E/accessibility. Test synthetic A/B isolation, branch restrictions, token/session/revocation, draft activation, import validation/idempotency, historical data, job replay and recovery. Check same inputs yield same authoritative results; migration changes must be additive/backward compatible or explicitly reviewed with a rehearsed backup/recovery plan. Never operate production data or deploy. Test interruption/error UX. Preserve existing exact work-item acceptance criteria. SC-01 full integrated test includes later transaction dependencies; record which portions actually ran and which are blocked; do not mark a missing test passed or waive the real gate. Treat RG0/RG1 exactly as defined in master and require actual evidence/approvals. No external merchant validation claim.

## Handover
Report paths changed, 27 dispositions, approved deltas and review status, actual commands/results, missing tests, pending decisions, data/API compatibility, rollback, prompt synchronization coverage and reviewer evidence. M03.01 is the expected next baseline item only if actual tracker, transition-relevant gaps, original prerequisites and applicable approvals permit it. If another item is outstanding or a gate is blocked, identify that item instead. Never run it automatically. Later core modules remain complete within their approved scopes; full accounting, authoritative offline POS, expanded automation, presets and storefront remain subject to existing decisions. No change to P0/P1/P2/F, G-01…G-18 or RG0–RG7.
