import { randomUUID } from "node:crypto";
import { ConflictException, NotFoundException, UnprocessableEntityException } from "@nestjs/common";
import { invalid, requireMatchingFingerprint } from "../http/contract.js";
import { equal, unseal, uuid } from "../owner-auth/crypto.js";
import type { Sql } from "../owner-auth/types.js";
import type { Contact } from "./model.js";
import { contactKey, id, masked, record } from "./model.js";

type Session = { tenantId:string; membershipId:string; userId:string; revision:string };
type Profile = { id:string; branchId:string; version:number; name:string; notes:string; contacts:Contact[] };
type Proof = { proof_id:string; lookup:string; kind:Contact["kind"] };
type Link = {
  id:string; source_id:string; target_id:string; source_version:number; target_version:number;
  created_at:Date; member_id:string; reason_code:string; confidence:string; match_kinds:string[]; corroborated:boolean;
};
type Cluster = Awaited<ReturnType<typeof cluster>>;
const stale = ():never => {
  throw new ConflictException({code:"MERGE_CHANGED",message:"Customer details changed or the review expired. Review the match again."});
};
const reject = (message:string):never => {
  throw new UnprocessableEntityException({code:"VALIDATION_FAILED",message});
};
function receipt(row:Link) {
  return {mergeId:row.id,sourceId:row.source_id,targetId:row.target_id,sourceVersion:row.source_version,
    targetVersion:row.target_version,mergedAt:row.created_at.toISOString()};
}

export async function root(tx:Sql,tenant:string,branch:string,target:string) {
  return (await tx.query<{id:string}>("SELECT customer_root($1,$2,$3) id",[tenant,branch,target])).rows[0]!.id;
}

// Only IDs and revisions participate in graph traversal. Private data stays on its original record.
export async function cluster(tx:Sql,tenant:string,branch:string,target:string) {
  const {rows}=await tx.query<{id:string;version:number;link:string|null;purchases:number;addresses:number}>(`
    WITH RECURSIVE members(id,link) AS (
      SELECT $3::uuid,NULL::uuid UNION ALL
      SELECT l.source_id,l.id FROM customer_merge_links l JOIN members m ON m.id=l.target_id
        WHERE l.tenant_id=$1 AND l.branch_id=$2
    )
    SELECT c.id,c.version,m.link,
      (SELECT count(*)::int FROM customer_events e WHERE e.tenant_id=c.tenant_id AND e.customer_id=c.id
        AND purchase_id IS NOT NULL) purchases,
      (SELECT count(*)::int FROM customer_addresses a WHERE a.tenant_id=c.tenant_id AND a.customer_id=c.id) addresses
    FROM members m JOIN customers c ON c.id=m.id WHERE c.tenant_id=$1 AND c.branch_id=$2 ORDER BY c.id`,
    [tenant,branch,target]);
  if(!rows.length) throw new NotFoundException();
  return {ids:rows.map(r=>r.id),revision:JSON.stringify(rows),purchases:rows.reduce((n,r)=>n+r.purchases,0),
    addresses:rows.reduce((n,r)=>n+r.addresses,0)};
}

const currentProof = `p.revoked_at IS NULL AND p.verified_at<=now()
  AND p.profile_version=(SELECT max(e.version) FROM customer_events e WHERE e.tenant_id=p.tenant_id
    AND e.customer_id=p.customer_id AND e.action IN ('CREATE','UPDATE'))
  AND EXISTS (SELECT FROM customer_contacts m WHERE m.tenant_id=p.tenant_id AND m.customer_id=p.customer_id AND m.lookup=p.lookup)`;

function summarize(profile:Profile,group:Cluster) {
  return {id:profile.id,name:profile.name,version:profile.version,profileCount:group.ids.length,
    purchaseCount:group.purchases,addressCount:group.addresses,hasNotes:!!profile.notes};
}

export class MergeReview {
  constructor(private readonly tx:Sql,private readonly actor:Session,private readonly sealing:Buffer,
    private readonly read:(target:string)=>Promise<Profile>,private readonly hash:(purpose:string,...parts:string[])=>string) {}

  private sign(purpose:string,...parts:string[]) {
    return this.hash("merge-"+purpose,this.actor.membershipId,this.actor.revision,...parts);
  }

