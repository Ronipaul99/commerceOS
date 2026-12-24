import {options as sessions,prepare as session,origin} from "../social-sessions/fixture.mjs";
import {price} from "../pricing/fixture.mjs";
export {origin};
export const options=()=>({...sessions(),bookingPolicy:{enabled:()=>true,destination:()=>true}});
export async function prepare(f,config,url=origin){
  const data=await session(f,config,url);
  const {a,start,queue,booking}=data;
  const schedule=a.path.replace(a.id,a.second);
  await a.send("put",schedule,price,1).expect(200);
  async function create(){
    const {body:{id}}=await a.send("post","social-sessions",start).expect(201);
    const path="social-sessions/"+id;
    await a.send("post",path+"/queue",queue,1).expect(201);
    return {path,hold:key=>a.send("post",path+"/bookings",booking,2,key)};
  }
  const sale=await create();
  const {body:{reservationId}}=await sale.hold().expect(201);
  return {...data,create,sale,schedule,reservationId};
}
