import { ForbiddenException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { RedisOptions } from "ioredis";
import { startImportWorker } from "../imports/worker.js";
import type { PreviewClaim } from "../imports/service.js";
import type { Database } from "../owner-auth/types.js";
import { apiTelemetry } from "../observability.js";
import type { Ledger } from "./ledger.js";
import type { MonitorPolicy } from "./monitor-policy.js";
import { observe } from "./monitor-observation.js";
import { clock } from "./reservation-model.js";

type Sweep={location_cursor:string|null;variant_cursor:string|null};

// Bound every source independently, including positions whose projection disappeared.
const sources=["stock_movements","stock_balances","reservations","stock_monitors","adjustment_entries","adjustments"];
const roster=sources.map(table=>`(SELECT DISTINCT variant_id FROM ${table}
 WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3 AND ($4::uuid IS NULL OR variant_id>$4)
 ORDER BY variant_id LIMIT $5)`).join(" UNION ");

export class StockSweep {
  constructor(private readonly db:Database,private readonly ledger:Ledger,private readonly policy:MonitorPolicy){
    if(!Number.isInteger(policy.pageSize)||policy.pageSize<1||policy.pageSize>25||
      !Number.isInteger(policy.intervalSeconds)||policy.intervalSeconds<1||policy.intervalSeconds>86400)throw new Error("Invalid sweep settings");
  }
  private enabled(){
    return this.policy.tenants().filter(t=>this.ledger.policy.enabled(t)&&this.policy.accepting(t)&&this.policy.locations(t).length);
  }
  async expire(){
    const result=await this.db.query(`UPDATE stock_sweeps SET exhausted_at=now() WHERE attempts=5 AND exhausted_at IS NULL
      AND due_at<=now() RETURNING id`);
    if(result.rows.length)apiTelemetry.signal("outbox.dead_letter","error");
  }
  async claim(limit:number){
    const tenants=this.enabled();
    if(!tenants.length||limit<1)return [];
    await this.db.query(`INSERT INTO stock_sweeps(tenant_id,id)
      SELECT id,gen_random_uuid() FROM tenants WHERE status='ACTIVE' AND id=ANY($1::uuid[])
      ON CONFLICT(tenant_id) DO NOTHING`,[tenants]);
    return (await this.db.query<PreviewClaim>(`WITH due AS (
      SELECT tenant_id FROM stock_sweeps WHERE tenant_id=ANY($1::uuid[]) AND due_at<=now()
        AND exhausted_at IS NULL AND attempts<5 ORDER BY due_at,tenant_id LIMIT $2 FOR UPDATE SKIP LOCKED)
      UPDATE stock_sweeps s SET attempts=attempts+1,generation=generation+1,
        due_at=now()+(10*power(2,attempts)+random())*interval '1 second'
      FROM due WHERE s.tenant_id=due.tenant_id RETURNING s.tenant_id AS tenant,s.id AS job,s.generation`,
    [tenants,Math.min(limit,25)])).rows;
  }
  // Service-only recovery, bound to the exact exhausted generation.
  async retry(caller:unknown,{tenant,job,generation}:PreviewClaim){
    return this.db.transaction(async tx=>{
      const actor=await this.policy.recoveryOperator?.(tx,caller,tenant,job);
      if(!actor||actor.tenantId!==tenant||!this.enabled().includes(tenant))throw new ForbiddenException();
      const result=await tx.query(`UPDATE stock_sweeps SET due_at=now(),exhausted_at=NULL,attempts=0,generation=generation+1
        WHERE tenant_id=$1 AND id=$2 AND generation=$3 AND exhausted_at IS NOT NULL RETURNING id`,[tenant,job,generation]);
      if(!result.rows.length)return false;
      await this.ledger.audit.append(tx,{tenantId:tenant,branchId:null,resourceId:job,sourceVersion:generation+1,
        requestId:randomUUID(),action:"MONITOR_RETRY",reason:"UPDATED",
        actor:{kind:"MEMBER",memberId:actor.membershipId,userId:actor.userId},
        changes:[{field:"version",before:generation,after:generation+1}]},true);
      return true;
    });
  }
  async process({tenant,job,generation}:PreviewClaim){
    if(!this.enabled().includes(tenant))return;
    const checked=await this.db.transaction(async tx=>{
      await tx.query("SET LOCAL transaction_timeout='8s'");
      await tx.query("SET LOCAL statement_timeout='3s'");
      await tx.query("SET LOCAL lock_timeout='1s'");
      const s=(await tx.query<Sweep>(`SELECT location_cursor,variant_cursor FROM stock_sweeps
        WHERE tenant_id=$1 AND id=$2 AND generation=$3 AND attempts>0 AND due_at>now() AND exhausted_at IS NULL FOR UPDATE`,
      [tenant,job,generation])).rows[0];
      if(!s||!(await tx.query("SELECT id FROM tenants WHERE id=$1 AND status='ACTIVE' FOR UPDATE",[tenant])).rows.length)return false;
      const locations=[...this.policy.locations(tenant)].sort((a,b)=>a.locationId.localeCompare(b.locationId));
      const i=Math.max(0,locations.findIndex(l=>l.locationId===s.location_cursor));
      const {branchId,locationId}=locations[i]!;
      await this.ledger.check(tx,tenant,branchId,locationId,true);
      const size=this.policy.pageSize;
      const rows=(await tx.query<{variant_id:string}>(roster+" ORDER BY variant_id LIMIT $5",
        [tenant,branchId,locationId,locationId===s.location_cursor?s.variant_cursor:null,size+1])).rows;
      const ids=rows.slice(0,size).map(r=>r.variant_id);
      if(ids.length){
        const items=await this.ledger.products.stockItems(tx,tenant,ids);
        if(items.length!==ids.length)throw new Error("Missing stock item");
        await tx.query("SELECT id FROM stock_balances WHERE tenant_id=$1 AND variant_id=ANY($2::uuid[]) ORDER BY variant_id,location_id FOR UPDATE",[tenant,ids]);
        const at=await clock(tx);
        for(const item of items)await observe(this.ledger,tx,tenant,{branchId,locationId,variantId:item.id},item,at);
      }
      const next=rows.length>size?locationId:locations[i+1]?.locationId;
      await tx.query(`UPDATE stock_sweeps SET attempts=0,location_cursor=$2,variant_cursor=$3,
        completed_at=CASE WHEN $2::uuid IS NULL THEN clock_timestamp() ELSE completed_at END,
        due_at=clock_timestamp()+$4*interval '1 second' WHERE tenant_id=$1`,
      [tenant,next,rows.length>size?ids.at(-1):null,next?0:this.policy.intervalSeconds]);
      return true;
    });
    if(checked)apiTelemetry.signal("inventory.sweep","ok");
  }
}

export function startStockSweep(service:StockSweep,connection:RedisOptions,prefix:string,key:Buffer){
  return startImportWorker(service,connection,prefix,key,"stock-sweep");
}
