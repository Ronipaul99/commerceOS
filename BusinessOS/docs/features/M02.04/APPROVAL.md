# M02.04 approval

On 3 December 2026 IST, Roni paul stated “I approve the M02.04 design.” The approved [Phase A design](DESIGN.md) had SHA-256 `84a7a221dc8fee3af4630859048ade5c57e88e296fbe60060d11527cf143547d`.

The approval applies to the proposed local synthetic scope.

## Local implementation acceptance

On 3 December 2026 IST, Roni paul accepted the M02.04 local synthetic implementation, stating “I approved M02.04 local synthetic implementation.” The accepted evidence is the [local verification record](VERIFICATION.md) for the working tree based on `b2350126ef63378f0f9d24022b9072b3432de67a`.

Independent engineering and security review, hosted RG1 and live policy decisions remain open. The local acceptance satisfies the M02.04 predecessor checkpoint for M02.05.

## Staging passkeys and migration approval

On 3 December 2026 IST, Roni paul approved passkey verification for role changes on `dev.amibey.com`, using test workspaces only. The approval authorizes the staging database migration and rollback if verification fails. The requester supplied two staging email addresses, in Owner and Staff order. The addresses belong in private staging configuration.

The requester subsequently supplied a replacement Staff address. Both approved accounts were verified as active before the staging seed. The Owner approval and two-account scope still apply.

This approval is scoped to M02.04. Roni paul separately approved `@simplewebauthn/server` as the staging verifier on 3 December 2026 IST. Use the library inside BusinessOS for the staged role pilot. The review candidate, independent review and hosted verification are tracked in [staging readiness](STAGING_READINESS.md).

## Staging signoff response

On 3 December 2026 IST, Roni paul stated “I approve M02.04 staging signoff” for the staging pilot deployed as `m0204-ef2653d7429b`. After checking staging, Roni reported “yes i checked and everything is working fine.” The hosted verification records Staff workspace selection, one Owner passkey enrollment, one step-up, and one active Branch Manager grant in A1. Evidence for the planned A1 Cashier grant and revocation is pending. The tracker stays `IN_REVIEW`. Independent engineering and security review remains a separate merge requirement. [Hosted verification](VERIFICATION.md#hosted-staging-rollout)
