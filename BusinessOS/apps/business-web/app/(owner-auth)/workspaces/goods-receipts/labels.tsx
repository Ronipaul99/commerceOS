import Link from "next/link";
import {useCallback,useContext,useEffect,useState} from "react";
import type {GoodsReceiptDetail,ReceiptLabelLine,ReceiptLabels,ReceiptLabelInput} from "@businessos/api-contracts";
import {ApiError} from "@businessos/api-client";
import {Panel} from "@businessos/ui-web";
import {NavigationContext} from "../navigation/context";
import type {Work} from "./request";
import {useLabelPrint} from "./print";
import css from "../purchase-orders/orders.module.css";

type Action=ReceiptLabelInput["action"]|"CONFIRM";
type Submit=(line:ReceiptLabelLine,action:Action,copies:number,sample:string,reason:string)=>void;
function UnitLabels({line,sku,disabled,submit}:{line:ReceiptLabelLine;sku:string;disabled:boolean;submit:Submit}){
  const products=useContext(NavigationContext)?.allowed.has("products");
  const [replace,setReplace]=useState(false);
  const due=replace?line.confirmed:line.remaining;
  const [value,setValue]=useState(String(line.pending||Math.min(500,Number(due))));
  const [sample,scan]=useState(""),[reason,explain]=useState("");
  const count=Number(value),limit=line.pending||Math.min(500,Number(due));
  const valid=/^(0|[1-9][0-9]{0,2})$/.test(value)&&count<=limit&&
    (count>0?!!line.code&&sample.toUpperCase()===line.code.toUpperCase():!!line.pending)&&
    (!(replace||count<line.pending)||!!reason.trim());
  function send(action:Action){submit(line,action,action==="FLAG"?0:count,sample,reason.trim());}
  return <fieldset className={css.contents} disabled={disabled}>
    <legend><strong>{sku}</strong> · {line.outcome}</legend>
    <p>Accepted {line.accepted} · Labelled {line.confirmed} · Pending {line.pending} · Remaining {line.remaining}</p>
    {line.pending>0&&<p role="status">{line.replacement?"Replacement batch":"Print batch"} awaiting confirmation.
      Check the physical labels first. Leave pending if unsure. Enter zero only if none were applied.</p>}
    {!line.code&&!line.pending?<div className={css.actions}>
      <span>No verified primary barcode. Ask a catalog editor to check {sku}, then reload.</span>
      {products&&<Link href="/workspaces/products">Open products</Link>}
      {line.outcome!=="Flagged for catalog review"&&<button onClick={()=>send("FLAG")}>Flag missing barcode</button>}
    </div>:<>
      {!line.pending&&line.confirmed!=="0"&&<button aria-pressed={replace} onClick={()=>{
        setReplace(!replace);setValue(replace?String(Math.min(500,Number(line.remaining))):"1");scan("");explain("");
      }}>{replace?"Cancel replacement":"Replace damaged labels"}</button>}
      {limit>0&&<>
        <small>{line.code?"Variant barcode · "+line.code:"Barcode changed. Isolate old copies and reconcile before printing again."} · Up to {limit} this batch</small>
        <div className={css.actions}>
          <label>{line.pending?"Applied count":"Copies"}<input inputMode="numeric" value={value} onChange={e=>setValue(e.target.value)}/></label>
          {line.code&&<label>Scan or enter sample<input autoComplete="off" value={sample} onChange={e=>scan(e.target.value)}/></label>}
          {(replace||count<line.pending)&&<label>Reason<input required maxLength={240} value={reason} onChange={e=>explain(e.target.value)}/></label>}
        </div>
        {sample&&sample.toUpperCase()!==line.code?.toUpperCase()&&<small role="status">Sample does not match this variant.</small>}
        <div className={css.actions}>
          {!replace&&!line.pending&&<button disabled={!valid} onClick={()=>send("EXISTING")}>Confirm existing labels</button>}
          <button disabled={!valid} data-variant="primary" onClick={()=>send(line.pending?"CONFIRM":replace?"REPRINT":"PRINT")}>
            {line.pending?"Confirm applied":replace?"Print replacements":"Print unit labels"}
          </button>
        </div>
      </>}
    </>}
  </fieldset>;
}

export function Labels({receipt,disabled,run}:{receipt:GoodsReceiptDetail;disabled:boolean;run:(work:Work)=>Promise<void>}){
  const [data,show]=useState<ReceiptLabels>(),[message,say]=useState("");
  const {print,sheet}=useLabelPrint();
  const load=useCallback(()=>run(async(api,opt)=>{
    try{
      const fresh=await api.getReceiptLabels(receipt.id,opt);
      if(!opt.signal.aborted){show(fresh);say("");}
    }catch(e){
      if(e instanceof ApiError&&[401,403,404].includes(e.status))throw e;
      if(!opt.signal.aborted){show(undefined);say("Label status unavailable. Reload labels before printing.");}
    }
  }),[receipt.id,run]);
  useEffect(()=>{void load();},[load]);
  const submit:Submit=(line,action,copies,sample,reason)=>{
    const {lineId,batchId}=line;
    const key=crypto.randomUUID();
    void run(async(api,opt)=>{
      const options={...opt,ifMatch:'"'+line.version+'"',idempotencyKey:key};
      const common={lineId,...(sample&&copies?{sample}:{}),...(reason?{reason}:{})};
      try{
        const result=action==="CONFIRM"?
          await api.confirmReceiptLabels(receipt.id,batchId!,{...common,applied:copies},options):
          await api.issueReceiptLabels(receipt.id,{...common,action,copies},options);
        if(opt.signal.aborted)return;
        show(old=>old&&{...old,lines:old.lines.map(l=>l.lineId===lineId?result.line:l)});
        say(result.line.outcome+".");
        if(!result.replayed&&(action==="PRINT"||action==="REPRINT")&&result.line.code)
          print(result.line.code,receipt.lines.find(l=>l.id===lineId)!.sku,copies);
      }catch(e){
        if(opt.signal.aborted)return;
        if(e instanceof ApiError&&[401,403,404].includes(e.status))throw e;
        if(e instanceof ApiError&&[400,422].includes(e.status)){say(e.message);return;}
        show(undefined);say("Check label status before trying again. Reload labels and reconcile any pending copies.");
      }
    });
  };
  if(data&&!data.lines.length&&!data.cartonCode)return null;
  return <Panel className={css.stack}>
    {sheet}
    {data?.cartonCode&&<strong>Received carton · {data.cartonCode}</strong>}
    {data?.discrepancy&&<p>Carton discrepancy · {data.discrepancy}</p>}
    <div className={css.between}>
      <h2>Accepted unit labels</h2>
      <button disabled={disabled} onClick={()=>void load()}>Reload labels</button>
    </div>
    <p role="status">{message||(!data?"Checking labels…":!data.canWrite?"Read only":data.lines.length?
      "Check one sample per variant. Only accepted whole units qualify.":"No eligible units.")}</p>
    {data?.lines.map(line=><UnitLabels key={line.lineId+":"+line.version+":"+line.code} line={line}
      sku={receipt.lines.find(l=>l.id===line.lineId)!.sku} disabled={disabled||!data.canWrite} submit={submit}/>)}
  </Panel>;
}
