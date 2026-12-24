import { useState } from "react";
import type { PlannedPoDetail, PoOptions, PlannedPoRevision, SupplierSummary } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import { CartonPlan, assignments, type DraftBox } from "./carton-plan";
import css from "./orders.module.css";

export function display(amount:string,scale:number) {
  const str=amount.padStart(scale+1,"0");
  return scale ? str.slice(0,-scale)+"."+str.slice(-scale) : str;
}
function minor(value:string,scale:number) {
  const [whole,fraction=""]=value.split(".");
  if (!/^\d+(\.\d+)?$/.test(value) || fraction.length>scale || value.length>26) return "";
  return BigInt(whole+fraction.padEnd(scale,"0")).toString();
}
type Item=PoOptions["items"][number];
type Row={item:Item; quantity:string; cost:string; tax:string; note:string};

export function Editor({options,previous,branchId,changeBranch,vendors,more,vendorSearch,find,save,cancel,busy}:{
  options:PoOptions;previous?:PlannedPoDetail;branchId:string;changeBranch:(id:string)=>void;vendors:SupplierSummary[];
  more:boolean; vendorSearch:(q:string)=>void; find:(q:string)=>void; save:(data:PlannedPoRevision)=>void;cancel:()=>void;busy:boolean;
}) {
  const scale=options.exponent;
  const [supplier,setSupplier]=useState(previous?.supplierId??"");
  const [search,setSearch]=useState("");
  const [vendorQuery,query]=useState("");
  const [rows,setRows]=useState<Row[]>(()=>previous?.lines.map(l=>({
    item:{id:l.variantId,sku:l.sku,label:l.label,unit:l.unit,scale:l.scale},quantity:l.quantity,
    cost:display(l.unitCostMinor,scale),tax:display(l.taxMinor,scale),note:l.taxNote,
  }))??[]);
  const [boxes,setBoxes]=useState<DraftBox[]>(()=>previous?.cartons?.map(box=>({
    cartonId:box.cartonId,supplierRef:box.supplierRef??"",
    quantities:Object.fromEntries(box.lines.map(line=>[line.variantId,line.quantity]))
  }))??[]);
  const [error,report]=useState("");
  const vendor=vendors.find(v=>v.id===supplier);
  function update(index:number,fields:Partial<Row>) {
    setRows(rows.map((row,i)=>i===index?{...row,...fields}:row));
  }
  return <form className={css.stack} onSubmit={event=>{
    event.preventDefault();
    const form=new FormData(event.currentTarget);
    if (!vendor) return report("Select an active supplier for the branch.");
    if (!rows.length) return report("Add at least one stock item.");
    const shippingMinor=minor(String(form.get("charge")),scale);
    const lines=rows.map(row=>({variantId:row.item.id,quantity:row.quantity,unitCostMinor:minor(row.cost,scale),
      taxMinor:minor(row.tax,scale),taxNote:row.note}));
    if (!shippingMinor || lines.some(l=>!l.unitCostMinor || !l.taxMinor))
      return report("Use amounts with up to "+scale+" decimal places in "+options.currency+".");
    if (lines.some(l=>l.taxMinor!=="0" && !l.taxNote.trim())) return report("Add a reference for each quoted tax amount.");
    const cartons=assignments(rows,boxes);
    if (typeof cartons==="string") return report(cartons);
    save({...(cartons.length||previous?.cartons?.length?{cartons}:{}),branchId,supplierId:vendor.id,supplierVersion:vendor.version,policyVersion:options.policyVersion,
      pricingVersion:options.pricingVersion,expectedDate:String(form.get("date")),shipping:String(form.get("shipping")),
      shippingMinor,lines,reason:String(form.get("reason")??"")});
  }}>
    <fieldset disabled={busy} className={css.stack}>
      <Panel className={css.stack}>
        <h2>Supplier and delivery</h2>
        <div className={css.grid}>
          <label>Branch<select required disabled={!!previous} value={branchId} onChange={e=>{
            setSupplier("");query("");changeBranch(e.target.value);
          }}>
            <option value="">Choose branch</option>
            {options.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
          </select></label>
          <label>Supplier<select required disabled={!!previous || !branchId} value={supplier} onChange={e=>setSupplier(e.target.value)}>
            <option value="">Choose supplier</option>
            {vendors.map(v=><option key={v.id} value={v.id}>{v.name} · {v.code}</option>)}
          </select></label>
          <label>Expected delivery<input required type="date" name="date" defaultValue={previous?.expectedDate}/></label>
        </div>
        {(more || vendorQuery) && !previous && <div className={css.actions}>
          <label>Find supplier<input value={vendorQuery} onChange={e=>query(e.target.value)}/></label>
          <button type="button" onClick={()=>vendorSearch(vendorQuery)}>Search suppliers</button>
        </div>}
        {vendor ? <p>Payment terms · {vendor.paymentTerms||"Not recorded"} · Lead time {vendor.leadTimeDays===null?"not recorded":vendor.leadTimeDays+" days"}</p> :
          branchId && !busy && !vendors.length && <p>No available supplier. Check the branch and supplier links.</p>}
        <div className={css.grid}>
          <label className={css.span}>Shipping instructions<input required name="shipping" maxLength={240}
            placeholder="Delivery location and arrangements" defaultValue={previous?.shipping}/></label>
          <label>Shipping charge ({options.currency})<input name="charge" required inputMode="decimal"
            defaultValue={previous?display(previous.shippingMinor,scale):"0"}/></label>
        </div>
      </Panel>
      <Panel className={css.stack}>
        <h2>Order lines · {options.currency}</h2>
        <div className={css.actions}>
          <label>Find stock item<input type="search" placeholder="SKU or item name" value={search} maxLength={120}
            onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();find(search);}}}/></label>
          <button type="button" onClick={()=>find(search)}>Search items</button>
          <label>Add stock item<select value="" disabled={rows.length>=50} onChange={e=>{
            const item=options.items.find(p=>p.id===e.target.value);
            if (item) setRows([...rows,{item,quantity:"1",cost:"",tax:"0",note:""}]);
          }}>
            <option value="">Choose SKU</option>
            {options.items.map(i=><option key={i.id} value={i.id} disabled={rows.some(r=>r.item.id===i.id)}>{i.sku} · {i.label}</option>)}
          </select></label>
        </div>
        {options.more && <p>Showing 50 items. Search for a specific SKU.</p>}
        {!options.items.length && <p>No matching active stock items. Check the catalog or try another search.</p>}
        {rows.map(({item,quantity,cost,tax,note},i)=><fieldset key={item.id} className={css.line}>
          <legend>{item.sku} · {item.label}</legend>
          <div className={css.grid}>
            <label>Quantity ({item.unit})<input required inputMode="decimal" value={quantity} onChange={e=>update(i,{quantity:e.target.value})}/></label>
            <label>Unit cost<input required inputMode="decimal" value={cost} onChange={e=>update(i,{cost:e.target.value})}/></label>
            <label>Quoted line tax<input required inputMode="decimal" value={tax} onChange={e=>update(i,{tax:e.target.value})}/></label>
            <label className={css.span}>Tax reference<input maxLength={120} value={note} onChange={e=>update(i,{note:e.target.value})}/></label>
            <button type="button" onClick={()=>{
              if (boxes.some(b=>b.quantities[item.id])) return report("Clear "+item.sku+" from the cartons before removing this line.");
              report("");setRows(rows.filter(r=>r.item.id!==item.id));
            }}>Remove {item.sku}</button>
          </div>
        </fieldset>)}
        <small>Enter the supplier’s quoted tax amount for the entire line. Save to review the order total.</small>
        <CartonPlan rows={rows} boxes={boxes} change={next=>{setBoxes(next);report("");}}
          destination={options.branches.find(b=>b.id===branchId)?.name??""}/>
        {previous && <label>Reason for revision<input name="reason" required maxLength={240}/></label>}
        {error && <p role="alert">{error}</p>}
        <div className={css.actions}>
          <button type="button" onClick={cancel}>Discard draft</button>
          <button data-variant="primary" disabled={!vendor || !rows.length}>{previous?"Save revision":"Save draft"}</button>
        </div>
      </Panel>
    </fieldset>
  </form>;
}
