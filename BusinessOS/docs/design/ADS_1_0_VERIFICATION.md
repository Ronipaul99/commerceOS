# ADS 1.0 screen alignment

The update applies the approved electric blue, neutral canvas, white surfaces and typography scale to the existing operational screens. The web controls share one stylesheet for primary, secondary, destructive, disabled and focused states. The native scaffold consumes the ADS semantic colors, spacing and type scale from the existing token package. [ADS 1.0 specification](DESIGN_SYSTEM.md) · [Runtime tokens](../../packages/design-tokens/src/web.css) · [Shared web controls](../../packages/ui-web/src/product.css)

| Surface | Changes |
| --- | --- |
| Account access | Sign-in, registration, recovery, password reset, verification code, password setup, Google account conflict and account management use the same layout, focus states and feedback styling. The provider row displays enabled Google sign-in. |
| Workspace operations | Workspace selection, branch settings, roles and permissions, business profile and onboarding use shared controls, form typography, responsive layout and confirmation styles. |
| Other operational shells | POS and Platform Admin use the shared web shell. The Business Mobile home scaffold uses the same semantic palette, geometry and typography scale with native system fonts. |

The public marketing page and public staging legal pages retain their own visual treatment. The update uses the existing typed APIs, feature flags and permissions. No release gate status is claimed by this visual alignment.

## Verification

| Check | Recorded result |
| --- | --- |
| Builds | `pnpm.cmd --filter @businessos/business-web build --webpack`, `pnpm.cmd --filter @businessos/pos build --webpack`, and `pnpm.cmd --filter @businessos/platform-admin build --webpack` passed. `pnpm.cmd --filter @businessos/business-mobile build` exported Android and iOS bundles. |
| Static checks | `pnpm.cmd typecheck` passed 14 tasks. `pnpm.cmd lint` reported zero dependency violations. `pnpm.cmd exec eslint tests/ui/ads.test.mjs --max-warnings 0` passed. |
| ADS browser checks | Both scenarios passed. Chromium verified 17 views and states at 320, 390, 430, 768, 1280, 1440 and 1920 px and at 200% CSS zoom. Checks covered horizontal reflow, the shared theme, one main heading, reduced motion, keyboard focus, mobile button targets, field validation and recovery, password reveal and the registration/reset steps. Inter and Noto Sans Bengali loaded from bundled assets. |
| Connected workflow regression | All five tests passed with disposable PostgreSQL. The tests exercised workspace creation and switching, branch settings and scoped access, role grant and revocation, profile submission and approval, and onboarding save, retry and conflict recovery. |
| Access flow coverage | Browser responses for stage-only signup, password reset and Google account conflict were synthetic. `node --test --test-concurrency=1 tests/owner-auth/controls.test.mjs tests/owner-auth/google-stage.test.mjs` passed 6 tests of identity configuration, proof checks and Google adapter behavior. No live provider or email delivery ran. |
| Contrast | The token check matched 77 values with the ADS handoff and passed 10 selected pairs. White on primary measured 6.50:1, error on error surface 6.05:1, focus on selected surface 5.81:1, and the input outline on white 4.97:1. |

Chromium ran against local builds. Workspace coverage used disposable PostgreSQL and fictional tenant data. The screenshots use synthetic data. [Sign-in at 390 px](../../.turbo/ads-verification/sign-in-390.png) · [Workspace at 1440 px](../../.turbo/ads-verification/workspaces-1440.png) · [Onboarding at 768 px](../../.turbo/ads-verification/onboarding-768.png) · [Roles at 390 px](../../.turbo/ads-verification/roles-390.png)

