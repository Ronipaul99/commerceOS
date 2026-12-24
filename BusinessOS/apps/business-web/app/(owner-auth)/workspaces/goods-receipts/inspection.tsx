import { useRef,useState } from "react";
import type { ReceiptBox,GoodsReceiptInput,GoodsReceiptLineInput,ReceivingOrder,ReceivingOrderLine } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import { display } from "../purchase-orders/editor";
import {useLabelPrint} from "./print";
import css from "../purchase-orders/orders.module.css";
import { quantity,units } from "./quantity";

type Draft={received:string;damaged:string;rejected:string;inspectionNote:string;lotReference:string;action:""|"accept"|"inspect"};
const empty:Draft={received:"",damaged:"",rejected:"",inspectionNote:"",lotReference:"",action:""};
function split(item:ReceivingOrderLine,row:Draft):GoodsReceiptLineInput|undefined {
  const {variantId,scale}=item;
  const clean=row.action==="accept";
  const values=[row.received,clean?"0":row.damaged||"0",clean?"0":row.rejected||"0"];
  if(!row.action || values.some(value=>!/^(0|[1-9]\d{0,15})(\.\d{1,8})?$/.test(value) ||
    (value.split(".")[1]?.length??0)>scale)) return;
  const received=units(values[0]!),damaged=units(values[1]!),rejected=units(values[2]!);
  if(received<=0n || received>units(item.open) || received<damaged+rejected) return;
  return {variantId,received:quantity(received),accepted:quantity(received-damaged-rejected),
    damaged:quantity(damaged),rejected:quantity(rejected),
    ...(row.inspectionNote.trim()?{inspectionNote:row.inspectionNote.trim()}:{}),
    ...(row.lotReference.trim()?{lotReference:row.lotReference.trim()}:{})};
}
export function Inspection({order,disabled,submit,dirty,cancel,box,assign}:{
  order:ReceivingOrder;disabled:boolean;box?:ReceiptBox;assign:(body:GoodsReceiptInput)=>void;
  submit:(body:GoodsReceiptInput,checked:string,reason:string)=>void;dirty:()=>void;cancel:()=>void
}) {
  const {print,sheet}=useLabelPrint();
  const [checked,verify]=useState(""),[reason,explain]=useState("");
  const [rows,update]=useState<Record<string,Draft>>(()=>Object.fromEntries(
    box?.lines.map(l=>[l.variantId,{...empty,received:l.quantity}])??[]));
  const locations=order.locations.filter(l=>!box||box.locationIds.includes(l.id));
  const [locationId,destination]=useState(locations.length===1?locations[0]!.id:"");
  const [deliveryReference,delivery]=useState("");
  const [invoiceReference,invoice]=useState("");
  const [term,search]=useState("");
  const [status,say]=useState("");
  const [review,preview]=useState<GoodsReceiptInput>();
  const scan=useRef<HTMLInputElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const items=order.lines.filter(item=>!box||box.lines.some(l=>l.variantId===item.variantId));
  const selected=items.filter(item=>rows[item.variantId]);
  const find=term.trim().toUpperCase();
  const options=items.filter(l=>l.open!=="0" && !rows[l.variantId] &&
    [l.sku,l.label,l.barcode].some(v=>v?.toUpperCase().includes(find)));
  function change(id:string,delta:Partial<Draft>) {
    dirty();update(old=>({...old,[id]:{...empty,...old[id],...delta}}));
  }
  function add(item:ReceivingOrderLine) {
    if(item.open==="0"){say("That line is complete. Check the delivery.");return;}
    if(!rows[item.variantId]) change(item.variantId,{});
    search("");say(item.sku+(rows[item.variantId]?" already added. Check the quantity.":" added."));
    requestAnimationFrame(()=>document.getElementById("received-"+item.variantId)?.focus());
  }
  const mismatch=box?.lines.some(p=>!review?.lines.some(l=>l.variantId===p.variantId&&l.received===p.quantity));
  const summary=box&&<div className={css.totals}>
    <strong>{box.source==="SUPPLIER"?"Supplier carton":box.source==="DOCK"?"Dock carton":"Planned carton"} · {box.code}</strong>
    <span>Expected at PO cost · INR {display(box.totalMinor,order.exponent)}</span>
    {box.lines.map(line=>{
      const item=items.find(i=>i.variantId===line.variantId)!;
      return <small key={line.variantId}>{item.sku} · Expected {line.quantity} {item.unit} × INR {display(item.unitCostMinor,order.exponent)} = INR {display(line.extensionMinor,order.exponent)} · Ordered {item.ordered} · Open {item.open}</small>;
    })}
    <small>Supplier prices unavailable. Check differences against the supplier bill. Use a distinct delivery reference for each box.</small>
  </div>;
  if(review) return <div onKeyDown={e=>{if(!disabled && e.key==="Escape")preview(undefined);}}><Panel className={css.stack}>
    <h2 ref={heading} tabIndex={-1}>Review delivery</h2>
    <p>{order.locations.find(l=>l.id===locationId)?.name} · {deliveryReference} {invoiceReference && "· Invoice "+invoiceReference}</p>
    {review.lines.map(line=>{
      const item=selected.find(l=>l.variantId===line.variantId)!;
      return <article className={css.row} key={line.variantId}>
        <strong>{item.sku} · {item.unit}</strong>
        <div><small>Received</small>{line.received}</div>
        <div><small>Add to stock</small>+{line.accepted}</div>
        <div><small>Isolate</small>{line.damaged} damaged · {line.rejected} rejected</div>
        <div><small>Still due</small>{quantity(units(item.open)-units(line.received))}</div>
      </article>;
    })}
    {summary}
    {box?<fieldset disabled={disabled} className={css.stack}>
      {sheet}
      {box.source==="DOCK"&&<button onClick={()=>print(box.code,order.number+" · Carton",1)}>Print carton label</button>}
      <label>Recheck carton label<input value={checked} autoComplete="off" onChange={e=>verify(e.target.value)}/></label>
      <small role="status">{checked.toUpperCase()===box.code?"Label matches.":"Scan or type the applied label again before posting."}</small>
      {mismatch&&<label>Explain missing or different quantities<input maxLength={240} required value={reason} onChange={e=>explain(e.target.value)}/></label>}
    </fieldset>:<div className={css.actions}>
      <button disabled={disabled} onClick={()=>assign(review)}>Assign new carton label</button>
      <small>Optional for unplanned boxes only. This reserves a code without posting stock.</small>
    </div>}
    <p>Posting is permanent. Keep damaged and rejected goods separate until a different manager reviews them.</p>
    <div className={css.actions}>
      <button disabled={disabled} onClick={()=>preview(undefined)}>Edit inspection</button>
      <button disabled={disabled||!!box&&(checked.toUpperCase()!==box.code||!!mismatch&&!reason.trim())} data-variant="primary" onClick={()=>submit(review,checked,mismatch?reason.trim():"")}>Confirm receipt</button>
    </div>
  </Panel></div>;
  return <Panel className={css.stack}>
    <h2>Delivery details</h2>
    {summary}
    <fieldset disabled={disabled} className={css.stack} onChange={dirty}>
      <div className={css.grid}>
        <label>Receive at<select value={locationId} onChange={e=>destination(e.target.value)}>
          <option value="">Choose location</option>{locations.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}
        </select></label>
        <label>Delivery reference<input id="delivery-reference" required maxLength={80} value={deliveryReference} onChange={e=>delivery(e.target.value)}/></label>
        <label>Invoice reference (optional)<input maxLength={80} value={invoiceReference} onChange={e=>invoice(e.target.value)}/></label>
      </div>
      <form className={css.actions} onSubmit={e=>{
        e.preventDefault();
        const hits=items.filter(l=>find && (l.sku.toUpperCase()===find || l.barcode?.toUpperCase()===find));
        if(hits.length===1) add(hits[0]!);
        else {say(hits.length?"Multiple matches. Choose the correct line.":"No exact match. Search or choose a line below.");scan.current?.select();}
      }}>
        <label>Scan SKU or barcode<input ref={scan} type="search" autoComplete="off" value={term} maxLength={120}
          onChange={e=>{search(e.target.value);say("");}} placeholder="Or search items"/></label>
        <button>Add match</button>
      </form>
      <div role="status">{status}</div>
      {selected.map(item=>{
        const id=item.variantId,row=rows[id]!,line=split(item,row);
        return <fieldset key={id} className={css.stack}>
          <legend><strong>{item.sku} · {item.label}</strong> · {item.open} {item.unit} open</legend>
          <div className={css.actions}>
            <label>Delivered ({item.unit})<input id={"received-"+id} value={row.received} inputMode="decimal"
              onChange={e=>change(id,{received:e.target.value,action:""})}/></label>
            <label>Lot reference (optional)<input maxLength={80} value={row.lotReference} onChange={e=>change(id,{lotReference:e.target.value})}/></label>
            <button onClick={()=>{update(old=>{const copy={...old};delete copy[id];return copy;});scan.current?.focus();}}>Remove</button>
          </div>
          <div className={css.actions}>
            <button aria-pressed={row.action==="accept"} onClick={()=>change(id,{action:"accept",damaged:"",rejected:"",inspectionNote:""})}>Accept all</button>
            <button aria-pressed={row.action==="inspect"} onClick={()=>change(id,{action:"inspect"})}>Inspect</button>
          </div>
          {row.action==="inspect" && <>
            <div className={css.grid}>
              <label>Damaged<input inputMode="decimal" value={row.damaged} placeholder="0" onChange={e=>change(id,{damaged:e.target.value})}/></label>
              <label>Other rejected<input inputMode="decimal" value={row.rejected} placeholder="0" onChange={e=>change(id,{rejected:e.target.value})}/></label>
              <label>Private inspection note<input maxLength={500} value={row.inspectionNote} onChange={e=>change(id,{inspectionNote:e.target.value})}/></label>
            </div>
            <small>Explain any damage or rejection and isolate those units for manager review.</small>
          </>}
          <p role="status">{line?"Accepted "+line.accepted+" "+item.unit+" · Still due "+quantity(units(item.open)-units(line.received)):
            row.action?"Check the split, outstanding quantity and unit precision.":"Enter quantity and choose Accept all or Inspect."}</p>
        </fieldset>;
      })}
      {selected.length>0 && <div className={css.actions}>
        <button onClick={cancel}>Discard draft</button>
        <button data-variant="primary" onClick={()=>{
          if(!deliveryReference.trim() || !locationId) return say("Enter a delivery reference and choose a location.");
          const lines:GoodsReceiptLineInput[]=[];
          for(const item of selected){
            const line=split(item,rows[item.variantId]!);
            if(!line || (line.damaged!=="0" || line.rejected!=="0") && !line.inspectionNote) {
              say("Check "+item.sku+" quantities, inspection choice and reason for any exceptions.");
              document.getElementById("received-"+item.variantId)?.focus();return;
            }
            lines.push(line);
          }
          preview({orderId:order.orderId,locationId,deliveryReference:deliveryReference.trim(),lines,
            ...(invoiceReference.trim()?{invoiceReference:invoiceReference.trim()}:{})});
          requestAnimationFrame(()=>heading.current?.focus());
        }}>Review delivery</button>
      </div>}
      {options.length>0 && <h2>Outstanding items</h2>}
      {options.map(item=><article key={item.variantId} className={css.row}>
        <div><strong>{item.sku}</strong><small>{item.label}</small></div>
        <div><small>Ordered · Cancelled</small>{item.ordered} · {item.cancelled}</div>
        <div><small>Received · Open</small>{item.received} · {item.open} {item.unit}</div>
        <div><small>Unit cost</small>{order.currency} {display(item.unitCostMinor,order.exponent)}</div>
        <button onClick={()=>add(item)}>Add {item.sku}</button>
      </article>)}
      {!options.length && find && <p>No matching outstanding items.</p>}
    </fieldset>
  </Panel>;
}
