import { notFound } from "next/navigation";
import { MonitorDesk } from "./desk";

export default async function MonitorPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
  if(process.env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1"||process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1"||
    process.env.BUSINESSOS_INVENTORY_FIXTURE_UI!=="1"||process.env.BUSINESSOS_STOCK_MONITOR_FIXTURE_UI!=="1")notFound();
  const {branch,location,revision,view,variant}=await searchParams;
  const uuid=(v:unknown):v is string=>typeof v==="string" && /^[0-9a-f-]{36}$/.test(v);
  if(uuid(branch)&&uuid(location)&&typeof revision==="string"&&/^\d+$/.test(revision)&&
      (view==="LOW"||view==="DRIFT"||view==="SETTINGS")&&(variant===undefined||uuid(variant))) {
    return <MonitorDesk key={[branch,location,revision,view,variant].join("/")}
      initial={{branch,location,revision:Number(revision),view,variant}}/>;
  }
  if(branch!==undefined||location!==undefined||revision!==undefined||view!==undefined||variant!==undefined)notFound();
  return <MonitorDesk/>;
}
