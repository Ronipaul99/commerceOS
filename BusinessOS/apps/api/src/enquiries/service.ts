import {ForbiddenException,HttpException,NotFoundException,ServiceUnavailableException} from "@nestjs/common";
import {randomUUID} from "node:crypto";
import sharp from "sharp";
import type {RequestContext} from "@businessos/execution-context";
import {invalid,requireCurrentVersion,requireMatchingFingerprint} from "../http/contract.js";
import {mac,seal,unseal,uuid} from "../owner-auth/crypto.js";
import type {OwnerIdentity} from "../owner-auth/service.js";
import type {Sql} from "../owner-auth/types.js";
import type {WorkspaceService} from "../workspaces/service.js";
import type {Customers} from "../customers/service.js";
import {id,normalize,record} from "../customers/model.js";
import type {MediaPolicy} from "../catalog-products/images.js";
import {marketCurrency} from "../market-currency.js";
import {advance,choice,closed,conflict,fail,parseChange,parseCreate,stages} from "./model.js";
import type {EnquiryPolicy,Stage} from "./model.js";

type Auth=RequestContext["auth"];
type Scope=Awaited<ReturnType<WorkspaceService["lockOnboarding"]>> & {tx:Sql};
type State={version:number;stage:Stage;assignee_id:string;assignee_user:string;due_at:Date;task_state:"OPEN"|"COMPLETED"|"DISMISSED"};
type Row=State & {id:string;branch_id:string;customer_id:string|null;channel:string;priority:string;
  task_id:string;private_data:Buffer;due:boolean};
type Activity=State & {action:string;reason:string;created_at:Date;member_id:string;note:Buffer;photo:Buffer|null};
type Owner={id:string;user_id:string};
type Receipt={id:string;taskId:string;version:number};
const fields="e.*,(e.task_state='OPEN' AND e.due_at<=now()) due";
const purpose=(tenant:string,target:string)=>"enquiry:"+tenant+":"+target;

export class Enquiries{
  constructor(private readonly identity:OwnerIdentity,private readonly workspace:WorkspaceService,
    private readonly customers:Customers,private readonly enabled:(tenant:string)=>boolean,
    private readonly policy:EnquiryPolicy,private readonly media?:MediaPolicy){}

  private async scoped<T>(auth:Auth,run:(scope:Scope)=>Promise<T>){
    if(!this.enabled(auth.tenantId))throw new NotFoundException();
    if(!await this.identity.limit("enquiries:"+auth.tenantId+":"+auth.principal.id,120,60))throw new HttpException("Too many requests",429);
    try{
      return await this.identity.db.transaction(async tx=>{
        await tx.query("SET LOCAL lock_timeout='2s'");
        await tx.query("SET LOCAL statement_timeout='3s'");
        await tx.query("SET LOCAL transaction_timeout='5s'");
        const owner=await this.workspace.lockOnboarding(tx,auth);
        if(!owner.elevated || owner.tenantStatus!=="ACTIVE")throw new ForbiddenException();
        return run({...owner,tx});
      });
    }catch(error){
      const code=(error as {code?:string}|null)?.code;
      if(code && /^(08|55P03|57014|57P01|40P01|40001|25P04|ECONN|ETIMEDOUT)/.test(code))throw new ServiceUnavailableException();
      throw error;
    }
  }

  private hash(tenant:string,...values:string[]){
    return mac(this.identity.keys.lookup,"enquiry",tenant,...values).toString("hex");
  }

  private async owners(s:Scope,branch:string){
    const {rows}=await s.tx.query<Owner>(`SELECT m.id,m.user_id FROM tenant_memberships m JOIN users u ON u.id=m.user_id
      WHERE m.tenant_id=$1 AND m.kind='OWNER' AND m.verified_at IS NOT NULL AND m.status='ACTIVE'
        AND u.status='ACTIVE' ORDER BY m.id FOR SHARE OF m,u`,[s.tenantId]);
    return rows.filter(row=>this.policy(s.tenantId,row.id,branch));
  }

  private async branch(s:Scope,branch:string){
    if(!this.policy(s.tenantId,s.membershipId,branch) || !(await s.tx.query(
      "SELECT id FROM branches WHERE tenant_id=$1 AND id=$2 AND status='ACTIVE' FOR SHARE",[s.tenantId,branch])).rows.length)
      throw new NotFoundException();
  }

