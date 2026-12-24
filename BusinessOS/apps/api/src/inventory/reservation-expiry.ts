import { ForbiddenException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { RedisOptions } from "ioredis";
import { apiTelemetry } from "../observability.js";
import { startImportWorker } from "../imports/worker.js";
import type { PreviewClaim } from "../imports/service.js";
import type { Database } from "../owner-auth/types.js";
import { uuid } from "../owner-auth/crypto.js";
import type { Ledger } from "./ledger.js";
import { clock, fields } from "./reservation-model.js";
import type { Row } from "./reservation-model.js";
import { ReservationJournal } from "./reservation-journal.js";

// The due row is also the durable retry record. Redis only transports a signed reference.
export class ReservationExpiry {
  constructor(private readonly db: Database, private readonly ledger: Ledger) {}

  async expire() {
    const failures = await this.db.query(`WITH batch AS (
      SELECT tenant_id,id FROM reservations WHERE state='ACTIVE' AND exhausted_at IS NULL
        AND expiry_attempts>=5 AND next_attempt_at<=now() ORDER BY next_attempt_at LIMIT 25 FOR UPDATE SKIP LOCKED)
      UPDATE reservations r SET exhausted_at=now() FROM batch b WHERE r.tenant_id=b.tenant_id AND r.id=b.id RETURNING r.id`);
    if (failures.rows.length) apiTelemetry.signal("outbox.dead_letter","error");
  }

  async claim(limit: number) {
    const {rows} = await this.db.query<PreviewClaim>(`WITH candidates AS (
      SELECT tenant_id,id,row_number() OVER (PARTITION BY tenant_id ORDER BY expires_at,id) AS priority
      FROM reservations WHERE state='ACTIVE' AND exhausted_at IS NULL AND expires_at<=now()
        AND next_attempt_at<=now() AND expiry_attempts<5
    ), batch AS (
      SELECT r.tenant_id,r.id FROM reservations r JOIN candidates c USING(tenant_id,id)
      WHERE r.state='ACTIVE' AND r.next_attempt_at<=now()
      ORDER BY c.priority,random() LIMIT $1 FOR UPDATE OF r SKIP LOCKED)
    UPDATE reservations r SET expiry_generation=expiry_generation+1,expiry_attempts=expiry_attempts+1,
      next_attempt_at=now()+(5*power(2,expiry_attempts)+random())*interval '1 second'
    FROM batch b WHERE r.tenant_id=b.tenant_id AND r.id=b.id
    RETURNING r.tenant_id AS tenant,r.expiry_generation AS generation,
      concat(r.id,':',r.version,':',(extract(epoch FROM r.expires_at)*1000)::bigint) AS job`,[Math.min(25,limit)]);
    return rows;
  }

  // Internal operator recovery only. Never allow a stale review to re-arm a later failure.
  async retry(caller: unknown, tenant: string, id: string, generation: number) {
    return this.db.transaction(async tx=>{
      const actor = await this.ledger.policy.reservations?.recoveryOperator?.(tx,caller,tenant,id);
      if (!actor || actor.tenantId!==tenant) throw new ForbiddenException();
      const row = (await tx.query<Row>(`UPDATE reservations SET expiry_attempts=0,exhausted_at=NULL,
        expiry_generation=expiry_generation+1,next_attempt_at=now()
        WHERE tenant_id=$1 AND id=$2 AND state='ACTIVE' AND exhausted_at IS NOT NULL
          AND expires_at<=now() AND expiry_generation=$3 RETURNING `+fields,[tenant,id,generation])).rows[0];
      if (!row) return false;
      const requestId = randomUUID();
      await this.ledger.audit.append(tx,{tenantId:tenant,branchId:row.branchId,resourceId:id,requestId,
        sourceId:requestId,sourceVersion:row.generation,action:"HOLD_EXPIRY_RETRIED",reason:"TTL_EXPIRED",
        actor:{kind:"MEMBER",memberId:actor.membershipId,userId:actor.userId},
        changes:[{field:"version",before:generation,after:row.generation}]},true);
      return true;
    });
  }

  async process({tenant,job,generation}: PreviewClaim) {
    const [id,version,deadline,...extra] = job.split(":");
    if (!id || !uuid.test(id) || version!=="1" || !deadline || extra.length || generation<1) return;
    await this.db.transaction(async tx=>{
      await tx.query("SET LOCAL transaction_timeout='5s'");
      await tx.query("SET LOCAL lock_timeout='1s'");
      await tx.query("SELECT id FROM tenants WHERE id=$1 FOR UPDATE",[tenant]);
      await tx.query(`SELECT b.id FROM stock_balances b JOIN reservations r USING(tenant_id,variant_id,location_id)
        WHERE r.tenant_id=$1 AND r.id=$2 FOR UPDATE OF b`,[tenant,id]);
      const row = (await tx.query<Row>("SELECT "+fields+` FROM reservations WHERE tenant_id=$1 AND id=$2
        AND state='ACTIVE' AND expiry_generation=$3 AND exhausted_at IS NULL FOR UPDATE`,[tenant,id,generation])).rows[0];
      if (!row || row.expiresAt.getTime()!==Number(deadline)) return;
      const at = await clock(tx);
      if (row.expiresAt<=at) await new ReservationJournal(this.ledger,tx,tenant).expire(row,at);
    });
  }
}

export function startExpiry(service: ReservationExpiry, connection: RedisOptions, prefix: string, key: Buffer) {
  return startImportWorker(service,connection,prefix,key,"reservation-expiry");
}
