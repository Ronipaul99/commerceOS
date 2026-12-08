# M02.01 Add a password to a Google account

**Status** G-01 design approved for disposable BusinessOS staging on 3 December 2026 IST by Roni paul. This extends the existing Google and email-and-password staging designs and traces to OWN-001, SEC-002, and RG1. [Approval](APPROVAL.md#add-password-staging-approval) · [Owner identity design](DESIGN.md) · [Email-and-password staging](STAGING_PASSWORD.md)

## Scope and user flow

An owner who already signed up with Google uses **Continue with Google**, opens **Your account**, and selects **Add password**. BusinessOS starts a new Google confirmation and asks the owner to enter a one-time code sent to the verified email already on their account. The owner chooses a password using the existing password rules. BusinessOS then asks the owner to sign in again. Either Google or email and password can be used for the same account.

Only active Google accounts without a password or prior passkey enrollment are eligible for this first staging slice. A successful operation revokes existing sessions. Anonymous signup for an unregistered address and reset for an existing password account continue through their current flows. None of these actions creates a tenant, changes memberships, or raises session assurance.

The account screen shows pending, expired, canceled, already-completed, and failed verification states. It accepts paste and platform OTP autofill and puts errors below the relevant input. A user can return to the account screen without changing credentials.

## API and persistence

| Operation | Proposed contract |
|---|---|
| Status | `GET /api/v1/auth/password/link/status` uses the active session and session-bound CSRF. Return `200` with `{state:"AVAILABLE"|"VERIFY_EMAIL"|"UNAVAILABLE"}` so the account screen can render the correct step. |
| Start | `POST /api/v1/auth/password/link/start` accepts `{}` and returns `201` with `authorizationUrl`. Require the active Google session, exact staging origin, HTTPS and session-bound CSRF. The request accepts no email, account ID or tenant ID. |
| Confirm Google | Reuse `GET /api/v1/auth/google/callback` with a dedicated one-use purpose. Validate the existing PKCE, nonce, issuer, audience and browser binding. Match the verified Google subject to the session's stored identity. Recheck the bound session and account security version before queuing a code for the stored verified address. Redirect to the code step on the account page with a secure, HTTP-only, browser-bound proof cookie. |
| Finish | `POST /api/v1/auth/password/link/finish` accepts only `{code,password}` and returns `200` with `{next:"SIGN_IN"}`. Require the same active session, CSRF and proof cookie. Reject expiry, replay, an incorrect code and a revoked session with a neutral failure. |

Use additive purpose and audit constraints in PostgreSQL. Store pending proofs in `identity_flows`, including the same-user session binding, security version, and Google parent proof. Use sealed OTP payloads in `identity_email_deliveries` and admit the new purpose in the staging worker. Reuse `user_identities` and `owner_password_credentials` for the new credential. Under the user and proof locks, recheck eligibility, insert the credential once, consume the code, revoke sessions and append the security audit record in one transaction. Existing verified contacts and Google subject bindings stay authoritative. No tenant event or webhook is required.

## Security, verification, and rollout

Use the existing five-minute and five-attempt email code limits and staging delivery caps. Keep Google exchange and email sending outside the database transaction. Never log addresses, codes, credentials, cookies, or provider response bodies. Reuse the approved Google and OCI providers. The Google confirmation proves a new bound exchange with the same subject. Email proof is also required.

Run synthetic HTTP and PostgreSQL tests for same-account sign-in through both methods and audit consistency. Reject anonymous starts, wrong Google subjects, another browser or session, stale or replayed proofs, expired codes, suspended accounts, existing passwords, and prior passkey enrollment. Race two completions and verify that only one credential is created. Confirm that signup and reset retain their existing behavior and that no tenant rights change. Verify mobile and keyboard flows using mocked providers before any approved live test.

Gate the account action and its endpoints behind a dedicated staging flag. Disable the flag to stop new linking attempts, then use the previous web and API images if needed. Preserve additive schema and audit history. If a staged credential must be undone, revoke that credential and its sessions through a separately authorized identity operation.

G-01 staging design approval is recorded. The feature requires independent engineering and security review before merge. The existing provider configuration and dependencies are reused. Any new provider or dependency would go through G-18.
