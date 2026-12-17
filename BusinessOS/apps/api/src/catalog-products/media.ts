import { ForbiddenException, NotFoundException } from "@nestjs/common";
import type { RequestContext } from "@businessos/execution-context";
import { randomUUID } from "node:crypto";
import { requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import { equal, mac } from "../owner-auth/crypto.js";
import type { Sql } from "../owner-auth/types.js";
import { arrangement, hash, intent, maxImages, ProductImages } from "./images.js";
import type { MediaPolicy } from "./images.js";
import { conflict, reject } from "./model.js";
import type { CatalogProductsService } from "./service.js";

type Auth = RequestContext["auth"];
type Command = { key: string; requestId: string; ifMatch?: unknown };
type Album = { version: number; status: string };
type Upload = { media_type: string; size_bytes: number; sha256: string; position: number | null; expired: boolean };
type Entry = { id: string; alt: string };

async function entries(tx: Sql, tenant: string, product: string) {
  return (await tx.query<Entry>("SELECT id,alt FROM catalog_product_media WHERE tenant_id=$1 AND product_id=$2"
    + " AND position IS NOT NULL ORDER BY position", [tenant, product])).rows;
}

export class CatalogMediaService {
  private readonly images: ProductImages;

  constructor(private readonly products: CatalogProductsService, private readonly policy: MediaPolicy) {
    this.images = new ProductImages(policy);
  }

  private access<T>(auth: Auth, product: string, write: boolean, action: (tx: Sql, album: Album) => Promise<T>) {
    if (!this.policy.entitled(auth.tenantId)) throw new NotFoundException();
    return this.products.scoped(auth, async (tx, owner) => {
      if (write && !owner.elevated) throw new ForbiddenException();
      const { rows: [album] } = await tx.query<Album>(
        "SELECT media_version AS version,status FROM catalog_products WHERE tenant_id=$1 AND id=$2" + (write ? " FOR UPDATE" : ""),
        [owner.tenantId, product]);
      if (!album) throw new NotFoundException();
      if (write && album.status === "ARCHIVED") conflict("CATALOG_ARCHIVED", "Archived products are read-only.");
      return action(tx, album);
    });
  }

  private signature(auth: Auth, product: string, id: string, expires: string) {
    return mac(this.policy.signingKey, "catalog-image-read", auth.tenantId, auth.membershipId!, auth.principal.id,
      auth.revision, product, id, expires).toString("base64url");
  }

  list(auth: Auth, product: string) {
    return this.access(auth, product, false, async (tx, { version }) => {
      const expires = String(Date.now() + 60_000);
      const images = await entries(tx, auth.tenantId, product);
      return { version, items: images.map(({ id, alt }) => ({
        id, alt, grant: expires + "." + this.signature(auth, product, id, expires),
      })) };
    });
  }

  async download(auth: Auth, product: string, id: string, grant: unknown) {
    const expires = typeof grant === "string" ? grant.slice(0, 13) : "";
    if (typeof grant !== "string" || !/^[0-9]{13}$/.test(expires) || Number(expires) <= Date.now()
      || !equal(Buffer.from(grant), Buffer.from(expires + "." + this.signature(auth, product, id, expires)))) {
      throw new NotFoundException();
    }
    const digest = await this.access(auth, product, false, async tx => {
      const { rows: [row] } = await tx.query<{ output_digest: string }>(
        "SELECT output_digest FROM catalog_product_media WHERE tenant_id=$1 AND product_id=$2 AND id=$3 AND position IS NOT NULL",
        [auth.tenantId, product, id]);
      if (!row) throw new NotFoundException();
      return row.output_digest;
    });
    return this.images.read([auth.tenantId, product, id].join("/"), digest);
  }

  private command<T extends object>(auth: Auth, product: string, command: Command, input: unknown,
    apply: (tx: Sql, album: Album) => Promise<T>) {
    return this.access(auth, product, true, async (tx, album) => {
      const fingerprint = hash(Buffer.from(JSON.stringify([product, command.ifMatch, input])));
      const args = [auth.tenantId, auth.membershipId, command.key];
      const { rows: [prior] } = await tx.query<{ fingerprint: string; receipt: T }>(
        "SELECT fingerprint,receipt FROM catalog_media_commands WHERE tenant_id=$1 AND membership_id=$2 AND key=$3", args);
      if (prior) {
        requireMatchingFingerprint(prior.fingerprint, fingerprint);
        return prior.receipt;
      }
      const receipt = await apply(tx, album);
      await tx.query("INSERT INTO catalog_media_commands(tenant_id,membership_id,key,user_id,product_id,fingerprint,receipt,request_id)"
        + " VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [...args, auth.principal.id, product, fingerprint, receipt, command.requestId]);
      return receipt;
    });
  }

  create(auth: Auth, product: string, command: Command, body: unknown) {
    const input = intent(body);
    return this.command(auth, product, command, input, async tx => {
      if ((await entries(tx, auth.tenantId, product)).length >= maxImages) reject("file", "This gallery is full.");
      const id = randomUUID();
      await tx.query("INSERT INTO catalog_product_media(tenant_id,product_id,id,membership_id,user_id,media_type,size_bytes,sha256,alt)"
        + " VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", [auth.tenantId, product, id, auth.membershipId, auth.principal.id,
        input.mediaType, input.sizeBytes, input.sha256, input.alt]);
      return { id };
    });
  }

  async upload(auth: Auth, product: string, id: string, receive: (size: number) => Promise<Buffer>) {
    const args = [auth.tenantId, product, id, auth.membershipId];
    async function lookup(tx: Sql) {
      const { rows: [row] } = await tx.query<Upload>("SELECT media_type,size_bytes,sha256,position,"
        + " created_at <= clock_timestamp() - interval '10 minutes' AS expired FROM catalog_product_media"
        + " WHERE tenant_id=$1 AND product_id=$2 AND id=$3 AND membership_id=$4", args);
      if (!row) throw new NotFoundException();
      if (row.expired && !row.position) reject("file", "Upload expired. Select the image again.");
      return row;
    }
    const row = await this.access(auth, product, true, lookup);
    const bytes = await receive(row.size_bytes);
    if (hash(bytes) !== row.sha256) reject("file", "The selected file changed. Select it again.");
    if (row.position) return { id };

    const digest = await this.images.prepare(args.slice(0, 3).join("/"), bytes, row.media_type);
    return this.access(auth, product, true, async tx => {
      if ((await lookup(tx)).position) return { id };
      const count = (await entries(tx, auth.tenantId, product)).length;
      if (count >= maxImages) reject("file", "This gallery is full.");
      await tx.query("UPDATE catalog_product_media SET position=$5,output_digest=$6,published_at=now()"
        + " WHERE tenant_id=$1 AND product_id=$2 AND id=$3 AND membership_id=$4", [...args, count + 1, digest]);
      await tx.query("UPDATE catalog_products SET media_version=media_version+1 WHERE tenant_id=$1 AND id=$2", [auth.tenantId, product]);
      return { id };
    });
  }

  arrange(auth: Auth, product: string, command: Command, body: unknown) {
    const items = arrangement(body);
    return this.command(auth, product, command, items, async (tx, album) => {
      requireCurrentVersion(command.ifMatch, album.version);
      const ids = new Set((await entries(tx, auth.tenantId, product)).map(item => item.id));
      if (ids.size !== items.length || items.some(item => !ids.has(item.id))) reject("items", "Include each saved image exactly once.");
      await tx.query("SET CONSTRAINTS catalog_media_position DEFERRED");
      await tx.query("UPDATE catalog_product_media AS m SET position=v.position,alt=v.alt"
        + " FROM jsonb_to_recordset($3::jsonb) AS v(id uuid,position int,alt text)"
        + " WHERE m.tenant_id=$1 AND m.product_id=$2 AND m.id=v.id",
        [auth.tenantId, product, JSON.stringify(items.map((item, i) => ({ ...item, position: i + 1 })))]);
      await tx.query("UPDATE catalog_products SET media_version=media_version+1 WHERE tenant_id=$1 AND id=$2", [auth.tenantId, product]);
      return { version: album.version + 1 };
    });
  }
}
