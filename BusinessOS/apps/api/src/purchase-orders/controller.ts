import { Body, Controller, Get, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { PurchaseOrders } from "./service.js";
import { id } from "./model.js";
import type { Action } from "./model.js";

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/purchase-orders")
export class PurchaseController {
  constructor(@Inject(PurchaseOrders) private readonly orders:PurchaseOrders) {}

  @Get("options")
  options(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>) {
    responseHeaders(res);
    return this.orders.options(scope(req),query);
  }

  @Get()
  list(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>) {
    responseHeaders(res);
    return this.orders.list(scope(req),query);
  }

  @Get(":orderId")
  async detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("orderId") order:string,
    @Query() query:Record<string,unknown>) {
    responseHeaders(res);
    const result=await this.orders.detail(scope(req),id(order),query);
    responseHeaders(res,result.version);
    return result;
  }

  @Post()
  @AllowBranchBodyTarget()
  @RequireIdempotency()
  create(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown) {
    return this.save(req,res,"CREATE",body);
  }

  @Post(":orderId/approve")
  @RequireIdempotency()
  approve(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,
    @Param("orderId") order:string) {
    return this.save(req,res,"APPROVE",body,id(order));
  }

  @Post(":orderId/revise")
  @AllowBranchBodyTarget()
  @RequireIdempotency()
  revise(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,
    @Param("orderId") order:string) {
    return this.save(req,res,"REVISE",body,id(order));
  }

  @Post(":orderId/close")
  @RequireIdempotency()
  close(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,
    @Param("orderId") order:string) {
    return this.save(req,res,"CLOSE",body,id(order));
  }

  @Post(":orderId/cancel")
  @RequireIdempotency()
  cancel(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown,
    @Param("orderId") order:string) {
    return this.save(req,res,"CANCEL",body,id(order));
  }

  private async save(req:ContractRequest,res:ServerResponse,action:Action,body:unknown,order?:string) {
    responseHeaders(res);
    if (Object.keys(req.query??{}).length) invalid("query");
    const result=await this.orders.command(scope(req),action,body,req.idempotencyKey!,req.requestId??randomUUID(),
      order,req.headers["if-match"]);
    responseHeaders(res,result.version);
    return result;
  }
}