  private encode(scope:string,values:string[]) {
    const data=Buffer.from(JSON.stringify(values)).toString("base64url");
    return data+"."+this.sign("page",scope,data);
  }

  private decode(scope:string,cursor:unknown,size:number):string[] {
    if(cursor===undefined)return [];
    if(typeof cursor!=="string" || cursor.length>1024)invalid("cursor");
    const [data]=cursor.split(".");
    if(!data || !equal(Buffer.from(cursor),Buffer.from(data+"."+this.sign("page",scope,data))))invalid("cursor");
    const values=JSON.parse(Buffer.from(data,"base64url").toString()) as string[];
    if(values.length!==size)invalid("cursor");
    return values;
  }

  private contact(c:Contact) {
    return this.hash("contact",contactKey(c.value));
  }

  private async proofs(profile:Profile) {
    const {rows}=await this.tx.query<Proof>(`SELECT p.proof_id,p.kind,p.lookup FROM customer_contact_proofs p
      WHERE p.tenant_id=$1 AND p.customer_id=$2 AND ${currentProof} ORDER BY p.proof_id FOR SHARE`,
      [this.actor.tenantId,profile.id]);
    return rows.filter(p=>profile.contacts.some(c=>c.kind===p.kind && this.contact(c)===p.lookup));
  }

  private match(profile:Profile,source:Proof[],target:Proof[]) {
    const hits=profile.contacts.filter(c=>[source,target].every(list=>list.some(p=>
      p.kind===c.kind && p.lookup===this.contact(c))));
    const kinds=[...new Set(hits.map(c=>c.kind))].sort();
    return {kinds,maskedMatches:hits.map(c=>masked(c).masked),
      confidence:kinds.length===2?"MULTI_CHANNEL":kinds[0]==="EMAIL"?"SINGLE_CHANNEL":"LIMITED"};
  }

  async candidates(target:string,query:Record<string,unknown>) {
    const {cursor}=record(query,["cursor"]);
    const profile=await this.read(target),tenant=this.actor.tenantId,branch=profile.branchId;
    if(await root(this.tx,tenant,branch,target)!==target)stale();
    const proofs=await this.proofs(profile);
    const scope=this.sign("candidates",branch,target,String(profile.version),JSON.stringify(proofs));
    const [rank,last]=this.decode(scope,cursor,2);
    if(!proofs.length)return {items:[],nextCursor:null};
    const {rows}=await this.tx.query<{id:string;rank:number}>(`
      WITH matches AS (
        SELECT c.id, sum(DISTINCT CASE WHEN p.kind='EMAIL' THEN 2 ELSE 1 END)::int rank
        FROM customer_contact_proofs p JOIN customers c ON c.tenant_id=p.tenant_id AND c.id=p.customer_id
        JOIN unnest($4::text[],$5::text[]) x(kind,lookup) ON p.kind=x.kind AND p.lookup=x.lookup
        WHERE p.tenant_id=$1 AND c.branch_id=$2 AND c.id<>$3 AND ${currentProof}
          AND NOT EXISTS(SELECT FROM customer_merge_links l WHERE l.tenant_id=c.tenant_id AND l.source_id=c.id)
        GROUP BY c.id
      ) SELECT id,rank FROM matches WHERE ($6::int IS NULL OR rank<$6 OR (rank=$6 AND id>$7))
      ORDER BY rank DESC,id LIMIT 21`,[tenant,branch,target,proofs.map(p=>p.kind),proofs.map(p=>p.lookup),rank??null,last??null]);
    const items=[];
    for(const row of rows.slice(0,20)){
      const other=await this.read(row.id);
      const match=this.match(profile,proofs,await this.proofs(other));
      if(match.kinds.length)items.push({...match,candidate:summarize(other,await cluster(this.tx,tenant,branch,row.id))});
    }
    const end=rows[19];
    return {items,nextCursor:rows.length>20 && end?this.encode(scope,[String(end.rank),end.id]):null};
  }

