# M02.03 implementation evidence

The local synthetic branch-settings slice implements master §3 and OWN-003 step 3. It uses the M02.02 workspace authority and contributes to RG1. [Design](DESIGN.md) · [Verification](VERIFICATION.md)

| Area | Deliverable |
|---|---|
| PostgreSQL and Prisma | The additive `20261203000200_branch_configuration` migration creates the branch, location, register, command replay and audit relations. Composite foreign keys constrain links to the same tenant and branch. The first branch and its primary/origin location commit together. A partial unique index limits each tenant to one default. In-use references prevent destructive deletion. |
| API and client | The synthetic NestJS workspace composition installs branch settings when supplied a branch policy. Nine typed OpenAPI operations provide scoped directory reads and versioned, idempotent mutations. The standard deployment compositions do not install these operations. |
| Business Web | `/workspaces/branches` is linked from the current workspace when both fixture UI flags are on. The page provides branch/default settings, location and register management, and a read-only assigned-branch directory with keyboard controls. |
| Authorization and operations | Resolve the tenant from the current session, lock and recheck current authority, and authorize before looking up an idempotency result. Owner writes require elevated assurance and entitlement. Cashier reads require a server-provided assignment. Store audit metadata in the mutation transaction and record bounded read/write telemetry. |
| Events and rollback | The directory has no asynchronous subscriber. Roll back the app or disable the local composition and UI flags, preserving additive tables. A live deployment requires approved authority wiring and a separately verified migration/rollback. |
| Remaining decisions | G-07 live quotas/eligibility, M02.04 general role and assignment administration, and hosted RG1 remain open. Stock transfers, POS sales, tax, prices and money are owned elsewhere. |

The existing worktree contained three M02.01 signup/reset UI edits before M02.03 began. They were not changed by this work item. No commit, merge, hosted rollout or external validation was performed.
