import { useState } from "react";
import type { BillInput,BillSource } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import { display } from "../purchase-orders/editor";
import { units,quantity } from "../goods-receipts/quantity";
import css from "../purchase-orders/orders.module.css";

function minor(value:string,scale:number){
  const [whole,fraction=""]=value.split(".");
  if(!/^\d+(\.\d+)?$/.test(value) || value.length>26 || fraction.length>scale)return "";
  const amount=BigInt(whole+fraction.padEnd(scale,"0")).toString();
  return amount.length<=18?amount:"";
}
type Input={quantity:string;price:string;tax:string};
export function Editor({source:s,disabled,preview,dirty,cancel}:{
  source:BillSource;disabled:boolean;preview:(input:BillInput)=>void;dirty:()=>void;cancel:()=>void;
}){
  const [selected,choose]=useState([s.receipts[0]!.id]);
  const [edited,edit]=useState<Record<string,Partial<Input>>>({});
  const [error,report]=useState("");
  const [charge,setCharge]=useState<string>();
  const lines=s.receipts.filter(r=>selected.includes(r.id)).flatMap(r=>r.lines);
  const money=(v:string)=>display(v,s.exponent);
  const rows=s.lines.flatMap(q=>{
    const matches=lines.filter(l=>l.variantId===q.variantId);
    if(!matches.length)return [];
    const sum=(field:"received"|"accepted"|"damaged"|"rejected")=>quantity(matches.reduce((n,l)=>n+units(l[field]),0n));
    const received=sum("received"),full=units(received)===units(q.ordered);
    const values={quantity:received,price:money(q.unitCostMinor),tax:full||q.taxMinor==="0"?money(q.taxMinor):"",...edited[q.variantId]};
    return [{q,received,accepted:sum("accepted"),damaged:sum("damaged"),rejected:sum("rejected"),full,values}];
  });
  const full=rows.length===s.lines.length && rows.every(l=>l.full);
  const shipping=charge??(full||s.shippingMinor==="0"?money(s.shippingMinor):"");
  return <Panel className={css.stack}>
    <form className={css.stack} onChange={()=>{dirty();report("");}} onSubmit={e=>{
      e.preventDefault();
      const form=new FormData(e.currentTarget);
      const text=(key:string)=>String(form.get(key)??"").trim();
      const input={receiptIds:selected,reference:text("reference"),invoiceDate:text("invoice"),dueDate:text("due"),
        note:text("note"),shippingMinor:minor(shipping,s.exponent),totalMinor:minor(text("total"),s.exponent),
        lines:rows.map(({q,values:v})=>({variantId:q.variantId,quantity:v.quantity,unitCostMinor:minor(v.price,s.exponent),
          taxMinor:minor(v.tax,s.exponent)}))};
      if(!input.reference || input.dueDate<input.invoiceDate)return report("Enter the invoice reference and check the dates.");
      if(!input.totalMinor || !input.shippingMinor || input.lines.some(l=>!l.unitCostMinor || !l.taxMinor))
        return report("Enter nonnegative "+s.currency+" amounts with up to "+s.exponent+" decimal places.");
      if(rows.some(({q,values:v})=>!/^(0|[1-9]\d{0,15})(\.\d{1,8})?$/.test(v.quantity) ||
        (v.quantity.split(".")[1]?.length??0)>q.scale))return report("Check billed quantities and the unit precision.");
      preview(input);
    }}>
      <fieldset disabled={disabled} className={css.stack}>
        <legend><strong>{s.supplierName} · {s.orderNumber}</strong></legend>
        <small>{s.branchName} · Version {s.poVersion} · {s.currency}</small>
        <h2>Deliveries on this invoice</h2>
        {s.receipts.map(r=><div key={r.id} className={css.between}>
          <label style={{display:"flex",alignItems:"center"}}>
            <input style={{width:"auto"}} type="checkbox" disabled={r.id===s.receipts[0]!.id} checked={selected.includes(r.id)}
              onChange={e=>choose(e.target.checked?[...selected,r.id]:selected.filter(id=>id!==r.id))}/>
            {r.number}
          </label>
          <span>{r.invoiceReference||"No invoice reference"}</span>
        </div>)}
        {s.receipts.length===50 && <small>Showing up to 50 unbilled receipts. Check the source set before continuing.</small>}
        <div className={css.grid}>
          <label>Invoice reference<input name="reference" required maxLength={80} defaultValue={s.receipts[0]!.invoiceReference}/></label>
          <label>Invoice date<input type="date" name="invoice" required/></label>
          <label>Due date<input type="date" name="due" required/></label>
        </div>
        <h2>Check billed items</h2>
        <small>Check the suggested figures against the invoice. Enter tax as printed. Partial charges require manual review.</small>
        {rows.map(({q,received,accepted,damaged,rejected,values})=>{
          const field=(label:string,key:keyof Input)=><label>{label}<input value={values[key]} inputMode="decimal" required
            onChange={e=>edit({...edited,[q.variantId]:{...edited[q.variantId],[key]:e.target.value}})}/></label>;
          return <fieldset className={css.stack} key={q.variantId}>
            <legend><strong>{q.sku} · {q.label}</strong></legend>
            <small>Ordered {q.ordered} · Open {q.open} · Delivered {received} · Accepted {accepted} · Damaged {damaged} · Rejected {rejected} {q.unit}</small>
            <div className={css.grid}>{field("Billed quantity ("+q.unit+")","quantity")}
              {field("Unit price ("+s.currency+")","price")}{field("Invoice tax ("+s.currency+")","tax")}</div>
          </fieldset>;
        })}
        <div className={css.grid}>
          <label>Shipping ({s.currency})<input required inputMode="decimal" value={shipping} onChange={e=>setCharge(e.target.value)}/></label>
          <label>Invoice total ({s.currency})<input name="total" inputMode="decimal" required/></label>
          <label>Private note (optional)<input maxLength={500} name="note"/></label>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className={css.actions}>
          <button type="button" onClick={cancel}>Cancel</button>
          <button data-variant="primary">Check differences</button>
        </div>
      </fieldset>
    </form>
  </Panel>;
}
