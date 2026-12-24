import type {RedisOptions} from "ioredis";
import {startImportWorker} from "../imports/worker.js";
import {StockVerification} from "../inventory/verification.js";
import type {Database} from "../owner-auth/types.js";

export class CustomerVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"customer-verification");}
  protected override verificationQuery(){
    return `SELECT e.event_id FROM outbox_events e LEFT JOIN customer_events b ON b.tenant_id=e.tenant_id AND b.event_id=e.event_id
      LEFT JOIN customers c ON c.tenant_id=b.tenant_id AND c.id=b.customer_id
      LEFT JOIN customer_merge_links l ON l.tenant_id=e.tenant_id AND l.event_id=e.event_id
      WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='customer-verification'
        AND e.state='LEASED' AND e.lease_until>now() AND (
        (e.aggregate_type='CUSTOMER_MERGE' AND e.event_type='crm.customer_merged' AND e.schema_version=1
        AND e.aggregate_id=l.id AND e.causation_id=l.source_id AND e.branch_id=l.branch_id
        AND e.correlation_id=l.request_id AND e.aggregate_version=1
        AND e.payload=jsonb_build_object('mergeId',l.id,'sourceId',l.source_id,'targetId',l.target_id))
        OR (e.aggregate_type='CUSTOMER'
        AND e.aggregate_id=c.id AND e.aggregate_version=b.version AND e.causation_id=c.id AND e.branch_id=c.branch_id
        AND e.correlation_id=b.request_id AND e.schema_version=1 AND e.event_type='crm.customer_changed'
        AND e.payload=jsonb_build_object('customerId',c.id,'action',b.action)))
      FOR UPDATE OF e`;
  }
}
export function startCustomerVerification(service:CustomerVerification,connection:RedisOptions,prefix:string,key:Buffer) {
  return startImportWorker(service,connection,prefix,key,"customer-verification");
}
