# Amibey BusinessOS

Amibey BusinessOS is a proactive operating system for small and growing stock-led businesses. **Complete by capability. Simple by experience. Automated by design. Controlled by the owner.** The initial market focus is social and live sellers and small omnichannel retailers.

- [Product direction](docs/product/PRODUCT_VISION.md) · [Feature inventory](docs/product/MASTER_FEATURE_INVENTORY.md) · [Design system](docs/design/DESIGN_SYSTEM.md)
- [Canonical v3.4 Master Blueprint](prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/MASTER_BLUEPRINT.md) · [Engineering roadmap](prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/ENGINEERING_EXECUTION_ROADMAP.md) · [Execution entry](prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/00_START_HERE.md)
- [M02 closeout](docs/M02_CLOSEOUT.md) · [v3.4 adoption review](docs/transition/M02_RECONCILIATION_PLAN.md) · [Live tracker](prompts/CommerceOS_v3_3_General_BusinessOS_Execution_Pack/WORK_ITEM_STATUS.csv)

The repository contains six independently deployable apps and the M02 identity, workspace and setup implementation. Work-item evidence identifies the synthetic fixtures and hosted pilots that were exercised. The M02 adoption review is pending.

## Run locally

To test the completed Business Web workflows in one local instance on Windows, run the [Docker-backed launcher](scripts/local/README.md) from the repository root.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/local/start.ps1 -Open
```

The launcher starts PostgreSQL and Redis in Docker, builds and serves BusinessOS on localhost, and opens the sign-in page and test inbox. Register with an `@example.test` address, enter the code from the test inbox, then set a password. Use that password for subsequent sign-ins.

Use Node.js 22.13 or later in the 22.x series and pnpm 9.4.0. Install from this directory.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm build
```

| Shell | Local command | Entry point |
|---|---|---|
| Business Web | `pnpm --filter @businessos/business-web dev` | `http://127.0.0.1:3000` |
| Platform Admin | `pnpm --filter @businessos/platform-admin dev` | `http://127.0.0.1:3002` |
| API | `pnpm --filter @businessos/api dev` | `http://127.0.0.1:3001` |
| POS | `pnpm --filter @businessos/pos dev` | `http://127.0.0.1:3003` |
| Business Mobile | `pnpm --filter @businessos/business-mobile dev` | Expo Router for Android and iOS |
| Worker | `pnpm --filter @businessos/worker build` then `pnpm --filter @businessos/worker start` | Starts the Nest application context and exits after bootstrap |

Each shell has its own build. The mobile build exports Android and iOS bundles. Use an Expo-compatible device or simulator for native runtime verification.

## Local development and isolated tests

Run `node infra/local/manage.mjs up` with a local Docker engine and Compose v2. It builds the API, starts PostgreSQL, Redis and the object-storage stub, then checks readiness. The API defaults to `http://127.0.0.1:13001`. See the [M01.02 runbook](docs/features/M01.02/RUNBOOK.md) for environment settings, migrations, the isolated smoke run and local reset.

## Package boundaries

- `packages/config` provides the shared strict TypeScript presets.
- `packages/design-tokens` provides platform-independent visual tokens. `packages/ui-web` consumes them in web components and exports its stylesheet.
- `packages/api-contracts` and `packages/api-client` provide the checked-in OpenAPI contract, generated types and typed clients for the implemented APIs.
- `pnpm lint:boundaries` checks the dependency graph. Apps consume shared package entry points. Domain modules expose their public interface through their `index.ts`. The check rejects direct imports of private implementation files, imports between apps, and circular dependencies.

The foundation shells require no credentials or backing services. The [v3.3 RG0 record](docs/RG0_SIGNOFF.md) and [ADR-024](docs/adr/ADR-024.md) cover the approved design and toolchain. The POS shell serves a web app manifest and icons. Register operations and transaction flows belong to later work items.

## M01.01 verification

See [v3.3 verification](docs/features/M01.01/VERIFICATION.md) for the current six-shell acceptance evidence. The original five-shell scaffold was verified locally with Node.js 22.22.2 and pnpm 9.4.0.

- `pnpm.cmd install --reporter append-only` generated the lockfile from a clean workspace. `pnpm.cmd install --offline --frozen-lockfile --reporter append-only` passed against the populated pnpm store.
- `pnpm.cmd run lint` passed. Synthetic dependency checks accepted public imports and rejected private package imports, private domain imports, cross-app imports, and cycles.
- `pnpm.cmd run typecheck --concurrency=2` passed all nine TypeScript tasks.
- `pnpm.cmd run build --concurrency=2` passed all five app builds and exported Android and iOS bundles.
- Local HTTP smoke checks returned the expected responses for the API, Business Web, and Platform Admin. The worker bootstrapped and exited successfully. Native mobile verification covered bundle export.

The repository [CODEOWNERS](../.github/CODEOWNERS) rule covers the `BusinessOS/` subtree. A rollback reverts the scaffold, lockfile, tracked M01.01 evidence, and the scoped ownership rule. This slice creates no persisted business data.
