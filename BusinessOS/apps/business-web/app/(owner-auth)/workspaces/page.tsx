import { notFound } from "next/navigation";
import { Workspaces } from "./workspaces";

export default function WorkspacesPage() {
  const stagePilot = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" && process.env.BUSINESSOS_STAGE_ROLE_PILOT === "1";
  if (!stagePilot && process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1") notFound();
  return <Workspaces stagePilot={stagePilot} branchSettings={!stagePilot && process.env.BUSINESSOS_BRANCH_SETTINGS_FIXTURE_UI === "1"}
    roleAdministration={stagePilot || process.env.BUSINESSOS_ROLE_ADMIN_FIXTURE_UI === "1"}
    onboarding={!stagePilot && process.env.BUSINESSOS_ONBOARDING_FIXTURE_UI === "1"}
    importCenter={!stagePilot && process.env.BUSINESSOS_IMPORTS_FIXTURE_UI === "1"}
    employees={!stagePilot && process.env.BUSINESSOS_EMPLOYEES_FIXTURE_UI === "1"}
    auditHistory={!stagePilot && process.env.BUSINESSOS_AUDIT_HISTORY_FIXTURE_UI === "1"}
    merchantData={!stagePilot && process.env.BUSINESSOS_MERCHANT_EXPORT_FIXTURE_UI === "1"}
    catalogTaxonomy={process.env.BUSINESSOS_STAGE_GOOGLE_AUTH !== "1" && process.env.BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI === "1"}
    businessProfile={!stagePilot && process.env.BUSINESSOS_PROFILE_FIXTURE_UI === "1"} />;
}
