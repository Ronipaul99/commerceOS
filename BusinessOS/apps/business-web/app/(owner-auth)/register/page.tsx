import { OwnerSignIn } from "../owner-auth";

export default async function Register({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const { step } = await searchParams;
  const stageGoogleOnly = process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1";
  return <OwnerSignIn mode={!stageGoogleOnly && step === "verify-email" ? "CONFIRM_GOOGLE_EMAIL" : "REGISTER"}
    stageGoogleOnly={stageGoogleOnly} stagePassword={stageGoogleOnly && process.env.BUSINESSOS_STAGE_PASSWORD_AUTH === "1"} />;
}
