import { parentPort,workerData } from "node:worker_threads";
import { pool } from "../../packages/database/fixtures/cluster.mjs";
import { databaseAdapter } from "../workspaces/fixture.mjs";
import { TransferVerification } from "../../apps/api/dist/inventory/verification.js";
const {url,claim,phase}=workerData;
const db=databaseAdapter(pool(url));
const pause=async()=>{
  parentPort.postMessage(phase);
  await new Promise(()=>{});
};
const service=new TransferVerification({...db,transaction:work=>db.transaction(async tx=>{
  const result=await work(tx);
  if(phase==="before") await pause();
  return result;
})},()=>true);
await service.process(claim);
await pause();
