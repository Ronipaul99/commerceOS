import { notFound } from "next/navigation";
import { CountDesk } from "./desk";

export default async function CountsPage({searchParams}:{searchParams:Promise<{count?:string}>}){
  if(process.env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1"
    || process.env.BUSINESSOS_INVENTORY_FIXTURE_UI!=="1" || process.env.BUSINESSOS_COUNTS_FIXTURE_UI!=="1") notFound();
  const {count}=await searchParams;
  return <CountDesk initialCount={typeof count==="string" && /^[0-9a-f-]{36}$/.test(count)?count:undefined}/>;
}
