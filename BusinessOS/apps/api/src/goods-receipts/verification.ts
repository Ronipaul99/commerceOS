import type {RedisOptions} from "ioredis";
import {startImportWorker} from "../imports/worker.js";
import {StockVerification} from "../inventory/verification.js";
import type {Database} from "../owner-auth/types.js";

export class ReceiptVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"receipt-verification");}
  protected override verificationQuery(){
    return `SELECT e.event_id FROM outbox_events e JOIN goods_receipts g ON g.tenant_id=e.tenant_id AND g.event_id=e.event_id
      WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='receipt-verification'
        AND e.state='LEASED' AND e.lease_until>now() AND e.aggregate_type='GOODS_RECEIPT'
        AND e.aggregate_id=g.id AND e.aggregate_version=1 AND e.causation_id=g.order_id AND e.branch_id=g.branch_id
        AND e.correlation_id=g.correlation_id AND e.schema_version=1 AND e.event_type='purchasing.goods_received'
        AND e.payload=jsonb_build_object('receiptId',g.id,'orderId',g.order_id,'sequence',g.receipt_sequence)
        AND jsonb_array_length(g.result->'lines')=(SELECT count(*) FROM receipt_lines l
          WHERE l.tenant_id=g.tenant_id AND l.receipt_id=g.id AND (l.accepted=0 OR EXISTS(
            SELECT 1 FROM stock_movements m WHERE m.tenant_id=l.tenant_id AND m.id=l.movement_id
              AND m.signed_quantity=l.accepted AND m.operation='RECEIPT')))
      FOR UPDATE OF e`;
  }
}
export function startReceiptVerification(service:ReceiptVerification,connection:RedisOptions,prefix:string,key:Buffer) {
  return startImportWorker(service,connection,prefix,key,"receipt-verification");
}
