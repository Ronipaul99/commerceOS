import type { ReactNode } from "react";
import { WorkspaceShell } from "./navigation/shell";
import type { Flags } from "./navigation/map";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  const env = process.env;
  const stage = env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1";
  const pilot = stage && env.BUSINESSOS_STAGE_ROLE_PILOT === "1";
  const local = !stage && env.BUSINESSOS_WORKSPACES_FIXTURE_UI === "1";
  const inventory = local && env.BUSINESSOS_INVENTORY_FIXTURE_UI === "1";
  const categories = local && env.BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI === "1";
  const flags: Flags = {
    home: true,
    onboarding: local && env.BUSINESSOS_ONBOARDING_FIXTURE_UI === "1",
    imports: local && env.BUSINESSOS_IMPORTS_FIXTURE_UI === "1",
    profile: local && env.BUSINESSOS_PROFILE_FIXTURE_UI === "1",
    branches: local && env.BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI === "1",
    team: local && env.BUSINESSOS_EMPLOYEES_FIXTURE_UI === "1",
    roles: pilot || (local && env.BUSINESSOS_ROLE_ADMIN_FIXTURE_UI === "1"),
    audit: local && env.BUSINESSOS_AUDIT_HISTORY_FIXTURE_UI === "1",
    privacy: local && env.BUSINESSOS_MERCHANT_EXPORT_FIXTURE_UI === "1",
    categories, inventory,
    products: categories && env.BUSINESSOS_CATALOG_PRODUCTS_FIXTURE_UI === "1",
    holds: inventory && env.BUSINESSOS_RESERVATIONS_FIXTURE_UI === "1",
    adjustments: inventory && env.BUSINESSOS_ADJUSTMENTS_FIXTURE_UI === "1",
    counts: inventory && env.BUSINESSOS_COUNTS_FIXTURE_UI === "1",
    transfers: inventory && env.BUSINESSOS_TRANSFERS_FIXTURE_UI === "1",
    monitor: inventory && env.BUSINESSOS_STOCK_MONITOR_FIXTURE_UI === "1",
  };
  return <WorkspaceShell flags={flags}>{children}</WorkspaceShell>;
}
