import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { ForbiddenException, HttpException, ServiceUnavailableException, NotFoundException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import { equal, mac } from "../owner-auth/crypto.js";
import { invalid } from "../http/contract.js";
import { filters, parse } from "./model.js";
import type { Ledger } from "./ledger.js";
import { balances, fields } from "./queries.js";
import type { Movement } from "./queries.js";

type Auth = RequestContext["auth"];

export class InventoryService {
  constructor(private readonly ledger: Ledger, private readonly identity: OwnerIdentity,
    private readonly workspace: WorkspaceService) {}

  // The existing workspace lock serializes this work anyway. Wait outside the pool
  // so a hot tenant cannot tie up other tenants' connections. SQL remains authoritative.
  private readonly turns = new Map<string, { tail: Promise<void>; count: number }>();

  private async scoped<T>(auth: Auth, work: (tx: Sql, owner: Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>) => Promise<T>) {
    return this.transaction(auth,async tx=>work(tx,await this.workspace.lockOnboarding(tx,auth)));
  }

  async transaction<T>(auth: Auth, work: (tx: Sql) => Promise<T>) {
    const tenant = auth.tenantId;
    if (!this.ledger.policy.enabled(tenant)) throw new NotFoundException();
    if (!await this.identity.limit("inventory:" + tenant + ":" + auth.principal.id,120,60)) {
      throw new HttpException({ code:"RATE_LIMITED", message:"Wait before requesting more stock changes." },429);
    }
    const queue = this.turns.get(tenant) ?? { tail: Promise.resolve(), count: 0 };
    if (queue.count >= 64) throw new ServiceUnavailableException();
    const previous = queue.tail, deadline = Date.now()+5000;
    let release!: () => void;
    queue.tail = new Promise<void>(resolve=>{ release=resolve; });
    queue.count++;
    this.turns.set(tenant,queue);
    try {
      await previous;
      if (Date.now() >= deadline) throw new ServiceUnavailableException();
      return await this.identity.db.transaction(async tx=>{
        await tx.query("SET LOCAL transaction_timeout='5s'");
        await tx.query("SET LOCAL lock_timeout='1s'");
        await tx.query("SET LOCAL statement_timeout='3s'");
        return work(tx);
      });
    } catch (error) {
      const code=(error as { code?: string } | null)?.code;
      if (code && (/^08/.test(code) || ["55P03","57014","57P01","40P01","40001","25P04",
        "ECONNREFUSED","ECONNRESET","ETIMEDOUT"].includes(code))) throw new ServiceUnavailableException();
      throw error;
    } finally {
      if (--queue.count === 0) this.turns.delete(tenant);
      release();
    }
  }

  write(auth: Auth, body: unknown, adjustment: boolean, key: string, requestId: string) {
    const command = parse(body,adjustment);
    return this.scoped(auth,async (tx,owner) => {
      if (!owner.elevated || owner.tenantStatus !== "ACTIVE") throw new ForbiddenException();
      return this.ledger.post(tx,owner,command,key,requestId);
    });
  }

  read(auth: Auth, query: Record<string, unknown>, history: boolean) {
    const { branchId,locationId,variantId,reference,limit,cursor } = filters(query,history);
    const ledger = this.ledger;
    return this.scoped(auth, async (tx,owner) => {
      const tenant = owner.tenantId;
      await ledger.check(tx,tenant,branchId,locationId,false);
      const binding = JSON.stringify([tenant,owner.membershipId,branchId,locationId,variantId,reference,history]);
      const sign = (value: string) => mac(ledger.policy.key,"inventory-page",binding,value).toString("base64url");
      const encode = (id: string) => Buffer.from(id + "." + sign(id)).toString("base64url");
      const [after,proof,...extra] = Buffer.from(cursor ?? "","base64url").toString().split(".");
      if (cursor && (!after || !proof || extra.length || !equal(Buffer.from(sign(after)),Buffer.from(proof))
        || encode(after) !== cursor)) invalid("cursor");
      const selected = variantId ? await ledger.products.stockItems(tx,tenant,[variantId]) : [];
      if (variantId && !selected.length) throw new NotFoundException();
      const clock = (await tx.query<{ at: Date }>("SELECT date_trunc('milliseconds',clock_timestamp()) AS at")).rows[0]!.at;
      const checkedAt = clock.toISOString();
      if (history) {
        const { rows } = await tx.query<Movement>(`SELECT ` + fields + ` FROM stock_movements
          WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3 AND ($4::uuid IS NULL OR variant_id=$4)
            AND ($5::text IS NULL OR reference=$5)
            AND ($6::uuid IS NULL OR (posted_at,id)<(SELECT posted_at,id FROM stock_movements WHERE tenant_id=$1 AND id=$6))
          ORDER BY posted_at DESC,id DESC LIMIT $7`,[tenant,branchId,locationId,variantId,reference,after || null,limit+1]);
        return { items: rows.slice(0,limit), checkedAt, nextCursor: rows.length>limit ? encode(rows[limit-1]!.id) : null };
      }
      if (variantId) {
        const item = selected[0]!;
        const snapshot = await balances(tx,tenant,item,ledger.unit(tenant,item),clock);
        return { items: [snapshot.at(branchId,locationId)], checkedAt, nextCursor: null };
      }
      const { rows } = await tx.query<{ id: string }>(`SELECT variant_id AS id FROM (
        SELECT variant_id FROM stock_balances WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3
        UNION SELECT variant_id FROM stock_movements WHERE tenant_id=$1 AND branch_id=$2 AND location_id=$3
        ) positions WHERE ($4::uuid IS NULL OR variant_id>$4)
        ORDER BY variant_id LIMIT $5`,[tenant,branchId,locationId,after || null,limit+1]);
      const variants = await ledger.products.stockItems(tx,tenant,rows.slice(0,limit).map(row => row.id));
      const items = [];
      for (const item of variants) {
        const snapshot = await balances(tx,tenant,item,ledger.unit(tenant,item),clock);
        items.push(snapshot.at(branchId,locationId));
      }
      return { items, checkedAt, nextCursor: rows.length>limit ? encode(rows[limit-1]!.id) : null };
    });
  }
}
