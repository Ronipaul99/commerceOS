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
import { Enquiries } from "./service.js";

function context(req:ContractRequest,res:ServerResponse,filters=false){
  responseHeaders(res);
  if(!filters && Object.keys(req.query??{}).length)invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/enquiries")
export class EnquiryController{
  constructor(@Inject(Enquiries) private readonly service:Enquiries){}

  @Get("options")
  options(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse){
    return this.service.options(context(req,res));
  }

  @Get()
  @AllowBranchQueryTarget()
  list(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.service.list(context(req,res,true),query);
  }

  @Get(":enquiryId")
  async detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
      @Param("enquiryId") target:string,@Query() query:Record<string,unknown>){
    const result=await this.service.detail(context(req,res,true),id(target),query);
    responseHeaders(res,result.summary.version);
    return result;
  }

  @Post()
  @AllowBranchBodyTarget()
  @RequireIdempotency()
  create(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    if(req.headers["if-match"]!==undefined)invalid("If-Match");
    return this.service.save(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID());
  }

  @Post(":enquiryId/activities")
  @RequireIdempotency()
  activities(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
      @Param("enquiryId") target:string,@Body() body:unknown){
    return this.service.save(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID(),
      {target:id(target),route:"activities",match:req.headers["if-match"]});
  }

  @Post(":enquiryId/followups")
  @RequireIdempotency()
  followups(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,
      @Param("enquiryId") target:string,@Body() body:unknown){
    return this.service.save(context(req,res),body,req.idempotencyKey!,req.requestId??randomUUID(),
      {target:id(target),route:"followups",match:req.headers["if-match"]});
  }
}
