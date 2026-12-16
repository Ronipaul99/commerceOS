import { Body, Controller, Get, HttpCode, Inject, Param, Post, Query, Req, Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid, RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchQueryTarget, RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { Reservations } from "./reservations.js";

function context(req: ContractRequest, res: ServerResponse, query=false) {
  responseHeaders(res);
  if (!query && req.query && Object.keys(req.query).length) invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/inventory")
export class ReservationController {
  constructor(@Inject(Reservations) private readonly service: Reservations) {}

  @Get("availability")
  available(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Query() query: Record<string,unknown>) {
    return this.service.list(context(req,res,true),query,false);
  }

  @AllowBranchQueryTarget()
  @Get("reservations")
  list(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Query() query: Record<string,unknown>) {
    return this.service.list(context(req,res,true),query,true);
  }

  @Get("reservations/:id")
  get(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Param("id") id: string) {
    return this.service.get(context(req,res),id);
  }

  @Post("reservations")
  @RequireIdempotency()
  hold(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse, @Body() body: unknown) {
    return this.service.hold(context(req,res),body,req.idempotencyKey!,req.requestId ?? randomUUID());
  }

  @Post("reservations/:id/release")
  @HttpCode(200)
  @RequireIdempotency()
  release(@Req() req: ContractRequest, @Res({passthrough:true}) res: ServerResponse,
    @Param("id") id: string, @Body() body: unknown) {
    return this.service.release(context(req,res),id,body,req.idempotencyKey!,req.requestId ?? randomUUID());
  }
}
