import { useEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { BarcodeLookup, Panel } from "@businessos/ui-web";
import type { PlannedPoDetail, PoCarton } from "@businessos/api-contracts";
import { cartonBars } from "./carton-bars";
import { quantity, units } from "../goods-receipts/quantity";
import css from "./orders.module.css";

export type CartonProps = {
  order: PlannedPoDetail;
  busy: boolean;
  print: (box:PoCarton,reason:string,show:(code:string)=>void)=>void;
  verify: (box:PoCarton,code:string,done:(match:boolean)=>void)=>void;
};

const descriptions={
  HISTORICAL:"Earlier version. Check the current order before using a label.",
  READY:"Ready for labelling",
  DRAFT:"Labels available after approval",
  RECONCILE:"Label paused. Review receipts and outstanding quantities before using this box.",
  CLOSED:"Label inactive. This order is closed or cancelled.",
  UNAVAILABLE:"Label unavailable. Check the supplier and branch."
};

function Label({order,code,index}:{order:PlannedPoDetail;code:string;index:number}) {
  const {bars,width}=cartonBars(code);
  return createPortal(<section className={css.labelSheet} aria-label="Carton label">
    <strong>{order.number} · Carton {index+1}</strong>
    <div>{order.branchName}</div>
    <svg aria-label={code} role="img" viewBox={"0 0 "+width+" 60"} shapeRendering="crispEdges">
      {bars.map(({x,width:w})=><rect key={x} x={x} width={w} height="60" fill="black"/>)}
    </svg>
    <strong>{code}</strong>
  </section>,document.body);
}

export function CartonReview({order,busy,print,verify}:CartonProps) {
  const [selected,select]=useState(0);
  const [reason,setReason]=useState("");
  const [result,setResult]=useState<boolean>();
  const [label,setLabel]=useState<string>();
  const [checking,setChecking]=useState(false);
  const scanner=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if (checking && !busy) {
      setChecking(false);
      if (document.activeElement===document.body) scanner.current?.querySelector("input")?.focus();
    }
  },[checking,busy]);
  const boxes=order.cartons;
  const box=boxes?.[selected];
  if (!boxes || !box) return null;
  function show(code:string) {
    flushSync(()=>setLabel(code));
    try { window.print(); } finally { setLabel(undefined); }
    setReason("");
  }
  return <Panel className={css.stack}>
    <div className={css.between}>
      <h2>Cartons · {boxes.length}</h2>
      <span>Deliver to {order.branchName}</span>
    </div>
    <div className={css.totals}>{order.lines.map(l=>{
      const planned=boxes.flatMap(b=>b.lines).filter(item=>item.variantId===l.variantId)
        .reduce((sum,item)=>sum+units(item.quantity),0n);
      return <div key={l.variantId}><strong>{l.sku}</strong> · {quantity(planned)} of {l.quantity} {l.unit} planned · {quantity(units(l.quantity)-planned)} unassigned</div>;
    })}</div>
    <div className={css.actions}>
      <label>Review carton<select value={selected} disabled={busy} onChange={e=>{
        select(Number(e.target.value));setReason("");setResult(undefined);
      }}>
        {boxes.map((b,i)=><option value={i} key={b.cartonId}>Carton {i+1}{b.supplierRef?" · "+b.supplierRef:""}</option>)}
      </select></label>
      <span>{descriptions[box.eligibility]}</span>
    </div>
    <div className={css.contents}>
      {box.lines.map(item=>{
        const line=order.lines.find(l=>l.variantId===item.variantId)!;
        return <div className={css.between} key={item.variantId}><strong>{line.sku} · {line.label}</strong>
          <span>{item.quantity} {line.unit}</span></div>;
      })}
      <small>Box code · {box.code}</small>
    </div>
    {box.eligibility==="READY" && <>
      <div className={css.actions}>
        {box.printCount>0 && <label>Reprint reason<input value={reason} maxLength={240} disabled={busy}
          onChange={e=>setReason(e.target.value)}/></label>}
        <button disabled={busy || (box.printCount>0 && !reason.trim())} type="button"
          onClick={()=>print(box,reason.trim(),show)}>{box.printCount?"Reprint label":"Print carton label"}</button>
        <small>Print requests · {box.printCount}</small>
      </div>
      <div className={css.scanner} ref={scanner}><BarcodeLookup key={box.cartonId} className={css.actions} actionLabel="Verify label"
        hint="Check the applied label against this carton. This does not receive stock."
        pending={checking && busy} disabled={busy} error={result===false?"Label does not match this carton. Check the box and try again.":""}
        onChange={()=>setResult(undefined)} onLookup={code=>{
          setResult(undefined);setChecking(true);
          verify(box,code,setResult);
        }}/></div>
      {result && <strong role="status">Label matches carton {selected+1}.</strong>}
    </>}
    {label && <Label order={order} code={label} index={selected}/>}
  </Panel>;
}
