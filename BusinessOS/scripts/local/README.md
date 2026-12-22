# Local BusinessOS on Windows

Use Node.js 22.13 or later in the 22 series, pnpm 9.4.0, Docker Desktop with Linux containers, and OpenSSL from Git for Windows. Run from the repository root.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -Open
```

The launcher builds the API and Business Web from your checkout, starts dedicated PostgreSQL and Redis Docker containers, applies the fixture migrations, and serves BusinessOS over HTTPS on localhost. With `-Open`, Edge opens the sign-in page and test inbox in a temporary profile that trusts only this instance's certificate. Without it, the terminal prints both URLs. Use `-SkipBuild` to reuse current build output.

1. Choose **Create account** and register with an address such as `owner@example.test`. Refresh the inbox for your verification code, enter it in BusinessOS and choose **Verify OTP**. After verification, enter matching **New password** and **Confirm password** values of at least 15 characters within five minutes. **Create account** signs you in. On later visits use your email and password. Use **Forgot password?** to test password reset through the inbox.
2. On your first visit, enter a workspace name and choose **Start setup**. If you return before activation, BusinessOS resumes setup from your saved progress. After activation, it opens the workspace overview. If you manage several workspaces, choose the one you want to open. Use version `1` for the local policy evidence fields and use a real catalog variant ID or a completed import receipt from your workspace in the data step.
3. Use your workspace to test branches, roles, employees, imports, catalog, prices and inventory. Create an active product and its variants before receiving stock. The India market policy uses INR (Indian rupees) with two decimal places for paise, integer stock units (EA), and a five-minute hold window. Use INR in the currency column when importing prices or opening costs. Existing records keep their original currency.
4. Register another address to test staff access and independent reviews. Invitations appear in the same local inbox. Create two branches for transfers. Assign access to the relevant branches before testing approvals, counts or transfers. The local profile review policy uses `reviewer@example.test` for the reviewer.
5. Press **Ctrl+C** in the launcher terminal to stop the server and remove its database and Redis containers. Each run starts with an empty database. Use test data you can discard.

The inbox handles local verification codes and invitations. The staging account-linking pilot, external email delivery and statutory tax calculations require their own environment. The local policy and in-memory media store support workflow testing.

To test passkey enrollment and privileged verification, start with `-RequirePasskey`. After registration, wait one minute before requesting the passkey enrollment email from **Your account**. Create a workspace after verifying with the enrolled passkey. In this mode, email-only password reset is available before passkey enrollment.

## Optional local Google signup and sign-in

Use a separate Google OAuth web client for local testing. Register the exact redirect URI `https://localhost:4443/api/v1/auth/google/callback`. Keep port 4443 available. Store a private UTF-8 JSON file outside the checkout with three string fields. Use `clientId` and `clientSecret` from the local OAuth client and set `allowedGmail` to the one lowercase Gmail address authorized for testing. Keep the file out of source control and use separate credentials from staging.

```powershell
$env:BUSINESSOS_LOCAL_GOOGLE_CONFIG = Join-Path $HOME 'businessos-local-google.json'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -Open
```

Choose **Continue with Google** on signup first, then on sign-in to return to the same account within this run. Google verifies the allowed mailbox. This path requires no BusinessOS password. The local inbox only delivers to `@example.test`, so use an email signup for passkey enrollment tests. Without the configuration variable the launcher uses a random port and hides Google on both pages. A configured file that cannot be read or validated stops startup.

## Startup check

The startup check builds a disposable instance and tests registration, password sign-in, JWT refresh after expiry, workspace creation under the selected local passkey policy, and password reset.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -Check -SkipBuild
```
