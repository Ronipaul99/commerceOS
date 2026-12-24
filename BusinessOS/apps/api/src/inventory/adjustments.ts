import { randomUUID } from "node:crypto";
import { ForbiddenException,ServiceUnavailableException,NotFoundException } from "@nestjs/common";
import { identifier,conflict,reject } from "../catalog-products/model.js";
import { invalid } from "../http/contract.js";
import { canonicalQuantity } from "../role-administration/policy.js";
import { decimal,scaled } from "./model.js";
import { clock,closed } from "./reservation-model.js";
import type { Position } from "./position.js";
import { AdjustmentRead } from "./adjustment-read.js";
import type { Row,Auth,Decision,Session,Binding } from "./adjustment-model.js";
import { scopeOf,scopeValues,grants,checkSize,integer,parseRequest,threshold,stale,mismatch } from "./adjustment-model.js";
import { recheck,sources } from "./adjustment-sources.js";
import { intent,post,evidence } from "./adjustment-posting.js";

export class Adjustments extends AdjustmentRead {
  private async checker(ctx:Session,p:Binding,quantity:string,unitCode:string,receiving=false){
    if(!canonicalQuantity(quantity))reject("quantity","This quantity exceeds the supported approval precision.");
    for(const member of Object.keys(p.grants)){
      const rights=grants(p,member);
      if(rights.includes("details") && rights.includes("approve") && await this.roles.stockChecker(
        ctx.tx,ctx.tenant,member,p.branchId,{quantity,unitCode,makerId:ctx.actor.userId})) return;
    }
    if(receiving) conflict("RECEIPT_CHECKER_REQUIRED","An independent stock manager with the right unit and approval limit is required at this branch.");
    reject("quantity","No independent manager can approve this quantity and unit.");
  }

  submit(auth:Auth,body:unknown,key:string,request:string){
    const input=parseRequest(body);
    return this.scoped(auth,ctx=>this.submitInTransaction(ctx,input,key,request));
  }

  // Only the receipt command can supply a new trusted inspection. Subsequent
  // reviews re-read the immutable source from the receipt in the same scope.
  async receive(ctx:Session,target:Position,unit:string,scale:number,accepted:string,lineId:string,
    defects:{id:string;quantity:string;reason:"DAMAGED"|"DEFECTIVE"}[],request:string) {
    const p=await this.binding(ctx,target,true);
    if (!ctx.actor.owner || !ctx.actor.elevated || !this.policy.enabled(ctx.tenant)) throw new ForbiddenException();
    const at=await clock(ctx.tx);
    // The ledger locks and reconciles the complete position. Only its expected
    // version is needed here, so a clean line avoids a second reconciliation.
    let movementId:string|null=null;
    if(accepted!=="0"){
      const current=await ctx.tx.query<{version:number}>(`SELECT version FROM stock_balances
        WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3 AND variant_id=$4`,scopeValues(ctx.tenant,p));
      const receipt=await this.ledger.post(ctx.tx,ctx.actor,
        {...target,quantity:accepted,operation:"RECEIPT",reference:"GRN/"+lineId.toUpperCase(),expectedVersion:current.rows[0]?.version??0},
        "grn:"+lineId,request,undefined,{receiptLineId:lineId,at});
      if(receipt.unit!==unit || this.ledger.policy.unitFor(ctx.tenant,target.variantId)?.scale!==scale)return mismatch();
      movementId=receipt.id;
    }
    const links=[];
    for (const defect of defects) {
      const locked=await this.lock(ctx,p);
      if(locked.config.unit!==unit || locked.config.scale!==scale)return mismatch();
      const next=(await this.position(ctx,p,locked,at)).position;
      const input=parseRequest({...target,kind:"DAMAGED_INBOUND",reasonCode:defect.reason,inspectedLineId:defect.id,
        expectedStockVersion:next.stockVersion,expectedQuarantineVersion:next.quarantineVersion,policyVersion:p.version});
      const result=await this.submitInTransaction(ctx,input,"inspection:"+defect.id,request,defect.quantity);
      if (!("requestId" in result) || typeof result.requestId!=="string") return mismatch();
      links.push({...defect,adjustmentId:result.requestId});
    }
    return {movementId,links};
  }

