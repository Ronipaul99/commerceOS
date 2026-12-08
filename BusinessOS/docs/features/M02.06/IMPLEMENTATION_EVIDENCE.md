# M02.06 implementation evidence

The wizard was implemented in the existing `businessos/m02-01` working tree after Roni paul accepted the local M02.05 implementation as its predecessor on 5 December 2026 IST. [Prerequisite acceptance](PLANNING_EVIDENCE.md#prerequisite-acceptance) · [Design](DESIGN.md) · [Verification](VERIFICATION.md)

| Requirement | Delivered behavior | Files |
| --- | --- | --- |
| `OWN-002` | A selected Owner can save a tenant-scoped draft, resume from another session, and recover from stale writes with revision and idempotency checks. The API starts an empty draft at revision 0. | [Wizard service](../../../apps/api/src/onboarding/service.ts) · [Fixture migration](../../../packages/database/fixtures/migrations/20261205000100_onboarding/migration.sql) · [Wizard screen](../../../apps/business-web/app/(owner-auth)/workspaces/onboarding/onboarding.tsx) |
| `OWN-003` | Ten typed steps with optional task skips and current readiness checks. The wizard reads masked contact, effective profile and branch/location facts from their existing owners. Later module checks use tenant-bound synthetic attestations. | [Input contract](../../../apps/api/src/onboarding/input.ts) · [REST controller](../../../apps/api/src/onboarding/controller.ts) · [OpenAPI](../../../packages/api-contracts/openapi.json) · [Client](../../../packages/api-client/src/index.ts) |
| `OWN-007` | A fresh step-up, current Owner authorization and an exact evidence version are required for activation. The tenant transition, wizard activation, idempotency row and single immutable audit record commit together. | [Tenant transition](../../../apps/api/src/workspaces/service.ts) · [Telemetry allowlist](../../../packages/telemetry/src/index.ts) · [Native HTTP test](../../../tests/onboarding/native.test.mjs) |
| `SC-01`, `RG1` | The local test fixture exercises the onboarding flow and blocked readiness cases. Real import, stock, sale, receipt, staff access and hosted qualification remain open. | [Synthetic authority](../../../tests/onboarding/fixtures.mjs) · [Browser test](../../../tests/onboarding/browser.test.mjs) |

## Release boundary and rollback

The API registers these routes only when the synthetic workspace composition receives an onboarding policy. The Next.js route and workspace entry require the onboarding fixture flag. The staging identity composition rejects an onboarding policy. No public discovery route, event consumer, job, provider, invoice issuance, stock write or payment collection was added.

Disable `BUSINESSOS_ONBOARDING_FIXTURE_UI` and omit the fixture policy to close the two local entry points. A compatible rollback retains the additive migration, drafts, audit records and successful tenant transitions. Hosted migration and rollback rehearsal are pending. Production activation remains unavailable.

The original implementation is present in local commit `cf848bd` on `businessos/m02-01`. The readiness correction is a working-tree change. Final human review before merge and staging rollout remain pending.

## Readiness display correction

The wizard now reloads the existing progress endpoint after readiness validation so the checklist, step labels and completion count reflect the same current server state. The browser regression changes a tenant-scoped fixture authority from verified to unavailable and back. The fix uses the existing API and idempotency policy. [Wizard](../../../apps/business-web/app/(owner-auth)/workspaces/onboarding/onboarding.tsx) · [Browser regression](../../../tests/onboarding/browser.test.mjs) · [Verification](VERIFICATION.md)
