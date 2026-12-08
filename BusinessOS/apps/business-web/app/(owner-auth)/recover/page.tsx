import { OwnerSignIn } from "../owner-auth";
import { notFound } from "next/navigation";

export default function Recover() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1") notFound();
  return <OwnerSignIn mode="RECOVER" />;
}
