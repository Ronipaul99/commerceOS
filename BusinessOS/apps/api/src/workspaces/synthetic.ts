import type { Type } from "@nestjs/common";
import type { BranchPolicy } from "../branch-settings/service.js";
import type { BusinessProfilePolicy } from "../business-profile/service.js";
import type { OnboardingFixturePolicy } from "../onboarding/service.js";
import { createSyntheticOwnerApi } from "../owner-auth/synthetic.js";
import type { SyntheticIdentityOptions } from "../owner-auth/types.js";
import type { RoleAdministrationPolicy } from "../role-administration/service.js";
import { workspaceFeature } from "./feature.js";

export function createSyntheticWorkspaceApi(options: SyntheticIdentityOptions, probes: Type[] = [], branchPolicy?: BranchPolicy,
  rolePolicy?: RoleAdministrationPolicy, profilePolicy?: BusinessProfilePolicy, onboardingPolicy?: OnboardingFixturePolicy) {
  return createSyntheticOwnerApi(options, undefined, identity => workspaceFeature(identity, {
    probes, branchPolicy, rolePolicy, profilePolicy, onboardingPolicy,
  }));
}
