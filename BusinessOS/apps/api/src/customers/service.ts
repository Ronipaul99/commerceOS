import { ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import { invalid, requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import { mac, seal, unseal, uuid } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { conflict, contactKey, id, masked, normalize, parseProfile, record, text } from "./model.js";
import { MergeReview, root, cluster } from "./merge.js";
import type { Contact, Profile } from "./model.js";

type Auth = RequestContext["auth"];
type Owner = Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>;
type Row={id:string;branch_id:string;version:number;private_data:Buffer;contacts:Buffer[]};
type Evidence={interaction:string;contacts:Contact[]};
type Purchase={tenantId:string;branchId:string;customerId:string|null;purchaseId:string};
const columns=`c.id,c.branch_id,c.version,c.private_data,ARRAY(SELECT private_data FROM customer_contacts
  WHERE tenant_id=c.tenant_id AND customer_id=c.id ORDER BY ordinal) contacts`;
export class Customers {
  constructor(private readonly identity: OwnerIdentity, private readonly workspace: WorkspaceService,
    private readonly enabled: (tenant: string) => boolean,
    private readonly mergePolicy?: (tenant:string)=>boolean) {}

  private async scoped<T>(auth: Auth, sensitive: boolean, action: (tx: Sql, owner: Owner) => Promise<T>) {
    if (!this.enabled(auth.tenantId)) throw new NotFoundException();
    if (!await this.identity.limit("customers:" + auth.tenantId + ":" + auth.principal.id,120,60)) {
      throw new HttpException("Too many requests",429);
    }
    try {
      return await this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL lock_timeout='2s'");
        await tx.query("SET LOCAL statement_timeout='3s'");
        await tx.query("SET LOCAL transaction_timeout='5s'");
        const owner = await this.workspace.lockOnboarding(tx,auth);
        if (owner.tenantStatus !== "ACTIVE" || (sensitive && !owner.elevated)) throw new ForbiddenException();
        return action(tx,owner);
      });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code && /^(08|55P03|57014|57P01|40P01|40001|25P04|ECONN|ETIMEDOUT)/.test(code)) throw new ServiceUnavailableException();
      throw error;
    }
  }

  review<T>(auth:Auth,work:(review:MergeReview)=>Promise<T>){
    if(!this.mergePolicy?.(auth.tenantId))throw new NotFoundException();
    return this.scoped(auth,true,(tx,owner)=>work(new MergeReview(tx,{...owner,revision:auth.revision},this.identity.keys.sealing,
      async target=>this.profile(owner.tenantId,await this.find(tx,owner.tenantId,target)),
      (purpose,...parts)=>this.hash(owner.tenantId,purpose,...parts))));
  }

  options(auth: Auth) {
    return this.scoped(auth,false,async (tx,owner) => {
      const { rows } = await tx.query<{id:string; name:string; code:string}>(
        "SELECT id,name,code FROM branches WHERE tenant_id=$1 AND status='ACTIVE' ORDER BY name,id",[owner.tenantId]);
      return { branches: rows, canManage: owner.elevated, canMerge: owner.elevated && !!this.mergePolicy?.(owner.tenantId) };
    });
  }


  private hash(tenant:string,purpose:string,...fields:string[]) {
    return mac(this.identity.keys.lookup,"customer",tenant,purpose,...fields).toString("hex");
  }

  private async branch(tx:Sql,tenant:string,branch:string) {
    if (!(await tx.query("SELECT id FROM branches WHERE tenant_id=$1 AND id=$2 AND status='ACTIVE' FOR SHARE",
      [tenant,branch])).rows.length) throw new NotFoundException();
  }

  private async find(tx:Sql,tenant:string,target:string) {
    const row=(await tx.query<Row>(`SELECT ${columns} FROM customers c WHERE c.tenant_id=$1 AND c.id=$2 FOR UPDATE`,
      [tenant,target])).rows[0];
    if (!row) throw new NotFoundException();
    await this.branch(tx,tenant,row.branch_id);
    return row;
  }

  private profile(tenant:string,row:Row) {
    const purpose="customer:"+tenant+":"+row.id;
    const data=unseal<Pick<Profile,"name"|"tags"|"source"|"notes">>(this.identity.keys.sealing,purpose,row.private_data);
    const contacts=row.contacts.map((v,i)=>unseal<Contact>(this.identity.keys.sealing,purpose+":contact:"+i,v));
    return {id:row.id,version:row.version,branchId:row.branch_id,...data,contacts};
  }

  private summary(tenant:string,row:Row) {
    const {id,version,branchId,name,contacts}=this.profile(tenant,row);
    return {id,version,branchId,name,contacts:contacts.map(masked)};
  }

  // Internal projection for an already authorized branch owner. Never return contact values.
  async enquiryReference(tx:Sql,tenant:string,branch:string,target:string){
    if(!this.enabled(tenant))throw new NotFoundException();
    const canonicalId=await root(tx,tenant,branch,target);
    const row=await this.find(tx,tenant,canonicalId);
    if(row.branch_id!==branch)throw new NotFoundException();
    const {name,contacts}=this.profile(tenant,row);
    const phones=contacts.filter(c=>c.kind==="PHONE");
    const linked=(await tx.query("SELECT 1 FROM customer_merge_links WHERE tenant_id=$1 AND target_id=$2 LIMIT 1",
      [tenant,canonicalId])).rows.length>0;
    return {canonicalId,name,phoneAllowed:!linked && phones.length===1 && phones[0]!.allowed};
  }

  search(auth:Auth,input:unknown) {
    return this.scoped(auth,false,async(tx,owner)=>{
      const {tenantId:tenant}=owner;
      const f=record(input,["branchId","query","cursor"]),branch=id(f.branchId);
      const query=text(f.query,"query",160,true);
      const contact=query.includes("@") || /^[+0-9 ()-]+$/.test(query);
      if (contact && !owner.elevated) throw new ForbiddenException();
      await this.branch(tx,tenant,branch);
      const encode=(last:string)=>last+"_"+this.hash(tenant,"page",owner.membershipId,auth.revision,branch,query,last);
      const after=f.cursor===null ? null : id(text(f.cursor,"cursor",101).slice(0,36));
      if (after && encode(after)!==f.cursor) invalid("cursor");
      const args=[tenant,branch,after];
      let condition="";
      if(query){
        args.push(contact?this.hash(tenant,"contact",contactKey(query)):this.hash(tenant,"name",normalize(query)));
        condition=contact ? `AND EXISTS(SELECT 1 FROM customer_contacts m WHERE m.tenant_id=c.tenant_id
          AND m.customer_id=c.id AND m.lookup=$4)` : "AND c.prefixes @> ARRAY[$4]::text[]";
      }
      const {rows}=await tx.query<Row & {aliases:number}>(`
        WITH matches AS (
          SELECT DISTINCT customer_root($1,$2,c.id) id FROM customers c
            WHERE c.tenant_id=$1 AND c.branch_id=$2 ${condition}
        )
        SELECT ${columns},(SELECT count(*)::int FROM customer_merge_links l
          WHERE l.tenant_id=c.tenant_id AND l.branch_id=c.branch_id AND l.target_id=c.id) aliases
        FROM customers c WHERE c.tenant_id=$1 AND c.branch_id=$2 AND ($3::uuid IS NULL OR c.id>$3)
          AND ${query?"c.id IN (SELECT id FROM matches)":"NOT EXISTS(SELECT FROM customer_merge_links l WHERE l.tenant_id=c.tenant_id AND l.source_id=c.id)"}
        ORDER BY c.id LIMIT 21`,args);
      const items=[];
      for(const row of rows.slice(0,20)){
        const aliasCount=row.aliases?(await cluster(tx,tenant,branch,row.id)).ids.length-1:0;
        items.push({...this.summary(tenant,row),canonicalId:row.id,aliasCount});
      }
      return {items,nextCursor:rows.length>20?encode(rows[19]!.id):null};
    });
  }

  detail(auth:Auth,target:string) {
    return this.scoped(auth,false,async(tx,{tenantId:tenant})=>{
      const row=await this.find(tx,tenant,target);
      const canonicalId=await root(tx,tenant,row.branch_id,target);
      const group=await cluster(tx,tenant,row.branch_id,canonicalId);
      return {...this.summary(tenant,row),canonicalId,aliasCount:group.ids.length-1,purchases:group.purchases};
    });
  }

  history(auth:Auth,target:string,query:Record<string,unknown>) {
    return this.scoped(auth,false,async(tx,{tenantId:tenant,elevated})=>{
      const {before}=record(query,["before"]);
      if(before!==undefined && (typeof before!=="string" || !/^[1-9]\d{0,9}$/.test(before) || Number(before)>2147483647)) invalid("before");
      await this.find(tx,tenant,target);
      const {rows}=await tx.query<{version:number;action:string;created_at:Date;purchase_id:string|null;evidence:Buffer}>(
        `SELECT version,action,created_at,purchase_id,evidence FROM customer_events
          WHERE tenant_id=$1 AND customer_id=$2 AND ($3::int IS NULL OR version<$3) ORDER BY version DESC LIMIT 21`,
        [tenant,target,before??null]);
      return {items:rows.slice(0,20).map(row=>{
        const data=unseal<Evidence>(this.identity.keys.sealing,"customer:"+tenant+":"+target+":event:"+row.version,row.evidence);
        return {version:row.version,action:row.action,at:row.created_at.toISOString(),purchaseId:row.purchase_id,
          interaction:elevated?data.interaction:"",permissions:data.contacts.map(masked)};
      }),nextBefore:rows.length>20?rows[19]!.version:null};
    });
  }

  privateView(auth:Auth,target:string,action:"REVEAL"|"EXPORT",request:string,input:unknown) {
    record(input,[]);
    return this.scoped(auth,true,async(tx,{tenantId:tenant,membershipId,userId})=>{
      const row=await this.find(tx,tenant,target);
      const addresses=(await tx.query<{private_data:Buffer}>(
        "SELECT private_data FROM customer_addresses WHERE tenant_id=$1 AND customer_id=$2 ORDER BY ordinal",[tenant,target]))
        .rows.map((v,i)=>unseal<Profile["addresses"][number]>(this.identity.keys.sealing,
          "customer:"+tenant+":"+target+":address:"+i,v.private_data));
      await tx.query(`INSERT INTO customer_access(tenant_id,customer_id,member_id,user_id,request_id,id,action,version)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[tenant,target,membershipId,userId,uuid.test(request)?request:randomUUID(),randomUUID(),action,row.version]);
      return {...this.profile(tenant,row),addresses};
    });
  }

  selection(auth:Auth,input:unknown) {
    return this.scoped(auth,false,async(tx,{tenantId:tenant})=>{
      const f=record(input,["branchId","customerId"]),branchId=id(f.branchId);
      const customerId=f.customerId===null?null:id(f.customerId);
      await this.branch(tx,tenant,branchId);
      if(customerId && (await this.find(tx,tenant,customerId)).branch_id!==branchId) throw new NotFoundException();
      return {branchId,customerId:customerId?await root(tx,tenant,branchId,customerId):null};
    });
  }

  // Only a trusted, authorized sales source may supply a completed purchase. No HTTP binding.
  linkPurchase(auth:Auth,purchase:Purchase) {
    return this.scoped(auth,false,async(tx,owner)=>{
      const {tenantId:tenant}=owner;
      if (tenant!==id(purchase.tenantId)) throw new NotFoundException();
      const branch=id(purchase.branchId),purchaseId=id(purchase.purchaseId);
      await this.branch(tx,tenant,branch);
      if(purchase.customerId===null) return null;
      const target=id(purchase.customerId),row=await this.find(tx,tenant,target);
      if(row.branch_id!==branch) throw new NotFoundException();
      const previous=(await tx.query<{customer_id:string;version:number}>(
        "SELECT customer_id,version FROM customer_events WHERE tenant_id=$1 AND purchase_id=$2",[tenant,purchaseId])).rows[0];
      if(previous){
        if(previous.customer_id!==target) conflict("Purchase already linked.");
        return {id:target,version:previous.version};
      }
      await tx.query("UPDATE customers SET version=version+1 WHERE tenant_id=$1 AND id=$2",[tenant,target]);
      return this.append(tx,owner,target,branch,row.version+1,purchaseId,this.hash(tenant,"purchase",purchaseId),
        this.hash(tenant,"link",target,purchaseId),{interaction:"",contacts:[]},purchaseId);
    });
  }

  private async append(tx:Sql,owner:Owner,target:string,branch:string,version:number,request:string,key:string,
    fingerprint:string,data:Evidence,purchase:string|null) {
    const {tenantId:tenant,membershipId,userId}=owner;
    const event=randomUUID(),correlation=uuid.test(request)?request:randomUUID();
    const action=purchase?"PURCHASE":version===1?"CREATE":"UPDATE";
    await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
      aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
      VALUES($1,$2,$3,'crm.customer_changed',1,'CUSTOMER',$4,$5,$6,$4,$7,'customer-verification')`,
    [event,tenant,branch,target,version,correlation,{customerId:target,action}]);
    await tx.query(`INSERT INTO customer_events(tenant_id,customer_id,member_id,user_id,request_id,version,action,
      key_digest,fingerprint,event_id,purchase_id,evidence) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [tenant,target,membershipId,userId,correlation,version,action,key,fingerprint,event,purchase,
      seal(this.identity.keys.sealing,"customer:"+tenant+":"+target+":event:"+version,data)]);
    return {id:target,version};
  }

  write(auth:Auth,input:unknown,command:string,request:string,customer?:string,match?:unknown) {
    return this.scoped(auth,true,async(tx,owner)=>{
      const {tenantId:tenant,membershipId}=owner;
      const body=parseProfile(input);
      const {branchId,name,tags,notes,source,contacts,addresses,interaction}=body;
      await this.branch(tx,tenant,branchId);
      const key=this.hash(tenant,"write",membershipId,command);
      const fingerprint=this.hash(tenant,"input",membershipId,JSON.stringify([customer,match,body]));
      const replay=(await tx.query<{id:string;version:number;fingerprint:string}>(`SELECT customer_id id,version,fingerprint
        FROM customer_events WHERE tenant_id=$1 AND member_id=$2 AND key_digest=$3`,[tenant,membershipId,key])).rows[0];
      if(replay){
        requireMatchingFingerprint(replay.fingerprint,fingerprint);
        return {id:replay.id,version:replay.version};
      }
      const target=customer??randomUUID();
      const row=customer?await this.find(tx,tenant,target):undefined;
      if(row){
        if(row.branch_id!==branchId) throw new NotFoundException();
        if(await root(tx,tenant,branchId,target)!==target)throw new ConflictException({
          code:"MERGE_CHANGED",message:"This profile was linked. Open the active customer to edit."});
        requireCurrentVersion(match,row.version);
      }else if(match!==undefined) invalid("If-Match");
      const lookups=contacts.map(c=>this.hash(tenant,"contact",contactKey(c.value)));
      if(!body.confirmDuplicate && lookups.length && (await tx.query(`SELECT 1 FROM customer_contacts m
        JOIN customers c ON c.tenant_id=m.tenant_id AND c.id=m.customer_id
        WHERE m.tenant_id=$1 AND c.branch_id=$2 AND m.lookup=ANY($3::text[]) AND m.customer_id<>$4 LIMIT 1`,
      [tenant,branchId,lookups,target])).rows.length) conflict("Contact already in use. Check the directory before saving a separate profile.");
      const version=(row?.version??0)+1,purpose="customer:"+tenant+":"+target;
      const normalized=Array.from(normalize(name));
      const prefixes=normalized.map((_,i)=>this.hash(tenant,"name",normalized.slice(0,i+1).join("")));
      const encrypt=(suffix:string,value:unknown)=>seal(this.identity.keys.sealing,purpose+suffix,value);
      const args=[tenant,target,version,encrypt("",{name,tags,notes,source}),prefixes,branchId];
      if(row){
        await tx.query(`UPDATE customers SET version=$3,private_data=$4,prefixes=$5
          WHERE tenant_id=$1 AND id=$2 AND branch_id=$6`,args);
        await tx.query("DELETE FROM customer_contacts WHERE tenant_id=$1 AND customer_id=$2",[tenant,target]);
        await tx.query("DELETE FROM customer_addresses WHERE tenant_id=$1 AND customer_id=$2",[tenant,target]);
      }else{
        await tx.query(`INSERT INTO customers(tenant_id,id,version,private_data,prefixes,branch_id)
          VALUES($1,$2,$3,$4,$5,$6)`,args);
      }
      for(const [i,c] of contacts.entries()) await tx.query(`INSERT INTO customer_contacts
        (tenant_id,customer_id,ordinal,private_data,lookup) VALUES($1,$2,$3,$4,$5)`,[tenant,target,i+1,encrypt(":contact:"+i,c),lookups[i]]);
      for(const [i,address] of addresses.entries()) await tx.query(`INSERT INTO customer_addresses
        (tenant_id,customer_id,ordinal,private_data) VALUES($1,$2,$3,$4)`,[tenant,target,i+1,encrypt(":address:"+i,address)]);
      return this.append(tx,owner,target,branchId,version,request,key,fingerprint,{interaction,contacts},null);
    });
  }
}
