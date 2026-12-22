import {HttpCode,Body,Controller,Get,Inject,Param,Post,Query,Req,Res} from "@nestjs/common";
import type {ServerResponse} from "node:http";
import {randomUUID} from "node:crypto";
import {responseHeaders,scope} from "../catalog-products/controller.js";
import {invalid,RequireIdempotency} from "../http/contract.js";
import type {ContractRequest} from "../http/contract.js";
import {RequireScope} from "../http/scoped.js";
import {CookieAuth} from "../security/http.js";
import {workspaceRead} from "../workspaces/service.js";
import {SupplierBills} from "./service.js";


function context(req:ContractRequest,res:ServerResponse,list=false) {
  responseHeaders(res);
  if(!list && Object.keys(req.query??{}).length) invalid("query");
  return scope(req);
}

@CookieAuth()
@RequireScope(workspaceRead)
@Controller("api/v1/supplier-bills")
export class BillController {
  constructor(@Inject(SupplierBills) private readonly bills:SupplierBills){}

  @Get("receipts")
  orders(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.bills.list(context(req,res,true),query,true);
  }

  @Get("receipts/:receiptId")
  async order(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("receiptId") receipt:string){
    const result=await this.bills.source(context(req,res),receipt);
    res.setHeader("ETag",result.etag);
    return result.source;
  }

  @Get()
  history(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Query() query:Record<string,unknown>){
    return this.bills.list(context(req,res,true),query,false);
  }

  @Get(":billId")
  detail(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Param("billId") bill:string){
    return this.bills.detailBill(context(req,res),bill);
  }

  @Post("preview")
  @HttpCode(200)
  preview(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    return this.bills.capture(context(req,res),body,req.headers["if-match"]);
  }

  @Post()
  @RequireIdempotency()
  save(@Req() req:ContractRequest,@Res({passthrough:true}) res:ServerResponse,@Body() body:unknown){
    return this.bills.capture(context(req,res),body,req.headers["if-match"],{
      key:req.idempotencyKey!,request:req.requestId??randomUUID()});
  }
}
