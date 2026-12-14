import { test } from "node:test";
import { withWorkspaceFixture } from "../workspaces/fixture.mjs";
import { catalogPolicy, exerciseCatalog, origin } from "./acceptance.mjs";

test("M03.01 native PostgreSQL migrations and protected catalog API", { timeout: 180_000 }, t =>
  withWorkspaceFixture({ origin, catalogPolicy }, fixture => exerciseCatalog(t, fixture)));
