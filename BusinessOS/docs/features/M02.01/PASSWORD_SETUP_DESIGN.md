# M02.01 Separate email verification and password setup

**18 December 2026 scope update** · The requester approved [signup verification and sign-in choices](../../transition/M02_RECONCILIATION_PLAN.md#m0201-signup-verification-and-sign-in-choices). The implemented signup uses the existing identity flow row and retains the 15-character minimum. The broader proposal below remains historical. Its eight-character minimum, separate table, reset split and Add password split are outside this approval.

**Original status** Proposed for disposable BusinessOS staging. G-01 design approval is pending for the separate credential steps and the eight-character minimum. This proposal covers email signup, password reset, and adding a password to an existing Google account. [Owner identity design](DESIGN.md) · [Password staging](STAGING_PASSWORD.md) · [Add password design](ADD_PASSWORD_DESIGN.md)

## Signup rollout

The first rollout can be approved for email signup alone. After the user submits their email on `/register`, show a dedicated verification screen with the Amibey header, six code boxes and **Verify code**. A valid server response advances to **Set your password** with **New password** and **Confirm password**. Use the proposed eight-character minimum for this signup path. The password reset and Google Add password flows remain on their current contracts until separately approved for the split flow.

## User flow

1. The browser shows **Verify your email address** with six code boxes, a single accessible input, and **Verify code**. Pasting and platform code autofill are supported. The current code expires in five minutes. It can be retried within the existing attempt and delivery limits.
2. A successful server response opens a separate **Set your password** screen with **New password** and **Confirm password**. Both fields have visibility controls. The client checks that they match and submits only the new password. An invalid, expired, or already-used code stays on the verification step.
3. Signup creates the account and opens its account page. A reset or a Google account adding a password revokes existing sessions and returns to sign-in. Google confirmation remains required for adding a password.

The branded email uses the actual code and expiry with a plain-text fallback. The screenshot is a visual reference. The existing five-minute OTP window governs delivery and verification.

## Verified handoff and contracts

| Operation | Request and result |
|---|---|
| Signup or reset verification | `POST /api/v1/auth/password/verify` accepts `{challengeId,code}`. A valid one-time browser-bound proof returns `{setupId,next:"SET_PASSWORD"}` and sets an expiring HTTP-only setup cookie. |
| Signup or reset completion | `POST /api/v1/auth/password/complete` accepts `{setupId,password}` and requires that setup cookie. Return `{next:"ACCOUNT"}` for signup or `{next:"SIGN_IN"}` for reset. |
| Google account verification | `POST /api/v1/auth/password/link/verify` accepts `{code}` and uses the existing active Google session, CSRF token, and link cookie. Return the same setup response and cookie. |
| Google account completion | `POST /api/v1/auth/password/link/complete` accepts `{setupId,password}` and requires the same active session, CSRF token and setup cookie. Return `{next:"SIGN_IN"}`. |

Use closed request schemas. Verify HTTPS and the exact staging origin. Challenge failures retain neutral responses and retry caps. The setup identifier locates the proof. Authorize completion using the opaque, browser-bound cookie and the server record.

An additive `owner_password_setups` table records the UUID, source flow FK, hashed cookie proof, creation, expiration and consumed timestamps. Purpose, address digest, account and session bindings derive from the source flow. Retain a sealed signup address only until completion or expiry. Verification locks and consumes the OTP and creates one setup proof atomically. Setup expires after five minutes. Completion locks the proof, checks its purpose and bindings, and atomically consumes it while writing the account or credential change. Recheck contact uniqueness, session state, security version and existing recovery restrictions at completion.

The combined endpoints still support older clients with the existing password policy during the rollout. Both paths consume the same source OTP at most once. The split flow has its own staging flag. Disabling it closes the new setup routes without erasing accounts or changing privileges.

## Password policy and verification

The requested eight characters are a **minimum**, with the existing maximum length, password blocklist, scrypt verification and rate limits. For this proposal the shorter minimum applies only to passwords set through the new staging flow. The one-time setup code verifies the mailbox for this operation. Future password sign-in still uses the password by itself, so the shorter minimum is an explicit staging policy change from the 15-character single-factor baseline. [NIST password guidance](https://pages.nist.gov/800-63-4/sp800-63b/authenticators/#password-verifiers)

Before rollout, verify that seven characters fail, a permitted eight-character password passes, and mismatched confirmation stays on the password screen. Verify that invalid, expired, replayed or cross-browser codes never unlock password setup; that another purpose or session cannot complete a setup; and that concurrent requests grant one credential and one audit transition. Verify hosted routing, keyboard and mobile usage, previous signup and reset behavior, and Google sign-in after adding a password.

G-01 approval is required before implementing the separate server proof and staging password policy. Independent engineering and security review is required before merge. Rolling the UI and API back stops new shortened passwords through this flow. Changing credentials already created during staging requires an authorized credential reset.
