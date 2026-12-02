import { composeOwnerApi } from "./composition.js";
import { OwnerIdentity } from "./service.js";
import type { SyntheticIdentityOptions } from "./types.js";

export async function createSyntheticOwnerApi(
  options: SyntheticIdentityOptions,
  memberships?: Parameters<typeof composeOwnerApi>[2],
  extend?: Parameters<typeof composeOwnerApi>[3],
) {
  return composeOwnerApi(new OwnerIdentity(options), "127.0.0.1,::1", memberships, extend);
}
