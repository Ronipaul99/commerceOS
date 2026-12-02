# M02.01 Google-only staging

**Activation status** `DEPLOYED` on `dev.amibey.com` for the approved account. On 2 December 2026 IST, both OCI Vault reads passed after the scoped IAM policy was saved. HTTPS routing and the real Google account prompt passed. Registration, sign-out and repeat sign-in with the approved account are pending. Independent review remains required before merge. [Staging approval](APPROVAL.md#google-only-staging-approval)

## Scope and controls

- The staging entry point requires an explicit flag, trusted reverse-proxy IP, and separately mounted stage secrets. It uses a distinct session audience and an isolated PostgreSQL database and Redis. The regular shell and the synthetic auth composition retain their existing entry points.
- Google Authorization Code uses `openid-client` 6.9.1, the exact HTTPS callback, PKCE, a browser-binding cookie, single-use state, nonce and signed ID-token verification. Request `openid email`. Only the exact verified Gmail address stored in the private staging configuration can create or resume an account. Account sessions use the existing cookie, CSRF, refresh and revocation controls.
- The browser exposes Google registration, sign-in, account status and sign-out. Email OTP, passkey enrollment, account recovery and workspace switching are unavailable in this profile. The existing synthetic POST callback stays available to its test composition. The Google staging GET callback is recorded as a browser redirect in OpenAPI.

## Evidence

| Check | Actual result |
|---|---|
| Build and lint | `pnpm.cmd --filter @businessos/api build`, `pnpm.cmd --filter @businessos/business-web build --webpack`, `pnpm.cmd lint` and scoped ESLint passed. `node scripts/contracts/generate.mjs --check --base-ref (git rev-parse HEAD)` passed. |
| Provider controls | `node --test tests/owner-auth/google-stage.test.mjs tests/owner-auth/controls.test.mjs` passed 6 of 6. The new tests use signed fixture claims and verify the exact callback, scope and PKCE exchange. Unexpected account, unverified email, bad signature, wrong audience and wrong nonce fail closed. |
| Native HTTP | `node --test tests/owner-auth/google-stage-http.test.mjs` passed using disposable PostgreSQL and a fixture exchange. It verifies no account creation for a denied identity, browser/state binding, replay rejection, registration, sign-in, blocked routes and logout. The first test attempt returned 404 while the Nest fixture had not yet been initialized. |
| Existing regressions | `node --test --test-concurrency=1 tests/contracts/http.test.mjs tests/security/http.test.mjs` passed 10 of 10. `node --test --test-concurrency=1 tests/owner-auth/native.test.mjs` passed 4 of 4 with disposable PostgreSQL and Redis/BullMQ. |
| Browser | Chromium verified the Google-only register and sign-in views, privacy link, retry message surface and unavailable recovery and workspace routes using the local staging build. |
| Dependencies and source | `pnpm.cmd audit --audit-level high --json` followed by `node scripts/release/gate.mjs audit <report> <exit>` passed the existing gate with zero high and critical findings. The redacted source scan passed. |
| Oracle preflight | A checksum-verified working-tree source bundle `6cf48883da3590576b8cda295276c7c33fb551e3cc28aecc897bfb383f774d9c` prepared the isolated Compose DB and Redis. `bash infra/staging/owner-google/migrate.sh` applied and reapplied the M02.01 migration. The database runtime role connected, locked the user query and had neither superuser nor `BYPASSRLS`. The staged gateway candidate passed `nginx -t` without reload. |
| Oracle images | Both ARM64 images built. The initial API smoke exposed source files extracted with ownership-only read permissions. The staged source and images were corrected so the non-root account could read application files. The final API image `sha256:adb7d67eaa622762d95f47edb452951a0103019b9eb3d6ddee82b01d67581445` refused startup without Vault files. The final web image `sha256:5aec925e89ce7d270d3ec0de87d126f3faaa15cc5a14fac71008309c9a61caa4` served Google-only registration on the private container port. |
| Vault and activation | The earlier `404 NotAuthorizedOrNotFound` changed to successful reads of both `CURRENT` versions through the VM instance principal. Both isolated services passed private startup checks. The HTTPS virtual host passed `nginx -t` before and after the update. The first `/register` probe during reload returned 404. The retry returned 200. |
| Public HTTPS | BusinessOS homepage, privacy, terms, readiness, registration and sign-in returned HTTP 200. The WBS homepage also returned 200. Google start returned 201 for the staging origin and 403 for an unrelated origin. Anonymous session and callback without the browser-binding cookie returned 401. Email start, recovery and workspaces returned 404. |
| Real Google | Fresh Chromium reached the real Google account prompt after clicking the hydrated staging button. The auth container reached Google's token and signing-key endpoints over HTTPS. Account credentials were not entered during the browser check. The isolated audit had no registration, sign-in or sign-out events when checked. |
| Evidence retention | Redacted deployment evidence was written to the private auth Redis instance and read back for expiry validation with a 30-day TTL. |

## Activation and rollback

1. Verify both `Current` Vault secret versions are in Phoenix. Grant the approved VM identity `read secret-bundles` only on the two staging Google secrets. Run `infra/staging/owner-google/vault.py` with the approved secret references and private allowlist file. A probe without `--private-dir` checks access without writing runtime files.
2. Start the API and web candidate using `infra/staging/owner-google/compose.yaml`. For a rebuild, extract the source under the private release directory with regular source files readable by the non-root container user. Keep runtime secrets in their separate private volume. Use the same bundle identifier for both images. Confirm the private services are ready, retain a copy of the active gateway configuration, and insert only `gateway.locations.conf` into the `dev.amibey.com` HTTPS virtual host. Validate the candidate before reload.
3. Verify the public pages, original health and readiness routes, Google start and callback routing, unauthenticated rejection and disabled routes. Have the approved tester register with Google, sign out and sign in again. Keep redacted test evidence private to the requester for 30 days.
4. On failed activation, restore the previous gateway configuration and reload, then stop the two auth services. Preserve the isolated database and its audit history for investigation. Verify staging and the neighboring WBS homepage after rollback.

The active deployment uses source bundle `6cf48883da35`. The pre-activation gateway copy is `gateway-before-google-6cf48883da35.conf` in the private Oracle release directory.
