import type { RedisOptions } from "ioredis";
import { startImportWorker } from "../imports/worker.js";
import { StockVerification } from "../inventory/verification.js";
import type { Database } from "../owner-auth/types.js";

// Reuse the existing signed-reference transport, lease recovery and inbox dedupe.
export class PurchaseVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean) {
    super(db,enabled,"purchase-verification");
  }
  protected override verificationQuery() {
    return `SELECT e.event_id FROM outbox_events e
      JOIN po_versions v ON v.tenant_id=e.tenant_id AND v.event_id=e.event_id
      JOIN purchase_orders p ON p.tenant_id=v.tenant_id AND p.id=v.order_id
      WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='purchase-verification'
        AND e.state='LEASED' AND e.lease_until>now() AND e.aggregate_type='PURCHASE_ORDER'
        AND e.aggregate_id=p.id AND e.aggregate_version=v.version AND e.causation_id=p.id AND e.branch_id=p.branch_id
        AND e.correlation_id=v.request_id AND e.schema_version=1 AND e.event_type='purchasing.'||lower(v.action)
        AND e.payload=jsonb_build_object('orderId',p.id,'status',v.status,'action',v.action)
        AND EXISTS(SELECT 1 FROM po_lines l WHERE l.tenant_id=p.tenant_id AND l.order_id=p.id AND l.version=v.version)
      FOR UPDATE OF e`;
  }
}
export function startPurchaseVerification(service:PurchaseVerification,connection:RedisOptions,prefix:string,key:Buffer) {
  return startImportWorker(service,connection,prefix,key,"purchase-verification");
}
