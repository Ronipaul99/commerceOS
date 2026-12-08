import { unseal } from "./crypto.js";
import type { OwnerIdentity } from "./service.js";
import type { DeliveryPurpose } from "./types.js";

export type SyntheticMail = (message: { address: string; code: string; deliveryId: string }) => Promise<void>;

export async function scheduleOwnerEmail(identity: OwnerIdentity, enqueue: (deliveryId: string) => Promise<unknown>,
  purposes?: readonly DeliveryPurpose[]) {
  const { rows } = await identity.db.query<{ id: string }>(
    "SELECT d.id FROM identity_email_deliveries d JOIN identity_flows f ON f.id=d.flow_id "
    + "WHERE d.state='PENDING' AND d.next_attempt_at<=$1 AND d.expires_at>$1 AND f.status='PENDING' "
    + "AND ($2::text[] IS NULL OR f.purpose=ANY($2)) ORDER BY d.next_attempt_at,d.id LIMIT 16", [identity.now(), purposes ?? null],
  );
  for (const { id } of rows) await enqueue(id);
}

export async function deliverOwnerEmail(identity: OwnerIdentity, deliveryId: string, send: SyntheticMail,
  purposes?: readonly DeliveryPurpose[]) {
  const now = identity.now();
  await identity.db.query("UPDATE identity_email_deliveries SET state='FAILED',payload=NULL,lease_until=NULL "
    + "WHERE (expires_at<=$1 AND state IN ('PENDING','SENDING')) OR (state='SENDING' AND lease_until<=$1)", [now]);
  const { rows: [row] } = await identity.db.query<{ id: string; payload: Buffer; expires_at: Date }>(
    "UPDATE identity_email_deliveries d SET state='SENDING',attempts=d.attempts+1,lease_until=$2 "
    + "FROM identity_flows f WHERE d.id=$3 AND f.id=d.flow_id AND f.status='PENDING' AND d.state='PENDING' "
    + "AND d.next_attempt_at<=$1 AND d.expires_at>$1 AND ($4::text[] IS NULL OR f.purpose=ANY($4)) RETURNING d.id,d.payload,d.expires_at",
    [now, new Date(+now + 30_000), deliveryId, purposes ?? null],
  );
  if (!row) return false;
  let delivered = false;
  try {
    if (row.expires_at > identity.now()) {
      const payload = unseal<{ address: string; code: string }>(identity.keys.sealing, "email-delivery", row.payload);
      await send({ ...payload, deliveryId: row.id });
      delivered = true;
    }
  } catch { /* An uncertain send is terminal for this adapter. */ }
  await identity.db.query("UPDATE identity_email_deliveries SET state=$2,payload=NULL,lease_until=NULL WHERE id=$1 AND state='SENDING'",
    [row.id, delivered ? "SENT" : "FAILED"]);
  return true;
}
