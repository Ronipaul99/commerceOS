# M04.07 · Enquiries and follow-up pipeline

23 December 2026 · CRM-002 / CRM-AC1 · B12 / PROD-034 · STANDARD

[Design](DESIGN.md) · [Test evidence and review status](VERIFICATION.md)

## Change map

| Scope | Files relative to the repository | Implementation |
|---|---|---|
| Persistence | [Migration 37](../../../packages/database/fixtures/migrations/20261223000300_enquiries/migration.sql), [fixture schema](../../../packages/database/fixtures/schema.prisma), [rehearsal manifest](../../../infra/release/m02-migration-rehearsal.json) | Add tenant and branch scoped enquiries and immutable activities. One linked follow-up per enquiry. No backfill, changes to historical migrations or stock writes. |
| CRM-002 | [Commands and queries](../../../apps/api/src/enquiries/service.ts), [validation](../../../apps/api/src/enquiries/model.ts), [routes](../../../apps/api/src/enquiries/controller.ts), apps/api/src/http/transport.ts | Capture channel, product interest, priority, optional INR budget, owner, due time and notes. Enforce the stage graph, transition reasons and current assignment. Keyset lists and activity history return up to 20 records per page. |
| Customer coordination | [Customer reference](../../../apps/api/src/customers/service.ts), workspaces/customers/{directory,page}.tsx | Read the canonical customer and current permission within the existing transaction. Retain the original branch and customer FK. The profile shows the next open follow-up and opens a filtered pipeline with the customer preselected. No automatic profile creation or merge. |
| Contracts | [OpenAPI](../../../packages/api-contracts/openapi.json), packages/{api-contracts,api-client}/src/index.ts | Six additive operations under /api/v1/enquiries. Options, list and detail reads, creation, activities and follow-up writes. Existing workspace revision, CSRF, idempotency and version headers. |
| In-app work and event verification | [Worker](../../../apps/api/src/enquiries/verification.ts), apps/api/src/{imports/worker,inventory/verification,workspaces/feature,workspaces/synthetic}.ts, scripts/local/session.mjs and tests/workspaces/fixture.mjs | Due work reads current task state against database time. Each successful command writes one crm.enquiry_changed v1 event containing only enquiry ID and action in the payload. Signed BullMQ verification matches the event to the activity and task and deduplicates delivery. No outbound recipients. |
| Owner workflow | [Pipeline](../../../apps/business-web/app/%28owner-auth%29/workspaces/enquiries/pipeline.tsx), [editor](../../../apps/business-web/app/%28owner-auth%29/workspaces/enquiries/editor.tsx), page.tsx, pipeline.module.css, parent layout and navigation/{map,context,shell,workflows} | Sell → Enquiries. Filter branch, assignment, stage or overdue tasks in list or board. Record outcomes without drag gestures. Times use the device zone and persist as UTC. Board counts describe loaded rows. |
| Tests | [Domain and API](../../../tests/enquiries/native.test.mjs), [upgrade](../../../tests/enquiries/migration.test.mjs), [Chromium](../../../tests/enquiries/browser.test.mjs) | Synthetic flows, adverse cases and checks described in verification. |

## Operating boundaries

- Require enabled customer access, active workspace, elevated verified owner and explicit branch policy. Recheck the target owner and branch on assignment. Only the current assignee can explicitly complete a task. No employee permission changes. Local owner references use membership ID prefixes.
- Current open tasks become review actions when due. Refresh reads on focus, reconnect and a one-minute interval while visible. Reassignment removes the old owner's personal action on the next read. Closed tasks leave the overdue queue. The server checks stale attempts even before refresh.
- Keep the same receipt on exact retry. Reject a changed command under the same key, stale writes and another open enquiry for the same canonical customer, normalized interest and channel. Unlinked enquiries rely on the command key because identical interests can belong to different people. A lost lead reopens with its history and task ID.
- Interest, budget, notes and optional photos are sealed. A note can contain one JPEG or PNG up to 36 KiB under the synthetic media policy. Validate and scan outside the write transaction, strip metadata by re-encoding and recheck scope on write. No public URL. The fixture scanner does not provide production malware assurance.
- Record conversation outcomes only. No social integration, outreach, quote document, order, monetary posting, stock action or wider task engine. The owner remains responsible for verifying consent before any contact. No package or ADR changes.

## Rollback and operational review

Disable enquiry access in the synthetic policy and hide BUSINESSOS_ENQUIRIES_FIXTURE_UI. Stop accepting commands before draining pending enquiry verification jobs with the compatible worker. Inspect failed leases and reconcile tenant, event, activity version and task IDs against the inbox. Never reissue business commands to repair delivery. Revert only the M04.07 wiring, client and UI together. Preserve both tables, migration history, keys and prior customer changes. Restore a matching database and key snapshot in isolation if recovery is required. Verify counts, references and replay before reopening access.

Review lock contention, growth of sealed history, excessive 409/429/503 responses and delayed verification using redacted identifiers. The synthetic owner policy, scanner, retention, realistic load and live rollout require separate review. No live configuration, deployment, commit or PR was created.
