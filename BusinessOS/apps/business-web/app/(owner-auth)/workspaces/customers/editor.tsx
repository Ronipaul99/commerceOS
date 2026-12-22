import { useState } from "react";
import type { CustomerInput, CustomerProfile } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import css from "../purchase-orders/orders.module.css";
import local from "./customers.module.css";

export function Editor({initial,branchId,disabled,uncertain,duplicate,save,change,cancel}:{
  initial?:CustomerProfile;branchId:string;disabled:boolean;uncertain:boolean;duplicate:boolean;
  save:(input:CustomerInput)=>void;change:()=>void;cancel:()=>void;
}){
  const [draft,set]=useState<CustomerInput>({
    branchId,name:initial?.name??"",source:initial?.source??"Counter",tags:initial?.tags??[],notes:initial?.notes??"",
    addresses:initial?.addresses??[],contacts:initial?.contacts??[],interaction:"",confirmDuplicate:false,
  });
  const [labels,setLabels]=useState(draft.tags.join(", "));
  function patch(next:Partial<CustomerInput>){
    change();
    set({...draft,confirmDuplicate:false,...next});
  }
  const {contacts,addresses}=draft;
  return <form className={css.stack} autoComplete="off" onSubmit={e=>{
    e.preventDefault();save({...draft,tags:labels.split(",").map(s=>s.trim()).filter(Boolean)});
  }}>
    <fieldset className={css.stack} disabled={disabled||uncertain}>
      <Panel className={css.stack}>
        <h2>Customer details</h2>
        <div className={css.grid}>
          <label>Customer name<input required maxLength={120} value={draft.name} onChange={e=>patch({name:e.target.value})}/></label>
          <label>How they found us<input required maxLength={80} value={draft.source} onChange={e=>patch({source:e.target.value})}/></label>
          <label>Tags<input placeholder="Separate with commas" value={labels} maxLength={408}
            onChange={e=>{setLabels(e.target.value);patch({});}}/></label>
        </div>
        <label>Private notes<input maxLength={600} value={draft.notes} onChange={e=>patch({notes:e.target.value})}/></label>
        <label>New interaction<input maxLength={400} placeholder="Optional entry for the history" value={draft.interaction}
          onChange={e=>patch({interaction:e.target.value})}/></label>
      </Panel>
      <Panel className={css.stack}>
        <div className={css.between}><h2>Contact permissions</h2>
          <button type="button" disabled={contacts.length>=6} onClick={()=>patch({contacts:[...contacts,
            {kind:"PHONE",value:"",allowed:false,evidence:""}]})}>Add contact</button></div>
        <small>Optional. Record permission for each channel separately. No messages will be sent.</small>
        {contacts.map((c,i)=>{
          const update=(value:Partial<typeof c>)=>patch({contacts:contacts.map((v,j)=>j===i?{...v,...value}:v)});
          return <fieldset className={css.stack} key={i}>
            <legend>Contact {i+1}</legend>
            <div className={css.grid}>
              <label>Channel<select value={c.kind} onChange={e=>update({kind:e.target.value==="EMAIL"?"EMAIL":"PHONE",value:"",allowed:false,evidence:""})}>
                <option value="PHONE">Phone</option><option value="EMAIL">Email</option></select></label>
              <label>{c.kind==="PHONE"?"Phone number":"Email address"}<input type={c.kind==="PHONE"?"tel":"email"} required maxLength={160}
                value={c.value} onChange={e=>update({value:e.target.value,allowed:false,evidence:""})}/></label>
              <label className={local.check}><input type="checkbox" checked={c.allowed}
                onChange={e=>update({allowed:e.target.checked,evidence:""})}/>Agreed to follow-up</label>
              {c.allowed && <label className={css.span}>Consent source<input required maxLength={160} value={c.evidence}
                onChange={e=>update({evidence:e.target.value})}/></label>}
              <button type="button" onClick={()=>patch({contacts:contacts.filter((_,j)=>i!==j)})}>Remove contact {i+1}</button>
            </div>
          </fieldset>;
        })}
      </Panel>
      <Panel className={css.stack}>
        <div className={css.between}><h2>Addresses</h2>
          <button type="button" disabled={addresses.length>=6} onClick={()=>patch({addresses:[...addresses,{label:"",address:""}]})}>Add address</button></div>
        {!addresses.length && <small>Only add an address when the customer needs one on file.</small>}
        {addresses.map((address,i)=><fieldset key={i} className={css.grid}><legend>Address {i+1}</legend>
          <label>Label<input required maxLength={40} value={address.label} placeholder="Home or office"
            onChange={e=>patch({addresses:addresses.map((v,j)=>i===j?{...v,label:e.target.value}:v)})}/></label>
          <label>Address<input required maxLength={400} value={address.address}
            onChange={e=>patch({addresses:addresses.map((v,j)=>i===j?{...v,address:e.target.value}:v)})}/></label>
          <button type="button" onClick={()=>patch({addresses:addresses.filter((_,j)=>i!==j)})}>Remove address {i+1}</button>
        </fieldset>)}
      </Panel>
      {duplicate && <label className={local.check}><input type="checkbox" required checked={draft.confirmDuplicate}
        onChange={e=>patch({confirmDuplicate:e.target.checked})}/>I checked the shared contact and need a separate profile.</label>}
    </fieldset>
    <div className={css.actions}>
      <button type="button" disabled={disabled} onClick={cancel}>Cancel</button>
      <button data-variant="primary" disabled={disabled}>{uncertain?"Retry save":"Save customer"}</button>
    </div>
  </form>;
}
