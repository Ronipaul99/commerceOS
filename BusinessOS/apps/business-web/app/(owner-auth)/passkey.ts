import type { BusinessOSApiClient } from "@businessos/api-client";

function decode(value: string): ArrayBuffer {
  const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binary, (byte) => byte.charCodeAt(0)).buffer;
}

function encode(value: ArrayBuffer) {
  return btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export async function enroll(client: BusinessOSApiClient, kind: "PRIMARY" | "BACKUP", csrfToken: string) {
  const { flowId, publicKey } = await client.startOwnerPasskeyEnrollment({ kind }, { csrfToken });
  const credential = await navigator.credentials.create({ publicKey: {
    ...publicKey, challenge: decode(publicKey.challenge),
    user: { ...publicKey.user, id: decode(publicKey.user.id) },
    excludeCredentials: publicKey.excludeCredentials.map(({ id, type }) => ({ id: decode(id), type })),
  } });
  if (!(credential instanceof PublicKeyCredential) || !(credential.response instanceof AuthenticatorAttestationResponse)) {
    throw new Error("Passkey creation was canceled.");
  }
  await client.finishOwnerPasskeyEnrollment({ flowId, credential: {
    id: credential.id, rawId: encode(credential.rawId), type: "public-key",
    response: { clientDataJSON: encode(credential.response.clientDataJSON), attestationObject: encode(credential.response.attestationObject) },
  } }, { csrfToken });
}

export async function prove(client: BusinessOSApiClient, csrfToken?: string) {
  const { flowId, publicKey } = csrfToken
    ? await client.startOwnerStepUp({}, { csrfToken })
    : await client.startOwnerRecoveryProof({});
  const credential = await navigator.credentials.get({ publicKey: {
    ...publicKey, challenge: decode(publicKey.challenge),
    allowCredentials: publicKey.allowCredentials.map(({ id, type }) => ({ id: decode(id), type })),
  } });
  if (!(credential instanceof PublicKeyCredential) || !(credential.response instanceof AuthenticatorAssertionResponse)) {
    throw new Error("Passkey verification was canceled.");
  }
  const proof = { flowId, credential: {
    id: credential.id, rawId: encode(credential.rawId), type: "public-key" as const,
    response: {
      clientDataJSON: encode(credential.response.clientDataJSON), authenticatorData: encode(credential.response.authenticatorData),
      signature: encode(credential.response.signature),
      userHandle: credential.response.userHandle && encode(credential.response.userHandle),
    },
  } };
  if (csrfToken) await client.finishOwnerStepUp(proof, { csrfToken });
  else await client.finishOwnerRecoveryProof(proof);
}
