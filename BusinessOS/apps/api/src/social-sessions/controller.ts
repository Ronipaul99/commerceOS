import { Body,Controller,Get,Inject,Param,Post,Query,Req,Res } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { responseHeaders, scope } from "../catalog-products/controller.js";
import { invalid,RequireIdempotency } from "../http/contract.js";
import type { ContractRequest } from "../http/contract.js";
import { AllowBranchBodyTarget,AllowBranchQueryTarget,RequireScope } from "../http/scoped.js";
import { CookieAuth } from "../security/http.js";
import { workspaceRead } from "../workspaces/service.js";
import { id } from "../customers/model.js";
import { SocialSessions } from "./service.js";

function context(req:ContractRequest,res:ServerResponse,filters=false){
  responseHeaders(res);
  if(!filters && Object.keys(req.query??{}).length)invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/social-sessions")
export class SocialSessionController{
  constructor(@Inject(SocialSessions) private readonly service:SocialSessions){}

  @Get("options")
  @AllowBranchQueryTarget()
  options(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse){
    return this.service.options(context(req,res,true),req.query??{});
  }

  @Get()
  @AllowBranchQueryTarget()
  list(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.service.list(context(req,res,true),query);
  }

  @Get(":sessionId")
  async detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
      @Param("sessionId") target:string,@Query() query:Record<string,unknown>){
    const result=await this.service.detail(context(req,res,true),id(target),query);
    responseHeaders(res,result.summary.version);
    return result;
  }

  @Post()
  @AllowBranchBodyTarget()
  @RequireIdempotency()
  create(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    if(req.headers["if-match"]!==undefined)invalid("If-Match");
    return this.service.save(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID(),"START");
  }

  @Post(":sessionId/queue")
  @RequireIdempotency()
  queue(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
      @Param("sessionId") target:string,@Body() body:unknown){
    return this.service.save(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID(),
      "QUEUE",id(target),req.headers["if-match"]);
  }

  @Post(":sessionId/bookings")
  @RequireIdempotency()
  bookings(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
      @Param("sessionId") target:string,@Body() body:unknown){
    return this.service.save(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID(),
      "HOLD",id(target),req.headers["if-match"]);
  }

  @Post(":sessionId/close")
  @RequireIdempotency()
  close(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
      @Param("sessionId") target:string,@Body() body:unknown){
    return this.service.save(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID(),
      "CLOSE",id(target),req.headers["if-match"]);
  }
}
