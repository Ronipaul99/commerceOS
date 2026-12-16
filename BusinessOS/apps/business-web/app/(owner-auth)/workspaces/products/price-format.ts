import { ApiError, BusinessOSApiClient } from "@businessos/api-client";

export type Access = { workspaceContextVersion: number; csrfToken: string };
export const client = () => new BusinessOSApiClient(window.location.origin, () => "");
export function decimal(value: string, exponent: number) {
  const digits = value.padStart(exponent + 1, "0");
  return exponent ? digits.slice(0, -exponent) + "." + digits.slice(-exponent) : digits;
}

export function minor(value: string, exponent: number) {
  const [whole, fraction = ""] = value.split(".");
  if (!/^\d+(\.\d+)?$/.test(value) || fraction.length > exponent || value.length > 26) {
    throw new Error("Enter a nonnegative amount with up to " + exponent + " decimal places.");
  }
  return BigInt(whole! + fraction.padEnd(exponent, "0")).toString();
}

export function problem(cause: unknown) {
  if (cause instanceof ApiError) {
    if ([401, 403, 404].includes(cause.status)) return "Check your workspace, permissions and passkey verification.";
    if (cause.envelope.code === "VERSION_CONFLICT") return "Pricing changed. Reload prices and review before saving.";
    if (cause.status === 409 || cause.status === 422) return cause.envelope.message;
    if (cause.status === 429) return "Wait a moment before trying again.";
  }
  return "Could not confirm pricing. Retry or reload to check the saved price.";
}

