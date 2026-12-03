# M02.05 staging readiness

**Status** Local synthetic implementation is available for review. Staging activation is `BLOCKED` pending the scope below. [Design](DESIGN.md) · [Verification](VERIFICATION.md)

## Staging preflight

On 3 December 2026 IST, the M02.04 rollout `m0204-ef2653d7429b` was running on `dev.amibey.com`. The M02.05 web and API routes returned `404`, and `business_profile_versions` was absent from the isolated staging database. The role pilot audit recorded one passkey enrollment and one step-up. The A1 cashier grant and revocation counts were both zero. The owner previously sent the human staging signoff for M02.04. The hosted grant/revoke evidence is still needed for its authenticated walkthrough. [M02.04 approval](../M02.04/APPROVAL.md#staging-signoff-response)

## Approval to proceed

Approve the M02.05 rollout to `dev.amibey.com` using the existing synthetic test workspaces and two verified staging identities. Proposed roles are existing Owner as **submitter** and existing Staff as **reviewer**. Both must verify with their own passkeys for protected actions. Reviewer authority is limited to business-profile approval in the agreed test workspace. Use a dedicated profile encryption key in the existing private staging configuration. Apply `20261203000400_business_profile` to the isolated staging database and authorize a rollback if verification fails. Keep redacted staging evidence private to the requester for 30 days. G-06 statutory tax and invoice issuance and G-05 payment execution remain disabled.

## Activation and evidence

1. Verify the approved identities and finish the hosted role walkthrough. Keep the role pilot as the authority boundary. Deny unlisted accounts, tenants and actions. Require a dedicated, versioned profile key and fail closed on missing key or approval policy. Grant only the staging database statements required for profile reads, proposals, decisions, and append-only audit and replay.
2. Rehearse the additive migration on a disposable copy of the staging schema. Verify lower-privileged reads and writes, immutable history, rollback to the previous app version, and checksum the release bundle. Enable the exact profile routes and UI only after the isolated staging migration succeeds.
3. Publish a synthetic business profile under a distinct reviewer, schedule a version, and confirm current and historical reads. Check that self-approval, unprivileged protected access and wrong-tenant actions fail. Verify that the approved account can see only masked indicators and that version history and old document snapshots remain stable.
4. On a failed smoke check restore the previous BusinessOS image pair and proxy configuration, disable profile writes, and preserve additive version/audit rows. Verify sign-in and the M02.04 workspace flow after rollback. Record hosted evidence and request explicit M02.05 signoff. Independent review is required before merge.
