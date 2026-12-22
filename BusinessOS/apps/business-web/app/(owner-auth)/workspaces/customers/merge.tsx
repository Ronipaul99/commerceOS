import {useCallback,useEffect,useRef,useState} from "react";
import type {ReactNode} from "react";
import {ApiError} from "@businessos/api-client";
import type {CustomerDetail,CustomerTimeline,DuplicatePage,MergeCommand,MergePreview,MergeSummary} from "@businessos/api-contracts";
import {Panel} from "@businessos/ui-web";
import type {Work} from "./access";
import css from "../purchase-orders/orders.module.css";
import local from "./customers.module.css";

const confidence={
  LIMITED:"Limited match · shared phone",
  SINGLE_CHANNEL:"One verified email",
  MULTI_CHANNEL:"Verified email and phone",
};
const reason={DUPLICATE_ENTRY:"Duplicate entry",CUSTOMER_CONFIRMED:"Customer confirmed"};
const date=(value:string)=>new Date(value).toLocaleString();

function Summary({label,value}:{label:string;value:MergeSummary}){
  return <article className={local.card}>
    <small>{label}</small><h3>{value.name}</h3>
    <small>Profile {value.id.slice(0,8)} · Version {value.version}</small>
    <p>{value.purchaseCount} purchases · {value.addressCount} addresses</p>
    <p>{value.profileCount} {value.profileCount===1?"profile":"profiles"} · {value.hasNotes?"Private notes retained":"No notes on this profile"}</p>
  </article>;
}

function Compare({preview,busy,swap,close,submit,pending}:{
  preview:MergePreview;busy:boolean;swap:()=>void;close:()=>void;submit:(value:MergeCommand)=>void;pending:boolean;
}){
  const [confirmed,check]=useState(false),[corroborated,verify]=useState(false);
  const [choice,choose]=useState<MergeCommand["reasonCode"]|"">("");
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();},[]);
  const {source,target,requiresCorroboration,previewToken}=preview;
  const ready=choice && confirmed && (!requiresCorroboration || corroborated);
  return <Panel className={css.stack}>
    <div className={css.between}><h2 tabIndex={-1} ref={heading}>Review customer match</h2>
      <button disabled={busy||pending} onClick={swap}>Swap profiles</button></div>
    <div><strong>{confidence[preview.confidence]}</strong><p>{preview.maskedMatches.join(" · ")}</p></div>
    {requiresCorroboration && <p className={local.warning}>A phone may be shared. Check another source before linking these customers.</p>}
    <div className={local.compare}>
      <Summary label="Keep active" value={target}/><Summary label="Link as alias" value={source}/>
    </div>
    <div>
      <strong>{preview.combinedPurchaseCount} purchases in the combined history</strong>
      <p>Original notes, addresses and permissions stay on each profile. Invoices, payments, refunds and returns keep their original references.</p>
      <small>Live sales records are unavailable. No balances are calculated here.</small>
    </div>
    {preview.permissionConflict && <strong className={local.warning}>Contact permissions differ. Do not use the shared channel for follow-up.</strong>}
    <fieldset disabled={busy||pending} className={css.stack}>
      <label htmlFor="merge-reason">Reason for merging</label><select id="merge-reason" value={choice} onChange={e=>choose(e.target.value as typeof choice)}>
        <option value="">Choose a reason</option>
        <option value="DUPLICATE_ENTRY">Duplicate entry</option>
        <option value="CUSTOMER_CONFIRMED">Customer confirmed</option>
      </select>
      {requiresCorroboration && <label className={local.check}><input type="checkbox" checked={corroborated}
        onChange={e=>verify(e.target.checked)}/>I verified their identity independently of the shared phone.</label>}
      <label className={local.check}><input type="checkbox" checked={confirmed} onChange={e=>check(e.target.checked)}/>
        I checked both profiles and confirmed the same customer.</label>
    </fieldset>
    <p><strong>{source.name}</strong> will become a read-only alias of <strong>{target.name}</strong>. You cannot undo this here.</p>
    {pending && <p role="alert">The response was lost. Retry the same confirmation to check the result.</p>}
    <div className={css.actions}>
      <button disabled={busy||pending} onClick={close}>Keep separate</button>
      <button data-variant="danger" disabled={!ready||busy} onClick={()=>{
        if(ready && choice)submit({sourceId:source.id,targetId:target.id,sourceVersion:source.version,targetVersion:target.version,
          reasonCode:choice,confirmed:true,corroborated,previewToken});
      }}>{pending?"Retry confirmation":"Confirm merge"}</button>
    </div>
  </Panel>;
}

type Props={
  customer:CustomerDetail;disabled:boolean;run:(work:Work)=>Promise<void>;open:(id:string)=>void;
  completed:(id:string)=>Work;children:ReactNode;
};

