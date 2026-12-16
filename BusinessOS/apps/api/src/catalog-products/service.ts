import { ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { RequestContext } from "@businessos/execution-context";
import type { Category } from "../catalog-taxonomy/model.js";
import type { CatalogTaxonomyPolicy } from "../catalog-taxonomy/service.js";
import { requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import { mac } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { assertTransition, conflict, productInput, reject, validateVariant } from "./model.js";
import type { listQuery, ProductDetail, ProductInput, ProductStatus, VariantInput } from "./model.js";

type Scope = RequestContext["auth"];
type Owner = Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>;
type ProductRow = Omit<ProductDetail, "variants">;
type Receipt = { id: string; version: number; status: ProductStatus };
type Write = { key: string; requestId: string; ifMatch?: unknown };
const fields = 'id, category_id AS "categoryId", name, description, brand, tags, status, version';
const skuConflict = () => conflict("SKU_CONFLICT", "A variant already uses this SKU in this workspace.");

export class CatalogProductsService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspace: WorkspaceService,
    private readonly policy: CatalogTaxonomyPolicy) {}

  async stockItems(tx: Sql, tenant: string, ids: string[] | null) {
    if (!this.policy.entitled(tenant)) throw new NotFoundException();
    const { rows } = await tx.query<{ id: string; sku: string; onePiece: boolean; active: boolean }>(
      `SELECT v.id,v.normalized_sku AS sku,v.one_piece AS "onePiece",v.status='ACTIVE' AND p.status='ACTIVE' AS active
       FROM catalog_variants v JOIN catalog_products p ON p.tenant_id=v.tenant_id AND p.id=v.product_id
       WHERE v.tenant_id=$1 AND ($2::uuid[] IS NULL OR v.id=ANY($2)) ORDER BY v.id` + (ids ? " FOR UPDATE OF v,p" : ""),[tenant,ids]);
    return rows;
  }

  async pricingOwner(tx: Sql, auth: Scope) {
    if (!this.policy.entitled(auth.tenantId)) throw new NotFoundException();
    return this.workspace.lockOnboarding(tx, auth);
  }

  async lockPricingVariants(tx: Sql, tenant: string, ids: string[], sale: boolean, write: boolean) {
    const { rows } = await tx.query<{ id: string; status: string; parent: string; version: number; one_piece: boolean }>(
      "SELECT v.id,v.status,p.status AS parent,p.version,v.one_piece FROM catalog_variants v JOIN catalog_products p"
      + " ON p.tenant_id=v.tenant_id AND p.id=v.product_id WHERE v.tenant_id=$1 AND v.id=ANY($2::uuid[])"
      + " ORDER BY v.id FOR UPDATE OF v,p", [tenant, ids]);
    if (rows.length !== ids.length) throw new NotFoundException();
    if (sale && rows.some(row => row.parent !== "ACTIVE" || row.status !== "ACTIVE")) {
      conflict("PRICE_CHANGED", "Only active products and variants can be quoted.");
    }
    if (write && rows.some(row => row.parent === "ARCHIVED" || row.status === "ARCHIVED")) {
      conflict("CATALOG_ARCHIVED", "Archived prices are read-only.");
    }
    return rows;
  }

  async scoped<T>(scope: Scope, action: (tx: Sql, owner: Owner) => Promise<T>) {
    if (!this.policy.entitled(scope.tenantId)) throw new NotFoundException();
    if (!await this.identity.limit("catalog-products:" + scope.tenantId + ":" + scope.principal.id, 120, 60)) {
      throw new HttpException({ code: "RATE_LIMITED", message: "Wait a moment before using products again." }, 429);
    }
    try {
      return await this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL statement_timeout = '3000ms'");
        await tx.query("SET LOCAL lock_timeout = '2000ms'");
        return action(tx, await this.workspace.lockOnboarding(tx, scope));
      });
    } catch (error) {
      const failure = error as { code?: string; constraint?: string } | null;
      if (failure?.code === "23505" && failure.constraint === "catalog_variants_tenant_sku") return skuConflict();
      if (failure?.code === "P0305") conflict("STOCK_CHANGED","Stock history prevents this catalog change.");
      const code = failure?.code;
      if (typeof code === "string" && (/^08/.test(code)
        || ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "55P03", "57014", "57P01", "40P01", "40001"].includes(code))) {
        throw new ServiceUnavailableException();
      }
      throw error;
    }
  }

  list(scope: Scope, query: ReturnType<typeof listQuery>) {
    return this.scoped(scope, async (tx, owner) => {
      const { categoryId, cursor, limit, status, q, tag } = query;
      const { rows } = await tx.query<ProductRow>(
        "SELECT " + fields + " FROM catalog_products p WHERE p.tenant_id=$1"
        + " AND ($2::uuid IS NULL OR p.id>$2) AND ($3::uuid IS NULL OR p.category_id=$3)"
        + " AND ($4::text IS NULL OR p.status=$4) AND ($5::text IS NULL OR $5=ANY(p.tags))"
        + " AND ($6::text IS NULL OR p.id IN ("
        + " SELECT id FROM catalog_products WHERE tenant_id=$1 AND catalog_terms(lower(name)) @> catalog_terms($6)"
        + " AND strpos(lower(name),$6)>0 UNION ALL"
        + " SELECT product_id FROM catalog_variants WHERE tenant_id=$1"
        + " AND catalog_terms(lower(normalized_sku || ' ' || label)) @> catalog_terms($6)"
        + " AND (strpos(lower(normalized_sku),$6)>0 OR strpos(lower(label),$6)>0))) ORDER BY p.id LIMIT $7",
        [owner.tenantId, cursor, categoryId, status, tag, q, limit + 1]);
      const items = rows.slice(0, limit);
      return { items, nextCursor: rows.length > limit ? items.at(-1)!.id : null, canEdit: owner.elevated };
    });
  }

  private async read(tx: Sql, tenant: string, id: string): Promise<ProductDetail> {
    const { rows: [product] } = await tx.query<ProductRow>(
      "SELECT " + fields + " FROM catalog_products WHERE tenant_id=$1 AND id=$2", [tenant, id]);
    if (!product) throw new NotFoundException();
    const { rows: variants } = await tx.query<VariantInput>(
      'SELECT id,normalized_sku AS sku,label,barcode,status,one_piece AS "onePiece",attributes FROM catalog_variants'
      + " WHERE tenant_id=$1 AND product_id=$2 ORDER BY normalized_sku", [tenant, id]);
    return { ...product, variants };
  }

  get(scope: Scope, id: string) {
    return this.scoped(scope, async (tx, owner) => ({ ...await this.read(tx, owner.tenantId, id), canEdit: owner.elevated }));
  }

  private async validateDefinition(tx: Sql, tenant: string, input: ProductInput) {
    const { rows: [definition] } = await tx.query<{ revision: number; definition: Category }>(
      "SELECT t.revision,c.definition FROM catalog_taxonomy_categories c JOIN catalog_taxonomies t ON t.tenant_id=c.tenant_id"
      + " WHERE c.tenant_id=$1 AND c.id=$2", [tenant, input.categoryId]);
    if (!definition) reject("categoryId", "Choose a published category in this workspace.");
    if (definition.revision !== input.taxonomyRevision) conflict("CATALOG_TAXONOMY_CONFLICT", "Category rules changed. Reload before saving.");
    for (const variant of input.variants) {
      if (variant.status !== "ARCHIVED") validateVariant(definition.definition, variant);
    }
  }

  private async constrainVariants(tx: Sql, tenant: string, input: ProductInput, current?: ProductDetail) {
    const previous = new Map(current?.variants.map(row => [row.id, row]));
    const supplied = new Set(input.variants.map(row => row.id));
    if (current?.variants.some(row => !supplied.has(row.id))) {
      reject("variants", "Keep existing variants. Archive an active variant to retire it.");
    }
    const added: string[] = [];
    for (const row of input.variants) {
      const old = previous.get(row.id);
      if (!old) {
        if (row.status !== "DRAFT") reject("variants", "New variants begin as drafts.");
        added.push(row.id);
        continue;
      }
      if (row.sku !== old.sku) conflict("SKU_IMMUTABLE", "A saved variant keeps its SKU.");
      assertTransition(old.status, row.status);
      if (row.status === "ARCHIVED" && !isDeepStrictEqual({ ...row, status: old.status }, old)) {
        conflict("CATALOG_STATUS_CONFLICT", "An archived variant keeps its saved details.");
      }
    }
    if (added.length) {
      const { rows } = await tx.query("SELECT id FROM catalog_variants WHERE tenant_id=$1 AND id=ANY($2::uuid[])", [tenant, added]);
      if (rows.length) conflict("VARIANT_CONFLICT", "A variant already belongs to another product.");
    }
    const hasActive = input.variants.some(row => row.status === "ACTIVE");
    if ((input.status === "ACTIVE") !== hasActive) reject("variants", input.status === "ACTIVE"
      ? "Activate at least one variant before publishing an active product."
      : "Activate the product before activating its variants.");
  }

  write(scope: Scope, command: Write, body: unknown, target?: string) {
    return this.scoped(scope, async (tx, owner) => {
      if (!owner.elevated) throw new ForbiddenException();
      const { tenantId, membershipId, userId } = owner;
      const input = productInput(body);
      const fingerprint = mac(this.identity.keys.lookup, "catalog-product-write",
        JSON.stringify([target ?? null, command.ifMatch, input])).toString("hex");
      const { rows: [previous] } = await tx.query<Receipt & { fingerprint: string }>(
        "SELECT product_id AS id,version,status,fingerprint FROM catalog_product_commands WHERE tenant_id=$1 AND membership_id=$2 AND key=$3",
        [tenantId, membershipId, command.key]);
      if (previous) {
        requireMatchingFingerprint(previous.fingerprint, fingerprint);
        return { id: previous.id, version: previous.version, status: previous.status };
      }
      const id = target ?? randomUUID();
      const current = target ? await this.read(tx, tenantId, target) : undefined;
      if (current) {
        requireCurrentVersion(command.ifMatch, current.version);
        if (current.status === "ARCHIVED") conflict("CATALOG_ARCHIVED", "Archived products are read-only.");
        assertTransition(current.status, input.status);
      } else if (input.status !== "DRAFT") {
        reject("status", "New products begin as drafts.");
      }
      const version = current ? current.version + 1 : 1;
      if (input.status === "ARCHIVED") {
        const supplied = new Map(input.variants.map(row => [row.id, row]));
        if (!current || input.categoryId !== current.categoryId || input.name !== current.name || input.description !== current.description
            || input.brand !== current.brand || !isDeepStrictEqual(input.tags, current.tags) || supplied.size !== current.variants.length
            || current.variants.some(row => !isDeepStrictEqual(supplied.get(row.id), row))) {
          conflict("CATALOG_STATUS_CONFLICT", "Archive the saved product without changing its details.");
        }
        await tx.query("UPDATE catalog_products SET status='ARCHIVED',version=$3 WHERE tenant_id=$1 AND id=$2", [tenantId, id, version]);
        await tx.query("UPDATE catalog_variants SET status='ARCHIVED' WHERE tenant_id=$1 AND product_id=$2", [tenantId, id]);
      } else {
        await this.constrainVariants(tx, tenantId, input, current);
        await this.validateDefinition(tx, tenantId, input);
        await tx.query("INSERT INTO catalog_products(tenant_id,id,category_id,name,description,brand,tags,status,version)"
          + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(tenant_id,id) DO UPDATE SET category_id=EXCLUDED.category_id,"
          + " name=EXCLUDED.name,description=EXCLUDED.description,brand=EXCLUDED.brand,tags=EXCLUDED.tags,status=EXCLUDED.status,version=EXCLUDED.version",
          [tenantId, id, input.categoryId, input.name, input.description, input.brand, input.tags, input.status, version]);
        await tx.query("INSERT INTO catalog_variants(tenant_id,id,product_id,normalized_sku,label,barcode,status,one_piece,attributes)"
          + ' SELECT $1,v.id,$2,v.sku,v.label,v.barcode,v.status,v."onePiece",v.attributes'
          + ' FROM jsonb_to_recordset($3::jsonb) AS v(id uuid,sku text,label text,barcode text,status text,"onePiece" boolean,attributes jsonb)'
          + " ON CONFLICT(tenant_id,id) DO UPDATE SET label=EXCLUDED.label,barcode=EXCLUDED.barcode,status=EXCLUDED.status,"
          + " one_piece=EXCLUDED.one_piece,attributes=EXCLUDED.attributes WHERE catalog_variants.product_id=EXCLUDED.product_id",
          [tenantId, id, JSON.stringify(input.variants)]);
      }
      await tx.query("INSERT INTO catalog_product_commands(tenant_id,membership_id,user_id,key,product_id,fingerprint,version,status,request_id)"
        + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", [tenantId, membershipId, userId, command.key, id, fingerprint, version, input.status, command.requestId]);
      return { id, version, status: input.status };
    });
  }
}
