import { ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { RequestContext } from "@businessos/execution-context";
import { invalid, requireCurrentVersion, requireMatchingFingerprint } from "../http/contract.js";
import { mac, seal, unseal } from "../owner-auth/crypto.js";
import type { OwnerIdentity } from "../owner-auth/service.js";
import type { Sql } from "../owner-auth/types.js";
import type { WorkspaceService } from "../workspaces/service.js";
import { conflict, csv, filters, id, nameKey, parseSupplier } from "./model.js";
import type { PrivateFields, Summary } from "./model.js";

type Auth = RequestContext["auth"];
type Owner = Awaited<ReturnType<WorkspaceService["lockOnboarding"]>>;
type Receipt = Pick<Summary,"id" | "version" | "status">;
type Filter = ReturnType<typeof filters>;
const summary = `s.id,s.code,s.name,s.status,s.version,s.lead_time_days AS "leadTimeDays",s.payment_terms AS "paymentTerms",
  ARRAY(SELECT l.branch_id FROM supplier_branches l WHERE l.tenant_id=s.tenant_id AND l.supplier_id=s.id
    ORDER BY l.branch_id) AS "branchIds"`;

export class Suppliers {
  constructor(private readonly identity: OwnerIdentity, private readonly workspace: WorkspaceService,
    private readonly enabled: (tenant: string) => boolean) {}

  private async scoped<T>(auth: Auth, sensitive: boolean, action: (tx: Sql, owner: Owner) => Promise<T>) {
    if (!this.enabled(auth.tenantId)) throw new NotFoundException();
    if (!await this.identity.limit("suppliers:" + auth.tenantId + ":" + auth.principal.id,120,60)) {
      throw new HttpException("Too many requests",429);
    }
    try {
      return await this.identity.db.transaction(async tx => {
        await tx.query("SET LOCAL lock_timeout='2s'");
        await tx.query("SET LOCAL statement_timeout='3s'");
        await tx.query("SET LOCAL transaction_timeout='5s'");
        const owner = await this.workspace.lockOnboarding(tx,auth);
        if (owner.tenantStatus !== "ACTIVE" || (sensitive && !owner.elevated)) throw new ForbiddenException();
        return action(tx,owner);
      });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      if (code && /^(08|55P03|57014|57P01|40P01|40001|25P04|ECONN|ETIMEDOUT)/.test(code)) throw new ServiceUnavailableException();
      throw error;
    }
  }

  options(auth: Auth) {
    return this.scoped(auth,false,async (tx,owner) => {
      const { rows } = await tx.query<{id:string; name:string; code:string}>(
        "SELECT id,name,code FROM branches WHERE tenant_id=$1 AND status='ACTIVE' ORDER BY name,id",[owner.tenantId]);
      return { branches: rows, canManage: owner.elevated };
    });
  }

  private async branches(tx: Sql, tenant: string, ids: string[]) {
    const result = await tx.query("SELECT id FROM branches WHERE tenant_id=$1 AND status='ACTIVE' AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE",
      [tenant,ids]);
    if (result.rows.length !== ids.length) throw new NotFoundException();
  }

  private async rows(tx: Sql, tenant: string, f: Filter, after: string | null, limit: number) {
    if (f.branchId) await this.branches(tx,tenant,[f.branchId]);
    return (await tx.query<Summary>(`SELECT ${summary} FROM suppliers s
      WHERE s.tenant_id=$1 AND ($2::text IS NULL OR s.status=$2)
      AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM supplier_branches b
        WHERE b.tenant_id=s.tenant_id AND b.supplier_id=s.id AND b.branch_id=$3))
      AND ($4='' OR strpos(s.name_key,$4)>0 OR strpos(lower(s.code),$4)>0)
      AND ($5::uuid IS NULL OR s.id>$5) ORDER BY s.id LIMIT $6`,
    [tenant,f.status,f.branchId,f.q,after,limit])).rows;
  }

  list(auth: Auth, query: Record<string,unknown>, mode: "directory" | "lookup") {
    return this.scoped(auth,false,async (tx,owner) => {
      const f = filters(query,mode);
      const encode = (after: string) => after + "_" + mac(this.identity.keys.lookup,"supplier-page",owner.tenantId,
        owner.membershipId,auth.revision,mode,JSON.stringify([f.branchId,f.status,f.q,f.limit,after])).toString("hex");
      const after = f.cursor ? id(f.cursor.slice(0,36)) : null;
      if (after && encode(after) !== f.cursor) invalid("cursor");
      const rows = await this.rows(tx,owner.tenantId,f,after,f.limit+1);
      const items = rows.slice(0,f.limit);
      return { items, nextCursor: rows.length > f.limit ? encode(items.at(-1)!.id) : null };
    });
  }

  export(auth: Auth, query: Record<string,unknown>) {
    return this.scoped(auth,true,async (tx,owner) => {
      const rows = await this.rows(tx,owner.tenantId,filters(query,"export"),null,2001);
      if (rows.length > 2000) conflict("SUPPLIER_EXPORT_LIMIT","Narrow the filters to 2,000 suppliers or fewer.");
      return csv(rows);
    });
  }

  detail(auth: Auth, supplier: string) {
    return this.scoped(auth,true,async (tx,owner) => {
      const row = (await tx.query<Summary & { private_data: Buffer }>(
        `SELECT ${summary},s.private_data FROM suppliers s WHERE s.tenant_id=$1 AND s.id=$2`,[owner.tenantId,supplier])).rows[0];
      if (!row) throw new NotFoundException();
      const { private_data, ...fields } = row;
      return { ...fields, ...unseal<PrivateFields>(this.identity.keys.sealing,"supplier:"+owner.tenantId+":"+supplier,private_data) };
    });
  }

  write(auth: Auth, input: unknown, key: string, requestId: string, supplier?: string, ifMatch?: unknown) {
    return this.scoped(auth,true,async (tx,owner) => {
      const { tenantId: tenant, membershipId: member, userId } = owner;
      const body = parseSupplier(input);
      const fingerprint = mac(this.identity.keys.lookup,"supplier-write",tenant,member,
        JSON.stringify([supplier,ifMatch,body])).toString("hex");
      // lockOnboarding holds the tenant row through commit, including concurrent creates without a supplier row.
      const replay = (await tx.query<Receipt & {fingerprint:string}>(
        "SELECT fingerprint,supplier_id AS id,version,status FROM supplier_events WHERE tenant_id=$1 AND member_id=$2 AND command_key=$3",
        [tenant,member,key])).rows[0];
      if (replay) {
        requireMatchingFingerprint(replay.fingerprint,fingerprint);
        return { id: replay.id, version: replay.version, status: replay.status };
      }
      const current = supplier && (await tx.query<{version:number;name_key:string}>(
        "SELECT version,name_key FROM suppliers WHERE tenant_id=$1 AND id=$2 FOR UPDATE",[tenant,supplier])).rows[0];
      if (supplier && !current) throw new NotFoundException();
      if (current) requireCurrentVersion(ifMatch,current.version);
      if (!supplier && (ifMatch !== undefined || body.status !== "ACTIVE")) invalid("create");
      await this.branches(tx,tenant,body.branchIds);
      const normalized = nameKey(body.name);
      const target = supplier ?? randomUUID();
      if ((await tx.query("SELECT id FROM suppliers WHERE tenant_id=$1 AND code=$2 AND id<>$3",[tenant,body.code,target])).rows.length) {
        conflict("SUPPLIER_CODE_CONFLICT","This supplier code is already in use. Choose another code.");
      }
      if (!body.confirmDuplicate && (!current || current.name_key !== normalized) &&
        (await tx.query("SELECT id FROM suppliers WHERE tenant_id=$1 AND name_key=$2 AND id<>$3 LIMIT 1",[tenant,normalized,target])).rows.length) {
        conflict("SUPPLIER_DUPLICATE","A supplier with this name already exists. Review it before saving a separate record.");
      }
      const version = current ? current.version + 1 : 1;
      const args = [tenant,target,body.code,body.name,normalized,body.status,version,body.paymentTerms,body.leadTimeDays,
        seal(this.identity.keys.sealing,"supplier:"+tenant+":"+target,body.privateFields)];
      if (current) {
        await tx.query(`UPDATE suppliers SET code=$3,name=$4,name_key=$5,status=$6,version=$7,payment_terms=$8,
          lead_time_days=$9,private_data=$10 WHERE tenant_id=$1 AND id=$2`,args);
        await tx.query("DELETE FROM supplier_branches WHERE tenant_id=$1 AND supplier_id=$2",[tenant,target]);
      } else {
        await tx.query(`INSERT INTO suppliers(tenant_id,id,code,name,name_key,status,version,payment_terms,lead_time_days,private_data)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,args);
      }
      await tx.query("INSERT INTO supplier_branches(tenant_id,supplier_id,branch_id) SELECT $1,$2,unnest($3::uuid[])",
        [tenant,target,body.branchIds]);
      await tx.query(`INSERT INTO supplier_events(tenant_id,member_id,user_id,command_key,fingerprint,request_id,supplier_id,version,status)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,[tenant,member,userId,key,fingerprint,requestId,target,version,body.status]);
      return { id: target, version, status: body.status };
    });
  }
}
