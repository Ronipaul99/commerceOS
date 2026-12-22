import { apiTelemetry } from "../observability.js";
import type { RedisOptions } from "ioredis";
import { startImportWorker } from "../imports/worker.js";
import type { PreviewClaim } from "../imports/service.js";
import type { Database } from "../owner-auth/types.js";

// Synthetic only. BullMQ carries a signed reference. PostgreSQL owns delivery state.
export class StockVerification {
  constructor(private readonly db: Database, private readonly enabled: (tenant: string) => boolean,
    private readonly consumer: "booking-verification"|"social-verification"|"quotation-verification"|"enquiry-verification"|"customer-verification"|"bill-verification"|"receipt-verification"|"purchase-verification"|"monitor-verification"|"transfer-verification"|"count-verification"|"adjustment-verification"|"inventory-verification"|"reservation-verification" = "inventory-verification") {}

  async expire() {
    const failed = await this.db.query(`WITH exhausted AS (
      UPDATE outbox_events SET state='DEAD_LETTER',lease_until=NULL,lease_token=NULL
      WHERE consumer=$1 AND state='LEASED' AND lease_until<=now() AND dispatch_attempts>=5
      RETURNING tenant_id,event_id,consumer,generation)
      INSERT INTO job_failures(tenant_id,event_id,consumer,generation,kind,reason)
      SELECT tenant_id,event_id,consumer,generation,'FAILURE','CONSUMER_EXHAUSTED' FROM exhausted RETURNING id`,[this.consumer]);
    if (failed.rows.length) apiTelemetry.signal("outbox.dead_letter","error");
  }

  async claim(limit: number) {
    const { rows } = await this.db.query<PreviewClaim>(`WITH pending AS (
      SELECT event_id FROM outbox_events WHERE consumer=$2 AND dispatch_attempts<5
        AND ((state='READY' AND next_attempt_at<=now()) OR (state='LEASED' AND lease_until<=now()))
      ORDER BY next_attempt_at,event_id LIMIT $1 FOR UPDATE SKIP LOCKED)
      UPDATE outbox_events e SET state='LEASED',lease_token=gen_random_uuid(),
        lease_until=now()+(5*power(2,dispatch_attempts)+random())*interval '1 second',
        dispatch_attempts=dispatch_attempts+1,updated_at=now()
      FROM pending p WHERE e.event_id=p.event_id RETURNING e.tenant_id AS tenant,e.event_id AS job,e.generation`,[limit,this.consumer]);
    return rows;
  }

  protected verificationQuery():string|undefined { return undefined; }

