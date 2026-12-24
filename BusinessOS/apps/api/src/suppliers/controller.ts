import { Body, Controller, Get, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchQueryTarget, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { id } from "./model.js";
import { Suppliers } from "./service.js";

function context(req: ContractRequest, res: ServerResponse, filters = false) {
  responseHeaders(res);
  if (!filters && Object.keys(req.query ?? {}).length) invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/suppliers")
export class SupplierController {
  constructor(@Inject(Suppliers) private readonly service: Suppliers) {}

  @Get("options")
  options(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse) {
    return this.service.options(context(req,res));
  }

  @Get()
  @AllowBranchQueryTarget()
  list(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Query() query: Record<string,unknown>) {
    return this.service.list(context(req,res,true),query,"directory");
  }

  @Get("lookup")
  @AllowBranchQueryTarget()
  lookup(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Query() query: Record<string,unknown>) {
    return this.service.list(context(req,res,true),query,"lookup");
  }

  @Get("export")
  @AllowBranchQueryTarget()
  async export(@Req() req: ContractRequest, @Res() res: ServerResponse, @Query() query: Record<string,unknown>) {
    const content = await this.service.export(context(req,res,true),query);
    res.setHeader("Content-Type","text/csv; charset=utf-8");
    res.setHeader("Content-Disposition",'attachment; filename="suppliers.csv"');
    res.end(content);
  }

  @Get(":supplierId")
  async detail(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Param("supplierId") supplier: string) {
    const result = await this.service.detail(context(req,res),id(supplier));
    responseHeaders(res,result.version);
    return result;
  }

  @Post()
  @RequireIdempotency()
  create(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Body() body: unknown) {
    return this.save(req,res,body);
  }

  @Put(":supplierId")
  @RequireIdempotency()
  update(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Body() body: unknown,
    @Param("supplierId") supplier: string) {
    return this.save(req,res,body,id(supplier));
  }

  private async save(req: ContractRequest, res: ServerResponse, body: unknown, supplier?: string) {
    const result = await this.service.write(context(req,res),body,req.idempotencyKey!,req.requestId ?? randomUUID(),
      supplier,req.headers["if-match"]);
    responseHeaders(res,result.version);
    return result;
  }
}
