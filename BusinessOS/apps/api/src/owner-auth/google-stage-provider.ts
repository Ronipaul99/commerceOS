import {
  authorizationCodeGrant, buildAuthorizationUrl, ClientSecretPost, Configuration, customFetch, enableNonRepudiationChecks,
} from "openid-client";
import type { CustomFetch } from "openid-client";
import type { GoogleProvider } from "./types.js";

export const stageOrigin = "https://dev.amibey.com";
const issuer = "https://accounts.google.com";
export const localGoogleOrigin = "https://localhost:4443";

export function stagingGoogle(clientId: string, clientSecret: string, allowedGmail: string, request?: CustomFetch): GoogleProvider {
  return googleProvider(stageOrigin, clientId, clientSecret, allowedGmail, request);
}

export function localGoogle(clientId: string, clientSecret: string, allowedGmail: string, request?: CustomFetch): GoogleProvider {
  return googleProvider(localGoogleOrigin, clientId, clientSecret, allowedGmail, request);
}

function googleProvider(origin: string, clientId: string, clientSecret: string, allowedGmail: string, request?: CustomFetch): GoogleProvider {
  const redirectUri = origin + "/api/v1/auth/google/callback";
  if (!/^\d{5,}-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(clientId)
      || !/^[A-Za-z0-9_-]{16,200}$/.test(clientSecret)
      || !/^[a-z\d.]+@gmail\.com$/.test(allowedGmail)) {
    throw new Error("Invalid Google configuration");
  }
  const config = new Configuration({
    issuer,
    authorization_endpoint: issuer + "/o/oauth2/v2/auth",
    token_endpoint: "https://oauth2.googleapis.com/token",
    jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
    code_challenge_methods_supported: ["S256"],
    id_token_signing_alg_values_supported: ["RS256"],
  }, clientId, { id_token_signed_response_alg: "RS256" }, ClientSecretPost(clientSecret));
  config.timeout = 1.5;
  if (request) config[customFetch] = request;
  enableNonRepudiationChecks(config);
  return {
    origin: issuer,
    start: ({ state, nonce, challenge }) => buildAuthorizationUrl(config, {
      response_type: "code", response_mode: "query", scope: "openid email", redirect_uri: redirectUri,
      state, nonce, code_challenge: challenge, code_challenge_method: "S256", prompt: "select_account",
    }).href,
    async exchange({ code, state, nonce, verifier }, signal) {
      signal.throwIfAborted();
      const callback = new URL(redirectUri);
      callback.search = new URLSearchParams({ code, state }).toString();
      const tokens = await authorizationCodeGrant(config, callback, {
        expectedNonce: nonce, expectedState: state, pkceCodeVerifier: verifier, idTokenExpected: true,
      });
      signal.throwIfAborted();
      const claims = tokens.claims();
      if (claims?.email !== allowedGmail || claims.email_verified !== true || !claims.sub) return;
      return { subject: claims.sub, email: allowedGmail, authoritativeEmail: true };
    },
  };
}
