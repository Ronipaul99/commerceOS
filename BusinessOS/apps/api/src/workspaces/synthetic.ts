import { Module } from "@nestjs/common";
import type { Type } from "@nestjs/common";
import { createSyntheticOwnerApi } from "../owner-auth/synthetic.js";
import type { SyntheticIdentityOptions } from "../owner-auth/types.js";
import { WorkspaceController } from "./controller.js";
import { WorkspaceService } from "./service.js";

export function createSyntheticWorkspaceApi(options: SyntheticIdentityOptions, probes: Type[] = []) {
  return createSyntheticOwnerApi(options, undefined, (identity) => {
    const service = new WorkspaceService(identity);
    class SyntheticWorkspaces {}
    Module({
      controllers: [WorkspaceController, ...probes],
      providers: [{ provide: WorkspaceService, useValue: service }],
    })(SyntheticWorkspaces);
    return {
      module: SyntheticWorkspaces,
      memberships: (userId) => service.activeMemberships(userId),
      scope: { resolve: service.resolve },
    };
  });
}
