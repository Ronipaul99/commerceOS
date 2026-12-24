import { Body, Controller, Get, HttpCode, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { id } from "./model.js";
import { Customers } from "./service.js";

function context(req: ContractRequest, res: ServerResponse, filters = false) {
  responseHeaders(res);
  if (!filters && Object.keys(req.query ?? {}).length) invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/customers")
export class CustomerController {
  constructor(@Inject(Customers) private readonly service: Customers) {}

  @Get(":customerId/duplicates")
  duplicates(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
    @Param("customerId") customer:string,@Query() query:Record<string,unknown>) {
    return this.service.review(context(req,res,true),review=>review.candidates(id(customer),query));
  }

  @Get(":customerId/timeline")
  timeline(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
    @Param("customerId") customer:string,@Query() query:Record<string,unknown>) {
    return this.service.review(context(req,res,true),review=>review.timeline(id(customer),query));
  }

  @Post("merge/preview")
  @HttpCode(200)
  preview(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown) {
    return this.service.review(context(req,res),review=>review.preview(body));
  }

  @Post("merge")
  @RequireIdempotency()
  confirm(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown) {
    return this.service.review(context(req,res),review=>review.confirm(body,req.idempotencyKey!,req.requestId??randomUUID()));
  }

  @Get("options")
  options(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse) {
    return this.service.options(context(req,res));
  }

  @Post("search")
  @HttpCode(200)
  @AllowBranchBodyTarget()
  search(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Body() body: unknown) {
    return this.service.search(context(req,res),body);
  }

  @Post("selection")
  @HttpCode(200)
  @AllowBranchBodyTarget()
  selection(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Body() body: unknown) {
    return this.service.selection(context(req,res),body);
  }

  @Get(":customerId/history")
  history(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse,
    @Param("customerId") customer:string, @Query() query:Record<string,unknown>) {
    return this.service.history(context(req,res,true),id(customer),query);
  }

  @Post(":customerId/reveal")
  @HttpCode(200)
  reveal(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse,
    @Param("customerId") customer:string, @Body() body:unknown) {
    return this.service.privateView(context(req,res),id(customer),"REVEAL",req.requestId??randomUUID(),body);
  }

  @Post(":customerId/export")
  @HttpCode(200)
  export(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse,
    @Param("customerId") customer:string, @Body() body:unknown) {
    return this.service.privateView(context(req,res),id(customer),"EXPORT",req.requestId??randomUUID(),body);
  }

  @Get(":customerId")
  async detail(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Param("customerId") customer: string) {
    const result = await this.service.detail(context(req,res),id(customer));
    responseHeaders(res,result.version);
    return result;
  }

  @Post()
  @RequireIdempotency()
  @AllowBranchBodyTarget()
  create(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Body() body: unknown) {
    return this.save(req,res,body);
  }

  @Put(":customerId")
  @RequireIdempotency()
  @AllowBranchBodyTarget()
  update(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Body() body: unknown,
    @Param("customerId") customer: string) {
    return this.save(req,res,body,id(customer));
  }

  private async save(req: ContractRequest, res: ServerResponse, body: unknown, customer?: string) {
    const result = await this.service.write(context(req,res),body,req.idempotencyKey!,req.requestId ?? randomUUID(),
      customer,req.headers["if-match"]);
    responseHeaders(res,result.version);
    return result;
  }
}
