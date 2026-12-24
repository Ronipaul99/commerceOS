import { composeOwnerApi } from "./composition.js";
import { OwnerIdentity } from "./service.js";
import type { Session, SyntheticIdentityOptions } from "./types.js";

class LocalPreviewIdentity extends OwnerIdentity {
  override elevated(session: Session) {
    const now = this.now();
    // The disposable preview uses the authenticated session's own expiry instead of a WebAuthn step-up.
    return session.revoked_at === null && session.idle_expires_at > now && session.absolute_expires_at > now;
  }
}

export async function createSyntheticOwnerApi(
  options: SyntheticIdentityOptions,
  memberships?: Parameters<typeof composeOwnerApi>[2],
  extend?: Parameters<typeof composeOwnerApi>[3],
) {
  if (options.localPasskeysOptional && !options.localPasswordEnabled) {
    throw new Error("Optional passkeys require local loopback password authentication");
  }
  const identity = options.localPasskeysOptional ? new LocalPreviewIdentity(options) : new OwnerIdentity(options);
  return composeOwnerApi(identity, "127.0.0.1,::1", memberships, extend);
}
