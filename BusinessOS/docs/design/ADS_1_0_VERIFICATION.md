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
