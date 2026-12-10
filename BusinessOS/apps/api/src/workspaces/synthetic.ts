import type { Type } from "@nestjs/common";
import type { AuditFixturePolicy } from "../audit-history/service.js";
import type { BranchPolicy } from "../branch-settings/service.js";
import type { CatalogTaxonomyPolicy } from "../catalog-taxonomy/service.js";
import type { EmployeeFixturePolicy } from "../employees/service.js";
import type { ImportFixturePolicy } from "../imports/service.js";
import type { BusinessProfilePolicy } from "../business-profile/service.js";
import type { OnboardingFixturePolicy } from "../onboarding/service.js";
import type { MerchantExportPolicy } from "../merchant-export/model.js";
import { createSyntheticOwnerApi } from "../owner-auth/synthetic.js";
import type { SyntheticIdentityOptions } from "../owner-auth/types.js";
import type { RoleAdministrationPolicy } from "../role-administration/service.js";
import { workspaceFeature } from "./feature.js";

export function createSyntheticWorkspaceApi(options: SyntheticIdentityOptions, probes: Type[] = [], branchPolicy?: BranchPolicy,
  rolePolicy?: RoleAdministrationPolicy, profilePolicy?: BusinessProfilePolicy, onboardingPolicy?: OnboardingFixturePolicy,
  importPolicy?: ImportFixturePolicy, employeePolicy?: EmployeeFixturePolicy, auditPolicy?: AuditFixturePolicy,
  merchantExportPolicy?: MerchantExportPolicy, catalogPolicy?: CatalogTaxonomyPolicy) {
  return createSyntheticOwnerApi(options, undefined, identity => workspaceFeature(identity, {
    probes, branchPolicy, rolePolicy, profilePolicy, onboardingPolicy, importPolicy, employeePolicy, auditPolicy, merchantExportPolicy, catalogPolicy,
  }));
}