  options(auth:Auth){
    return this.scoped(auth,async s=>{
      const {rows}=await s.tx.query<{id:string;name:string}>(
        "SELECT id,name FROM branches WHERE tenant_id=$1 AND status='ACTIVE' ORDER BY name,id",[s.tenantId]);
      const branches=[];
      for(const b of rows){
        if(!this.policy(s.tenantId,s.membershipId,b.id))continue;
        const owners=await this.owners(s,b.id);
        branches.push({...b,assignees:owners.map(o=>({id:o.id,label:o.id===s.membershipId?"Me":"Owner "+o.id.slice(0,8)}))});
      }
      return {branches,self:s.membershipId,photos:!!this.media?.entitled(s.tenantId),currency:marketCurrency.code};
    });
  }

  private async find(s:Scope,target:string){
    const row=(await s.tx.query<Row>("SELECT "+fields+" FROM enquiries e WHERE tenant_id=$1 AND id=$2 FOR UPDATE",
      [s.tenantId,target])).rows[0];
    if(!row)throw new NotFoundException();
    await this.branch(s,row.branch_id);
    return row;
  }

  private async summary(s:Scope,row:Row,owners:Owner[]){
    const data=unseal<{interest:string;budgetMinor:string|null}>(this.identity.keys.sealing,purpose(s.tenantId,row.id),row.private_data);
    const customer=row.customer_id?await this.customers.enquiryReference(s.tx,s.tenantId,row.branch_id,row.customer_id):null;
    const available=owners.some(o=>o.id===row.assignee_id && o.user_id===row.assignee_user);
    return {id:row.id,branchId:row.branch_id,customerId:row.customer_id,canonicalId:customer?.canonicalId??null,
      customerName:customer?.name??null,channel:row.channel,priority:row.priority,interest:data.interest,stage:row.stage,
      version:row.version,taskId:row.task_id,assigneeId:row.assignee_id,assigneeActive:available,
      taskState:row.task_state,dueAt:row.due_at.toISOString(),overdue:row.due,
      mine:available && row.assignee_id===s.membershipId,
      phoneAllowed:available && row.task_state==="OPEN" && row.channel==="PHONE" && !!customer?.phoneAllowed};
  }

  list(auth:Auth,input:Record<string,unknown>){
    return this.scoped(auth,async s=>{
      const q=record(input,["branchId","customerId","stage","mine","due","open","cursor"]);
      const branch=id(q.branchId),customer=q.customerId===undefined?null:id(q.customerId);
      const stage=q.stage===undefined?null:choice(q.stage,stages,"stage");
      const mine=q.mine===undefined?false:choice(q.mine,["true","false"],"mine")==="true";
      const open=q.open===undefined?false:choice(q.open,["true","false"],"open")==="true";
      const due=q.due===undefined?false:choice(q.due,["true","false"],"due")==="true";
      await this.branch(s,branch);
      const tenant=s.tenantId,owners=await this.owners(s,branch);
      const canonical=customer?(await this.customers.enquiryReference(s.tx,tenant,branch,customer)).canonicalId:null;
      const sign=(value:string)=>value+"."+this.hash(tenant,"list",s.membershipId,auth.revision,
        JSON.stringify([branch,customer,canonical,stage,mine,due,open,value]));
      let after:Date|null=null,last:string|null=null;
      if(q.cursor!==undefined){
        if(typeof q.cursor!=="string" || q.cursor.length>150 || sign(q.cursor.split(".")[0]!)!==q.cursor)invalid("cursor");
        const [date,target]=q.cursor.split(".")[0]!.split("_");
        after=new Date(Number(date));last=id(target);
      }
      const {rows}=await s.tx.query<Row>(`SELECT ${fields} FROM enquiries e WHERE e.tenant_id=$1 AND branch_id=$2
        AND ($3::uuid IS NULL OR (customer_id IS NOT NULL AND customer_root($1,$2,customer_id)=$3))
        AND ($4::text IS NULL OR stage=$4)
        AND ($5::uuid IS NULL OR assignee_id=$5)
        AND (NOT $9::boolean OR task_state='OPEN')
        AND (NOT $6::boolean OR (task_state='OPEN' AND due_at<=now()))
        AND ($7::timestamptz IS NULL OR (due_at,id)>($7,$8::uuid))
        ORDER BY due_at,id LIMIT 21`,[tenant,branch,canonical,stage,mine?s.membershipId:null,due,after,last,open]);
      const items=[];
      for(const row of rows.slice(0,20))items.push(await this.summary(s,row,owners));
      const end=rows[19];
      return {items,nextCursor:rows.length>20 && end?sign(end.due_at.getTime()+"_"+end.id):null};
    });
  }

