import { Body, Controller, Get, HttpCode, Inject, Post, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget, AllowBranchQueryTarget, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { StockMonitor } from "./stock-monitor.js";

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/inventory")
export class MonitorController {
  constructor(@Inject(StockMonitor) private readonly inventory: StockMonitor) {}


  @Get("stock-monitor-locations")
  locations(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse){
    responseHeaders(res);
    if(Object.keys(req.query??{}).length) invalid("query");
    return this.inventory.locations(scope(req));
  }

  @AllowBranchQueryTarget()
  @Get("stock-monitor")
  list(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    responseHeaders(res);
    return this.inventory.list(scope(req),query);
  }

  @AllowBranchBodyTarget()
  @Post("stock-thresholds")
  @HttpCode(200)
  @RequireIdempotency()
  thresholds(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    responseHeaders(res);
    if(Object.keys(req.query??{}).length) invalid("query");
    return this.inventory.write(scope(req),body,false,req.idempotencyKey!,req.requestId??randomUUID());
  }

  @AllowBranchBodyTarget()
  @Post("stock-investigations")
  @HttpCode(200)
  @RequireIdempotency()
  investigations(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    responseHeaders(res);
    if(Object.keys(req.query??{}).length) invalid("query");
    return this.inventory.write(scope(req),body,true,req.idempotencyKey!,req.requestId??randomUUID());
  }
}
