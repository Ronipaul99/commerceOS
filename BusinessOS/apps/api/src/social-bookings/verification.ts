import {randomUUID} from "node:crypto";
import type {RedisOptions} from "ioredis";
import {startImportWorker} from "../imports/worker.js";
import {StockVerification} from "../inventory/verification.js";
import type {Database,Sql} from "../owner-auth/types.js";

export async function bookingEvent(tx:Sql,tenant:string,branch:string,id:string,source:string,request:string,
  version=1,action="LINK"){
  const event=randomUUID();
  await tx.query(`INSERT INTO outbox_events(event_id,tenant_id,branch_id,event_type,schema_version,aggregate_type,
    aggregate_id,aggregate_version,correlation_id,causation_id,payload,consumer)
    VALUES($1,$2,$3,'social.booking_changed',1,'SOCIAL_BOOKING',$4,$5,$6,$7,$8,'booking-verification')`,
    [event,tenant,branch,id,version,request,source,{bookingId:id,action}]);
  return event;
}

export class BookingVerification extends StockVerification {
  constructor(db:Database,enabled:(tenant:string)=>boolean){super(db,enabled,"booking-verification");}
  protected override verificationQuery(){
    return `SELECT e.event_id FROM outbox_events e
      JOIN social_bookings b ON b.tenant_id=e.tenant_id AND b.id=e.aggregate_id
      JOIN social_session_actions h ON h.tenant_id=b.tenant_id AND h.event_id=b.source_event_id
      LEFT JOIN social_booking_actions a ON a.tenant_id=b.tenant_id AND a.event_id=e.event_id AND a.booking_id=b.id
      WHERE e.tenant_id=$1 AND e.event_id=$2 AND e.generation=$3 AND e.consumer='booking-verification'
        AND e.state='LEASED' AND e.lease_until>now() AND e.aggregate_type='SOCIAL_BOOKING'
        AND e.causation_id=b.source_event_id AND e.branch_id=b.branch_id
        AND e.schema_version=1 AND e.event_type='social.booking_changed'
        AND ((e.aggregate_version=1 AND e.correlation_id=h.request_id)
          OR (a.version=e.aggregate_version AND a.request_id=e.correlation_id))
        AND e.payload=jsonb_build_object('bookingId',b.id,'action',coalesce(a.action,'LINK'))
      FOR UPDATE OF e`;
  }
}
export function startBookingVerification(service:BookingVerification,connection:RedisOptions,prefix:string,key:Buffer){
  return startImportWorker(service,connection,prefix,key,"booking-verification");
}