  detail(auth:Auth,target:string,input:Record<string,unknown>){
    return this.scoped(auth,async s=>{
      const {before}=record(input,["before"]);
      if(before!==undefined && (typeof before!=="string" || !/^[1-9]\d{0,8}$/.test(before)))invalid("before");
      const row=await this.find(s,target),key=this.identity.keys.sealing,scope=purpose(s.tenantId,target);
      const summary=await this.summary(s,row,await this.owners(s,row.branch_id));
      const {budgetMinor}=unseal<{budgetMinor:string|null}>(key,scope,row.private_data);
      const {rows}=await s.tx.query<Activity>(`SELECT * FROM enquiry_activities WHERE tenant_id=$1 AND enquiry_id=$2
        AND ($3::int IS NULL OR version<$3) ORDER BY version DESC LIMIT 21`,[s.tenantId,target,before??null]);
      const activities=rows.slice(0,20).map(entry=>({
        action:entry.action,stage:entry.stage,version:entry.version,assigneeId:entry.assignee_id,actorId:entry.member_id,
        at:entry.created_at.toISOString(),dueAt:entry.due_at.toISOString(),taskState:entry.task_state,reason:entry.reason,
        note:unseal<string>(key,scope+":note:"+entry.version,entry.note),
        photo:entry.photo?unseal<string>(key,scope+":photo:"+entry.version,entry.photo):null,
      }));
      return {summary,budgetMinor,activities,nextBefore:rows.length>20?rows[19]!.version:null};
    });
  }

  private async prepare(auth:Auth,encoded:string){
    const media=this.media;
    if(!media?.entitled(auth.tenantId))throw new ForbiddenException();
    const bytes=Buffer.from(encoded,"base64");
    const signal=AbortSignal.timeout(1500);
    const verdict=await Promise.race([media.scan(bytes,signal),new Promise<never>((_,reject)=>{
      signal.addEventListener("abort",()=>reject(new ServiceUnavailableException()),{once:true});
    })]).catch(()=>{throw new ServiceUnavailableException();});
    if(verdict==="rejected")return fail("The photo failed the safety scan.");
    if(verdict!=="clean")throw new ServiceUnavailableException();
    if(!bytes.subarray(0,3).equals(Buffer.from("ffd8ff","hex")) &&
      !bytes.subarray(0,8).equals(Buffer.from("89504e470d0a1a0a","hex")))return fail("Choose a PNG or JPEG.");
    try{
      const image=sharp(bytes,{limitInputPixels:4000000,failOn:"warning"});
      const meta=await image.metadata();
      if(!["jpeg","png"].includes(meta.format) || (meta.pages??1)!==1)throw new Error();
      const result=await image.autoOrient().resize(640,640,{fit:"inside",withoutEnlargement:true})
        .webp({quality:78}).timeout({seconds:2}).toBuffer();
      if(result.length>65536)throw new Error();
      return result.toString("base64");
    }catch{return fail("Choose a smaller still PNG or JPEG.");}
  }

