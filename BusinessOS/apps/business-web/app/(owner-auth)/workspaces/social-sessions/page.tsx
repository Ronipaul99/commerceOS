import {notFound} from "next/navigation";
import {LiveSessions} from "./sessions";

export default function LiveSessionPage(){
  if(process.env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1"
    || process.env.BUSINESSOS_SOCIAL_SESSIONS_FIXTURE_UI!=="1")notFound();
  return <LiveSessions/>;
}
