import type { SupplierDetail, SupplierOptions, SupplierWrite } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import { useState } from "react";
import type { FormEvent } from "react";
import { useNavigationGuard } from "../navigation/context";
import css from "./suppliers.module.css";

export function Editor({ record, options, busy, duplicate, save, close, uncertain }: {
  record: SupplierDetail | "new"; options: SupplierOptions; busy: boolean; duplicate: string | undefined; uncertain: boolean;
  save: (body: SupplierWrite) => void; close: () => void;
}) {
  const existing = record === "new" ? undefined : record;
  const [draft,set] = useState<SupplierWrite>(() => {
    if (existing) {
      const { code,name,status,contacts,branchIds,bankLast4,leadTimeDays,taxId,paymentTerms,notes } = existing;
      return { code,name,status,contacts,bankLast4,leadTimeDays,taxId,paymentTerms,notes,confirmDuplicate:false,
        branchIds: branchIds.filter(id => options.branches.some(branch => branch.id === id)) };
    }
    return { name:"",code:"",branchIds:options.branches.length===1 ? [options.branches[0]!.id] : [],status:"ACTIVE",
      contacts:[],notes:"",taxId:"",bankLast4:"",leadTimeDays:null,paymentTerms:"",confirmDuplicate:false };
  });
  const [dirty,mark] = useState(false);
  const [error,report] = useState("");
  const canLeave = () => !busy && (!dirty || window.confirm("Discard unsaved supplier changes?"));
  useNavigationGuard(canLeave);
  function change(fields: Partial<SupplierWrite>) {
    mark(true);
    report("");
    set(previous => ({...previous,...fields,confirmDuplicate:false}));
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.branchIds.length) return report("Select at least one active branch.");
    if (draft.contacts.some(contact => !contact.email.trim() && !contact.phone.trim())) {
      return report("Add a phone number or email for each contact.");
    }
    if (existing?.status === "ACTIVE" && draft.status === "ARCHIVED" &&
        !window.confirm("Archive this supplier? It will no longer appear in purchase lookup.")) return;
    save(draft);
  }
  return <Panel className={css.editor}>
    <form onSubmit={submit}>
      <fieldset disabled={busy || uncertain} className={css.fields}>
        <legend>Supplier details</legend>
        <label>Supplier name<input autoFocus required maxLength={120} value={draft.name} onChange={e=>change({name:e.target.value})}/></label>
        <label>Supplier code<input required maxLength={32} pattern={"[A-Za-z0-9][A-Za-z0-9_\\-]*"} placeholder="e.g. NORTH"
          value={draft.code} onChange={e=>change({code:e.target.value})}/></label>
        {existing && <label>Status<select value={draft.status} onChange={e=>change({status:e.target.value==="ACTIVE"?"ACTIVE":"ARCHIVED"})}>
          <option value="ACTIVE">Active</option><option value="ARCHIVED">Archived</option>
        </select></label>}
        <fieldset className={css.wide}>
          <legend>Available at</legend>
          {existing?.branchIds.some(id=>!options.branches.some(b=>b.id===id)) &&
            <p>Archived branches are unavailable. Saving removes those links.</p>}
          <div className={css.checks}>{options.branches.map(branch=><label key={branch.id}>
            <input type="checkbox" checked={draft.branchIds.includes(branch.id)} onChange={e=>change({
              branchIds:e.target.checked ? [...draft.branchIds,branch.id] : draft.branchIds.filter(id=>id!==branch.id),
            })}/>{branch.name} · {branch.code}
          </label>)}</div>
        </fieldset>
        <label>Payment terms<input value={draft.paymentTerms} maxLength={160} placeholder="e.g. Due on delivery"
          onChange={e=>change({paymentTerms:e.target.value})}/></label>
        <label>Lead time in days<input type="number" min={0} max={3650} step={1} placeholder="Optional"
          value={draft.leadTimeDays ?? ""} onChange={e=>change({leadTimeDays:e.target.value===""?null:Number(e.target.value)})}/></label>
        <div className={css.wide}>
          <div className={css.line}><h2>Contacts</h2>
            <button type="button" disabled={draft.contacts.length>=10}
              onClick={()=>change({contacts:[...draft.contacts,{name:"",phone:"",email:""}]})}>Add contact</button>
          </div>
          {draft.contacts.map((person,index)=>{
            const update = (key: keyof typeof person,value:string) => change({
              contacts:draft.contacts.map((entry,i)=>i===index ? {...entry,[key]:value} : entry),
            });
            return <fieldset className={css.contact} key={index}>
              <legend>Contact {index+1}</legend>
              <label>Contact name<input required value={person.name} maxLength={100} onChange={e=>update("name",e.target.value)}/></label>
              <label>Email<input type="email" value={person.email} maxLength={254} onChange={e=>update("email",e.target.value)}/></label>
              <label>Phone<input type="tel" value={person.phone} maxLength={32} onChange={e=>update("phone",e.target.value)}/></label>
              <button type="button" aria-label={"Remove contact "+(index+1)}
                onClick={()=>change({contacts:draft.contacts.filter((_,i)=>i!==index)})}>Remove</button>
            </fieldset>;
          })}
        </div>
        <label>Tax identifier<input maxLength={80} value={draft.taxId} onChange={e=>change({taxId:e.target.value})}/></label>
        <label>Bank account · last 4 digits only<input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} autoComplete="off"
          value={draft.bankLast4} onChange={e=>change({bankLast4:e.target.value})}/></label>
        <label className={css.wide}>Notes<input maxLength={500} value={draft.notes} placeholder="Keep bank details out of notes"
          onChange={e=>change({notes:e.target.value})}/></label>
      </fieldset>
      {duplicate===draft.name && <label className={css.confirm}><input disabled={busy || uncertain} type="checkbox" checked={draft.confirmDuplicate}
        onChange={e=>set({...draft,confirmDuplicate:e.target.checked})}/>I checked the name. Save this as a separate supplier.</label>}
      {error && <p role="alert">{error}</p>}
      <div className={css.actions}>
        <button type="button" disabled={busy} onClick={()=>{if(canLeave()) close();}}>Cancel</button>
        <button type="submit" data-variant="primary" disabled={busy || (duplicate===draft.name && !draft.confirmDuplicate)}>
          {uncertain ? "Retry save" : existing ? "Save changes" : "Save supplier"}
        </button>
      </div>
    </form>
  </Panel>;
}
