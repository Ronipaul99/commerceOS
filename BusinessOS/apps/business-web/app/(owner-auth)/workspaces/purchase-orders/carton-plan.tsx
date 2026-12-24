import type { PoOptions, PoCartonInput } from "@businessos/api-contracts";
import { units, quantity } from "../goods-receipts/quantity";
import css from "./orders.module.css";

type Row = { item: PoOptions["items"][number]; quantity: string };
export type DraftBox = { cartonId?: string; supplierRef: string; quantities: Record<string,string> };

function parse(value:string,scale:number) {
  if (!/^(0|[1-9]\d{0,15})(\.\d{1,8})?$/.test(value) || (value.split(".")[1]?.length??0)>scale) return 0n;
  return units(value);
}

function summary({item,quantity:ordered}:Row,boxes:DraftBox[]) {
  const total=parse(ordered,item.scale);
  const assigned=boxes.reduce((sum,b)=>sum+parse(b.quantities[item.id]??"",item.scale),0n);
  return {total,assigned,left:total-assigned};
}

export function assignments(rows:Row[],boxes:DraftBox[]):PoCartonInput[] | string {
  for (const row of rows) {
    if (summary(row,boxes).left<0n) return "Cartons exceed the ordered quantity for "+row.item.sku+".";
  }
  const refs=new Set<string>();
  const result:PoCartonInput[]=[];
  for (const [i,box] of boxes.entries()) {
    const supplierRef=box.supplierRef.trim();
    if (supplierRef && (!/^[!-~]{1,48}$/.test(supplierRef) || refs.has(supplierRef.toUpperCase())))
      return "Use a unique supplier reference without spaces for carton "+(i+1)+".";
    refs.add(supplierRef.toUpperCase());
    const lines=[];
    for (const {item} of rows) {
      const value=box.quantities[item.id];
      if (!value) continue;
      if (!parse(value,item.scale)) return "Check "+item.sku+" in carton "+(i+1)+". Enter a positive quantity or leave it blank.";
      lines.push({variantId:item.id,quantity:value});
    }
    if (!lines.length) return "Add items to carton "+(i+1)+" or remove it.";
    result.push({...(box.cartonId?{cartonId:box.cartonId}:{}),...(supplierRef?{supplierRef}:{}),lines});
  }
  return result;
}

export function CartonPlan({rows,boxes,change,destination}:{
  rows:Row[]; boxes:DraftBox[]; change:(next:DraftBox[])=>void; destination?:string;
}) {
  const update=(index:number,values:Partial<DraftBox>)=>change(boxes.map((b,i)=>index===i?{...b,...values}:b));
  return <div className={css.cartons}>
    <div className={css.between}>
      <div><strong>Cartons · Optional</strong><small>{boxes.length?"Deliver to "+destination:"Assign ordered quantities to boxes or leave them unplanned."}</small></div>
      <button type="button" disabled={!destination||!rows.length||boxes.length>=50}
        onClick={()=>change([...boxes,{supplierRef:"",quantities:{}}])}>{boxes.length?"Add carton":"Plan cartons"}</button>
    </div>
    {!!boxes.length && <>
      <div role="status" className={css.totals}>{rows.map(row=>{
        const {assigned,left}=summary(row,boxes);
        return <div key={row.item.id}><strong>{row.item.sku}</strong> · {quantity(assigned)} of {row.quantity} {row.item.unit} planned
          {left<0n?" · Over by "+quantity(-left):" · "+quantity(left)+" unassigned"}</div>;
      })}</div>
      <small>Leave unused quantities blank. Changing a packed box replaces its label. Use a fresh supplier reference for a replacement.</small>
      {boxes.map((box,i)=><fieldset className={css.line} key={box.cartonId??i}>
        <legend>Carton {i+1}</legend>
        <div className={css.grid}>
          {rows.map(({item})=><label key={item.id}>{item.sku} ({item.unit})
            <input inputMode="decimal" maxLength={25} value={box.quantities[item.id]??""}
              onChange={e=>update(i,{quantities:{...box.quantities,[item.id]:e.target.value}})}/></label>)}
          <label>Supplier box reference (optional)<input maxLength={48} value={box.supplierRef}
            onChange={e=>update(i,{supplierRef:e.target.value})}/></label>
          <button type="button" onClick={()=>change(boxes.filter((_,j)=>j!==i))}>Remove carton {i+1}</button>
        </div>
      </fieldset>)}
    </>}
  </div>;
}