  private async submitInTransaction(ctx:Session,input:ReturnType<typeof parseRequest>,key:string,request:string,inbound?:string){
      const {tx,actor,tenant}=ctx;
      if(!actor.owner || !actor.elevated) throw new ForbiddenException();
      const p=await this.binding(ctx,input,true);
      const locked=await this.lock(ctx,p);
      const {item,config}=locked;
      const {prior,command}=await intent(ctx,this.ledger,key,request,["submit",input]);
      if(prior)return prior;
      if(!this.policy.accepting(tenant)) throw new ServiceUnavailableException();
      const at=await clock(tx);
      const {position,total}=await this.position(ctx,p,locked,at);
      if(position.available===null) return mismatch();
      if(input.policy!==p.version || input.h!==position.stockVersion || input.q!==position.quarantineVersion) return stale();
      const last=(await tx.query<{id:string;status:string;location_id:string;variant_id:string}>(`SELECT id,status,location_id,variant_id
        FROM adjustments WHERE tenant_id=$1 AND source_type=$2 AND source_ref=$3 ORDER BY submitted_at DESC,id DESC LIMIT 1`,
      [tenant,input.type,input.source])).rows[0];
      if(last && (last.location_id!==p.locationId || last.variant_id!==p.variantId)) throw new NotFoundException();
      if(last?.id!==input.replaces || (last && ["PENDING","POSTED"].includes(last.status)))
        conflict("SOURCE_ALREADY_USED","Review the existing request for this source.");
      let reference:string, quantity:string;
      if(inbound!==undefined && input.kind==="DAMAGED_INBOUND"){
        reference="GRN/"+input.source.toUpperCase();
        quantity=inbound;
      }else if("quantity" in input){
        if(input.precision>config.scale) reject("quantity","Check the unit precision.");
        quantity=input.quantity;
        reference=input.source;
      }else{
        const [source]=await sources(ctx,p,config,input.kind,undefined,1,input.source);
        if(!source || source.type!==input.type || source.reasonCode!==input.reason) throw new NotFoundException();
        reference=source.reference;
        quantity=source.quantity;
      }
      const size=checkSize(quantity,config.scale,item.onePiece);
      if(input.kind==="QUARANTINE" && size>scaled(position.available))
        conflict("INSUFFICIENT_STOCK","The uncommitted stock is insufficient.");
      if(input.kind==="DAMAGED_INBOUND" && item.onePiece && total>0n && (inbound!==undefined || !reference.startsWith("GRN/")))
        conflict("ONE_PIECE_LIMIT","This piece is already in stock.");
      if(input.direct){
        if(!grants(p,actor.membershipId).includes("smallWrite")) throw new ForbiddenException();
        if(size>=threshold(p,config.scale)) conflict("ADJUSTMENT_REVIEW_REQUIRED","Request manager review for this quantity.");
      }else await this.checker(ctx,p,quantity,config.unit,inbound!==undefined);
      const id=randomUUID();
      const row=(await tx.query<Row>(`INSERT INTO adjustments(tenant_id,branch_id,location_id,variant_id,id,maker_membership_id,
        maker_user_id,kind,reason_code,source_type,source_ref,reference,status,unit,scale,quantity,policy_version,
        expected_stock_version,expected_quarantine_version,version,requires_review,submitted_at,resolved_at,
        original_movement_id,original_adjustment_id,quarantine_id,replaces_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,1,$20,$21,$22,$23,$24,$25,$26)
        RETURNING *`,[...scopeValues(tenant,p),id,actor.membershipId,actor.userId,input.kind,input.reason,input.type,
        input.source,reference,input.direct?"POSTED":"PENDING",config.unit,config.scale,quantity,p.version,input.h,input.q,
        !input.direct,at,input.direct?at:null,input.type==="MOVEMENT"?input.source:null,
        input.type==="DISPOSITION"?input.source:null,input.type==="QUARANTINE"?input.source:null,input.replaces])).rows[0]!;
      const entry=input.direct?await post(ctx,this.ledger,row,input.h,input.q,at,command.requestId):null;
      if((await this.position(ctx,p,locked,at)).position.available===null)return mismatch();
      return evidence(ctx,this.ledger,p,row,input.direct?"DIRECT":"SUBMIT",input.reason,at,command,entry);
  }

