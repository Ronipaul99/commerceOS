import {randomUUID} from "node:crypto";

// Trusted, disposable database fixtures only. Neither consent nor profile entry issues a proof.
export async function attest(db,tenant,customer,kind="PHONE",ordinal=1){
  const proof=randomUUID();
  const result=await db.query(`INSERT INTO customer_contact_proofs
    (tenant_id,customer_id,proof_id,kind,lookup,profile_version,verified_at)
    SELECT m.tenant_id,m.customer_id,$3,$4,m.lookup,
      (SELECT max(version) FROM customer_events WHERE tenant_id=m.tenant_id AND customer_id=m.customer_id
        AND action IN ('CREATE','UPDATE')),now()
    FROM customer_contacts m WHERE m.tenant_id=$1 AND m.customer_id=$2 AND ordinal=$5`,
    [tenant,customer,proof,kind,ordinal]);
  if(result.rowCount!==1)throw new Error("Missing fixture contact");
  return proof;
}
