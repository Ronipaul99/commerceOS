import { randomUUID } from "node:crypto";
import pg from "pg";

export default async function setupBillingFixture() {
  const connectionString = process.env.E2E_DATABASE_URL;
  if (!connectionString)
    throw Error("Set E2E_DATABASE_URL to a dedicated test database.");
  const businessName = `Browser billing fixture ${randomUUID()}`;
  const client = new pg.Client({ connectionString });
  await client.connect();
  let inserted = false;
  try {
    const result = await client.query(
      `INSERT INTO "BillingProfile" ("businessName", "registeredAddress", "gstin", "updatedAt")
       VALUES ($1, $2, $3, NOW()) ON CONFLICT (id) DO NOTHING`,
      [
        businessName,
        "12 Sample Road, Kolkata, West Bengal 700001",
        "19ABCDE1234F1Z5",
      ],
    );
    inserted = result.rowCount === 1;
  } finally {
    await client.end();
  }
  return async () => {
    if (!inserted) return;
    const cleanup = new pg.Client({ connectionString });
    await cleanup.connect();
    try {
      await cleanup.query(
        'DELETE FROM "BillingProfile" WHERE id=1 AND "businessName"=$1 AND version=1',
        [businessName],
      );
    } finally {
      await cleanup.end();
    }
  };
}
