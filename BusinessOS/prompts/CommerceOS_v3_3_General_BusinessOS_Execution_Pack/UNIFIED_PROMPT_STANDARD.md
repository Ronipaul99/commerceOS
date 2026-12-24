# Unified prompt operating standard

One work item = one saved prompt containing Phase A (design), Phase B (implementation or evidence creation) and Phase C (test/verify). That is **not** permission to skip risk-based approval.

- **M00:** documents/reviews only. No code. M00.01 is hypothesis mapping; no interviews.
- **Standard items:** proceed across phases in a single Codex run if prerequisite decisions and code exist. Stop after evidence for human review and merge.
- **High-risk items:** first run stops after design approval blocker; founder/qualified reviewer must approve before resuming the same prompt; independent review before merge. Do not fake independence by having same context write its own signoff.
- **M08:** measurable internal synthetic QA/performance/recovery; external merchants are not available. Signed external UAT is not a completion requirement for internal QA but remains a separate launch blocker.
- **M-F:** deferred, no native storefront/builder/checkout implementation.
- **Block:** when the master conflicts with code, a provider/financial rule is undecided, mandatory tests can't run, or a real external approval is needed. Never silently lower standards or claim completion.

Each prompt asks for exact design specs, domain invariants, migration, OpenAPI, UI states, access control, retry/failure handling, tests and actual run results, scaled to feature applicability.


## v3.4 product direction and revision
Read master §0.2 and each prompt’s §1A operational acceptance. Preserve complete feature contracts, human/system split, routine action and adverse recovery checks. Capture usability measures or NOT_RUN. Never replace the full technical design with a simplified UI. New behavior requires an approved delta; planning/assurance/deferred work retains its original limits.

## Barcode workflow checks

For a linked §1A item, read its [BC adjustment](../../docs/product/BARCODE_FLOW_PLAN.md#prompt-coverage). In design identify the actor, code type, permitted scope, resolved identity, manual path and exact command that changes state. Separate the original contract from any pending delta. Preserve the original gates. For authorized behavior test wrong and repeated scans, manual parity and failure recovery, then record actual device evidence separately from simulated input. An earlier item retains its evidence and status pending separate change approval.

## Checkpoint adoption
Use the [transition specification](../../docs/transition/M02_TRANSITION_SPECIFICATION.md) for existing M00–M02 work. Retain original exact feature contracts, preserve status history, and require approved delta and applicable regression evidence. Never interpret migration as permission to execute later prompts.
