import { invalid } from "../http/contract.js";
import { decimal,scaled } from "../inventory/model.js";
import { extended,id,record } from "../purchase-orders/model.js";
import { normalized,note } from "../goods-receipts/model.js";
import { reject } from "../catalog-products/model.js";

export type BillLine={variantId:string;quantity:string;unitCostMinor:string;taxMinor:string};
export type Quote={variantId:string;sku:string;label:string;unit:string;scale:number;ordered:string;cancelled:string;open:string;
  unitCostMinor:string;taxMinor:string};
export type Receipt={id:string;number:string;invoiceReference:string;lines:{
  variantId:string;received:string;accepted:string;damaged:string;rejected:string}[]};
export type Source={orderId:string;orderNumber:string;branchName:string;supplierName:string;currency:string;exponent:number;
  poVersion:number;receiptSequence:number;shippingMinor:string;lines:Quote[];receipts:Receipt[]};

function date(value:unknown,field:string) {
  if(typeof value!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000") ||
    !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value)
    reject(field,"Check the invoice and due dates.");
  return value;
}
function money(value:unknown) {
  if(typeof value!=="string" || !/^(0|[1-9]\d{0,17})$/.test(value))reject("amount","Check the amount and currency precision.");
  return value;
}
export function parseBill(value:unknown) {
  const body=record(value,["receiptIds","reference","invoiceDate","dueDate","totalMinor","shippingMinor","note","lines"]);
  if(!Array.isArray(body.receiptIds) || !body.receiptIds.length || body.receiptIds.length>50 ||
    !Array.isArray(body.lines) || !body.lines.length || body.lines.length>50)invalid("lines");
  const receiptIds=body.receiptIds.map(id).sort();
  if(new Set(receiptIds).size!==receiptIds.length) invalid("receiptIds");
  const invoiceDate=date(body.invoiceDate,"invoiceDate"),dueDate=date(body.dueDate,"dueDate");
  if(dueDate<invoiceDate)reject("dueDate","Due date cannot precede the invoice date.");
  const lines=body.lines.map(input=>{
    const l=record(input,["variantId","quantity","unitCostMinor","taxMinor"]);
    if(typeof l.quantity!=="string" || !/^(0|[1-9]\d{0,15})(\.\d{1,8})?$/.test(l.quantity))
      reject("quantity","Use a nonnegative decimal quantity.");
    return {variantId:id(l.variantId),quantity:l.quantity,unitCostMinor:money(l.unitCostMinor),taxMinor:money(l.taxMinor)};
  }).sort((x,y)=>x.variantId.localeCompare(y.variantId));
  if(new Set(lines.map(l=>l.variantId)).size!==lines.length)invalid("duplicate variant");
  return {receiptIds,invoiceDate,dueDate,reference:note(body.reference,"reference",80,true),
    note:body.note===""?"":note(body.note,"note",500,true),totalMinor:money(body.totalMinor),
    shippingMinor:money(body.shippingMinor),lines};
}
export type Input=ReturnType<typeof parseBill>;

export function compare(source:Source,input:Input) {
  const selected=source.receipts.filter(r=>input.receiptIds.includes(r.id));
  if(selected.length!==input.receiptIds.length)invalid("receiptIds");
  const physical=selected.flatMap(r=>r.lines);
  const quotes=source.lines.filter(q=>physical.some(r=>r.variantId===q.variantId));
  if(input.lines.length!==quotes.length)invalid("lines");
  let expected=BigInt(input.shippingMinor);
  const lines=quotes.map(quote=>{
    const billed=input.lines.find(l=>l.variantId===quote.variantId);
    if(!billed)invalid("variantId");
    if((billed.quantity.split(".")[1]?.length??0)>quote.scale)reject("quantity","Check the purchasing unit precision.");
    const rows=physical.filter(l=>l.variantId===quote.variantId);
    const sum=(k:"received"|"accepted"|"rejected"|"damaged")=>decimal(rows.reduce((n,l)=>n+scaled(l[k]),0n));
    const received=sum("received"),accepted=sum("accepted");
    const flags:string[]=[];
    if(scaled(billed.quantity)!==scaled(received))flags.push("QUANTITY");
    if(accepted!==received)flags.push("QUALITY");
    if(billed.unitCostMinor!==quote.unitCostMinor)flags.push("PRICE");
    if(billed.taxMinor!==quote.taxMinor)flags.push("TAX");
    if(quote.taxMinor!=="0" && scaled(received)!==scaled(quote.ordered))flags.push("TAX_SCOPE");
    const subtotal=extended(scaled(billed.quantity),BigInt(billed.unitCostMinor))+BigInt(billed.taxMinor);
    expected+=subtotal;
    return {quote,billed,received,accepted,damaged:sum("damaged"),rejected:sum("rejected"),lineMinor:money(String(subtotal)),flags};
  });
  const flags:string[]=[];
  if(selected.some(r=>r.invoiceReference && normalized(r.invoiceReference)!==normalized(input.reference)))flags.push("REFERENCE");
  if(input.shippingMinor!==source.shippingMinor)flags.push("SHIPPING");
  if(source.shippingMinor!=="0" && (quotes.length!==source.lines.length || lines.some(l=>scaled(l.received)!==scaled(l.quote.ordered))))
    flags.push("SHIPPING_SCOPE");
  if(BigInt(input.totalMinor)!==expected)flags.push("TOTAL");
  const comparison=flags.length || lines.some(l=>l.flags.length)?"REVIEW":"MATCHED";
  const {orderId,orderNumber,branchName,supplierName,poVersion,currency,exponent}=source;
  return {orderId,orderNumber,branchName,supplierName,poVersion,currency,exponent,lines,flags,comparison,
    receipts:selected.map(({id,number})=>({id,number})),totalMinor:input.totalMinor,calculatedMinor:money(String(expected)),
    quotedShippingMinor:source.shippingMinor,shippingMinor:input.shippingMinor};
}
export type Comparison=ReturnType<typeof compare>;
