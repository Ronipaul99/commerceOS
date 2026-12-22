import {Body,Controller,Get,HttpCode,Inject,Param,Post,Query,Req,Res} from "@nestjs/common";
import type {ServerResponse} from "node:http";
import {randomUUID} from "node:crypto";
import {responseHeaders,scope} from "../catalog-products/controller.js";
import {invalid,RequireIdempotency} from "../http/contract.js";
import type {ContractRequest} from "../http/contract.js";
import {AllowBranchQueryTarget,RequireScope} from "../http/scoped.js";
import {CookieAuth} from "../security/http.js";
import {workspaceRead} from "../workspaces/service.js";
import {id} from "../customers/model.js";
import {SocialBookings} from "./service.js";

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/social-bookings")
export class BookingController {
  constructor(@Inject(SocialBookings) private readonly service:SocialBookings){}

  @Get()
  @AllowBranchQueryTarget()
  list(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    responseHeaders(res);
    return this.service.list(scope(req),query);
  }

  @Get(":id")
  async detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") target:string){
    if(Object.keys(req.query??{}).length)invalid("query");
    const result=await this.service.detail(scope(req),id(target));
    responseHeaders(res,result.version);
    return result;
  }

  private save(req:ContractRequest,res:ServerResponse,target:string,body:unknown,action:"REQUEST"|"CONVERT"|"CANCEL"){
    if(Object.keys(req.query??{}).length)invalid("query");
    responseHeaders(res);
    return this.service.command(scope(req),id(target),action,body,req.idempotencyKey!,req.headers["if-match"],req.requestId??randomUUID());
  }

  @Post(":id/payment-request")
  @RequireIdempotency()
  payment(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") target:string,@Body() body:unknown){
    return this.save(req,res,target,body,"REQUEST");
  }

  @Post(":id/convert")
  @RequireIdempotency()
  @HttpCode(200)
  convert(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") target:string,@Body() body:unknown){
    return this.save(req,res,target,body,"CONVERT");
  }

  @Post(":id/cancel")
  @RequireIdempotency()
  @HttpCode(200)
  cancel(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("id") target:string,@Body() body:unknown){
    return this.save(req,res,target,body,"CANCEL");
  }
}
