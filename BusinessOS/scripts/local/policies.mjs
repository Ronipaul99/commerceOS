import { marketCurrency } from "../../apps/api/dist/market-currency.js";
import { clearInterval, setInterval } from "node:timers";
import { createHash, randomBytes } from "node:crypto";

// The local policy has no product or tenant seeds. It derives the fixture bindings
// from records created through the UI and keeps independent review roles separate.
function stableId(...parts) {
  const hex = createHash("sha256").update(parts.join("/")).digest("hex");
  return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-4" + hex.slice(13, 16)
    + "-8" + hex.slice(17, 20) + "-" + hex.slice(20, 32);
}

function grants(roles, role, actions) {
  return Object.fromEntries(roles.filter(row => row.role_code === role).map(row => [row.membership_id, actions]));
}

async function readBindings(db) {
  const client = await db.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ");
    const { rows: tenants } = await client.query("SELECT id FROM tenants");
    await client.query(`INSERT INTO pricing_policies
      (tenant_id, version, currency, exponent, rounding, treatment, authority, effective_from)
      SELECT id, 1, $1, $2, 'HALF_EVEN', NULL, 'local-preview', now() FROM tenants
      ON CONFLICT (tenant_id, version) DO NOTHING`, [marketCurrency.code, marketCurrency.exponent]);
    const { rows: owners } = await client.query(`SELECT tenant_id, id FROM tenant_memberships
      WHERE kind = 'OWNER' AND status = 'ACTIVE' AND verified_at IS NOT NULL`);
    const { rows: stock } = await client.query(`SELECT v.tenant_id, v.id
      FROM catalog_variants v JOIN catalog_products p ON p.tenant_id = v.tenant_id AND p.id = v.product_id
      WHERE v.status = 'ACTIVE' AND p.status = 'ACTIVE'`);
    const { rows: locations } = await client.query(`SELECT l.tenant_id, l.branch_id AS "branchId", l.id AS "locationId",
      b.name AS "branchLabel", l.name AS "locationLabel", l.id = b.primary_location_id AS "isPrimary"
      FROM stock_locations l JOIN branches b ON b.tenant_id = l.tenant_id AND b.id = l.branch_id
      WHERE b.status = 'ACTIVE'`);
    const { rows: assignments } = await client.query(`SELECT r.tenant_id, r.branch_id, r.membership_id, r.role_code
      FROM role_assignments r JOIN tenant_memberships m ON m.tenant_id = r.tenant_id AND m.id = r.membership_id
      WHERE r.status = 'ACTIVE' AND m.status = 'ACTIVE' AND m.verified_at IS NOT NULL`);
    await client.query("COMMIT");
    return new Map(tenants.map(({ id }) => [id, {
      owners: new Set(owners.filter(owner => owner.tenant_id === id).map(owner => owner.id)),
      stock: stock.filter(variant => variant.tenant_id === id),
      locations: locations.filter(location => location.tenant_id === id),
      assignments: assignments.filter(row => row.tenant_id === id),
    }]));
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

const branchRoles = (tenant, branchId) => tenant.assignments.filter(row => row.branch_id === branchId);
const managers = roles => Object.keys(grants(roles, "BRANCH_MANAGER_STOCK", []));
const positions = tenant => tenant.locations.flatMap(({ branchId, locationId, branchLabel, locationLabel }) =>
  tenant.stock.map(variant => ({ branchId, locationId, branchLabel, locationLabel, variantId: variant.id })));
const empty = { owners: new Set(), stock: [], locations: [], assignments: [] };

export async function createLocalPolicies(db) {
  let directory = await readBindings(db), updating;
  const timer = setInterval(() => {
    if (updating) return;
    updating = readBindings(db).then(rows => { directory = rows; }).catch(() => {
      directory = new Map();
    }).finally(() => { updating = undefined; });
  }, 800);
  const data = id => directory.get(id) ?? empty;
  const enabled = id => directory.has(id);
  const inventory = {
    key: randomBytes(32), enabled,
    unitFor: (id, variant) => data(id).stock.some(sku => sku.id === variant) ? { unit: "EA", scale: 0 } : undefined,
    reservations: {
      enabled, accepting: enabled, policy: () => ({ version: 1, ttlSeconds: 300 }),
      authorize: async () => false,
      lines: id => positions(data(id)).map(position => ({
        ...position, sourceId: stableId(id, "hold", position.locationId, position.variantId), limit: "100",
        grants: grants(branchRoles(data(id), position.branchId), "CASHIER_SALES", ["read", "hold", "release"]),
      })),
    },
    adjustments: {
      enabled, accepting: enabled, positions: id => positions(data(id)).map(position => ({
        ...position, version: 1, reviewFrom: "1", inspected: [], verifiedErrors: [],
        grants: {
          ...grants(branchRoles(data(id), position.branchId), "BRANCH_MANAGER_STOCK", ["details", "approve", "reject", "clear"]),
          ...Object.fromEntries([...data(id).owners].map(owner => [owner, ["make", "smallWrite"]])),
        },
      })),
    },
    counts: {
      enabled, accepting: enabled, locations: id => data(id).locations.map(position => ({
        ...position, policyVersion: 1, maxLines: 25, secondCount: false,
        zeroStockVariantIds: data(id).stock.map(variant => variant.id),
        counters: Object.fromEntries(Object.keys(grants(branchRoles(data(id), position.branchId), "CASHIER_SALES", []))
          .map(member => [member, "Assigned operator " + member.slice(0, 6)])),
        reviewers: managers(branchRoles(data(id), position.branchId)),
      })),
    },
    monitor: {
      accepting: enabled, tenants: () => [...directory.keys()], pageSize: 25, intervalSeconds: 30,
      locations: id => data(id).locations.map(location => ({
        ...location, label: location.branchLabel + " / " + location.locationLabel,
        investigators: managers(branchRoles(data(id), location.branchId)),
      })),
    },
    transfers: {
      enabled, accepting: enabled, routes: id => {
        const tenant = data(id);
        const locations = tenant.locations.filter(location => location.isPrimary);
        const endpoint = ({ branchId, locationId, branchLabel }) => ({ branchId, locationId, label: branchLabel });
        return locations.flatMap(source => locations.filter(destination => destination.branchId !== source.branchId)
          .map(destination => {
            const sourceRoles = branchRoles(tenant, source.branchId);
            const targetRoles = branchRoles(tenant, destination.branchId);
            const targetIds = new Set(targetRoles.map(role => role.membership_id));
            const eligible = sourceRoles.filter(role => targetIds.has(role.membership_id));
            return {
              id: stableId(id, "transfer", source.locationId, destination.locationId), policyVersion: 1, maxLines: 25,
              source: endpoint(source), destination: endpoint(destination), variants: tenant.stock.map(variant => variant.id),
              grants: {
                ...grants(eligible, "CASHIER_SALES", ["PICK", "DISPATCH", "RECEIVE", "EXCEPTION"]),
                ...grants(eligible, "BRANCH_MANAGER_STOCK", ["APPROVE", "RESOLVE", "CANCEL"]),
              },
            };
          }));
      },
    },
  };
  const pricing = {
    key: randomBytes(32),
    quantityScale: () => 0,
    authorize(id, member, policy) {
      if (policy !== "local-preview" || !data(id).owners.has(member)) return;
      return { edit: true, readCost: true, writeCost: true, channels: ["DIRECT", "SOCIAL"],
        branches: [...new Set(data(id).locations.map(location => location.branchId))], discountBps: 1000, overrideBps: 2000 };
    },
  };
  return { inventory, pricing, async close() { clearInterval(timer); await updating; } };
}
