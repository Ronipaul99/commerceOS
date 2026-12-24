import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, AllowBranchQueryTarget, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { StockCounts } from "./stock-counts.js";

function context(req:ContractRequest,res:ServerResponse,query=false) {
  responseHeaders(res);
  if(!query && req.query && Object.keys(req.query).length) invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/inventory")
export class CountController {
  constructor(@Inject(StockCounts) private readonly service:StockCounts) {}

  @AllowBranchQueryTarget()
  @Get("count-options")
  options(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>) {
    return this.service.options(context(req,res,true),query);
  }

  @AllowBranchQueryTarget()
  @Get("counts")
  list(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>) {
    return this.service.list(context(req,res,true),query);
  }

  @Get("counts/:id/lookup/barcode")
  lookupBarcode(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
    @Param("id") id:string,@Query() query:Record<string,unknown>) {
    return this.service.lookupBarcode(context(req,res,true),id,query);
  }

  @Get("counts/:id")
  async detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string) {
    const {tag,result}=await this.service.detail(context(req,res),id);
    if(tag) res.setHeader("ETag",tag);
    return result;
  }

  @AllowBranchBodyTarget()
  @RequireIdempotency()
  @Post("counts")
  create(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown) {
    return this.service.create(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID());
  }

  @RequireIdempotency()
  @Put("counts/:id/lines/:lineId")
  save(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,
    @Param("lineId") line:string,@Body() body:unknown) {
    return this.service.change(context(req,res),id,"SAVE",body,req.idempotencyKey!,req.requestId??randomUUID(),undefined,line);
  }

  @RequireIdempotency()
  @HttpCode(200)
  @Post("counts/:id/submit")
  submit(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,@Body() body:unknown) {
    return this.service.change(context(req,res),id,"SUBMIT",body,req.idempotencyKey!,req.requestId??randomUUID());
  }

  @RequireIdempotency()
  @HttpCode(200)
  @Post("counts/:id/recount")
  recount(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,@Body() body:unknown) {
    return this.service.change(context(req,res),id,"RECOUNT",body,req.idempotencyKey!,req.requestId??randomUUID());
  }

  @RequireIdempotency()
  @HttpCode(200)
  @Post("counts/:id/approve")
  approve(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,@Body() body:unknown) {
    return this.service.change(context(req,res),id,"POST",body,req.idempotencyKey!,req.requestId??randomUUID(),req.headers["if-match"]);
  }

  @RequireIdempotency()
  @HttpCode(200)
  @Post("counts/:id/cancel")
  cancel(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,@Body() body:unknown) {
    return this.service.change(context(req,res),id,"CANCEL",body,req.idempotencyKey!,req.requestId??randomUUID());
  }

}
