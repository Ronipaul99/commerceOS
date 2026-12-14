import { ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import { requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import { mac } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { categoryPaths, readTaxonomy, readValidation, validateValues } from "./model.js";
import type { Category, Taxonomy } from "./model.js";

export type CatalogTaxonomyPolicy = { entitled(tenantId: string): boolean };
type Scope = RequestContext["auth"];
type Owner = Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>;
type Command = { key: string; ifMatch: unknown; requestId: string };

export class CatalogTaxonomyService {
  constructor(private readonly identity: OwnerIdentity, private readonly workspace: WorkspaceService,
    private readonly policy: CatalogTaxonomyPolicy) {}

  private async scoped<T>(scope: Scope, action: (tx: Sql, owner: Owner) => Promise<T>) {
    if (!this.policy.entitled(scope.tenantId)) throw new NotFoundException();
    if (!await this.identity.limit("catalog-taxonomy:" + scope.tenantId + ":" + scope.principal.id, 120, 60)) {
      throw new HttpException({ code: "RATE_LIMITED", message: "Wait a moment before using the catalog again." }, 429);
    }
    try {
      return await this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL statement_timeout = '3000ms'");
        await tx.query("SET LOCAL lock_timeout = '2000ms'");
        const actor = await this.workspace.lockOnboarding(tx, scope);
        return action(tx, actor);
      });
    } catch (error) {
      const code = error instanceof Error && "code" in error ? error.code : undefined;
      if (typeof code === "string" && (/^08/.test(code)
          || ["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "55P03", "57014", "57P01", "40P01", "40001"].includes(code))) {
        throw new ServiceUnavailableException();
      }
      throw error;
    }
  }

  private async head(tx: Sql, tenantId: string) {
    const { rows } = await tx.query<{ revision: number; presets: Taxonomy["presets"] }>(
      "SELECT revision,presets FROM catalog_taxonomies WHERE tenant_id=$1", [tenantId]);
    return rows[0] ?? { revision: 1, presets: [] };
  }

  private async snapshot(tx: Sql, tenantId: string) {
    const head = await this.head(tx, tenantId);
    const { rows } = await tx.query<{ definition: Category }>(
      "SELECT definition FROM catalog_taxonomy_categories WHERE tenant_id=$1 ORDER BY tree_path", [tenantId]);
    return { ...head, categories: rows.map(row => row.definition) };
  }

  get(scope: Scope) {
    return this.scoped(scope, async (tx, owner) => ({ ...await this.snapshot(tx, owner.tenantId), canEdit: owner.elevated }));
  }

  export(scope: Scope) {
    return this.scoped(scope, (tx, owner) => this.snapshot(tx, owner.tenantId));
  }

  validate(scope: Scope, body: unknown) {
    return this.scoped(scope, async (tx, owner) => {
      const input = readValidation(body);
      const { revision } = await this.head(tx, owner.tenantId);
      requireCurrentVersion('"' + input.revision + '"', revision);
      const { rows: [category] } = await tx.query<{ definition: Category }>(
        "SELECT definition FROM catalog_taxonomy_categories WHERE tenant_id=$1 AND id=$2", [owner.tenantId, input.categoryId]);
      if (!category) throw new NotFoundException();
      const issues = validateValues(category.definition, input.values);
      return { revision, valid: issues.length === 0, issues };
    });
  }

  save(scope: Scope, command: Command, body: unknown) {
    return this.scoped(scope, async (tx, owner) => {
      if (!owner.elevated) throw new ForbiddenException();
      const { tenantId, membershipId, userId } = owner;
      const definition = readTaxonomy(body);
      const paths = categoryPaths(definition.categories);
      const fingerprint = mac(this.identity.keys.lookup, "catalog-taxonomy-publish",
        JSON.stringify([command.ifMatch, definition])).toString("hex");
      const { rows: [receipt] } = await tx.query<{ revision: number; fingerprint: string }>(
        "SELECT revision,fingerprint FROM catalog_taxonomy_commands WHERE tenant_id=$1 AND membership_id=$2 AND key=$3",
        [tenantId, membershipId, command.key]);
      if (receipt) {
        requireMatchingFingerprint(receipt.fingerprint, fingerprint);
        return { revision: receipt.revision };
      }
      const head = await this.head(tx, tenantId);
      requireCurrentVersion(command.ifMatch, head.revision);
      const { rows: existing } = await tx.query<{ id: string }>(
        "SELECT id FROM catalog_taxonomy_categories WHERE tenant_id=$1", [tenantId]);
      const ids = new Set(definition.categories.map(category => category.id));
      if (existing.some(row => !ids.has(row.id))) {
        throw new HttpException({ code: "VALIDATION_FAILED", message: "Keep existing categories when publishing changes.", details: { field: "categories" } }, 422);
      }
      const revision = head.revision + 1;
      await tx.query("INSERT INTO catalog_taxonomies(tenant_id,revision,presets) VALUES ($1,$2,$3::jsonb)"
        + " ON CONFLICT (tenant_id) DO UPDATE SET revision=EXCLUDED.revision,presets=EXCLUDED.presets",
      [tenantId, revision, JSON.stringify(definition.presets)]);
      await tx.query(
        "INSERT INTO catalog_taxonomy_categories(tenant_id,id,parent_id,slug,tree_path,definition)"
        + " SELECT $1,item.id,item.parent_id,item.slug,item.tree_path,item.definition"
        + " FROM jsonb_to_recordset($2::jsonb) AS item(id uuid,parent_id uuid,slug text,tree_path text,definition jsonb)"
        + " ON CONFLICT (tenant_id,id) DO UPDATE SET parent_id=EXCLUDED.parent_id,slug=EXCLUDED.slug,"
        + " tree_path=EXCLUDED.tree_path,definition=EXCLUDED.definition",
        [tenantId, JSON.stringify(paths.map(({ category, path }) => ({
          id: category.id, parent_id: category.parentId, slug: category.slug, tree_path: path, definition: category,
        })))]);
      await tx.query("INSERT INTO catalog_taxonomy_commands(tenant_id,membership_id,user_id,key,fingerprint,revision,request_id)"
        + " VALUES ($1,$2,$3,$4,$5,$6,$7)", [tenantId, membershipId, userId, command.key, fingerprint, revision, command.requestId]);
      return { revision };
    });
  }
}
