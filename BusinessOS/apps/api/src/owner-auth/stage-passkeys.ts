import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { decodeAttestationObject } from "@simplewebauthn/server/helpers";
import { stageOrigin } from "./google-stage-provider.js";
import type { Ceremony, PasskeyVerifier } from "./types.js";

const stageRpId = new URL(stageOrigin).hostname;

function sameOriginCeremony(clientDataJSON: string, context: Ceremony) {
  if (context.origin !== stageOrigin || context.rpId !== stageRpId) return false;
  const data: unknown = JSON.parse(Buffer.from(clientDataJSON, "base64url").toString("utf8"));
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const { crossOrigin, topOrigin } = data as Record<string, unknown>;
  return (crossOrigin === undefined || crossOrigin === false) && topOrigin === undefined;
}

export const stagePasskeys: PasskeyVerifier = {
  async register(input, context) {
    try {
      const response = input as RegistrationResponseJSON;
      if (!sameOriginCeremony(response.response.clientDataJSON, context)) return;
      // The browser requests no device attestation. Do not process external certificate chains.
      const object = decodeAttestationObject(Buffer.from(response.response.attestationObject, "base64url"));
      if (object.get("fmt") !== "none" || object.get("attStmt").size !== 0) return;
      const result = await verifyRegistrationResponse({
        response: { ...response, clientExtensionResults: {} },
        expectedChallenge: context.challenge, expectedOrigin: stageOrigin, expectedRPID: stageRpId,
        expectedType: "webauthn.create", requireUserPresence: true, requireUserVerification: true, supportedAlgorithmIDs: [-7],
      });
      if (!result.verified || result.registrationInfo.credential.id !== response.id) return;
      const { id, publicKey, counter } = result.registrationInfo.credential;
      return { id, publicKey: Buffer.from(publicKey), count: counter };
    } catch {
      return undefined;
    }
  },
  async verify(input, context, known) {
    try {
      const response = input as AuthenticationResponseJSON;
      if (response.id !== known.id || !sameOriginCeremony(response.response.clientDataJSON, context)) return;
      if (response.response.userHandle && response.response.userHandle !== context.userHandle) return;
      const result = await verifyAuthenticationResponse({
        response: { ...response, response: { ...response.response, userHandle: response.response.userHandle ?? undefined }, clientExtensionResults: {} },
        expectedChallenge: context.challenge, expectedOrigin: stageOrigin, expectedRPID: stageRpId,
        expectedType: "webauthn.get", requireUserVerification: true,
        credential: { id: known.id, publicKey: Uint8Array.from(known.publicKey), counter: known.count },
      });
      return result.verified ? result.authenticationInfo.newCounter : undefined;
    } catch {
      return undefined;
    }
  },
};
