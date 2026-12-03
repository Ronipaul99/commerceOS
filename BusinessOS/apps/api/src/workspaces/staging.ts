import type { OwnerIdentity } from "../owner-auth/service.js";
import { workspaceFeature } from "./feature.js";

export function stagingRoleFeature(identity: OwnerIdentity) {
  const pilot = identity.stageRolePilot;
  if (!pilot) throw new Error("Staging role pilot is disabled");
  return workspaceFeature(identity, { rolePolicy: async (_tx, tenantId) => {
    const allowed = pilot.tenantIds.includes(tenantId);
    return { administerRoles: allowed, manageBranches: allowed, useOperationalPermissions: allowed,
      approvalUnitCodes: allowed ? ["FIXTURE_UNIT"] : [] };
  } });
}
