// Disposable fixture thread. The parent terminates this worker with its transaction
// uncommitted or committed but before acknowledging the reference.
import {parentPort,workerData} from "node:worker_threads";
import {pool} from "../../packages/database/fixtures/cluster.mjs";
import {databaseAdapter} from "../workspaces/fixture.mjs";
import {AdjustmentVerification} from "../../apps/api/dist/inventory/verification.js";
const {url,claim,phase}=workerData;
const db=databaseAdapter(pool(url));
const pause=async()=>{
  parentPort.postMessage(phase);
  await new Promise(()=>{});
};
const service=new AdjustmentVerification({...db,transaction:work=>db.transaction(async tx=>{
  const result=await work(tx);
  if(phase==="before") await pause();
  return result;
})},()=>true);
await service.process(claim);
await pause();
