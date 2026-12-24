import {useState} from "react";
import type {CustomerPage,EnquiryInput,EnquiryActivityInput,EnquiryFollowupInput,EnquiryOptions,EnquirySummary} from "@businessos/api-contracts";
import {Panel} from "@businessos/ui-web";
import css from "../purchase-orders/orders.module.css";
import local from "./pipeline.module.css";

export type Branch=EnquiryOptions["branches"][number];
export type Command=EnquiryInput | EnquiryActivityInput | EnquiryFollowupInput;
export const label=(value:string)=>value.replaceAll("_"," ").toLowerCase().replace(/^./,c=>c.toUpperCase());
export const ownerName=(branch:Branch,id:string)=>branch.assignees.find(a=>a.id===id)?.label??"Former owner "+id.slice(0,8);
export const when=(date:string)=>new Date(date).toLocaleString("en-IN",{dateStyle:"medium",timeStyle:"short"});
function localTime(value:string){
  const date=new Date(value);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function photoData(file:File){
  return new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error("Unreadable photo"));
    reader.onload=()=>resolve(String(reader.result).split(",")[1]!);
    reader.readAsDataURL(file);
  });
}

export function Editor({branch,self,lead,customer,photos,disabled,change,save,find,results,cancel}:{
  branch:Branch;self:string;lead?:EnquirySummary;customer?:{id:string;name:string};photos:boolean;disabled:boolean;
  change:()=>void;save:(command:Command)=>void;find:(query:string)=>void;results?:CustomerPage;cancel:()=>void;
}){
  const [selected,pick]=useState(customer),[query,type]=useState("");
  const [mode,choose]=useState(lead?.stage==="LOST"?"REOPEN":!lead?"CREATE":!lead.assigneeActive?"SCHEDULE":
    lead.mine && lead.overdue?"COMPLETE":"STAGE");
  const [stage,move]=useState<"CONTACTED"|"QUOTED"|"WON"|"LOST"|"EXPIRED">(lead?.stage==="QUOTED"?"WON":lead?.stage==="CONTACTED"?"QUOTED":"CONTACTED");
  const [issue,report]=useState(""),[reading,wait]=useState(false);
  const schedule=["CREATE","REOPEN","SCHEDULE"].includes(mode);
  const next=lead?.stage==="QUOTED"?"WON":lead?.stage==="CONTACTED"?"QUOTED":"CONTACTED";
  async function submit(form:HTMLFormElement){
    const data=new FormData(form);
    const value=(name:string)=>String(data.get(name)??"").trim();
    const note=value("note");
    report("");
    if((mode==="NOTE" || mode==="COMPLETE") && !note){report("Add a note to record what happened.");return;}
    if(mode==="STAGE"){
      const reason=stage==="LOST"?value("reason") as "NO_INTEREST"|"PRICE"|"OTHER":stage==="EXPIRED"?"NO_RESPONSE":"CONFIRMED";
      save({action:"STAGE",stage,reason,note});return;
    }
    if(mode==="COMPLETE"){save({action:"COMPLETE",note});return;}
    if(mode==="NOTE"){
      const file=data.get("photo");
      if(file instanceof File && file.size){
        if(file.size>36864 || !["image/png","image/jpeg"].includes(file.type)){report("Choose a JPEG or PNG up to 36 KiB.");return;}
        wait(true);
        try{save({action:"NOTE",note,photo:await photoData(file)});}
        catch{report("The photo could not be read. Choose another file.");}
        finally{wait(false);}
      }else save({action:"NOTE",note,photo:null});
      return;
    }
    const due=new Date(value("due"));
    if(!Number.isFinite(due.getTime())){report("Choose a valid follow-up date and time.");return;}
    const task={assigneeId:value("owner"),dueAt:due.toISOString(),note};
    if(mode==="SCHEDULE"||mode==="REOPEN"){save({action:mode,...task});return;}
    const amount=value("budget");
    if(amount && !/^\d{1,12}(\.\d{1,2})?$/.test(amount)){report("Enter an INR budget with up to two decimal places.");return;}
    const [whole,fraction=""]=amount.split(".");
    const budgetMinor=amount?BigInt(whole+fraction.padEnd(2,"0")).toString():null;
    if(!value("interest")){report("Enter the product interest.");return;}
    save({...task,branchId:branch.id,customerId:selected?.id??null,interest:value("interest"),
      channel:value("channel") as EnquiryInput["channel"],priority:value("priority") as EnquiryInput["priority"],budgetMinor});
  }

  return <Panel className={css.stack}>
    <h2>{lead?"Record activity":"New enquiry"}</h2>
    {!lead && <div className={css.stack}>
      {selected?<div className={css.between}><strong>Customer · {selected.name}</strong>
        <button disabled={disabled} onClick={()=>{pick(undefined);change();}}>Change customer</button></div>:
      <form className={css.actions} autoComplete="off" onSubmit={e=>{e.preventDefault();find(query);}}>
        <label>Find an existing customer<input placeholder="Name, full phone or email" value={query} maxLength={160} onChange={e=>type(e.target.value)}/></label>
        <button disabled={disabled}>Search customers</button>
      </form>}
      {!selected && results?.items.map(c=><div className={css.between} key={c.id}>
        <span>{c.name} · {c.contacts.map(v=>v.masked).join(" ")}</span>
        <button disabled={disabled} onClick={()=>{pick(c);type("");change();}}>Use {c.name}</button></div>)}
      {!selected && <small>{results?.nextCursor?"Narrow the search for more matches. ":results?.items.length===0?"No matches. ":""}Leave unlinked to record interest without a customer profile.</small>}
    </div>}
    <form autoComplete="off" className={css.stack} onChange={change} onSubmit={e=>{e.preventDefault();void submit(e.currentTarget);}}>
      <fieldset className={css.stack} disabled={disabled||reading}>
        {!lead?<div className={css.grid}>
          <label className={css.span}>Product interest<input required name="interest" maxLength={160} placeholder="What are they looking for?"/></label>
          <label>Inbound channel<select required name="channel" defaultValue="">
            <option value="">Choose a channel</option>
            <option value="INSTAGRAM">Instagram</option><option value="WHATSAPP">WhatsApp</option>
            <option value="FACEBOOK">Facebook</option><option value="PHONE">Phone</option>
            <option value="IN_STORE">In store</option><option value="OTHER">Other</option>
          </select></label>
          <label>Priority<select name="priority"><option value="NORMAL">Normal</option><option value="HIGH">High</option></select></label>
          <label>Budget (INR, optional)<input name="budget" inputMode="decimal" placeholder="0.00"/></label>
        </div>:lead.stage==="LOST"?<p>Reopen this enquiry with the same customer and history.</p>:
        <div className={css.grid}>
          <label>Activity<select value={mode} onChange={e=>choose(e.target.value)}>
            {lead.assigneeActive && <option value="STAGE">Change stage</option>}
            <option value="SCHEDULE">Assign or reschedule</option>
            {lead.mine && lead.taskState==="OPEN" && <option value="COMPLETE">Complete follow-up</option>}
            {lead.assigneeActive && <option value="NOTE">Add note</option>}
          </select></label>
          {mode==="STAGE" && <label>Next stage<select value={stage} onChange={e=>move(e.target.value as typeof stage)}>
            <option value={next}>{label(next)}</option><option value="LOST">Lost</option><option value="EXPIRED">Expired</option>
          </select></label>}
          {mode==="STAGE" && stage==="LOST" && <label>Loss reason<select name="reason" required defaultValue="">
            <option value="">Choose a reason</option><option value="PRICE">Price</option>
            <option value="NO_INTEREST">No longer interested</option><option value="OTHER">Other</option>
          </select></label>}
        </div>}
        {schedule && <div className={css.grid}>
          <label>Follow-up owner<select name="owner" defaultValue={lead?.assigneeActive?lead.assigneeId:self}>
            {branch.assignees.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}
          </select></label>
          <label className={css.span}>Due date and time<input name="due" type="datetime-local" required
            defaultValue={lead && mode==="SCHEDULE"?localTime(lead.dueAt):""}/></label>
        </div>}
        {schedule && <small>Times use this device’s time zone. Only an internal task is scheduled.</small>}
        {mode==="STAGE" && <small>Record a conversation or outcome that already happened. No message, quote or order will be created.</small>}
        <label>Conversation note<input name="note" maxLength={800} required={mode==="COMPLETE"||mode==="NOTE"}/></label>
        {mode==="NOTE" && photos && <label>Private photo (JPEG or PNG up to 36 KiB)<input className={local.fit}
          type="file" name="photo" accept="image/png,image/jpeg"/></label>}
        {issue && <p role="alert">{issue}</p>}
        <div className={css.actions}><button type="button" onClick={cancel}>Cancel</button>
          <button data-variant="primary">{!lead?"Save enquiry":mode==="REOPEN"?"Reopen enquiry":"Save activity"}</button></div>
      </fieldset>
    </form>
  </Panel>;
}
