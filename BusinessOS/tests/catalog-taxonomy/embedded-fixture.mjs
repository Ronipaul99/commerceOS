import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import process from "node:process";
import { createSyntheticWorkspaceApi } from "../../apps/api/dist/workspaces/synthetic.js";
import { seedWorkspaceSession } from "../workspaces/fixture.mjs";

const databaseRequire = createRequire(new URL("../../packages/database/package.json", import.meta.url));
const prismaRequire = createRequire(databaseRequire.resolve("prisma/package.json"));
const { PGlite } = createRequire(prismaRequire.resolve("@prisma/dev"))("@electric-sql/pglite");

export async function withEmbeddedCatalog({ origin, catalogPolicy }, run) {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "test";
  const pg = new PGlite();
  let app;
  let failReceipt = false;
  try {
    const path = new URL("../../packages/database/fixtures/migrations/", import.meta.url);
    const folders = (await readdir(path, { withFileTypes: true })).filter(item => item.isDirectory()).map(item => item.name).sort();
    for (const name of folders.slice(0, -1)) await pg.exec(await readFile(new URL(name + "/migration.sql", path), "utf8"));
    const existing = randomUUID();
    await pg.query("INSERT INTO tenants(id,display_name) VALUES ($1,'Preserved fixture')", [existing]);
    await pg.exec(await readFile(new URL(folders.at(-1) + "/migration.sql", path), "utf8"));
    assert.equal((await pg.query("SELECT display_name FROM tenants WHERE id=$1", [existing])).rows[0].display_name, "Preserved fixture");
    const keys = Object.fromEntries(["jwt","csrf","otp","lookup","sealing"].map(key => [key, randomBytes(32)]));
    const unavailable = () => Object.assign(new Error("Catalog fixture database unavailable"), { code: "ECONNREFUSED" });
    const result = await createSyntheticWorkspaceApi({
      origin, keys, throttle: async () => true,
      database: {
        query: (...args) => pg.query(...args),
        transaction: work => pg.transaction(tx => work({
          query(sql, args) {
            if (failReceipt && sql.startsWith("INSERT INTO catalog_taxonomy_commands")) throw unavailable();
            return tx.query(sql, args);
          },
        })),
      },
      google: { origin: "https://identity.example.test", start: () => { throw new Error("Fixture uses existing owner sessions"); }, exchange: async () => undefined },
      passkeys: { register: async () => undefined, verify: async () => undefined },
    }, [], undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, catalogPolicy);
    app = result.app;
    await app.listen(0, "127.0.0.1");
    const { rows: [server] } = await pg.query("SELECT current_setting('server_version') AS version");
    await run({
      app, db: pg, version: server.version, migrationCount: folders.length,
      session: (user, elevated = true) => seedWorkspaceSession(pg, result.identity, keys.jwt, user, elevated),
      failReceipt: value => { failReceipt = value; },
    });
  } finally {
    await app?.close();
    await pg.close();
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
}
