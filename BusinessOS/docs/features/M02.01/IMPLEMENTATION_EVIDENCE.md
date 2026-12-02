# M02.01 implementation evidence

**Scope** OWN-001 and SEC-002. G-01 and G-18 remain open for live enablement. The human approval covers synthetic testing. The slice is based on M01 merge `b1db40a003f49182199fc2133955ea4f34a5f8c5`. [Approved design](DESIGN.md) · [Approval record](APPROVAL.md) · [Verification](VERIFICATION.md)

On 2 December 2026 IST, the requester approved a separate Google-only staging slice. The provider, account allowlist, isolated services and browser views are deployed on `dev.amibey.com`. The approved tester confirmed real Google registration and repeat sign-in, and staging audit counts corroborated the flow. [Staging approval and evidence](STAGING_GOOGLE.md)

The subsequent approved email-and-password slice adds a separate credential type, email proof for signup and reset, standard BusinessOS sessions and OCI HTTPS delivery. The staging migration and original provider acceptance passed. The follow-up removes the single-inbox restriction and was verified with two fixture recipients and a hosted staging smoke. [Password staging scope and evidence](STAGING_PASSWORD.md)

| Area | Implemented behavior |
|---|---|
| API and configuration | The explicit synthetic composition mounts the owner auth controller using the M01.07 protected API boundary. The normal API entrypoint stays in shell mode. Google code flow and email delivery are injected fixtures. New browser endpoints use closed inputs, trusted HTTPS and per-operation rate admission. |
| Registration and proof | Google binds a verified subject and can require first-party email confirmation. Email OTP is short-lived, tied to its browser and purpose, attempt-limited and one-use. Contact uniqueness blocks duplicate accounts and automatic linking. Sign-in requires the original bound method. |
| Sessions and recovery | BusinessOS issues signed short-lived access JWTs and rotating opaque refresh cookies. PostgreSQL owns session state. Replay of a spent refresh revokes its family. A fresh WebAuthn proof is required for elevated operations. Backup-passkey recovery revokes all previous sessions before the account can sign in again. |
| Database | `20261202000100_owner_identity` adds global users, verified contacts, identity bindings, sessions, refresh credentials, one-use flows, passkeys, a sealed email outbox and identity audit. Some constraints, including the Google state partial index and row state checks, are defined in migration SQL. |
| Browser | Business Web provides signup, sign-in, recovery and account pages and uses the generated cookie-aware client. The preview routes require `BUSINESSOS_OWNER_AUTH_FIXTURE_UI=1`. Google, code entry, passkey and revocation states share the existing application shell. |
| Queue and audit | The fixture worker schedules BullMQ jobs by delivery ID and claims the encrypted outbox payload from PostgreSQL. Sent, expired and terminal payloads are wiped. Committed registration, login, revocation, recovery and MFA transitions are audited. No tenant event is emitted. |
| Scope and security | Test adapter entry rejects live startup. Application sessions do not create memberships or enable any tenant operations. No external auth runtime package or delivery dependency was added. Facebook, Apple and WhatsApp OTP remain deferred. |

The fixture WebAuthn verifier is defined in the test tree with a narrow ES256 and none-attestation profile. Select and approve a deployment-grade verifier under G-18 before enabling live access. Live Google credentials and callback qualification, an email delivery provider, production limits and a lost-all-factors recovery policy remain open under G-01. Independent engineering and security review is required before merging.

**Rollback** Disable the auth preview and synthetic composition. Reverting application and contract changes leaves the additive PostgreSQL tables available for audit and session invalidation. Restore into an isolated database and invalidate restored application credentials before reopening access. Follow the M01 rollback and telemetry runbooks for wider platform operations.