  async process({ tenant,job,generation }: PreviewClaim) {
    if (!this.enabled(tenant)) return;
    await this.db.transaction(async tx=>{
      const verified = await tx.query(this.verificationQuery() ?? (this.consumer==="monitor-verification" ? `SELECT e.event_id FROM outbox_events e
        JOIN stock_monitor_facts f ON f.tenant_id=e.tenant_id AND f.event_id=e.event_id
        JOIN stock_monitors s ON s.tenant_id=f.tenant_id AND s.id=f.monitor_id
        WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='monitor-verification'
          AND e.state='LEASED' AND e.lease_until>now() AND e.aggregate_type='STOCK_MONITOR'
          AND e.aggregate_id=s.id AND e.aggregate_version=f.version AND e.causation_id=s.id AND e.branch_id=s.branch_id
          AND e.correlation_id=f.request_id AND e.schema_version=1 AND e.event_type='inventory.monitor_'||lower(f.action)
          AND e.payload=jsonb_build_object('monitorId',s.id,'state',f.receipt->>'state','action',f.action)
        FOR UPDATE OF e` : this.consumer==="transfer-verification" ? `SELECT e.event_id FROM outbox_events e
        JOIN transfer_commands c ON c.tenant_id=e.tenant_id AND c.event_id=e.event_id
        WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='transfer-verification'
          AND e.state='LEASED' AND e.lease_until>now() AND transfer_evidence(c.tenant_id,c.id)
        FOR UPDATE OF e` : this.consumer==="count-verification" ? `SELECT e.event_id FROM outbox_events e
        JOIN stock_count_commands c ON c.tenant_id=e.tenant_id AND c.event_id=e.event_id
        WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='count-verification'
          AND e.state='LEASED' AND e.lease_until>now() AND count_evidence_valid(c.tenant_id,c.count_id,c.version)
        FOR UPDATE OF e` : this.consumer==="adjustment-verification" ? `SELECT e.event_id FROM outbox_events e
        JOIN adjustment_commands c ON c.tenant_id=e.tenant_id AND c.event_id=e.event_id
        JOIN adjustments a ON a.tenant_id=c.tenant_id AND a.id=c.adjustment_id
        WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='adjustment-verification'
          AND e.state='LEASED' AND e.lease_until>now() AND e.schema_version=1 AND e.branch_id=a.branch_id
          AND e.aggregate_type='INVENTORY_ADJUSTMENT' AND e.aggregate_id=a.id AND e.aggregate_version=c.resulting_version
          AND e.causation_id=a.id AND e.correlation_id=c.request_id
          AND e.event_type=CASE c.action WHEN 'SUBMIT' THEN 'inventory.adjustment_requested'
            WHEN 'REJECT' THEN 'inventory.adjustment_rejected' WHEN 'CANCEL' THEN 'inventory.adjustment_cancelled'
            ELSE 'inventory.adjustment_posted' END
          AND e.payload=jsonb_build_object('requestId',a.id,'variantId',a.variant_id,'locationId',a.location_id,
            'branchId',a.branch_id,'kind',a.kind,'status',c.receipt->>'status','entryId',c.receipt->'entryId')
        FOR UPDATE OF e` : this.consumer==="reservation-verification" ? `SELECT e.event_id FROM outbox_events e
        JOIN reservation_commands c ON c.tenant_id=e.tenant_id AND c.event_id=e.event_id
        JOIN reservations r ON r.tenant_id=c.tenant_id AND r.id=c.reservation_id
        WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='reservation-verification'
          AND e.state='LEASED' AND e.lease_until>now() AND e.schema_version=1 AND e.branch_id=r.branch_id
          AND e.aggregate_type='INVENTORY_RESERVATION' AND e.aggregate_id=r.id AND e.aggregate_version=c.version
          AND e.causation_id=r.id AND e.correlation_id=c.request_id
          AND e.event_type=CASE c.operation WHEN 'ACTIVE' THEN 'inventory.reserved' WHEN 'RELEASED' THEN 'inventory.released'
            WHEN 'CONSUMED' THEN 'inventory.reservation_consumed' WHEN 'EXPIRED' THEN 'inventory.reservation_expired' END
          AND e.payload=jsonb_build_object('reservationId',r.id,'variantId',r.variant_id,'locationId',r.location_id,
            'state',c.operation,'quantity',trim_scale(r.quantity)::text,'unit',r.unit,
            'expiresAt',to_char(r.expires_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        FOR UPDATE OF e` : `SELECT e.event_id FROM outbox_events e
        JOIN stock_movements m ON m.tenant_id=e.tenant_id AND m.branch_id=e.branch_id AND m.id=e.causation_id
        JOIN stock_balances b ON b.tenant_id=m.tenant_id AND b.variant_id=m.variant_id AND b.location_id=m.location_id
        WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='inventory-verification'
          AND e.state='LEASED' AND e.lease_until>now() AND e.event_type='inventory.movement_posted' AND e.schema_version=1
          AND e.aggregate_type='STOCK_POSITION' AND e.aggregate_id=b.id AND e.aggregate_version=m.version
          AND e.payload=jsonb_build_object('movementId',m.id,'variantId',m.variant_id,'locationId',m.location_id,
            'operation',m.operation,'signedQuantity',trim_scale(m.signed_quantity)::text,'unit',m.unit)
        FOR UPDATE OF e`),[tenant,job,generation]);
      if (!verified.rows.length) return;
      await tx.query(`INSERT INTO inbox_dedupes(consumer,event_id,tenant_id,effect_ref)
        SELECT consumer,event_id,tenant_id,causation_id FROM outbox_events WHERE tenant_id=$1 AND event_id=$2
        ON CONFLICT (consumer,event_id) DO NOTHING`,[tenant,job]);
      await tx.query(`UPDATE outbox_events SET state='COMPLETED',lease_until=NULL,lease_token=NULL,updated_at=now()
        WHERE tenant_id=$1 AND event_id=$2`,[tenant,job]);
    });
  }
}

export class MonitorVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"monitor-verification");}
}
export function startMonitorVerification(service:MonitorVerification,connection:RedisOptions,prefix:string,key:Buffer){
  return startImportWorker(service,connection,prefix,key,"monitor-verification");
}

export class TransferVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"transfer-verification");}
}
export function startTransferVerification(service:TransferVerification,connection:RedisOptions,prefix:string,key:Buffer){
  return startImportWorker(service,connection,prefix,key,"transfer-verification");
}

export class CountVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"count-verification");}
}

export function startCountVerification(service:CountVerification,connection:RedisOptions,prefix:string,key:Buffer){
  return startImportWorker(service,connection,prefix,key,"count-verification");
}

export class AdjustmentVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"adjustment-verification");}
}

export function startAdjustmentVerification(service:AdjustmentVerification,connection:RedisOptions,prefix:string,key:Buffer){
  return startImportWorker(service,connection,prefix,key,"adjustment-verification");
}

export class ReservationVerification extends StockVerification {
  constructor(db: Database, enabled: (tenant: string)=>boolean) { super(db,enabled,"reservation-verification"); }
}

export function startReservationVerification(service: ReservationVerification, connection: RedisOptions, prefix: string, key: Buffer) {
  return startImportWorker(service,connection,prefix,key,"reservation-verification");
}

export function startStockVerification(service: StockVerification, connection: RedisOptions, prefix: string, key: Buffer) {
  return startImportWorker(service,connection,prefix,key,"inventory-verification");
}
