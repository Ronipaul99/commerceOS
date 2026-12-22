# M04.06 — Customer dedupe, merge and history preservation

23 December 2026 · CRM-001 · CRM-AC2 · SEC-004 · PROD-034 / B12

[Approved design](DESIGN.md) · [Verification](VERIFICATION.md) · [Prompt](../../../prompts/Amibey_BusinessOS_v3_4_M02_Transition_Pack/prompts/M04/M04.06.md)

The requester approved the high-risk Phase A design before code in this conversation. This authorizes synthetic implementation and verification. Independent review, human merge approval, production use and later work items retain their own gates. Base c2a68f8 includes the existing local work through M04.05 in the working tree. No commit or PR created.

## Implementation map

| Contract | Files and effect |
|---|---|
| Branch and history preservation | [SQL migration](../../../packages/database/fixtures/migrations/20261223000200_customer_merge/migration.sql), [Prisma](../../../packages/database/fixtures/schema.prisma) and infra/release/m02-migration-rehearsal.json. Add verification proofs and append-only customer_merge_links, branch-matched foreign keys, database guard, root lookup and indexes. No backfill or customer rewrites. |
| Matching, preview and audit | [merge.ts](../../../apps/api/src/customers/merge.ts) verifies current proof versions and decrypted channels, computes confidence, signs short-lived directional previews and scoped cursors, serializes confirmation and pages original activity. Shared phone requires explicit independent corroboration. |
| Integration | [service.ts](../../../apps/api/src/customers/service.ts), [controller.ts](../../../apps/api/src/customers/controller.ts), http/transport.ts, workspaces/feature.ts and synthetic.ts. Existing workspace authority, active branch, elevated verified owner and synthetic policies. Lookup resolves aliases, direct historical detail remains available, retired writes fail, anonymous selection stays null. |
| Contracts | [OpenAPI](../../../packages/api-contracts/openapi.json), packages/api-contracts/src/index.ts and packages/api-client/src/index.ts. Added scoped GET duplicates and timeline, POST merge/preview and merge. Existing customer read DTOs gain optional merge capability and alias metadata. The original single-profile history and download stay scoped to the requested ID. |
| Atomic event | [verification.ts](../../../apps/api/src/customers/verification.ts). One crm.customer_merged v1 outbox event per link. The existing signed customer-verification worker checks the immutable matching link, scope, generation, correlation and payload. No contact values in the event. |
| Experience | [Customer screens](../../../apps/business-web/app/%28owner-auth%29/workspaces/customers/) in directory.tsx, merge.tsx, access.ts and customers.module.css. Sell → Customers → View profile → Possible duplicates → Review match. Compare direction, swap, keep separate or confirm. The combined view warns on conflicting consent, names the originating profile ID, and provides Review merge and read-only original details. No sidebar additions. |
| Fixtures and tests | scripts/local/session.mjs and tests/workspaces/fixture.mjs pass the explicit policy. [Merge fixtures](../../../tests/customers/merge-fixture.mjs), [native](../../../tests/customers/merge.test.mjs), [upgrade](../../../tests/customers/merge-migration.test.mjs), [browser](../../../tests/customers/merge-browser.test.mjs). No raw customer proof endpoint. |

## Demonstration and critical limits

Use the CM06 HTTPS fixture to create both profiles and attach synthetic proof to each. A normal local profile with matching text or consent alone will not show a verified suggestion. Customer verification through real providers remains undecided. Editing a profile expires the prior version of proof. A purchase alone does not invalidate proof. Any linked profile change makes a pending comparison stale.

Customer references point at the original record. The group is derived via immutable links, including repeated merges. A merge receipt records both original versions and IDs. There is no transfer of consent, balance or financial authority. The audit records the approving membership, reference, reason, direction, evidence types, timestamp and corroboration. The technical proof of downstream preservation uses synthetic external foreign keys plus the actual purchase event ledger. Native customer order, invoice, payment and return workflows are unavailable at this milestone.

## Operations, review and rollback

1. Control confirmations with customerMergePolicy. Keep customerPolicy and the alias-aware code for existing groups. The local synthetic composition enables both. No production or staging provider enabled.
2. Monitor existing HTTP error/latency signals, verification backlog and dead letters. Investigate inconsistencies using opaque correlation IDs and scoped link records. Never log proof material, contact values or tokens. Direct database access belongs to controlled fixture or operator processes only.
3. For a mistaken or suspect link stop confirmations and affected selections, preserve original data and evidence, and escalate for authorized correction review. Subsequent references require impact assessment. No automatic unmerge.
4. For rollout faults stop confirmations, drain or quarantine jobs and preserve audit and the additive schema. With any committed link keep alias resolution and retired-write protection active. Revert to previous writers only when there are no links. Rehearse coordinated database and key restoration in isolation and reconcile counts before any cutover.
5. Review branch and tenant controls, proof provenance, preview replay, cross-profile disclosure, consent, originals and downstream references independently before merge. G-08 messaging, G-12 live privacy and retention, G-06/G-17 financial documents and later RG2 decisions remain outside this approval. No external user validation or release claimed.
