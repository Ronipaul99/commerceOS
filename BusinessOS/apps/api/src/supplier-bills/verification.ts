import type {RedisOptions} from "ioredis";
import {startImportWorker} from "../imports/worker.js";
import {StockVerification} from "../inventory/verification.js";
import type {Database} from "../owner-auth/types.js";

export class BillVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"bill-verification");}
  protected override verificationQuery(){
    return `SELECT e.event_id FROM outbox_events e JOIN supplier_bills b ON b.tenant_id=e.tenant_id AND b.event_id=e.event_id
      WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='bill-verification'
        AND e.state='LEASED' AND e.lease_until>now() AND e.aggregate_type='SUPPLIER_BILL'
        AND e.aggregate_id=b.id AND e.aggregate_version=1 AND e.causation_id=b.order_id AND e.branch_id=b.branch_id
        AND e.correlation_id=b.correlation_id AND e.schema_version=1 AND e.event_type='purchasing.supplier_bill_recorded'
        AND e.payload=jsonb_build_object('billId',b.id,'orderId',b.order_id)
        AND jsonb_array_length(b.snapshot->'receipts')=(SELECT count(*) FROM supplier_bill_receipts r
          WHERE r.tenant_id=b.tenant_id AND r.bill_id=b.id)
      FOR UPDATE OF e`;
  }
}
export function startBillVerification(service:BillVerification,connection:RedisOptions,prefix:string,key:Buffer) {
  return startImportWorker(service,connection,prefix,key,"bill-verification");
}
