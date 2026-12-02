# M02.01 email-and-password staging

**Status** `STAGING_SIGNOFF_APPROVED` on `dev.amibey.com` without a password recipient allowlist. Roni paul confirmed the live signup and password reset scenarios on 2 December 2026 IST. [Staging signoff](APPROVAL.md#staging-signoff)

## Approved scope

Roni paul approved email-and-password signup on `dev.amibey.com` under G-01 and G-18 in the Founder, Engineer and Principal Auditor roles. OCI Email Delivery HTTPS sends from `no-reply@amibey.com` in Phoenix. Approval includes isolated migration, real verification and reset email to the approved inbox, staging deployment and rollback. The requester supplied a distinct password-test inbox. The VM instance principal can read the active sender metadata. Google remains a separate sign-in method, and matching contacts cannot attach a password to a Google identity. Phone signup and privileged recovery are outside this scope.

On 2 December 2026 IST, the requester directed removal of the single-inbox restriction. Any valid supported address can request a signup code if the address is unregistered. Reset codes require an existing email-and-password identity. The OCI worker claims only password registration and reset jobs and uses the address stored in each encrypted delivery. The app starts without the legacy `password-email` file. [Approval record](APPROVAL.md#email-and-password-staging-approval)

## Contract and storage

Signup and reset start with `POST /api/v1/auth/password/start` and `{email,intent}` with `intent` set to `REGISTER` or `RESET`. Return the same `202` challenge envelope for eligible and ineligible contacts. Finish with `POST /api/v1/auth/password/finish` and `{challengeId,code,password}`. The signup creates a verified identity and a standard session atomically. Reset applies only to existing password users without privileged factors, replaces the verifier, revokes existing sessions and requires a new login. `POST /api/v1/auth/password/login` accepts `{email,password}` and reuses the existing standard JWT session cookies. Every write requires the staging origin and secure transport.

Use distinct OTP purposes for password registration and reset. Bind both to the browser, limit them to five attempts and five minutes, and consume each valid proof once. Allow one send per recipient per minute and 20 sends per UTC staging day. Use the encrypted outbox with no code in queue metadata. Separate the password verifier row from identity records. Use Node scrypt with a random salt and bounded parallel work. Apply a 15-character minimum, bound input bytes, and use neutral failures and throttling for sign-in.

Add a migration to the isolated auth database. Preserve all Google account and session rows. Verification covers duplicate-contact denial, browser-bound OTP, reset revocation, bad-password handling, throttling, real email receipt and the Google regression. Keep password routes disabled until the candidate, sender access and test inbox are verified. Roll back the routes and candidate while preserving compatible additive schema.

## Original release verification

| Check | Result |
|---|---|
| API and web builds | `pnpm.cmd --filter @businessos/api build` and `pnpm.cmd --filter @businessos/business-web build --webpack` passed. |
| Native auth | `node --test --test-concurrency=1 tests/owner-auth/google-stage-http.test.mjs tests/owner-auth/google-stage.test.mjs tests/owner-auth/controls.test.mjs` passed 7 of 7. The PostgreSQL fixture checked blocked contact delivery, OTP binding and replay, password signup and sign-in, password reset, old-session revocation and Google registration and sign-in. Email delivery was captured by a fixture. |
| Compatibility | Prisma schema validation, generated OpenAPI compatibility, ESLint and dependency boundaries passed. `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs` passed 10 of 10. |
| Security | Redacted source scan passed. The existing dependency gate accepted the audit with zero high and critical findings. |
| OCI sender | The staging VM instance principal retrieved the approved active sender metadata in Phoenix. The existing API container could reach OCI instance metadata for the HTTPS adapter. |
| Staging migration and images | On 2 December 2026 IST, the Oracle isolated password migration passed twice with SQL SHA-256 `7483e9ee0286cbcb13b39303c50ebaf82ffcd87cd529a2ac3ab0b099373c9f99`. ARM64 API and web images built from source bundle `d53d48039bae`. The private API initialized OCI instance principal, PostgreSQL and Redis before the gateway update. |
| Staging routing | The gateway candidate passed `nginx -t`. Registration, sign-in, Google start, readiness and the WBS homepage passed. Password start returned 403 for an outside origin and a neutral 202 for an unapproved address. Chromium at 390 px confirmed the password signup, sign-in and reset controls and the Google action on the real staging site. |
| Real delivery | One authorized signup request reached OCI Email Delivery and the app recorded the delivery as `SENT` with the encrypted payload cleared. This verified provider acceptance for the original release. The follow-up records manual receipt and completed flows below. |

## Recipient restriction removal verification

| Check | Result |
|---|---|
| Auth and mail dispatch | The auth test command above passed 7 of 7 against disposable PostgreSQL. Two synthetic addresses received their own captured OTPs and opened separate sessions. Reset for one account revoked its old session and preserved the other session. A Google identity could not register a password for its verified address. The password scheduler and worker skipped non-password email jobs. The first run lacked Docker access in the sandbox. The Docker-capable rerun passed. |
| Build and static checks | Both build commands above, `pnpm.cmd lint`, `node node_modules/eslint/bin/eslint.js tests/owner-auth/google-stage-http.test.mjs --max-warnings 0` and `node scripts/security/scan-secrets.mjs` passed. |
| Contract and security | `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)` passed. The contract and security command above passed 10 of 10 on rerun. The first run timed out in the existing AUTH-06 child process while the PostgreSQL fixture was active. |
| Staging rollout | On 2 December 2026 IST, the Oracle VM built ARM64 auth API and web images from source bundle `4164da969cab`. A disposable candidate API container passed startup. `docker compose -p businessos-m0201-google -f <candidate-compose> up -d --no-deps auth-api auth-web` activated both images. The PostgreSQL and Redis containers stayed healthy throughout the rollout. |
| Staging smoke | Registration and sign-in showed the password actions. `/ready` returned 200, unauthenticated session lookup returned 401, password start rejected an outside origin with 403 and an empty staging request with 400, and Google start returned 201. The WBS homepage returned 200. A separate public HTTPS check confirmed the updated registration page and readiness. No additional real messages were sent during this rollout. |

## Manual staging verification

Roni paul reported passing both live scenarios on `dev.amibey.com` after revision `4164da969cab` was deployed. This records the tester's confirmation of the two scenarios. The earlier automated fixture separately verified old-session revocation.

| Scenario | Tester-confirmed result |
|---|---|
| Email signup and sign-in | Received a signup verification code, created an account, and signed back in with the password. |
| Password reset | Received a password reset code, reset the password, and signed in with the new password. |

[Staging signoff](APPROVAL.md#staging-signoff)

**Rollback** For the recipient change, restore auth API and web revision `d53d48039bae` in the existing Oracle staging Compose project with password auth enabled. The legacy private inbox file remains available for that revision. Verify readiness, the registration form, and Google start. To roll back the entire password feature, restore `gateway-before-password-d53d48039bae.conf`, reload Nginx, and restore revision `6cf48883da35` with password auth off. Keep the additive migration in place.

Independent review remains pending before merge.
