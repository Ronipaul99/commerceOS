import { Module } from "@nestjs/common";
import type { Type } from "@nestjs/common";
import { BranchSettingsController } from "../branch-settings/controller.js";
import { BranchSettingsService } from "../branch-settings/service.js";
import type { BranchPolicy } from "../branch-settings/service.js";
import { BusinessProfileController } from "../business-profile/controller.js";
import { BusinessProfileService } from "../business-profile/service.js";
import type { BusinessProfilePolicy } from "../business-profile/service.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import { RoleAdministrationController } from "../role-administration/controller.js";
import { RoleAdministrationService } from "../role-administration/service.js";
import type { RoleAdministrationPolicy } from "../role-administration/service.js";
import { WorkspaceController } from "./controller.js";
import { WorkspaceService } from "./service.js";

type WorkspaceOptions = {
  probes?: Type[]; branchPolicy?: BranchPolicy; rolePolicy?: RoleAdministrationPolicy; profilePolicy?: BusinessProfilePolicy;
};

export function workspaceFeature(identity: OwnerIdentity, { probes = [], branchPolicy, rolePolicy, profilePolicy }: WorkspaceOptions) {
  if (identity.stageGoogleOnly && (!identity.stageRolePilot || !rolePolicy || profilePolicy || probes.length)) {
    throw new Error("Staging workspace composition requires the isolated role pilot");
  }
  const service = new WorkspaceService(identity);
  const roles = rolePolicy ? new RoleAdministrationService(identity, service, rolePolicy) : undefined;
  const profile = profilePolicy ? new BusinessProfileService(identity, service, profilePolicy) : undefined;
  const branches = roles?.branchAccess ?? branchPolicy;
  class Workspaces {}
  Module({
    controllers: [WorkspaceController, ...probes, ...(branches ? [BranchSettingsController] : []),
      ...(roles ? [RoleAdministrationController] : []), ...(profile ? [BusinessProfileController] : [])],
    providers: [
      { provide: WorkspaceService, useValue: service },
      ...(branches ? [{ provide: BranchSettingsService, useValue: new BranchSettingsService(identity, service, branches) }] : []),
      ...(roles ? [{ provide: RoleAdministrationService, useValue: roles }] : []),
      ...(profile ? [{ provide: BusinessProfileService, useValue: profile }] : []),
    ],
  })(Workspaces);
  return {
    module: Workspaces,
    memberships: (userId: string) => service.activeMemberships(userId),
    scope: { resolve: service.resolve },
  };
}
