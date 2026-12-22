"use client";

import Link from "next/link";
import { useCallback,useEffect,useRef,useState } from "react";
import { BusinessOSApiClient,ApiError } from "@businessos/api-client";
import type { EnquiryPage,CustomerInput,CustomerOptions,CustomerProfile,CustomerPage,CustomerDetail,CustomerHistory } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import { WorkspaceHeader } from "../navigation/workflows";
import { useNavigationGuard } from "../navigation/context";
import css from "../purchase-orders/orders.module.css";
import styles from "../workspace.module.css";
import local from "./customers.module.css";
import { MergeTools } from "./merge";
import { Editor } from "./editor";

import type { Access,Work } from "./access";

type Detail={customer:CustomerDetail;history:CustomerHistory;tasks?:EnquiryPage|null};

async function readCustomer(api:BusinessOSApiClient,opt:Access,id:string,enquiries:boolean):Promise<Detail>{
  const [customer,history]=await Promise.all([api.getCustomer(id,opt),api.getCustomerHistory(id,{},opt)]);
  if(!enquiries)return {customer,history};
  try{
    const tasks=await api.listEnquiries({branchId:customer.branchId,customerId:id,open:"true"},opt);
    return {customer,history,tasks};
  }catch(error){
    if(error instanceof ApiError && (error.status===403 || error.status===404))return {customer,history};
    return {customer,history,tasks:null};
  }
}

