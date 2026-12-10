import { test } from "node:test";
import { catalogPolicy, exerciseCatalog, origin } from "./acceptance.mjs";
import { withEmbeddedCatalog } from "./embedded-fixture.mjs";

test("M03.01 embedded PostgreSQL migration and protected catalog API", { timeout: 90_000 }, t =>
  withEmbeddedCatalog({ origin, catalogPolicy }, fixture => {
    t.diagnostic("Applied " + fixture.migrationCount + " checked-in migrations.");
    return exerciseCatalog(t, fixture);
  }));
