# M02.01 approval

## Design approval

Roni paul approved the [revised M02.01 design](DESIGN.md) on 2 December 2026 IST with the instruction “I approve the revised M02.01 design for synthetic testing only.”

The approved design SHA-256 is `cd392dbce13ecab15e18521fcadd21aec3a50ea1ee5a104da1500ba936098084`. This approval covers local synthetic Google identity, email OTP, BusinessOS session revocation, privileged passkey and recovery tests. Live provider configuration, live delivery and new auth dependency decisions remain gated. Independent review and human merge authorization are required before integration.

## Synthetic signoff

On 2 December 2026 IST, Roni paul confirmed manual verification, testing and review and approved M02.01 for synthetic signoff. The implementation commit is `5c2b59331d35c00ea87155544e1e23e0aef4d736`. The local preview ran from `70618c0618a3ca6abedd5b596fc2d0b1d7cca178` on `businessos/m02-01`. Independent engineering and security review remains required before merge. Live activation and delivery decisions remain open under G-01 and G-18. [Verification](VERIFICATION.md#manual-preview-and-synthetic-signoff)

## Google-only staging approval

On 2 December 2026 IST, Roni paul approved M02.01 Google sign-in via `openid-client` for one explicitly approved account on `dev.amibey.com`. Roni paul identified their roles as founder, engineer, and principal auditor. This covers the scoped G-01 identity choice, G-18 provider wiring, G-11 staging deployment with isolated migration and rollback, and G-12 private redacted test evidence accessible to the requester for 30 days. OCI Vault holds the staging Google client credentials. The allowlisted address and secret values belong in restricted staging configuration.

Email delivery, live passkey enrollment, recovery, production activation, and M02.02 are outside this approval. Independent engineering and security review remains a separate merge requirement.

## Email-and-password staging approval

Roni paul approved the email-and-password staging flow in the Founder, Engineer and Principal Auditor roles. Approval covers G-01 and G-18, OCI HTTPS delivery from the approved Phoenix sender, the documented code and delivery limits, isolated staging migration, deployment and rollback. The requester supplied a distinct staging inbox for password testing. [Password staging design](STAGING_PASSWORD.md)

On 2 December 2026 IST, Roni paul directed that the single-inbox restriction be removed from staging password email delivery. Eligible addresses can request signup verification or credential reset through the existing password flow and delivery limits. [Password staging scope](STAGING_PASSWORD.md)

## Staging signoff

On 2 December 2026 IST, Roni paul confirmed manual testing of both live email-and-password scenarios on `dev.amibey.com` and approved M02.01 staging signoff. The reported scenarios cover signup verification email and password sign-in, and password reset email and subsequent sign-in. The approval covers the deployed password flow in revision `4164da969cab` and the previously verified Google staging flow. Independent engineering and security review, required PR checks, and human merge authorization remain pending. [Live test evidence](STAGING_PASSWORD.md#manual-staging-verification)

## Add password staging approval

On 3 December 2026 IST, Roni paul approved the Add password design under G-01 for staging, following the request to deploy it there. The approval covers a signed-in Google account adding a password after Google confirmation and email verification. Independent engineering and security review remains required before merge. [Design](ADD_PASSWORD_DESIGN.md)
