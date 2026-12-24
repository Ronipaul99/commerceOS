import {notFound} from "next/navigation";
import {Bookings} from "./bookings";

export default async function BookingsPage({searchParams}:{searchParams:Promise<{id?:string}>}){
  const env=process.env;
  if(env.BUSINESSOS_STAGE_GOOGLE_AUTH==="1" || env.BUSINESSOS_WORKSPACES_FIXTURE_UI!=="1" ||
    env.BUSINESSOS_SOCIAL_SESSIONS_FIXTURE_UI!=="1" || env.BUSINESSOS_SOCIAL_BOOKINGS_FIXTURE_UI!=="1")notFound();
  const {id}=await searchParams;
  if(id!==undefined && (typeof id!=="string" || !/^[\da-f-]{36}$/i.test(id)))notFound();
  return <Bookings key={id??"list"} initial={id??""}/>;
}