export function MergeTools({customer,disabled,run,open,completed,children}:Props){
  const [matches,list]=useState<DuplicatePage>(),[timeline,show]=useState<CustomerTimeline>();
  const [preview,review]=useState<MergePreview>(),[audit,filter]=useState(false);
  const [pending,freeze]=useState(false),[issue,report]=useState("");
  const trigger=useRef<string>(""),key=useRef("");
  const id=customer.id;
  const load=useCallback(()=>run(async(api,opt)=>{
    report("");
    const [candidates,history]=await Promise.allSettled([api.listCustomerDuplicates(id,{},opt),api.getCustomerTimeline(id,{},opt)]);
    if(opt.signal.aborted)return;
    for(const result of [candidates,history]){
      if(result.status==="rejected" && result.reason instanceof ApiError && [401,403,404].includes(result.reason.status))throw result.reason;
    }
    if(candidates.status==="fulfilled")list(candidates.value);
    if(history.status==="fulfilled"){show(history.value);filter(false);}
    if(candidates.status==="rejected"||history.status==="rejected")report("Some matches or history could not load.");
  }),[id,run]);
  useEffect(()=>{void load();},[load]);
  function compare(sourceId:string,targetId:string){
    void run(async(api,opt)=>{
      const result=await api.previewCustomerMerge({sourceId,targetId},opt).catch(error=>{
        if(!opt.signal.aborted)review(undefined);
        throw error;
      });
      if(!opt.signal.aborted){key.current=crypto.randomUUID();review(result);}
    });
  }
  function confirm(body:MergeCommand){
    void run(async(api,opt)=>{
      let receipt;
      try{
        receipt=await api.mergeCustomers(body,{...opt,idempotencyKey:key.current});
      }catch(error){
        if(opt.signal.aborted)return;
        if(!(error instanceof ApiError)||error.status>=500){freeze(true);return;}
        if(error.status===429)throw error;
        freeze(false);review(undefined);list(undefined);report("Refresh the match before reviewing again.");
        throw error;
      }
      if(opt.signal.aborted)return;
      freeze(false);review(undefined);
      await completed(receipt.targetId)(api,opt);
    });
  }
  function history(onlyAudit:boolean,cursor?:string){
    void run(async(api,opt)=>{
      const data=await api.getCustomerTimeline(id,{kind:onlyAudit?"MERGE":"ALL",...(cursor?{cursor}:{})},opt);
      if(opt.signal.aborted)return;
      filter(onlyAudit);show(cursor && timeline?{...data,items:[...timeline.items,...data.items]}:data);
    });
  }
  if(preview)return <Compare key={preview.previewToken} preview={preview} busy={disabled} pending={pending} submit={confirm}
    swap={()=>compare(preview.target.id,preview.source.id)} close={()=>{
      review(undefined);requestAnimationFrame(()=>document.getElementById(trigger.current)?.focus());
    }}/>;
  return <>
    {timeline?.permissionConflict && <strong className={local.warning}>Linked profiles have conflicting permissions. Check the original records before any follow-up.</strong>}
    {children}
    {issue && <div className={css.between}><p role="alert">{issue}</p><button disabled={disabled} onClick={()=>void load()}>Retry review</button></div>}
    {matches && matches.items.length>0 ? <Panel className={css.stack}>
      <h2>Possible duplicates</h2>
      {matches.items.map(({candidate,confidence:level,maskedMatches})=><article key={candidate.id} className={css.between}>
        <div><strong>{candidate.name}</strong><small>{confidence[level]} · {maskedMatches.join(" · ")}</small>
          <small>{candidate.purchaseCount} purchases · Profile {candidate.id.slice(0,8)}</small></div>
        <button id={"review-"+candidate.id} disabled={disabled} onClick={e=>{
          trigger.current=e.currentTarget.id;compare(candidate.id,id);
        }}>Review match</button>
      </article>)}
      {matches.nextCursor && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
        const data=await api.listCustomerDuplicates(id,{cursor:matches.nextCursor!},opt);
        if(!opt.signal.aborted)list({...data,items:[...matches.items,...data.items]});
      })}>More matches</button>}
    </Panel>:matches?<small>No verified matches.</small>:null}
    {timeline && <Panel className={css.stack}>
      <div className={css.between}><h2>{audit?"Merge audit":"Customer history"}</h2>
        {!!customer.aliasCount && <button disabled={disabled} onClick={()=>history(!audit)}>{audit?"All activity":"Review merge"}</button>}
      </div>
      {timeline.items.map(item=>item.kind==="MERGE"?
        <article key={item.receipt.mergeId} className={local.item}>
          <strong>Profiles linked · {date(item.receipt.mergedAt)}</strong>
          <p>{reason[item.reasonCode]} · {confidence[item.confidence]}</p>
          {item.corroborated && <small>Independent identity check confirmed</small>}
          <small>Alias {item.receipt.sourceId} → {item.receipt.targetId}</small>
          <small>Approved by member {item.actorMembershipId}</small>
          <small>Merge reference {item.receipt.mergeId}</small>
          <button disabled={disabled} onClick={()=>open(item.receipt.sourceId)}>View original profile</button>
        </article>:
        <article key={item.originalCustomerId+item.version} className={local.item}>
          <div className={css.between}><strong>{{CREATE:"Profile created",UPDATE:"Profile updated",PURCHASE:"Purchase linked"}[item.action]}</strong>
            <small>{date(item.at)}</small></div>
          <small>Profile {item.originalCustomerId.slice(0,8)} · Version {item.version}</small>
          {item.interaction && <p>{item.interaction}</p>}
          {item.purchaseId && <p>Purchase reference · {item.purchaseId}</p>}
          {item.permissions.map((c,i)=><small key={i}>{c.masked} · {c.allowed?"Permission recorded":"No permission recorded"}</small>)}
        </article>)}
      {timeline.nextCursor && <button disabled={disabled} onClick={()=>history(audit,timeline.nextCursor!)}>Earlier activity</button>}
    </Panel>}
  </>;
}