  decide(auth:Auth,target:string,action:Decision,input:unknown,key:string,request:string,tag:unknown){
    const id=identifier(target,"id",true);
    const body=closed(input,action==="approve"?["version"]:["version","reasonCode"]);
    const version=integer(body.version,"version");
    if(typeof tag!=="string" || !/^"[a-f0-9]{64}"$/.test(tag))invalid("If-Match");
    if(action==="cancel" && body.reasonCode!=="WITHDRAWN")invalid("reasonCode");
    if(action==="reject" && body.reasonCode!=="REPORT_ERROR" && body.reasonCode!=="INVALID_SOURCE") invalid("reasonCode");
    return this.scoped(auth,async ctx=>{
      const {tx,actor,tenant}=ctx;
      const initial=await this.record(ctx,id);
      const p=await this.binding(ctx,scopeOf(initial));
      const locked=await this.lock(ctx,p);
      const row=await this.record(ctx,id,true);
      if(row.quarantine_id) await tx.query("SELECT id FROM quarantine_lots WHERE tenant_id=$1 AND id=$2 FOR UPDATE",[tenant,row.quarantine_id]);
      const at=await clock(tx);
      const rights=await this.inspect(ctx,p,row);
      if(!rights[action])throw new ForbiddenException();
      if(action!=="cancel"){
        await this.roles.authorizeOperation(tx,actor.auth,{resource:"stock",action:"approve",fields:["requestId","version"],
          object:{tenantId:tenant,branchId:p.branchId,makerId:row.maker_user_id,
            quantity:decimal(scaled(row.quantity)),unitCode:row.unit,related:[{tenantId:tenant,branchId:row.branch_id}]}});
      }
      const {prior,command}=await intent(ctx,this.ledger,key,request,[action,id,version,body.reasonCode,tag]);
      if(prior)return prior;
      if(row.version!==version || row.status!=="PENDING")return stale();
      const review=await this.review(ctx,p,row,at,locked,rights);
      if(tag!==review.tag)return stale();
      const reason=action==="approve"?row.reason_code:action==="cancel"?"WITHDRAWN":
        body.reasonCode==="REPORT_ERROR"?"REPORT_ERROR":"INVALID_SOURCE";
      if(action==="reject" && row.kind==="QUARANTINE" && reason!=="REPORT_ERROR")invalid("reasonCode");
      const {position}=review;
      if(position.available===null || position.stockVersion===null || position.quarantineVersion===null)return mismatch();
      if(action==="approve"){
        if(!this.policy.accepting(tenant)) throw new ServiceUnavailableException();
        await recheck(ctx,p,row,locked.config);
      }
      const status=action==="approve"?"POSTED":action==="reject"?"REJECTED":"CANCELLED";
      const next=(await tx.query<Row>(`UPDATE adjustments SET status=$3,version=version+1,resolved_at=$4
        WHERE tenant_id=$1 AND id=$2 AND version=$5 AND status='PENDING' RETURNING *`,[tenant,id,status,at,version])).rows[0];
      if(!next)return stale();
      const entry=action==="approve"?await post(ctx,this.ledger,row,position.stockVersion,position.quarantineVersion,at,command.requestId):null;
      const after=await this.position(ctx,p,locked,at);
      if(after.position.available===null)return mismatch();
      if(locked.item.onePiece && after.total>100000000n)conflict("ONE_PIECE_LIMIT","This piece is already in stock.");
      return evidence(ctx,this.ledger,p,next,action==="approve"?"APPROVE":action==="reject"?"REJECT":"CANCEL",
        reason,at,command,entry,review.rights.max);
    });
  }
}