export function Directory({enquiries=false}:{enquiries?:boolean}){
  const [options,permit]=useState<CustomerOptions>();
  const [branch,choose]=useState(""),[query,type]=useState(""),[filter,applied]=useState("");
  const [page,list]=useState<CustomerPage>();
  const [detail,view]=useState<Detail>();
  const [editor,edit]=useState<CustomerProfile|null>();
  const [notice,tell]=useState("");
  const [duplicate,warn]=useState(false);
  const command=useRef("");
  const [error,report]=useState("");
  const [busy,wait]=useState(true);
  const [offline,disconnect]=useState(false);
  const [uncertain,retry]=useState(false);
  const request=useRef<AbortController|null>(null);
  const dirty=useRef(false),identity=useRef("");
  const alert=useRef<HTMLParagraphElement>(null);
  const disabled=busy||offline;
  const canLeave=()=>!busy && (!dirty.current || window.confirm(uncertain?
    "Save unconfirmed. Leave and check the directory before trying again?":"Discard this unsaved profile?"));
  useNavigationGuard(canLeave);
  const clear=useCallback(()=>{
    dirty.current=false;command.current="";retry(false);warn(false);list(undefined);view(undefined);edit(undefined);
    permit(undefined);choose("");type("");applied("");tell("");
  },[]);
  const run=useCallback(async(work:Work,check=false)=>{
    if(request.current || !navigator.onLine)return;
    const controller=new AbortController();
    request.current=controller;
    const {signal}=controller;
    wait(true);if(!check)report("");
    try{
      const api=new BusinessOSApiClient(window.location.origin,()=>"");
      const [session,spaces]=await Promise.all([api.getOwnerSession({signal}),api.listWorkspaces({},{signal})]);
      if(signal.aborted)return;
      const ctx=spaces.activeContext;
      if(!ctx || session.state!=="ACTIVE"){clear();identity.current="";report("Sign in and choose an active workspace.");return;}
      const key=JSON.stringify([ctx.tenantId,ctx.membershipId,ctx.contextVersion,session.userId,session.assurance]);
      if(identity.current && identity.current!==key){
        clear();identity.current="";report("Workspace or access changed. Refresh customers.");return;
      }
      identity.current=key;
      await work(api,{signal,workspaceContextVersion:ctx.contextVersion,csrfToken:session.csrfToken});
    }catch(e){
      if(signal.aborted)return;
      const err=e instanceof ApiError?e:undefined;
      if(check || err && [401,403,404].includes(err.status)){
        clear();report("Check owner access, workspace and customer availability.");
      }else{
        if(err?.envelope.code==="CUSTOMER_CONFLICT")warn(true);
        report(err && [400,409,422].includes(err.status)?err.message:err?.status===429?"Wait a minute and try again.":
          "Could not load customers. Refresh and check the directory.");
      }
      requestAnimationFrame(()=>alert.current?.focus());
    }finally{
      if(request.current===controller){request.current=null;wait(false);}
    }
  },[clear]);
  const load=useCallback((preferred="",q="")=>run(async(api,opt)=>{
    const rights=await api.getCustomerOptions(opt);
    const branchId=rights.branches.find(b=>b.id===preferred)?.id??rights.branches[0]?.id;
    const data=branchId?await api.searchCustomers({branchId,query:q,cursor:null},opt):undefined;
    if(opt.signal.aborted)return;
    clear();permit(rights);choose(branchId??"");list(data);type(q);applied(q);
  }),[run,clear]);
  useEffect(()=>{
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("businessos-workspace-context");
    channel?.addEventListener("message",()=>{
      request.current?.abort();request.current=null;identity.current="";wait(false);clear();report("Workspace changed. Refresh customers.");
    });
    const leave=(e:BeforeUnloadEvent)=>{if(dirty.current)e.preventDefault();};
    window.addEventListener("beforeunload",leave);
    disconnect(!navigator.onLine);
    if(navigator.onLine)void load();
    else wait(false);
    return ()=>{
      channel?.close();request.current?.abort();request.current=null;window.removeEventListener("beforeunload",leave);
    };
  },[clear,load]);
  useEffect(()=>{
    const check=()=>void run(async(api,opt)=>{
      const fresh=await api.getCustomerOptions(opt);
      if(!opt.signal.aborted && options && (fresh.canMerge!==options.canMerge || fresh.canManage!==options.canManage || (branch && !fresh.branches.some(b=>b.id===branch)))){
        clear();report("Access changed. Refresh customers.");
      }
    },true);
    const network=()=>{disconnect(!navigator.onLine);if(navigator.onLine)check();};
    window.addEventListener("focus",check);window.addEventListener("online",network);window.addEventListener("offline",network);
    return ()=>{window.removeEventListener("focus",check);window.removeEventListener("online",network);window.removeEventListener("offline",network);};
  },[run,options,branch,clear]);


  function open(id:string){
    void run(async(api,opt)=>{
      const data=await readCustomer(api,opt,id,enquiries);
      if(!opt.signal.aborted){view(data);type("");tell("");}
    });
  }
  function select(customerId:string|null){
    void run(async(api,opt)=>{
      const result=await api.selectCustomer({branchId:branch,customerId},opt);
      if(!opt.signal.aborted)tell(result.customerId?"Customer selected. No sale recorded.":
        "Anonymous walk-in selected. No customer or sale recorded.");
    });
  }
  function privateAction(id:string,download:boolean){
    if(download && !window.confirm("Export this customer’s private details to this device? This action is recorded."))return;
    void run(async(api,opt)=>{
      const data=await (download?api.exportCustomer(id,{},opt):api.revealCustomer(id,{},opt));
      if(opt.signal.aborted)return;
      if(!download){edit(data);tell("");return;}
      const link=document.createElement("a");
      link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
      link.download="customer.json";link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
      tell("Customer export requested. Keep the downloaded file private.");
    });
  }
  function save(input:CustomerInput){
    void run(async(api,opt)=>{
      command.current ||= crypto.randomUUID();
      const idempotencyKey=command.current;
      let saved;
      try{
        saved=editor?await api.updateCustomer(editor.id,input,{...opt,idempotencyKey,ifMatch:'"'+editor.version+'"'})
          :await api.createCustomer(input,{...opt,idempotencyKey});
      }catch(e){
        if(opt.signal.aborted)return;
        if(!(e instanceof ApiError)||e.status>=500){
          retry(true);report("Save unconfirmed. Retry the same details to recover the result.");return;
        }
        retry(false);throw e;
      }
      if(opt.signal.aborted)return;
      dirty.current=false;command.current="";edit(undefined);warn(false);retry(false);view(undefined);list(undefined);
      tell("Customer saved. Refresh if the history is unavailable.");
      const data=await readCustomer(api,opt,saved.id,enquiries);
      if(!opt.signal.aborted){view(data);tell("Customer saved.");}
    });
  }
  const back=()=>{if(canLeave())void load(branch);};
  const customer=detail?.customer,history=detail?.history;
  const branchName=options?.branches.find(b=>b.id===branch)?.name;
  const editing=editor!==undefined;
  const alias=customer?.canonicalId && customer.canonicalId!==customer.id;
  const completed=(id:string):Work=>async(api,opt)=>{
    view(undefined);list(undefined);
    tell("Profiles linked. Refresh customers if history is unavailable.");
    const data=await readCustomer(api,opt,id,enquiries);
    if(!opt.signal.aborted){view(data);tell("Profiles linked. Original records preserved.");}
  };
  const permissions=customer && <>
        {alias && <Panel className={css.between}><strong>Read-only alias</strong>
          <button disabled={disabled} onClick={()=>open(customer.canonicalId!)}>Open active profile</button></Panel>}
        <Panel className={css.stack}>
          <div className={css.between}><h2>Contact permissions</h2><strong>{customer.purchases} linked purchases</strong></div>
          {!customer.contacts.length && <p>No contacts on file.</p>}
          {customer.contacts.map((c,i)=><div className={css.between} key={i}>
            <strong>{c.kind==="PHONE"?"Phone":"Email"} · {c.masked}</strong>
            <span>{c.allowed?customer.aliasCount?"Permission on this profile only":"Follow-up permitted":"No follow-up permission"}</span>
          </div>)}
          {detail?.tasks===null?<small>Follow-ups unavailable. Refresh to try again.</small>:detail?.tasks?
            <div className={css.between}>
              <div><strong>{detail.tasks.items[0]?(detail.tasks.items[0].overdue?"Overdue review":"Next follow-up"):"No open follow-up"}</strong>
                {detail.tasks.items[0] && <small>{detail.tasks.items[0].interest} · {new Date(detail.tasks.items[0].dueAt).toLocaleString("en-IN")}</small>}
              </div>
              <Link href={"/workspaces/enquiries?customer="+customer.id}>View enquiries</Link>
            </div>:<small>Messages are not sent from this screen.</small>}
          <div className={css.actions}>
            {options?.canManage && <>
              <button disabled={disabled} onClick={()=>privateAction(customer.id,false)}>{alias?"Reveal original":"Reveal & edit"}</button>
              <button disabled={disabled} onClick={()=>privateAction(customer.id,true)}>Export profile</button>
            </>}
            <button data-variant="primary" disabled={disabled} onClick={()=>select(customer.id)}>Select customer</button>
          </div>
        </Panel>
  </>;
  return <main className={styles.page}>
    <WorkspaceHeader title={editing && alias?"Original customer":editing?editor?"Edit customer":"New customer":customer?.name??"Customers"}>
      <button disabled={disabled} onClick={back}>{editing||customer?"All customers":"Refresh"}</button>
    </WorkspaceHeader>
    <p role="alert" tabIndex={-1} ref={alert} className={styles.notice}>{error}</p>
    <p role="status" className={styles.notice}>{offline?"Offline. Reconnect to continue.":busy?"Checking customer access…":notice}</p>
    <div className={css.stack}>
      {(editing||customer) && <small>Branch · {branchName}</small>}
      {editing && alias && editor ? <Panel className={css.stack}>
        <h2>Original details</h2><p>{editor.name} · {editor.source}</p>
        <p>{editor.notes}</p><p>{editor.tags.join(", ")}</p>
        {editor.contacts.map((c,i)=><p key={i}>{c.value} · {c.allowed?"Permission recorded":"No permission recorded"} {c.evidence}</p>)}
        {editor.addresses.map((v,i)=><p key={i}>{v.label} · {v.address}</p>)}
        <button onClick={()=>edit(undefined)}>Hide private details</button>
      </Panel> : editing ? <Editor initial={editor??undefined} branchId={branch} disabled={disabled} uncertain={uncertain}
        duplicate={duplicate} change={()=>{dirty.current=true;command.current="";}} save={save} cancel={back}/> :
      customer && history ? <>
        {options?.canMerge && !alias ? <MergeTools key={customer.id+":"+customer.version+":"+customer.aliasCount}
          customer={customer} disabled={disabled} run={run} open={open} completed={completed}>{permissions}</MergeTools> : <>
        {permissions}
        <Panel className={css.stack}><h2>Customer history</h2>
          {history.items.map(item=><article key={item.version} className={local.item}>
            <div className={css.between}><strong>{{CREATE:"Profile created",UPDATE:"Profile updated",PURCHASE:"Purchase linked"}[item.action]}</strong>
              <small><time dateTime={item.at}>{new Date(item.at).toLocaleString()}</time></small></div>
            {item.interaction && <p>{item.interaction}</p>}
            {item.purchaseId && <p>Purchase reference · {item.purchaseId}</p>}
            {item.permissions.map((c,i)=><small key={i}>{c.masked} · {c.allowed?"Follow-up permitted":"No follow-up permission"}</small>)}
          </article>)}
          {history.nextBefore && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
            const older=await api.getCustomerHistory(customer.id,{before:history.nextBefore!},opt);
            if(!opt.signal.aborted)view({...detail,customer,history:{...older,items:[...history.items,...older.items]}});
          })}>Earlier activity</button>}
        </Panel>
      </>}
      </> : options && (!branch?<Panel>Add an active branch to start a customer directory.</Panel>:<>
        <Panel className={css.stack}>
          <form autoComplete="off" className={css.actions} onSubmit={e=>{e.preventDefault();void load(branch,query);}}>
            <label>Branch<select disabled={disabled} value={branch} onChange={e=>void load(e.target.value)}>
              {options.branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label>Find customer<input disabled={disabled} value={query} onChange={e=>type(e.target.value)} maxLength={160}
              placeholder={options.canManage?"Name, full phone or email":"Start of name"}/></label>
            <button disabled={disabled}>Search</button>
            {filter && <button disabled={disabled} type="button" onClick={back}>Clear</button>}
          </form>
          <div className={css.actions}>
            <button disabled={disabled} onClick={()=>select(null)}>Anonymous walk-in</button>
            {options.canManage && <button data-variant="primary" disabled={disabled} onClick={()=>{type("");edit(null);tell("");}}>New customer</button>}
          </div>
        </Panel>
        <Panel className={css.stack}>
          <h2>{filter?"Search results":"Customer directory"}</h2>
          {!options.canManage && <small>Read-only. Verify owner access to manage private details.</small>}
          {page?.items.length===0 && <p>{filter?"No matches. Check the spelling or clear your search.":"No customers yet. Walk-ins do not need a profile."}</p>}
          {page?.items.map(c=><article key={c.id} className={local.item}>
            <div className={css.between}><div><strong>{c.name}</strong>{!!c.aliasCount && <small>{c.aliasCount} linked profiles</small>}
              <small>{c.contacts.map(v=>v.masked).join(" · ")||"No contact details"}</small></div>
              <button disabled={disabled} aria-label={"View "+c.name} onClick={()=>open(c.id)}>View profile</button>
            </div>
          </article>)}
          {page?.nextCursor && <button disabled={disabled} onClick={()=>void run(async(api,opt)=>{
            const more=await api.searchCustomers({branchId:branch,query:filter,cursor:page.nextCursor},opt);
            if(!opt.signal.aborted)list({...more,items:[...page.items,...more.items]});
          })}>More customers</button>}
        </Panel>
      </>)}
    </div>
  </main>;
}
