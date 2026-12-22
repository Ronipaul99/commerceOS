import {withWorkspaceFixture} from "../workspaces/fixture.mjs";
import {release} from "../reservations/fixture.mjs";
import {options,prepare,origin} from "./fixture.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, pool, stageMigrations, verifySchema, withCluster, withDisposableServer } from "../../packages/database/fixtures/cluster.mjs";

test("SB2 additive upgrade preserves existing data", { timeout: 360_000 }, async t => {
  const dirs = (await readdir("packages/database/fixtures/migrations", { withFileTypes: true }))
    .filter(entry => entry.isDirectory()).map(entry => entry.name).sort();
  const prefixCount = dirs.indexOf("20261223000600_social_bookings");
  assert.ok(prefixCount > 0);
  assert.equal(dirs[prefixCount - 1], "20261223000500_social_sessions");
  const scratch = await mkdtemp(join(tmpdir(),"businessos-m0410-"));
  try {
    const old = await stageMigrations(join(scratch,"migrations"),prefixCount);
    await withDisposableServer(address => withCluster(address,async (version,provision) => {
      const fixture = await provision();
      await migrate(fixture,old);
      const db = pool(fixture.migrationUrl);
      try {
        const tenantId = randomUUID();
        const sample = "Pre-existing workspace";
        const query = "SELECT id,display_name,status,version FROM tenants WHERE id=$1";
        await db.query("INSERT INTO tenants(id,display_name,status) VALUES($1,$2,'ACTIVE')",[tenantId,sample]);
        const before = (await db.query(query,[tenantId])).rows;
        assert.deepEqual(before.map(row => row.display_name),[sample]);

        assert.equal((await db.query("SELECT to_regclass('social_bookings') AS table")).rows[0].table,null);
        await migrate(fixture);
        await verifySchema(fixture);
        assert.equal((await db.query("SELECT count(*) FROM social_bookings")).rows[0].count,"0");
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        await migrate(fixture);
        assert.deepEqual((await db.query(query,[tenantId])).rows,before);
        t.diagnostic("PostgreSQL " + version + ": upgraded " + (prefixCount) + " to " + dirs.length + " migrations, preserved the existing workspace, Prisma drift check and repeat deploy passed.");
      } finally { await db.end(); }
    }));
  } finally { await rm(scratch,{recursive:true,force:true}); }
});

test("SB2 existing live, closed, released and expired session links survive upgrade",{timeout:360000},async()=>{
  const config=options();
  await withWorkspaceFixture({...config,bookingPolicy:undefined,bookingUpgrade:true,origin},async f=>{
    const {db,localDatabase}=f;
    const {a,sale,create,reservationId}=await prepare(f,config);
    await release(a,reservationId).expect(200);
    await a.send("post",sale.path+"/close",{confirmed:true},3).expect(201);
    config.reservations.policy=()=>({version:2,ttlSeconds:1});
    const due=(await (await create()).hold().expect(201)).body.reservationId;
    await db.query("SELECT pg_sleep(1.05)");
    config.reservations.policy=()=>({version:3,ttlSeconds:300});
    const active=(await (await create()).hold().expect(201)).body.reservationId;
    const query="SELECT id,source_id,state,quantity,expires_at FROM reservations ORDER BY id";
    const before=(await db.query(query)).rows;
    const events=(await db.query("SELECT event_id FROM outbox_events ORDER BY event_id")).rows;
    await migrate(localDatabase);
    await verifySchema(localDatabase);
    await migrate(localDatabase);
    assert.deepEqual((await db.query(query)).rows,before);
    assert.deepEqual((await db.query("SELECT event_id FROM outbox_events ORDER BY event_id")).rows,events);
    const links=await db.query(`SELECT b.id FROM social_bookings b JOIN social_session_actions a
        ON b.tenant_id=a.tenant_id AND b.source_event_id=a.event_id AND b.id=a.reservation_id
        AND b.created_at=a.created_at WHERE a.action='HOLD' AND b.version=1`);
    assert.deepEqual(links.rows.map(r=>r.id).sort(),[active,due,reservationId].sort());
    assert.equal((await db.query("SELECT * FROM social_booking_actions")).rowCount,0);
  });
});