  async permissionConflict(ids:string[]) {
    const tenant=this.actor.tenantId;
    const {rows}=await this.tx.query<{customer_id:string;ordinal:number;private_data:Buffer}>(`
      SELECT customer_id,ordinal,private_data FROM customer_contacts WHERE tenant_id=$1 AND customer_id=ANY($2::uuid[])`,
      [tenant,ids]);
    const permissions=new Map<string,boolean>();
    for(const row of rows){
      const c=unseal<Contact>(this.sealing,"customer:"+tenant+":"+row.customer_id+":contact:"+(row.ordinal-1),row.private_data);
      const key=this.contact(c);
      if(permissions.has(key) && permissions.get(key)!==c.allowed)return true;
      permissions.set(key,c.allowed);
    }
    return false;
  }

  private async comparison(source:Profile,target:Profile,confirm:boolean) {
    const tenant=this.actor.tenantId,branch=source.branchId;
    if(source.id===target.id)reject("Choose two different customers.");
    if(await root(this.tx,tenant,branch,source.id)!==source.id ||
       await root(this.tx,tenant,branch,target.id)!==target.id)stale();
    const left=await this.proofs(source),right=await this.proofs(target);
    const match=this.match(source,left,right);
    if(!match.kinds.length){
      if(confirm)stale();
      reject("These profiles no longer share a verified contact.");
    }
    const a=await cluster(this.tx,tenant,branch,source.id),b=await cluster(this.tx,tenant,branch,target.id);
    const permissionConflict=await this.permissionConflict([...a.ids,...b.ids]);
    const preview={source:summarize(source,a),target:summarize(target,b),...match,permissionConflict,
      combinedPurchaseCount:a.purchases+b.purchases,requiresCorroboration:match.confidence==="LIMITED"};
    const digest=this.sign("impact-v1",branch,a.revision,b.revision,JSON.stringify([preview,left,right]));
    return {preview,digest};
  }

  private async pair(sourceId:string,targetId:string) {
    const first=await this.read(sourceId<targetId?sourceId:targetId);
    const second=await this.read(sourceId<targetId?targetId:sourceId);
    if(first.branchId!==second.branchId)throw new NotFoundException();
    return sourceId<targetId?[first,second] as const:[second,first] as const;
  }

  async preview(input:unknown) {
    const body=record(input,["sourceId","targetId"]);
    const [source,target]=await this.pair(id(body.sourceId),id(body.targetId));
    const {preview,digest}=await this.comparison(source,target,false);
    const expires=Date.now()+300_000;
    const token=randomUUID()+"."+expires;
    return {...preview,previewToken:token+"."+this.sign("preview",token,digest),expiresAt:new Date(expires).toISOString()};
  }

