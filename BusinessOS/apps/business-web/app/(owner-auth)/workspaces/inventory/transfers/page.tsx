import { notFound } from "next/navigation";
import { TransferDesk } from "./desk";

export default async function TransferPage({searchParams}:{searchParams:Promise<{transfer?:string}>}){
  if(process.env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1"||process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1"||
    process.env.BUSINESSOS_INVENTORY_FIXTURE_UI!=="1"||process.env.BUSINESSOS_TRANSFERS_FIXTURE_UI!=="1") notFound();
  const {transfer}=await searchParams;
  return <TransferDesk initialId={typeof transfer==="string"&&/^[0-9a-f-]{36}$/.test(transfer)?transfer:undefined}/>;
}