  async save(auth:Auth,input:unknown,command:string,request:string,change?:{
    target:string;route:"activities"|"followups";match:unknown;
  }):Promise<Receipt>{
    const body=change?parseChange(input,change.route):parseCreate(input);
    const target=change?.target??randomUUID();
    const attempt=(photo:string|null)=>this.scoped(auth,async s=>{
      const {tenantId:tenant,tx,membershipId,userId}=s;
      const row=change?await this.find(s,target):null;
      const branch=body.action==="CREATE"?body.branchId:row!.branch_id;
      await this.branch(s,branch);
      const key=this.hash(tenant,"key",membershipId,command);
      const fingerprint=this.hash(tenant,"command",JSON.stringify([change?.target,change?.match,body]));
      const replay=(await tx.query<Receipt & {fingerprint:string}>(`SELECT a.enquiry_id id,a.version,a.fingerprint,e.task_id AS "taskId"
        FROM enquiry_activities a JOIN enquiries e ON e.tenant_id=a.tenant_id AND e.id=a.enquiry_id
        WHERE a.tenant_id=$1 AND a.member_id=$2 AND a.key_digest=$3`,[tenant,membershipId,key])).rows[0];
      if(replay){
        requireMatchingFingerprint(replay.fingerprint,fingerprint);
        return {id:replay.id,taskId:replay.taskId,version:replay.version};
      }
      if(row)requireCurrentVersion(change?.match,row.version);
      const owners=await this.owners(s,branch);
      const assigneeId="assigneeId" in body?body.assigneeId:row!.assignee_id;
      const owner=owners.find(o=>o.id===assigneeId);
      if(!owner)throw new NotFoundException();
      const customerId=body.action==="CREATE"?body.customerId:row!.customer_id;
      const customer=customerId?await this.customers.enquiryReference(tx,tenant,branch,customerId):null;
      const dueAt="dueAt" in body?new Date(body.dueAt):row!.due_at;
      const version=(row?.version??0)+1,taskId=row?.task_id??randomUUID();
      let stage:Stage=row?.stage??"NEW",task:State["task_state"]=row?.task_state??"OPEN";
      if(body.action==="REOPEN"){
        if(stage!=="LOST")conflict("Only a lost enquiry can reopen.");
        stage="NEW";task="OPEN";
      }else if(closed(stage))conflict("This enquiry is closed.");
      if(body.action==="COMPLETE"){
        if(task!=="OPEN")conflict("This task is no longer open.");
        if(assigneeId!==membershipId)throw new ForbiddenException();
        task="COMPLETED";
      }
      if(body.action==="SCHEDULE")task="OPEN";
      if(body.action==="STAGE"){
        stage=advance(stage,body.stage);
        if(closed(stage) && task==="OPEN")task=stage==="WON"?"COMPLETED":"DISMISSED";
      }
      if(body.action==="NOTE" && body.photo!==null){
        if(!this.media?.entitled(tenant))throw new ForbiddenException();
        if(!photo)return null; // scan outside the transaction and repeat the locked checks
      }
      const interestKey=body.action==="CREATE"?this.hash(tenant,"interest",normalize(body.interest)):null;
      if(customer && (body.action==="CREATE" || body.action==="REOPEN")){
        const other=await tx.query(`SELECT id FROM enquiries WHERE tenant_id=$1 AND branch_id=$2 AND id<>$3
          AND stage IN ('NEW','CONTACTED','QUOTED') AND customer_id IS NOT NULL
          AND (channel,interest_key)=(SELECT channel,interest_key FROM enquiries WHERE tenant_id=$1 AND id=$3
            UNION ALL SELECT $4::text,$5::text WHERE $5 IS NOT NULL)
          AND customer_root(tenant_id,branch_id,customer_id)=$6 LIMIT 1`,
          [tenant,branch,target,body.action==="CREATE"?body.channel:null,interestKey,customer.canonicalId]);
        if(other.rows.length)conflict("An open enquiry already covers this customer, channel and interest. Review the existing enquiry.");
      }
      const secret=this.identity.keys.sealing,scope=purpose(tenant,target);
      const args=[tenant,target,stage,version,owner.id,owner.user_id,dueAt,task];
      if(body.action==="CREATE"){
        await tx.query(`INSERT INTO enquiries(tenant_id,id,stage,version,assignee_id,assignee_user,due_at,task_state,
          branch_id,customer_id,channel,priority,private_data,interest_key,task_id)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [...args,branch,customerId,body.channel,body.priority,
            seal(secret,scope,{interest:body.interest,budgetMinor:body.budgetMinor}),interestKey,taskId]);
      }else{
        await tx.query(`UPDATE enquiries SET stage=$3,version=$4,assignee_id=$5,assignee_user=$6,due_at=$7,task_state=$8
          WHERE tenant_id=$1 AND id=$2`,args);
      }
      const event=randomUUID(),correlation=uuid.test(request)?request:randomUUID();
      await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
        aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
        VALUES($1,$2,$3,'crm.enquiry_changed',1,'ENQUIRY',$4,$5,$6,$7,$8,'enquiry-verification')`,
        [event,tenant,branch,target,version,correlation,taskId,{enquiryId:target,action:body.action}]);
      const reason=body.action==="STAGE"?body.reason:body.action==="REOPEN"?"RETURNED":"";
      await tx.query(`INSERT INTO enquiry_activities(tenant_id,enquiry_id,stage,version,assignee_id,assignee_user,due_at,
        task_state,member_id,user_id,event_id,request_id,action,reason,key_digest,fingerprint,note,photo)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [...args,membershipId,userId,event,correlation,body.action,reason,key,fingerprint,seal(secret,scope+":note:"+version,body.note),
          photo?seal(secret,scope+":photo:"+version,photo):null]);
      return {id:target,taskId,version};
    });
    const result=await attempt(null);
    if(result)return result;
    if(body.action!=="NOTE" || !body.photo)invalid("photo");
    return (await attempt(await this.prepare(auth,body.photo)))!;
  }
}
