import type { Metadata } from "next";
import { OwnerSignIn } from "../owner-auth";
import businessOsMark from "../sign-in/businessos-mark.svg";

export const metadata: Metadata = {
  title: "Create an account | BusinessOS",
  icons: { icon: { url: businessOsMark.src, type: "image/svg+xml" } },
};

export default async function Register({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const { step } = await searchParams;
  const stageGoogleOnly = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1";
  const localPassword = process.env.BUSINESSOS_OWNER_AUTH_FIXTURE_UI === "1"
    && process.env.BUSINESSOS_LOCAL_PASSWORD_AUTH === "1";
  const googleEnabled = stageGoogleOnly || (localPassword && process.env.BUSINESSOS_LOCAL_GOOGLE_AUTH === "1");
  return <OwnerSignIn mode={!stageGoogleOnly && !localPassword && step === "verify-email" ? "CONFIRM_GOOGLE_EMAIL" : "REGISTER"}
    stageGoogleOnly={stageGoogleOnly} googleEnabled={googleEnabled} googleSignup={googleEnabled && step === "google"}
    openWorkspaceList={!stageGoogleOnly && localPassword && process.env.BUSINESSOS_LOCAL_PASSKEYS_OPTIONAL === "1"
      && process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI === "1"}
    passwordAuth={stageGoogleOnly ? process.env.BUSINESSOS_STAGE_PASSWORD_AUTH === "1" : localPassword} />;
}
