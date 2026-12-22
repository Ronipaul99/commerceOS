import { isMarketCurrency } from "../market-currency.js";
import { ForbiddenException, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import { randomUUID } from "node:crypto";
import type { AuditCapture } from "../audit-history/capture.js";
import type { BranchSettingsService } from "../branch-settings/service.js";
import { conflict, identifier, reject } from "../catalog-products/model.js";
import type { CatalogProductsService } from "../catalog-products/service.js";
import { requireMatchingFingerprint } from "../http/contract.js";
import { equal, mac } from "../owner-auth/crypto.js";
import type { Sql } from "../owner-auth/types.js";
import { evaluate } from "./evaluator.js";
import type { Input, Policy, PricingFixture, Replacement, Selected } from "./evaluator.js";
import { filters, override, preview, schedule } from "./input.js";
import type { Selection } from "./input.js";
import { current, readSchedule, saveSchedule } from "./schedules.js";
import type { Context } from "./schedules.js";

type Auth = RequestContext["auth"];
type Owner = Awaited<ReturnType<CatalogProductsService["pricingOwner"]>>;
type Command = { key: string; requestId: string; match?: unknown };
const changed = () => conflict("PRICE_CHANGED", "The price or pricing rules changed. Preview again before continuing.");
const same = (a: string, b: string) => equal(Buffer.from(a), Buffer.from(b));

export class PricingService {
  constructor(private readonly products: CatalogProductsService, private readonly branches: BranchSettingsService,
    private readonly audit: AuditCapture, private readonly enabled: (tenant: string) => boolean,
    private readonly fixture: PricingFixture) {}

  private async context(tx: Sql, owner: Owner, scope: Selection, ids: string[], sale: boolean, write: boolean): Promise<Context> {
    const { tenantId: tenant, membershipId: member, userId: user, elevated } = owner;
    if (!this.enabled(tenant)) throw new NotFoundException();
    if (write && !elevated) throw new ForbiddenException();
    if (sale && owner.tenantStatus !== "ACTIVE") throw new ForbiddenException();
    if (scope.branchId) {
      const { branch } = await this.branches.onboardingReferences(tx, tenant, scope.branchId);
      if (branch?.status !== "ACTIVE") throw new NotFoundException();
    }
    await this.products.lockPricingVariants(tx, tenant, ids, sale, write);
    const now = (await tx.query<{ at: Date }>("SELECT date_trunc('milliseconds',clock_timestamp()) AS at")).rows[0]!.at;
    const { rows: [policy] } = await tx.query<Policy>("SELECT version,currency,exponent,treatment,authority FROM pricing_policies"
      + " WHERE tenant_id=$1 AND effective_from<=$2 ORDER BY effective_from DESC LIMIT 1 FOR SHARE", [tenant, now]);
    if (!policy) reject("policy", "Pricing setup required.");
    const rights = this.fixture.authorize(tenant, member, policy.authority);
    if (!rights) throw new ForbiddenException();
    if ((scope.branchId && !rights.branches.includes(scope.branchId))
      || (scope.channelCode && !rights.channels.includes(scope.channelCode))) throw new ForbiddenException();
    if ((sale || write) && !isMarketCurrency(policy.currency, policy.exponent))
      reject("currency", "New prices and quotes require INR with two decimal places.");
    return { tx, tenant, member, user, now, policy, rights, elevated };
  }

  read(auth: Auth, variant: string, query: Record<string, unknown>, history: boolean) {
    const scope = filters(query, history);
    return this.products.scoped(auth, async (tx, owner) =>
      readSchedule(await this.context(tx, owner, scope, [variant], false, false), variant, scope, history, this.fixture.key));
  }

  private async command<T extends object>(ctx: Context, action: "PRICE_SAVED" | "PRICE_OVERRIDDEN", command: Command,
    input: object, branch: string | undefined, perform: (id: string) => Promise<{ receipt: T; evidence: object; resource: string; version: number }>) {
    const { tenant, member, user, tx } = ctx;
    const fingerprint = mac(this.fixture.key, action, JSON.stringify([command.match, input])).toString("hex");
    const { rows: [prior] } = await tx.query<{ fingerprint: string; receipt: T }>("SELECT fingerprint,receipt FROM pricing_commands"
      + " WHERE tenant_id=$1 AND membership_id=$2 AND key=$3", [tenant, member, command.key]);
    if (prior) {
      requireMatchingFingerprint(prior.fingerprint, fingerprint);
      return prior.receipt;
    }
    const id = randomUUID();
    const { receipt, evidence, resource, version } = await perform(id);
    await tx.query("INSERT INTO pricing_commands(tenant_id,id,membership_id,user_id,key,action,fingerprint,request_id,receipt,evidence,occurred_at)"
      + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)", [tenant, id, member, user, command.key, action, fingerprint,
      command.requestId, receipt, evidence, ctx.now]);
    if (!this.enabled(tenant)) throw new ServiceUnavailableException();
    await this.audit.append(tx, { tenantId: tenant, branchId: branch ?? null, resourceId: resource, action, sourceId: id,
      sourceVersion: version, reason: "UPDATED", requestId: command.requestId, actor: { kind: "MEMBER", memberId: member, userId: user },
      changes: [{ field: "version", before: null, after: version }] });
    return receipt;
  }

  save(auth: Auth, variant: string, body: unknown, command: Command) {
    const input = schedule(body);
    return this.products.scoped(auth, async (tx, owner) => {
      const ctx = await this.context(tx, owner, input, [variant], false, true);
      if (!ctx.rights.edit || (input.costMinor !== undefined && !ctx.rights.writeCost)) throw new ForbiddenException();
      return this.command(ctx, "PRICE_SAVED", command, { variant, input }, input.branchId, async () => {
        const receipt = await saveSchedule(ctx, variant, input, command.match);
        return { receipt, evidence: { variant, reason: input.reason }, resource: receipt.priceId, version: receipt.revision };
      });
    });
  }

  private async select(ctx: Context, input: Input) {
    const { rows } = await ctx.tx.query<Selected>(
      'SELECT DISTINCT ON (p.variant_id) p.variant_id AS "variantId",p.id AS "priceId",p.revision,'
      + 'p.sale_minor::text AS "saleMinor",p.policy_version AS "policyVersion",p.cost_snapshot_id AS "costId",'
      + 'p.tax_display AS "taxDisplay",prod.version AS "productVersion",'
      + " CASE WHEN l.branch_id IS NOT NULL AND l.channel_code IS NOT NULL THEN 'BRANCH_CHANNEL'"
      + " WHEN l.branch_id IS NOT NULL THEN 'BRANCH' WHEN l.channel_code IS NOT NULL THEN 'CHANNEL'"
      + ' ELSE \'WORKSPACE\' END AS "sourceScope" FROM prices p JOIN price_lists l ON l.tenant_id=p.tenant_id AND l.id=p.list_id'
      + " JOIN catalog_variants v ON v.tenant_id=p.tenant_id AND v.id=p.variant_id"
      + " JOIN catalog_products prod ON prod.tenant_id=v.tenant_id AND prod.id=v.product_id"
      + " WHERE p.tenant_id=$1 AND p.variant_id=ANY($2::uuid[]) AND (l.branch_id IS NULL OR l.branch_id=$3)"
      + " AND (l.channel_code IS NULL OR l.channel_code=$4) AND p.valid_from<=$5 AND (p.valid_until IS NULL OR p.valid_until>$5)"
      + " AND " + current + " ORDER BY p.variant_id,(l.branch_id IS NOT NULL) DESC,(l.channel_code IS NOT NULL) DESC,p.revision DESC",
      [ctx.tenant, input.lines.map(line => line.variantId), input.branchId, input.channelCode, ctx.now]);
    if (input.priorProof && (rows.length !== input.lines.length || rows.some(row => row.policyVersion !== ctx.policy.version))) changed();
    if (rows.length !== input.lines.length) throw new UnprocessableEntityException({
      code: "PRICE_UNAVAILABLE", message: "No effective price for this selection.",
    });
    return rows;
  }

  private quote(ctx: Context, input: Input, prices: Selected[], replacement?: Replacement, overrideId?: string) {
    if (!ctx.elevated && (replacement || input.orderDiscount || input.lines.some(line => line.discount))) throw new ForbiddenException();
    const result = evaluate(ctx.tenant, this.fixture, ctx.policy, ctx.rights, input, prices, replacement);
    const signature = mac(this.fixture.key, "pricing-preview", ctx.tenant, ctx.member, ctx.user,
      JSON.stringify([{ ...input, priorProof: undefined }, prices, result, overrideId])).toString("base64url");
    const proof = overrideId ? overrideId + "." + signature : signature;
    if (input.priorProof && !same(input.priorProof, proof)) changed();
    return { ...result, evaluatedAt: ctx.now.toISOString(), proof };
  }

  private async priced(tx: Sql, owner: Owner, input: Input) {
    const ctx = await this.context(tx, owner, input, input.lines.map(line => line.variantId), true, false);
    const prices = await this.select(ctx, input);
    let replacement: Replacement | undefined, overrideId: string | undefined;
    if (input.priorProof?.includes(".")) {
      overrideId = identifier(input.priorProof.split(".")[0], "priorProof");
      const { rows: [row] } = await tx.query<{ evidence: Replacement }>("SELECT evidence FROM pricing_commands"
        + " WHERE tenant_id=$1 AND membership_id=$2 AND id=$3 AND action='PRICE_OVERRIDDEN'", [ctx.tenant, ctx.member, overrideId]);
      if (!row || input.orderDiscount || input.lines.some(line => line.discount)) return changed();
      replacement = row.evidence;
    }
    return { preview: this.quote(ctx, input, prices, replacement, overrideId), prices };
  }

  // Evaluate a quotation under the caller's transaction and existing pricing authority.
  async quotation(tx: Sql, auth: Auth, body: unknown) {
    const input = preview(body);
    return (await this.priced(tx, await this.products.pricingOwner(tx, auth), input)).preview;
  }

  preview(auth: Auth, body: unknown) {
    const input = preview(body);
    return this.products.scoped(auth, async (tx, owner) => (await this.priced(tx, owner, input)).preview);
  }

  // Future order callers must hold these same locks through the snapshot write.
  async reprice(tx: Sql, auth: Auth, body: unknown) {
    const input = preview(body);
    if (!input.priorProof) return changed();
    const result = await this.priced(tx, await this.products.pricingOwner(tx, auth), input);
    if (result.preview.payableMinor === null) reject("tax", "A final total requires an approved treatment.");
    return result;
  }

  override(auth: Auth, body: unknown, command: Command) {
    const request = override(body);
    const input = request.previewInput;
    return this.products.scoped(auth, async (tx, owner) => {
      const ctx = await this.context(tx, owner, input, input.lines.map(line => line.variantId), true, true);
      if (!ctx.rights.overrideBps) throw new ForbiddenException();
      return this.command(ctx, "PRICE_OVERRIDDEN", command, request, input.branchId, async id => {
        const prior = { ...input, priorProof: request.priorProof };
        const prices = await this.select(ctx, prior);
        this.quote(ctx, prior, prices);
        const next = this.quote(ctx, input, prices, request, id);
        const original = prices.find(row => row.variantId === request.variantId)!;
        return { receipt: { overrideId: id, preview: next }, resource: id, version: ctx.policy.version,
          evidence: { variantId: request.variantId, replacementMinor: request.replacementMinor, originalMinor: original.saleMinor,
            branchId: input.branchId, policyVersion: ctx.policy.version, reason: request.reason } };
      });
    });
  }
}
