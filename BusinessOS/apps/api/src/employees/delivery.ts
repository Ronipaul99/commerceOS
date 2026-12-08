import { Queue, Worker } from "bullmq";
import type { RedisOptions } from "ioredis";
import { setTimeout } from "node:timers/promises";
import { apiTelemetry } from "../observability.js";
import { equal, mac, unseal, uuid } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import { withDeadline } from "../security/policy.js";
import { deliveryPurpose } from "./service.js";

type Reference = { tenant: string; invite: string; generation: number };
type Job = Reference & { signature: string };
type Payload = { email: string; proof: string };
export type FixtureMailbox = (message: { email: string; url: string; key: string }, signal: AbortSignal) => Promise<void>;
const topic = "staff-invite-delivery";

export async function startStaffDelivery(identity: OwnerIdentity, connection: RedisOptions, prefix: string, mailbox: FixtureMailbox) {
  if (identity.stageGoogleOnly || process.env.NODE_ENV !== "test") throw new Error("Staff delivery requires a disposable test composition.");
  const database = identity.db, key = identity.keys.lookup;
  const sign = (ref: Reference) => mac(key, topic, prefix, ref.tenant, ref.invite, String(ref.generation));
  const queue = new Queue<Job>(topic, { connection: { ...connection, enableOfflineQueue: false, maxRetriesPerRequest: 1 }, prefix });
  const worker = new Worker<Job>(topic, async job => {
    const ref = job.data;
    if (job.name !== topic || !ref || typeof ref.tenant !== "string" || !uuid.test(ref.tenant)
        || typeof ref.invite !== "string" || !uuid.test(ref.invite) || !Number.isSafeInteger(ref.generation)
        || typeof ref.signature !== "string" || !/^[0-9a-f]{64}$/.test(ref.signature)
        || !equal(sign(ref), Buffer.from(ref.signature, "hex"))) throw new Error("Invalid staff delivery reference");
    const { rows: [claim] } = await database.query<{ payload: Buffer; generation: number; attempts: number }>(
      "UPDATE employee_invite_delivery d SET status='SENDING',lease_until=clock_timestamp()+interval '10 seconds',"
      + "generation=generation+1,attempts=attempts+1 FROM employee_invitations i WHERE d.tenant_id=$1 AND d.invite_id=$2"
      + " AND d.generation=$3 AND d.attempts<3 AND i.tenant_id=d.tenant_id AND i.id=d.invite_id"
      + " AND i.status='PENDING' AND i.expires_at>clock_timestamp()"
      + " AND ((d.status IN ('QUEUED','DELAYED') AND d.due_at<=clock_timestamp()) OR (d.status='SENDING' AND d.lease_until<=clock_timestamp()))"
      + " RETURNING d.payload,d.generation,d.attempts", [ref.tenant, ref.invite, ref.generation]);
    if (!claim) return;
    const metric = apiTelemetry.begin("employees.delivery");
    let delivered = false;
    try {
      const payload = unseal<Payload>(identity.keys.sealing, deliveryPurpose(ref.tenant, ref.invite), claim.payload);
      const url = new URL("/accept-invitation", identity.options.origin);
      url.hash = new URLSearchParams({ workspace: ref.tenant, proof: payload.proof }).toString();
      await withDeadline(2000, signal => mailbox({ email: payload.email, url: url.href, key: ref.tenant + ":" + ref.invite }, signal));
      delivered = true;
    } catch {
      // The mailbox error can contain recipient data. Persist only the delivery outcome.
      delivered = false;
    } finally {
      try {
        await database.transaction(async tx => {
          const status = delivered ? "DELIVERED" : claim.attempts >= 3 ? "FAILED" : "DELAYED";
          const { rows } = await tx.query("UPDATE employee_invite_delivery SET status=$4,payload=CASE WHEN $5 THEN NULL ELSE payload END,"
            + " lease_until=NULL,due_at=clock_timestamp()+interval '1 second' WHERE tenant_id=$1 AND invite_id=$2 AND generation=$3"
            + " AND status='SENDING' AND lease_until>clock_timestamp() RETURNING invite_id",
          [ref.tenant, ref.invite, claim.generation, status, status !== "DELAYED"]);
          if (rows.length && status !== "DELAYED") {
            await tx.query("UPDATE outbox_events SET state=$3,updated_at=clock_timestamp() WHERE tenant_id=$1 AND aggregate_id=$2"
              + " AND event_type='staff.invitation.issued' AND state='READY'", [ref.tenant, ref.invite, delivered ? "COMPLETED" : "DEAD_LETTER"]);
          }
        });
      } finally { metric.end(delivered ? "ok" : "error"); }
    }
  }, { connection, prefix, concurrency: 2 });
  worker.on("error", () => undefined); queue.on("error", () => undefined);
  try { await Promise.all([worker.waitUntilReady(), queue.waitUntilReady()]); }
  catch (error) {
    await Promise.allSettled([worker.close(true), queue.close()]);
    throw error;
  }
  let closed = false;
  const dispatch = (async () => {
    while (!closed) {
      try {
        await database.transaction(async tx => {
          const { rows } = await tx.query<{ tenant_id: string; invite_id: string; status: string }>(
            "UPDATE employee_invite_delivery d SET status=CASE WHEN i.status='PENDING' AND i.expires_at>clock_timestamp()"
            + " THEN 'FAILED' ELSE 'CANCELLED' END,payload=NULL,lease_until=NULL,generation=generation+1 FROM employee_invitations i"
            + " WHERE d.tenant_id=i.tenant_id AND d.invite_id=i.id AND d.payload IS NOT NULL"
            + " AND (i.status<>'PENDING' OR i.expires_at<=clock_timestamp() OR"
            + " (d.status='SENDING' AND d.lease_until<=clock_timestamp() AND d.attempts>=3)) RETURNING d.tenant_id,d.invite_id,d.status");
          for (const row of rows) {
            const state = row.status === "FAILED" ? "DEAD_LETTER" : "COMPLETED";
            await tx.query("UPDATE outbox_events SET state=$3 WHERE tenant_id=$1 AND aggregate_id=$2"
              + " AND event_type='staff.invitation.issued' AND state='READY'", [row.tenant_id, row.invite_id, state]);
          }
        });
        const { rows } = await database.query<Reference>(
          'SELECT d.tenant_id AS tenant,d.invite_id AS invite,d.generation FROM employee_invite_delivery d'
          + " JOIN employee_invitations i ON i.tenant_id=d.tenant_id AND i.id=d.invite_id JOIN outbox_events o"
          + " ON o.tenant_id=d.tenant_id AND o.aggregate_id=d.invite_id AND o.event_type='staff.invitation.issued' AND o.state='READY'"
          + " WHERE i.status='PENDING' AND i.expires_at>clock_timestamp() AND d.attempts<3"
          + " AND ((d.status IN ('QUEUED','DELAYED') AND d.due_at<=clock_timestamp()) OR (d.status='SENDING' AND d.lease_until<=clock_timestamp()))"
          + " ORDER BY d.due_at,d.invite_id LIMIT 8");
        for (const ref of rows) {
          await queue.add(topic, { ...ref, signature: sign(ref).toString("hex") },
            { jobId: [ref.tenant, ref.invite, ref.generation].join("_"), removeOnComplete: true, removeOnFail: true });
        }
      } catch { apiTelemetry.signal("employees.delivery", "error"); }
      if (!closed) await setTimeout(250);
    }
  })();
  return async () => {
    closed = true;
    try { await dispatch; await worker.close(); }
    finally { await queue.close(); }
  };
}
