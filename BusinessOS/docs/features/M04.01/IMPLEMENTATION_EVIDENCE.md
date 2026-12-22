# M04.01 implementation evidence

22 December 2026 • PUR-001 • PROD-034 B04 and B10 • [Design](DESIGN.md) • [Checks](VERIFICATION.md)

Local working tree on c2a68f8, including the user's pre-existing staged authentication work. No new commit, PR, reviewer approval or deployment. The caller confirmed the roles in the M03 and RG2 signoffs on 580f601. This only resolves the entry gate. Human review of M04.01 is pending.

## Changes and trace

| Requirement | Files relative to BusinessOS | Behavior and evidence |
| --- | --- | --- |
| PUR-001 directory | packages/database/fixtures/schema.prisma and migrations/20261222000100_suppliers/migration.sql under the same directory | Additive suppliers, supplier_branches and supplier_events. Composite tenant references, unique codes, per-version receipts and actor constraints. S2–S3 and SM10-05. |
| PUR-001 tenant and role protection | apps/api/src/suppliers/{controller,service,model}.ts, workspaces/{feature,synthetic}.ts and http/transport.ts under apps/api/src | Session and workspace checks on every route. Active owner can search and look up suppliers. Elevated owner can maintain contacts, read detail and export. No cashier grants. CSRF, strict input, conflict, replay and secret protection tested in S1–S3. |
| PUR-001 API | packages/api-contracts/openapi.json, packages/{api-contracts,api-client}/src/index.ts | Seven typed operations. Summary, lookup and CSV omit contacts, tax ID, notes and bank suffix. Only four digits supported in the private bank field. Existing parsed operations and schemas unchanged. |
| B04 and B10 | apps/business-web/app/(owner-auth)/workspaces/suppliers/{page,directory,editor}.tsx and suppliers.module.css, workspace layout and navigation/{context,map,shell,workflows} | Operations → Suppliers. Search, branch filter, terms, lead time, active purchase choices, details, create, edit, archive and restore. Missing terms or lead time stay visibly unrecorded. Duplicate names require confirmation. S4 exercises real HTTP, browser and database. |
| Local composition | scripts/local/session.mjs, tests/workspaces/fixture.mjs, tests/suppliers/{fixture,native.test,browser.test}.mjs | Explicit supplier access function and UI flag. No hosted enablement, production migrations, live business data or change to authentication. |

## Operating and recovery notes

Run the existing local launcher with `powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -Open` for a disposable session. Select an active workspace with an active branch. New suppliers start active. Archiving removes them from purchase lookup and preserves the supplier code. Set status to Active and save to restore. No hard deletion or import backfill.

- Terms are descriptive. Reuse branch availability and terms in later purchasing work only after approval. Purchase orders, rejected or partial receipts, outstanding quantities, bills, balances, tax treatment and GL are outside PUR-001. No stock, money, queue or external event transitions.
- A write records the supplier, branch links and a journal receipt in one transaction. The journal includes tenant, actor, supplier, key, keyed fingerprint, request ID, version, status and time. No new worker or outbox delivery. Replaying the same command returns the original receipt. Changed input with the same key conflicts. An uncertain save stays locked for same-key retry. Resolve stale edits by reloading the current version.
- Enforce 120 calls per actor and tenant per minute, pages up to 50 and a direct CSV limit of 2,000 matching records. Narrow filters for large exports. No contact values in CSV. User-entered operational labels and terms are visible in summaries and exports. Keep private material in designated fields.
- Tenant locking simplifies concurrent writes but can serialize unrelated reads. Substring search may scan tenant rows. Check redacted request IDs, 409/429/503 rates, query plans and lock waits before raising load. Lock, statement and transaction timeouts are 2, 3 and 5 seconds. No capacity, cost or production SLA inferred from fixture measurements.
- **Rollback** Disable BUSINESSOS_SUPPLIERS_FIXTURE_UI and remove the supplier access function at composition, then revert only M04.01 application, generated client and launcher changes together. Leave additive tables, event receipts and sealing keys intact. Do not reverse shared auth edits or drop records. For database damage restore a matched backup and keys in isolation. Check tenant references, latest versions, branch links, receipt counts, detail readability and replay before reopening. No production restore exercised.

Product and Security still own hosted eligibility, delegated permissions, private data retention and any production rollout. No new architectural approval or confirmed external merchant workflow is claimed.
