import type {RedisOptions} from "ioredis";
import {startImportWorker} from "../imports/worker.js";
import {StockVerification} from "../inventory/verification.js";
import type {Database} from "../owner-auth/types.js";

export class QuotationVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"quotation-verification");}
  protected override verificationQuery(){
    return `SELECT e.event_id FROM outbox_events e JOIN quotation_actions a ON a.tenant_id=e.tenant_id AND a.event_id=e.event_id
      JOIN quotations q ON q.tenant_id=a.tenant_id AND q.id=a.quotation_id
      WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='quotation-verification'
        AND e.state='LEASED' AND e.lease_until>now() AND e.aggregate_type='QUOTATION'
        AND e.aggregate_id=q.id AND e.aggregate_version=a.version AND e.causation_id=coalesce(a.command_id,q.id) AND e.branch_id=q.branch_id
        AND e.correlation_id=a.request_id AND e.schema_version=1 AND e.event_type='crm.quotation_changed'
        AND e.payload=jsonb_build_object('quotationId',q.id,'action',a.action,'revision',a.revision)
      FOR UPDATE OF e`;
  }
}
export function startQuotationVerification(service:QuotationVerification,connection:RedisOptions,prefix:string,key:Buffer) {
  return startImportWorker(service,connection,prefix,key,"quotation-verification");
}
