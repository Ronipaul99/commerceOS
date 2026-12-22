import {useState} from "react";
import type {CustomerPage,QuotationDetail,QuotationOptions,QuotationInput,QuotationRevision} from "@businessos/api-contracts";
import {Panel} from "@businessos/ui-web";
import css from "../purchase-orders/orders.module.css";

type Line=QuotationInput["lines"][number]&{sku:string};
export function money(minor:string|null){
  if(minor===null)return "Unavailable";
  const digits=minor.padStart(3,"0");
  return "₹"+BigInt(digits.slice(0,-2)).toLocaleString("en-IN")+"."+digits.slice(-2);
}
export function when(date:string){
  return new Date(date).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});
}
export type Customer={id:string;name:string};

export function Editor({detail,branchId,options,customers,customer,busy,change,search,lookup,cancel,save}:{
  detail?:QuotationDetail;branchId:string;options:QuotationOptions;customers?:CustomerPage;customer?:Customer;busy:boolean;
  change:()=>void;search:(q:string)=>void;lookup:(q:string)=>void;cancel:()=>void;save:(body:QuotationInput|QuotationRevision)=>void;
}){
  const [selected,pick]=useState<Customer|undefined>(customer);
  const [lines,setLines]=useState<Line[]>(detail?.snapshot.lines.map(({variantId,sku,quantity})=>({variantId,sku,quantity}))??[]);
  const [sku,setSku]=useState(""),[query,setQuery]=useState(""),[issue,warn]=useState("");
  const deposit=detail?.snapshot.depositMinor?.padStart(3,"0");
  const update=(items:Line[])=>{change();setLines(items);warn("");};
  function submit(form:HTMLFormElement){
    const data=new FormData(form);
    if(!lines.length){warn("Add a stock item.");return;}
    const date=new Date(String(data.get("until")));
    if(!Number.isFinite(date.getTime())||date.getTime()<=Date.now()){warn("Choose a future date and time.");return;}
    const raw=String(data.get("deposit")).trim();
    if(raw && !/^\d{1,17}(\.\d{1,2})?$/.test(raw)){warn("Enter the requested deposit in INR with up to two decimals.");return;}
    const [whole,fraction=""]=raw.split(".");
    const depositMinor=raw?BigInt(whole+fraction.padEnd(2,"0")).toString():null;
    if(depositMinor==="0"){warn("Leave the deposit blank or enter a positive amount.");return;}
    const body={validUntil:date.toISOString(),depositMinor,lines:lines.map(({variantId,quantity})=>({variantId,quantity}))};
    warn("");
    if(detail)save(body);
    else if(selected)save({...body,branchId,customerId:selected.id});
    else warn("Choose a customer.");
  }
  return <Panel className={css.stack}>
    <h2>{detail?"Revise terms":"New quotation"}</h2>
    {detail?<strong>{detail.summary.customerName} · Revision {detail.summary.revision+1}</strong>:
      selected?<div className={css.between}><strong>Customer · {selected.name}</strong>
        <button disabled={busy} onClick={()=>{pick(undefined);change();}}>Change customer</button></div>:
      <><form className={css.actions} autoComplete="off" onSubmit={e=>{e.preventDefault();search(query);}}>
        <label>Find customer<input required value={query} maxLength={160} onChange={e=>setQuery(e.target.value)} placeholder="Name, full phone or email"/></label>
        <button disabled={busy}>Search customers</button>
      </form>
      {customers?.items.map(c=><div key={c.id} className={css.between}><span>{c.name} {c.contacts.map(v=>v.masked).join(" ")}</span>
        <button disabled={busy} onClick={()=>{pick(c);change();}}>Use {c.name}</button></div>)}
      {customers && !customers.items.length && <p>No matches. Check the name or add a customer in Customers.</p>}
      {customers?.nextCursor && <small>Narrow the search to find more matches.</small>}</>}
    <form className={css.actions} onSubmit={e=>{e.preventDefault();lookup(sku);}}>
      <label>Stock item<input placeholder="Search by SKU or variant" value={sku} maxLength={80} onChange={e=>setSku(e.target.value)}/></label>
      <button disabled={busy}>Find items</button>
    </form>
    <div className={css.actions}>
      <label>Available items<select key={options.products.map(p=>p.id).join()+lines.length} disabled={busy} defaultValue="" onChange={e=>{
        const item=options.products.find(p=>p.id===e.target.value);
        if(item)update([...lines,{variantId:item.id,sku:item.sku,quantity:"1"}]);
      }}>
        <option value="" disabled>Choose an item to add</option>
        {options.products.map(item=><option key={item.id} value={item.id} disabled={lines.length>=50||lines.some(l=>l.variantId===item.id)}>
          {item.sku} · {item.label}</option>)}
      </select></label>
    </div>
    {!options.products.length && <small>No active items match.</small>}
    {options.more && <small>First 50 matches. Narrow your search to see other items.</small>}
    <form className={css.stack} onChange={change} onSubmit={e=>{e.preventDefault();submit(e.currentTarget);}}>
      <fieldset disabled={busy} className={css.stack}>
        {lines.map(line=><div key={line.variantId} className={css.actions}>
          <label>{line.sku} quantity<input required inputMode="decimal" maxLength={21} value={line.quantity}
            onChange={e=>update(lines.map(l=>l===line?{...l,quantity:e.target.value}:l))}/></label>
          <button type="button" onClick={()=>update(lines.filter(l=>l!==line))}>Remove {line.sku}</button>
        </div>)}
        <div className={css.actions}>
          <label>Valid until<input type="datetime-local" name="until" required/></label>
          <label>Requested deposit (INR, optional)<input name="deposit" inputMode="decimal" placeholder="0.00"
            defaultValue={deposit?deposit.slice(0,-2)+"."+deposit.slice(-2):""}/></label>
        </div>
        <small>Device time zone · Pickup at this branch. Current prices apply on save. No stock hold or payment.</small>
        {detail && <small>Saving a revision requires fresh customer acceptance.</small>}
        {issue && <p role="alert">{issue}</p>}
        <div className={css.actions}><button type="button" onClick={cancel}>Cancel</button>
          <button data-variant="primary" disabled={!lines.length||(!detail&&!selected)}>{detail?"Save revision":"Save draft"}</button></div>
      </fieldset>
    </form>
  </Panel>;
}
