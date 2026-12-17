import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes,randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import { StockVerification,startStockVerification } from "../../apps/api/dist/inventory/verification.js";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { authority,withImportWorker } from "../imports/fixtures.mjs";
import { commitFixture } from "../import-commit/fixtures.mjs";
import { origin,seed,setup } from "./fixture.mjs";

test("INV05-04 fault rollback, replay, mismatch detection and verifier recovery",{timeout:210000},async t=>{
  const config=setup(), imports=commitFixture();
  await withWorkspaceFixture({origin,...config,...imports.options},async fixture=>{
    const {db,app}=fixture;
    const a=await seed(fixture,config,"Tenant A");
    imports.authorities.set(a.tenantId,authority());
    await db.query("CREATE FUNCTION fail_post() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected'; END $$");
    for(const table of ["stock_movements","stock_balances","audit_logs","outbox_events"]) {
      await db.query("CREATE TRIGGER zz_fault AFTER INSERT ON "+table+" FOR EACH ROW EXECUTE FUNCTION fail_post()");
      await a.post().expect(500);
      await db.query("DROP TRIGGER zz_fault ON "+table);
      for(const q of ["stock_movements","stock_balances","audit_logs WHERE action='STOCK_RECEIVED'","outbox_events WHERE event_type='inventory.movement_posted'"]) {
        assert.equal((await db.query("SELECT count(*) FROM "+q)).rows[0].count,"0");
      }
    }
    const movement=(await a.post().expect(201)).body;
    const verifier=app.get(StockVerification);
    const [claim]=await verifier.claim(1);
    assert.equal(claim.tenant,a.tenantId);
    await verifier.process({...claim,tenant:randomUUID()});
    assert.equal((await db.query("SELECT count(*) FROM inbox_dedupes")).rows[0].count,"0");
    // Simulate loss between the durable lease and queue acknowledgement.
    await db.query("UPDATE outbox_events SET lease_until=now()-interval '1 second' WHERE event_id=$1",[claim.job]);
    await withImportWorker(app,async (_,connection)=>{
      const stop=await startStockVerification(verifier,connection,"m0305-"+randomUUID(),randomBytes(32));
      try {
        for(let i=0;i<50;i++){
          if ((await db.query("SELECT state FROM outbox_events WHERE event_id=$1",[claim.job])).rows[0].state==="COMPLETED") break;
          await setTimeout(100);
        }
        await verifier.process(claim);
        assert.deepEqual((await db.query("SELECT effect_ref FROM inbox_dedupes")).rows,[{effect_ref:movement.id}]);
      } finally {await stop();}
    });
    const verifyBlocked=async ()=>{
      const row=(await a.read().expect(200)).body.items[0];
      assert.equal(row.status,"MISMATCH"); assert.equal(row.available,null);
      const blocked=await a.post({expectedVersion:1,reference:"BLOCK"}).expect(409);
      assert.equal(blocked.body.code,"STOCK_MISMATCH");
    };
    await db.query("ALTER TABLE stock_balances DISABLE TRIGGER protected_balance");
    await db.query("UPDATE stock_balances SET on_hand=5");
    await verifyBlocked();
    await db.query("DELETE FROM stock_balances");
    await verifyBlocked();
    await db.query("INSERT INTO stock_balances(tenant_id,branch_id,location_id,variant_id,unit,scale,on_hand,version,last_movement_id)"
      +" SELECT tenant_id,branch_id,location_id,variant_id,unit,scale,signed_quantity,version,id FROM stock_movements");
    await db.query("ALTER TABLE stock_balances ENABLE TRIGGER protected_balance");
    assert.equal((await a.read()).body.items[0].status,"MATCHED");
    assert.equal((await db.query("SELECT count(*) FROM stock_movements")).rows[0].count,"1");
    config.units.set(a.tenantId+a.id,{unit:"EA",scale:0});
    await verifyBlocked();
    t.diagnostic("Four rollback points, lost delivery, duplicate acknowledgement, divergent and missing projections, unit drift.");
  });
});