Web typography uses locally bundled Inter 4.1 and the Noto Sans Bengali subset with their supplied SIL Open Font License files. [Inter 4.1](https://github.com/rsms/inter/releases/tag/v4.1) · [Noto Sans Bengali](https://github.com/google/fonts/tree/main/ofl/notosansbengali)

```powershell
$env:BUSINESSOS_STAGE_GOOGLE_AUTH='0'
$env:M0202_PLAYWRIGHT_MODULE=(Get-ChildItem -Path "$env:LOCALAPPDATA/npm-cache/_npx/*/node_modules/playwright/index.mjs" | Select-Object -First 1 -ExpandProperty FullName)
$env:M0202_OPENSSL='C:/Program Files/Git/usr/bin/openssl.exe'
$env:BUSINESSOS_ADS_EVIDENCE_DIR=(Join-Path (Get-Location).Path '.turbo/ads-verification')
Remove-Item Env:M0104_ADMIN_URL -ErrorAction SilentlyContinue
node --test --test-concurrency=1 tests/ui/ads.test.mjs
node --test --test-concurrency=2 tests/workspaces/browser.test.mjs tests/branch-settings/browser.test.mjs tests/role-administration/browser.test.mjs tests/business-profile/browser.test.mjs tests/onboarding/browser.test.mjs
```

Manual screen-reader testing, native device rendering and real staging flows remain open. Expo packaging confirms the native targets build. Device appearance and interaction still need device evidence.

## Account entry refinement

Sign-in, signup, password reset, recovery and the Google account conflict screen use the original compact Amibey card and lavender treatment. Code entry uses the neutral canvas. Signup and reset show the current Email, Code or Password step, with field-specific feedback and guidance drawn from the existing password rule. Account management keeps the neutral workspace styling. The frontend uses the existing authentication endpoints and provider gates.

The Business Web production build, scoped ESLint, typecheck and whitespace check passed. Both scenarios in the Chromium command above passed on the final run, including the connected workspace regression. The run checked the restored backdrop and card width, separate code and password screens, formatted code paste, password confirmation feedback, and reset success at the UI boundary. It also retained the seven-width and 200% zoom checks. An initial run exposed a test helper that assumed every product shell wrapped its main content. The final run corrected that assumption for POS and Platform Admin.

The browser used local response fixtures for stage-only auth flows. Live email and authentication delivery remain pending staging verification. The updated screenshots use `BUSINESSOS_ADS_EVIDENCE_DIR=.turbo/auth-flow-refresh`. [Desktop sign-in](../../.turbo/auth-flow-refresh/sign-in-1440.png) · [Mobile verification](../../.turbo/auth-flow-refresh/register-code-390.png) · [Mobile password setup](../../.turbo/auth-flow-refresh/register-password-390.png)

## Email verification screen

The reference layout applies to email signup, password reset, and the shared email verification and recovery entry flow. It uses a masked address, an action to change the address when the flow permits it, six visual cells backed by one accessible code input, and a resend countdown. Focus starts in the first cell when the screen opens and returns there after resending. The client starts the 60-second resend clock after the challenge response. The existing five-minute challenge lifetime remains separate. The password flow checks the code when the new password is submitted.

The combined ADS suite passed both Chromium scenarios with synthetic auth responses and disposable PostgreSQL for workspace coverage. It checked focus, digit movement, masked email, paste, countdown start after a delayed response, resend gating and restart, code expiry and separate password setup. Responsive checks ran at seven widths and 200% CSS zoom. Live email delivery remains pending staging verification.

The final Business Web build and scoped ESLint passed. The focused rerun `node --test --test-name-pattern='access screens' tests/ui/ads.test.mjs` passed after the mobile resend layout adjustment with `BUSINESSOS_ADS_EVIDENCE_DIR=.turbo/otp-verification`. [Desktop OTP](../../.turbo/otp-verification/register-code-1440.png) · [Mobile OTP](../../.turbo/otp-verification/register-code-390.png)

The signup and forgot-password email forms now omit the step labels. Build, scoped ESLint and the focused Chromium scenario passed. The browser checked both email forms, progression to OTP, and the separate password form. [Signup](../../.turbo/auth-email-entry/register-390.png) · [Forgot password](../../.turbo/auth-email-entry/reset-email-390.png)

## Authentication canvas and branding

The auth screens pair the ADS light-gray canvas (`#E4E7EC`) with shadow-free white cards and 4 px of additional inner padding on each side. Legal text has 6.20:1 contrast on the canvas. The Amibey icon is 10% larger in the compact, verification, and account layouts.

The Business Web production build, scoped ESLint, and `node --test --test-name-pattern='access screens' tests/ui/ads.test.mjs` passed for the updated canvas. Chromium checked card styles and reflow at seven widths from 320 to 1920 px and at 200% CSS zoom. Earlier local preview measurements confirmed the icon height increased from 17.6 to 19.4 px on compact screens, 24 to 26.4 px on account, and 48 to 52.8 px on verification. Auth interactions used local response fixtures. [Desktop sign-in](../../.turbo/auth-gray/sign-in-1440.png) · [Mobile verification](../../.turbo/auth-gray/register-code-390.png)