  async confirm(input:unknown,key:string,request:string) {
    const body=record(input,["sourceId","targetId","sourceVersion","targetVersion","reasonCode","confirmed","corroborated","previewToken"]);
    const sourceId=id(body.sourceId),targetId=id(body.targetId);
    const [source,target]=await this.pair(sourceId,targetId);
    const {tenantId:tenant,membershipId,userId}=this.actor;
    const {sourceVersion,targetVersion,reasonCode,confirmed,corroborated,previewToken}=body;
    if(typeof previewToken!=="string" || previewToken.length>256 || !Number.isSafeInteger(sourceVersion)
      || !Number.isSafeInteger(targetVersion))invalid("preview");
    if(confirmed!==true || typeof corroborated!=="boolean" ||
       (reasonCode!=="CUSTOMER_CONFIRMED" && reasonCode!=="DUPLICATE_ENTRY"))reject("Review both profiles and confirm your decision.");
    const keyDigest=this.hash("merge-key",membershipId,key);
    const fingerprint=this.hash("merge-command",JSON.stringify([sourceId,targetId,sourceVersion,targetVersion,
      reasonCode,confirmed,corroborated,previewToken]));
    const replay=(await this.tx.query<Link & {fingerprint:string}>(`SELECT * FROM customer_merge_links
      WHERE tenant_id=$1 AND member_id=$2 AND key_digest=$3`,[tenant,membershipId,keyDigest])).rows[0];
    if(replay){
      requireMatchingFingerprint(replay.fingerprint,fingerprint);
      return receipt(replay);
    }
    if(source.version!==sourceVersion || target.version!==targetVersion)stale();
    const {preview,digest}=await this.comparison(source,target,true);
    const [nonce,expiry]=previewToken.split(".");
    const token=nonce+"."+expiry;
    if(!expiry || !/^\d{13}$/.test(expiry) || Date.now()>=Number(expiry) ||
      !equal(Buffer.from(previewToken),Buffer.from(token+"."+this.sign("preview",token,digest))))stale();
    if(preview.requiresCorroboration && !corroborated)reject("Confirm identity using evidence independent of this phone number.");
    const mergeId=randomUUID(),eventId=randomUUID(),correlation=uuid.test(request)?request:randomUUID();
    await this.tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
      aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
      VALUES($1,$2,$3,'crm.customer_merged',1,'CUSTOMER_MERGE',$4,1,$5,$6,$7,'customer-verification')`,
      [eventId,tenant,source.branchId,mergeId,correlation,sourceId,{mergeId,sourceId,targetId}]);
    const {rows}=await this.tx.query<Link>(`INSERT INTO customer_merge_links
      (tenant_id,branch_id,id,source_id,target_id,member_id,user_id,request_id,event_id,source_version,target_version,
       confidence,reason_code,key_digest,fingerprint,preview_digest,match_kinds,corroborated)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
      [tenant,source.branchId,mergeId,sourceId,targetId,membershipId,userId,correlation,eventId,source.version,target.version,
        preview.confidence,reasonCode,keyDigest,fingerprint,digest,preview.kinds,corroborated]);
    return receipt(rows[0]!);
  }

  async timeline(target:string,query:Record<string,unknown>) {
    const {cursor,kind="ALL"}=record(query,["cursor","kind"]);
    if(kind!=="ALL" && kind!=="MERGE")invalid("kind");
    const tenant=this.actor.tenantId,profile=await this.read(target);
    const rootId=await root(this.tx,tenant,profile.branchId,target);
    const group=await cluster(this.tx,tenant,profile.branchId,rootId);
    const scope=this.sign("timeline",profile.branchId,target,rootId,kind,group.revision);
    const [time,tag,last]=this.decode(scope,cursor,3);
    type Entry=Link & {tag:string;stamp:string;key:string;customer_id:string;version:number;
      action:string;purchase_id:string|null;evidence:Buffer};
    const {rows}=await this.tx.query<Entry>(`
      WITH page AS (
        SELECT at,tag,key FROM (
          SELECT created_at at,'PROFILE' tag,event_id key FROM customer_events
            WHERE tenant_id=$1 AND customer_id=ANY($2::uuid[]) AND $3='ALL'
          UNION ALL
          SELECT created_at,'MERGE',id FROM customer_merge_links WHERE tenant_id=$1 AND source_id=ANY($2::uuid[])
        ) events WHERE ($4::timestamptz IS NULL OR (at,tag,key)<($4::timestamptz,$5::text,$6::uuid))
        ORDER BY at DESC,tag DESC,key DESC LIMIT 21
      )
      SELECT l.*,p.tag,p.key,p.at::text stamp,p.at created_at,e.customer_id,e.version,e.action,e.purchase_id,e.evidence
      FROM page p LEFT JOIN customer_merge_links l ON p.tag='MERGE' AND l.tenant_id=$1 AND l.id=p.key
        LEFT JOIN customer_events e ON p.tag='PROFILE' AND e.tenant_id=$1 AND e.event_id=p.key
      ORDER BY p.at DESC,p.tag DESC,p.key DESC`,[tenant,group.ids,kind,time??null,tag??null,last??null]);
    const items=rows.slice(0,20).map(row=>{
      if(row.tag==="MERGE")return {kind:"MERGE",receipt:receipt(row),actorMembershipId:row.member_id,
        reasonCode:row.reason_code,confidence:row.confidence,kinds:row.match_kinds,corroborated:row.corroborated};
      const evidence=unseal<{interaction:string;contacts:Contact[]}>(this.sealing,
        "customer:"+tenant+":"+row.customer_id+":event:"+row.version,row.evidence);
      return {kind:"PROFILE",originalCustomerId:row.customer_id,version:row.version,action:row.action,
        at:row.created_at.toISOString(),purchaseId:row.purchase_id,interaction:evidence.interaction,
        permissions:evidence.contacts.map(masked)};
    });
    const end=rows[19];
    return {rootId,purchases:group.purchases,permissionConflict:group.ids.length>1 && await this.permissionConflict(group.ids),items,nextCursor:rows.length>20 && end?
      this.encode(scope,[end.stamp,end.tag,end.key]):null};
  }
}
