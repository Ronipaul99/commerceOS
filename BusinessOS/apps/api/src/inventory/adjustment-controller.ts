import { Body,Controller,Get,HttpCode,Inject,Param,Post,Query,Req,Res } from "@nestjs/common";
import type { ServerResponse } from "node:http";
import { randomUUID } from "node:crypto";
import { responseHeaders,scope } from "../catalog-products/controller.js";
import { invalid,RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget,AllowBranchQueryTarget,RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { Adjustments } from "./adjustments.js";

function context(req:ContractRequest,res:ServerResponse,query=false){
  responseHeaders(res);
  if(!query && req.query && Object.keys(req.query).length)invalid("query");
  return scope(req);
}
@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/inventory")
export class AdjustmentController {
  constructor(@Inject(Adjustments) private readonly service:Adjustments){}

  @AllowBranchQueryTarget()
  @Get("adjustment-positions")
  positions(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.service.list(context(req,res,true),"positions",query);
  }

  @AllowBranchQueryTarget()
  @Get("adjustment-sources")
  sources(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.service.list(context(req,res,true),"sources",query);
  }

  @AllowBranchQueryTarget()
  @Get("adjustment-requests")
  requests(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.service.list(context(req,res,true),"requests",query);
  }

  @AllowBranchQueryTarget()
  @Get("quarantine")
  quarantine(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.service.list(context(req,res,true),"quarantine",query);
  }

  @AllowBranchQueryTarget()
  @Get("adjustment-journal")
  journal(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.service.list(context(req,res,true),"journal",query);
  }

  @Get("adjustment-requests/:id")
  async detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string){
    const {tag,result}=await this.service.detail(context(req,res),id);
    res.setHeader("ETag",tag);
    return result;
  }

  @Post("adjustment-requests")
  @AllowBranchBodyTarget()
  @RequireIdempotency()
  submit(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    return this.service.submit(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID());
  }

  @Post("adjustment-requests/:id/approve")
  @HttpCode(200)
  @RequireIdempotency()
  approve(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,@Body() body:unknown){
    return this.service.decide(context(req,res),id,"approve",body,req.idempotencyKey!,req.requestId??randomUUID(),req.headers["if-match"]);
  }

  @Post("adjustment-requests/:id/reject")
  @HttpCode(200)
  @RequireIdempotency()
  reject(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,@Body() body:unknown){
    return this.service.decide(context(req,res),id,"reject",body,req.idempotencyKey!,req.requestId??randomUUID(),req.headers["if-match"]);
  }

  @Post("adjustment-requests/:id/cancel")
  @HttpCode(200)
  @RequireIdempotency()
  cancel(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") id:string,@Body() body:unknown){
    return this.service.decide(context(req,res),id,"cancel",body,req.idempotencyKey!,req.requestId??randomUUID(),req.headers["if-match"]);
  }
}
