import { OwnerSignIn } from "../owner-auth";

export default async function Register({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const { step } = await searchParams;
  return <OwnerSignIn mode={step === "verify-email" ? "CONFIRM_GOOGLE_EMAIL" : "REGISTER"} />;
}
