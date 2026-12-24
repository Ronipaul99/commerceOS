import { boxes, cartonView, planCartons, saveCartons } from "./cartons.js";
import { barcodeQuery } from "../catalog-products/model.js";
import { isMarketCurrency } from "../market-currency.js";
import { ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import { invalid, PaginationPipe, requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import { mac, uuid } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { decimal, scaled } from "../inventory/model.js";
import { close, conflict, draft, minor, price, record, reject, remaining, text } from "./model.js";
import type { Action, Line, Product, PurchasePolicy, Status, Terms } from "./model.js";

type Auth=RequestContext["auth"];
type Owner=Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>;
type Scope=Owner & {tx:Sql; policy:NonNullable<ReturnType<PurchasePolicy["authorize"]>>};
type Receipt={id:string;version:number;status:Status};
type Head=Receipt & {number:string;branchId:string;supplierId:string;currentVersion:number;snapshot:Terms};
type Query=Record<string,unknown>;
const head=`SELECT p.id,'PO-'||p.number AS number,p.branch_id AS "branchId",p.supplier_id AS "supplierId",
  p.version AS "currentVersion",v.version,v.status,v.snapshot FROM purchase_orders p
  JOIN po_versions v ON v.tenant_id=p.tenant_id AND v.order_id=p.id`;

export class PurchaseOrders {
  constructor(private readonly identity:OwnerIdentity,private readonly workspace:WorkspaceService,
    private readonly enabled:(tenant:string)=>boolean,private readonly config:PurchasePolicy) {}

  private async scoped<T>(auth:Auth,run:(s:Scope)=>Promise<T>) {
    if (!this.enabled(auth.tenantId)) throw new NotFoundException();
    if (!await this.identity.limit("purchase-orders:"+auth.tenantId+":"+auth.principal.id,120,60))
      throw new HttpException("Too many requests",429);
    try {
      return await this.identity.db.transaction(async tx=>{
        await tx.query("SET LOCAL lock_timeout='2s'");
        await tx.query("SET LOCAL statement_timeout='3s'");
        await tx.query("SET LOCAL transaction_timeout='5s'");
        const owner=await this.workspace.lockOnboarding(tx,auth);
        const policy=this.config.authorize(owner.tenantId,owner.membershipId);
        if (!owner.elevated || owner.tenantStatus!=="ACTIVE" || !policy || !Number.isSafeInteger(policy.version)
          || policy.version<1 || typeof policy.canApprove!=="boolean") throw new ForbiddenException();
        if (policy.reviewFromMinor!==null) minor(policy.reviewFromMinor,"purchasing policy");
        return run({...owner,tx,policy});
      });
    } catch(err) {
      if (/^(08|55P03|57014|57P01|40P01|40001|25P04|ECONN|ETIMEDOUT)/.test((err as {code?:string})?.code??""))
        throw new ServiceUnavailableException();
      throw err;
    }
  }

  private async pricing({tx,tenantId}:Scope) {
    const row=(await tx.query<{pricingVersion:number;currency:string;exponent:number}>(
      'SELECT version AS "pricingVersion",currency,exponent FROM pricing_policies WHERE tenant_id=$1 AND effective_from<=now() ORDER BY effective_from DESC LIMIT 1 FOR SHARE',
      [tenantId])).rows[0];
    if (!row || !isMarketCurrency(row.currency, row.exponent))
      conflict("Purchase orders require an INR pricing policy with two decimal places.");
    return row;
  }

  private async products({tenantId,tx}:Scope,ids:string[]|null,q="") {
    const rows=(await tx.query<Omit<Product,"unit"|"scale">>(`SELECT v.id,v.label,v.normalized_sku AS sku,v.one_piece AS "onePiece"
      FROM catalog_variants v JOIN catalog_products p ON p.tenant_id=v.tenant_id AND p.id=v.product_id
      WHERE v.tenant_id=$1 AND v.status='ACTIVE' AND p.status='ACTIVE' AND ($2::uuid[] IS NULL OR v.id=ANY($2))
      AND ($3='' OR strpos(lower(v.normalized_sku),lower($3))>0 OR strpos(lower(v.label),lower($3))>0)
      ORDER BY v.normalized_sku,v.id LIMIT 51 FOR SHARE OF p,v`,[tenantId,ids,q])).rows;
    return rows.map(row=>{
      const unit=this.config.unitFor(tenantId,row.id);
      if (!unit || !/^[A-Z][A-Z0-9_-]{0,15}$/.test(unit.unit) || !Number.isInteger(unit.scale)
        || unit.scale<0 || unit.scale>8 || row.onePiece && unit.scale!==0) conflict("Stock units are unavailable. Refresh and try again.");
      return {...row,unit:unit.unit,scale:unit.scale};
    });
  }

  options(auth:Auth,query:Query) {
    return this.scoped(auth,async s=>{
      const {q="",...rest}=query;
      record(rest,[]);
      const rows=await this.products(s,null,text(q,"search",120,false));
      const branches=(await s.tx.query("SELECT id,name,code FROM branches WHERE tenant_id=$1 AND status='ACTIVE' ORDER BY name,id",[s.tenantId])).rows;
      return {...await this.pricing(s),policyVersion:s.policy.version,canApprove:s.policy.canApprove,
        reviewFromMinor:s.policy.reviewFromMinor,branches,more:rows.length>50,
        items:rows.slice(0,50).map(({id,sku,label,unit,scale})=>({id,sku,label,unit,scale}))};
    });
  }

  list(auth:Auth,query:Query) {
    return this.scoped(auth,async s=>{
      const {q="",...page}=query;
      const term=text(q,"search",120,false);
      const {limit,cursor}=new PaginationPipe().transform(page);
      const encode=(after:string)=>after+"_"+mac(this.identity.keys.lookup,"purchase-orders",s.tenantId,s.membershipId,
        auth.revision,JSON.stringify([term,limit,after])).toString("hex");
      const after=cursor?.split("_")[0]??null;
      if (cursor && (!after || !/^[1-9]\d{0,18}$/.test(after) || cursor!==encode(after))) invalid("cursor");
      const rows=(await s.tx.query<Head>(head+` WHERE p.tenant_id=$1 AND v.version=p.version
        AND ($2::bigint IS NULL OR p.number<$2)
        AND ($3='' OR strpos(lower(v.snapshot->>'supplierName'),lower($3))>0 OR strpos('PO-'||p.number,upper($3))>0)
        ORDER BY p.number DESC LIMIT $4`,[s.tenantId,after,term,limit+1])).rows;
      const items=rows.slice(0,limit).map(({id,version,status,number,snapshot:t})=>({id,version,status,number,
        branchName:t.branchName,supplierName:t.supplierName,expectedDate:t.expectedDate,totalMinor:t.totalMinor,
        currency:t.currency,exponent:t.exponent,policyVersion:t.policyVersion,pricingVersion:t.pricingVersion}));
      return {items,nextCursor:rows.length>limit?encode(items.at(-1)!.number.slice(3)):null};
    });
  }

  private async read(s:Scope,order:string,version?:number) {
    const row=(await s.tx.query<Head>(head+" WHERE p.tenant_id=$1 AND p.id=$2 AND v.version=coalesce($3,p.version) FOR UPDATE OF p",
      [s.tenantId,order,version??null])).rows[0];
    if (!row) throw new NotFoundException();
    const lines=(await s.tx.query<Line>(`SELECT variant_id AS "variantId",sku,label,unit,scale,trim_scale(quantity)::text AS quantity,
      trim_scale(cancelled)::text AS cancelled,unit_cost_minor::text AS "unitCostMinor",tax_minor::text AS "taxMinor",
      tax_note AS "taxNote",total_minor::text AS "totalMinor" FROM po_lines WHERE tenant_id=$1 AND order_id=$2 AND version=$3 ORDER BY position`,
    [s.tenantId,order,row.version])).rows;
    const received=new Map((await s.tx.query<{variant_id:string;qty:string}>(`SELECT variant_id,sum(received)::text AS qty
      FROM receipt_lines WHERE tenant_id=$1 AND order_id=$2 AND po_version<=$3 GROUP BY variant_id`,
    [s.tenantId,order,row.version])).rows.map(r=>[r.variant_id,scaled(r.qty)]));
    const threshold=row.snapshot.reviewFromMinor;
    const requiresChecker=threshold!==null && BigInt(row.snapshot.totalMinor)>=BigInt(threshold);
    const canApprove=s.policy.canApprove && (!requiresChecker || !(await s.tx.query(
      "SELECT 1 FROM po_versions WHERE tenant_id=$1 AND order_id=$2 AND user_id=$3 AND action IN ('CREATE','REVISE') LIMIT 1",
      [s.tenantId,order,s.userId])).rows.length);
    return {row,lines,requiresChecker,canApprove,received};
  }

  detail(auth:Auth,order:string,query:Query,planned=false) {
    return this.scoped(auth,async s=>{
      const {version,...rest}=query;
      record(rest,[]);
      if (version!==undefined && (typeof version!=="string" || !/^[1-9]\d{0,9}$/.test(version) || Number(version)>2147483647)) invalid("version");
      const {row,lines,requiresChecker,canApprove,received}=await this.read(s,order,version?Number(version):undefined);
      const timeline=(await s.tx.query(`SELECT version,action,status,reason,created_at AS at,member_id AS "actorId"
        FROM po_versions WHERE tenant_id=$1 AND order_id=$2 ORDER BY version`,[s.tenantId,order])).rows;
      const {snapshot,...fields}=row;
      const {reviewFromMinor,...terms}=snapshot;
      const cartons=planned?await cartonView(s,row,lines,received):[];
      return {...fields,...terms,...(cartons.length?{cartons}:{}),requiresChecker,canApprove:canApprove && row.status==="DRAFT" && row.version===row.currentVersion
        && s.policy.version===terms.policyVersion && reviewFromMinor===s.policy.reviewFromMinor,
        lines:lines.map(line=>({...line,remaining:decimal(scaled(remaining(line))-(received.get(line.variantId)??0n))})),timeline};
    });
  }

  private async references(s:Scope,branchId:string,supplierId:string,variantIds:string[]) {
    const supplier=(await s.tx.query<Pick<Terms,"supplierName"|"supplierCode"|"supplierVersion"|"paymentTerms"|"branchName">>(
      `SELECT b.name AS "branchName",v.name AS "supplierName",v.code AS "supplierCode",v.version AS "supplierVersion",v.payment_terms AS "paymentTerms"
       FROM supplier_branches l JOIN branches b ON b.tenant_id=l.tenant_id AND b.id=l.branch_id
       JOIN suppliers v ON v.tenant_id=l.tenant_id AND v.id=l.supplier_id
       WHERE l.tenant_id=$1 AND b.id=$2 AND v.id=$3 AND b.status='ACTIVE' AND v.status='ACTIVE' FOR SHARE OF b,v,l`,
      [s.tenantId,branchId,supplierId])).rows[0];
    if (!supplier) throw new NotFoundException();
    const products=await this.products(s,variantIds);
    if (products.length!==variantIds.length) throw new NotFoundException();
    return {supplier,products,pricing:await this.pricing(s)};
  }
  private async label(s:Scope,order:string,cartonId:string,match?:unknown) {
    const {row,lines,received}=await this.read(s,order);
    if (match!==undefined) requireCurrentVersion(match,row.version);
    const box=(await cartonView(s,row,lines,received)).find(b=>b.cartonId===cartonId);
    if (!box) throw new NotFoundException();
    if (box.eligibility!=="READY" || s.policy.version!==row.snapshot.policyVersion)
      conflict("This carton is not available. Reload and check the current order and receipts.");
    return {box,version:row.version};
  }

  verifyCarton(auth:Auth,order:string,cartonId:string,query:Query) {
    const code=barcodeQuery(query);
    return this.scoped(auth,async s=>{
      const {box,version}=await this.label(s,order,cartonId);
      if (box.code!==code) throw new NotFoundException();
      return {cartonId,version};
    });
  }

  printCarton(auth:Auth,order:string,cartonId:string,input:unknown,key:string,match:unknown) {
    const reason=text(record(input,["reason"]).reason,"reason",240,false);
    return this.scoped(auth,async s=>{
      const {tx,tenantId:tenant,membershipId:member}=s;
      if (typeof match!=="string") invalid("If-Match");
      const {box,version}=await this.label(s,order,cartonId,match);
      const fingerprint=mac(this.identity.keys.lookup,"po-carton-print",tenant,member,
        JSON.stringify([order,cartonId,version,reason])).toString("hex");
      const prior=(await tx.query<{id:string;fingerprint:string}>(`SELECT id,fingerprint FROM po_carton_prints
        WHERE tenant_id=$1 AND member_id=$2 AND command_key=$3`,[tenant,member,key])).rows[0];
      if (prior) {
        requireMatchingFingerprint(prior.fingerprint,fingerprint);
        return {printId:prior.id,cartonId,version,code:box.code};
      }
      if (box.printCount && !reason) reject("reprint reason");
      if (!box.printCount && reason) reject("first print");
      const printId=randomUUID();
      await tx.query(`INSERT INTO po_carton_prints(tenant_id,order_id,version,carton_id,id,member_id,user_id,
        command_key,fingerprint,method,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [tenant,order,version,cartonId,printId,member,s.userId,key,fingerprint,box.printCount?"REPRINT":"PRINT",reason]);
      return {printId,cartonId,version,code:box.code};
    });
  }

  command(auth:Auth,action:Action,input:unknown,key:string,request:string,order?:string,match?:unknown,planned=false) {
    return this.scoped(auth,async s=>{
      const {tx,tenantId:tenant,membershipId:member,policy}=s;
      if (action==="APPROVE" && !policy.canApprove) throw new ForbiddenException();
      const fingerprint=mac(this.identity.keys.lookup,"purchase-command",tenant,member,
        JSON.stringify([action,order,match,input])).toString("hex");
      const replay=(await tx.query<Receipt & {fingerprint:string}>(
        "SELECT order_id AS id,version,status,fingerprint FROM po_versions WHERE tenant_id=$1 AND member_id=$2 AND command_key=$3",
        [tenant,member,key])).rows[0];
      if (replay) {
        requireMatchingFingerprint(replay.fingerprint,fingerprint);
        return {id:replay.id,status:replay.status,version:replay.version};
      }
      const prior=order?await this.read(s,order):undefined;
      if (prior) requireCurrentVersion(match,prior.row.version);
      else if (match!==undefined) invalid("If-Match");
      if (prior?.received.size && (action==="REVISE" || action==="CANCEL"))
        conflict("Goods have been received. Only outstanding quantities can be closed.");
      const target=order??randomUUID(),version=(prior?.row.version??0)+1;
      const previous=prior?await boxes(s,prior.row):[];
      let cartons=previous;
      let status:Status,lines:Line[],snapshot:Terms,reason="",branchId:string;
      if (action==="CREATE" || action==="REVISE") {
        const data=draft(input,!!prior,planned);
        branchId=data.branchId;
        if (prior && (prior.row.branchId!==branchId || prior.row.supplierId!==data.supplierId ||
          !["APPROVED","DRAFT"].includes(prior.row.status))) conflict("Only an open draft or untouched approval can be revised for the same supplier and branch.");
        const {supplier,products,pricing}=await this.references(s,branchId,data.supplierId,data.lines.map(l=>l.variantId));
        if (supplier.supplierVersion!==data.supplierVersion || pricing.pricingVersion!==data.pricingVersion ||
          policy.version!==data.policyVersion) conflict("Supplier or policy changed. Reload and review the terms.");
        if (prior && (prior.row.snapshot.currency!==pricing.currency || prior.row.snapshot.exponent!==pricing.exponent))
          conflict("Workspace currency changed. Cancel and create a new order in the current currency.");
        const priced=price(data,products);
        snapshot={...supplier,...pricing,policyVersion:policy.version,reviewFromMinor:policy.reviewFromMinor,
          shipping:data.shipping,shippingMinor:data.shippingMinor,expectedDate:data.expectedDate,totalMinor:priced.totalMinor};
        lines=priced.lines;
        cartons=planCartons(data.cartons,lines,previous,prior?.lines??[]);
        status="DRAFT";
        reason=data.reason;
        // The workspace authority lock serializes number allocation per tenant through commit.
        if (!prior) await tx.query(`INSERT INTO purchase_orders(tenant_id,id,branch_id,supplier_id,version,number)
          SELECT $1,$2,$3,$4,1,coalesce(max(number),0)+1 FROM purchase_orders WHERE tenant_id=$1`,
          [tenant,target,branchId,data.supplierId]);
      } else {
        if (!prior) invalid("orderId");
        const {row}=prior;
        branchId=row.branchId;
        snapshot=row.snapshot;
        lines=prior.lines;
        if (action==="APPROVE") {
          record(input,[]);
          if (row.status!=="DRAFT") conflict("Only a draft can be approved.");
          if (!prior.canApprove) throw new ForbiddenException();
          const {supplier,products,pricing}=await this.references(s,branchId,row.supplierId,lines.map(l=>l.variantId));
          if (supplier.supplierVersion!==snapshot.supplierVersion || supplier.branchName!==snapshot.branchName ||
            pricing.pricingVersion!==snapshot.pricingVersion || pricing.currency!==snapshot.currency || pricing.exponent!==snapshot.exponent ||
            policy.version!==snapshot.policyVersion || policy.reviewFromMinor!==snapshot.reviewFromMinor ||
            lines.some(l=>!products.some(p=>p.id===l.variantId && p.sku===l.sku && p.unit===l.unit && p.scale===l.scale &&
              p.label===l.label && (!p.onePiece || l.quantity==="1"))))
            conflict("Terms or policy changed. Revise the draft before approval.");
          cartons=planCartons(undefined,lines,previous,lines);
          status="APPROVED";
        } else {
          const data=record(input,action==="CANCEL"?["reason"]:["reason","all","lines"]);
          reason=text(data.reason,"reason");
          if (!(await tx.query("SELECT id FROM branches WHERE tenant_id=$1 AND id=$2 AND status='ACTIVE' FOR SHARE",[tenant,branchId])).rows.length)
            throw new NotFoundException();
          if (action==="CANCEL") {
            if (!["APPROVED","DRAFT"].includes(row.status)) conflict("This purchase order cannot be cancelled.");
            lines=lines.map(l=>({...l,cancelled:l.quantity}));
            status="CANCELLED";
          } else {
            if (!["APPROVED","PARTIALLY_CLOSED"].includes(row.status)) conflict("Only an approved open order can be closed.");
            const delivered=(l:Line)=>prior.received.get(l.variantId)??0n;
            const available=lines.map(l=>({...l,quantity:decimal(scaled(l.quantity)-delivered(l))}));
            if (available.every(l=>remaining(l)==="0")) conflict("There are no outstanding units to close.");
            lines=close(available,data).map((l,i)=>({...l,quantity:lines[i]!.quantity}));
            status=lines.every(l=>scaled(remaining(l))===delivered(l))?"CLOSED":"PARTIALLY_CLOSED";
          }
        }
      }
      if (prior) await tx.query("UPDATE purchase_orders SET version=$3 WHERE tenant_id=$1 AND id=$2",[tenant,target,version]);
      const event=randomUUID(),correlation=uuid.test(request)?request:randomUUID();
      await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
          aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
        VALUES($1,$2,$3,$4,1,'PURCHASE_ORDER',$5,$6,$7,$5,$8,'purchase-verification')`,
      [event,tenant,branchId,"purchasing."+action.toLowerCase(),target,version,correlation,{orderId:target,status,action}]);
      await tx.query(`INSERT INTO po_versions(tenant_id,order_id,version,member_id,user_id,command_key,fingerprint,
        action,status,reason,snapshot,event_id,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [tenant,target,version,member,s.userId,key,fingerprint,action,status,reason,snapshot,event,correlation]);
      await tx.query(`INSERT INTO po_lines(tenant_id,order_id,version,position,variant_id,sku,label,unit,scale,quantity,
          cancelled,unit_cost_minor,tax_minor,tax_note,total_minor)
        SELECT $1,$2,$3,n,(l->>'variantId')::uuid,l->>'sku',l->>'label',l->>'unit',(l->>'scale')::int,
          (l->>'quantity')::numeric,(l->>'cancelled')::numeric,(l->>'unitCostMinor')::bigint,
          (l->>'taxMinor')::bigint,l->>'taxNote',(l->>'totalMinor')::bigint
        FROM jsonb_array_elements($4::jsonb) WITH ORDINALITY AS items(l,n)`,[tenant,target,version,JSON.stringify(lines)]);
      await saveCartons(s,target,version,cartons,previous);
      return {id:target,version,status};
    });
  }
}
