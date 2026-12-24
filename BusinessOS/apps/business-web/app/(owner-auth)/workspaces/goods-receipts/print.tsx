import {useState} from "react";
import {createPortal,flushSync} from "react-dom";
import {labelBars} from "../purchase-orders/carton-bars";
import css from "../purchase-orders/orders.module.css";

export function useLabelPrint(){
  const [job,setJob]=useState<{code:string;title:string;copies:number}>();
  function print(code:string,title:string,copies:number){
    flushSync(()=>setJob({code,title,copies}));
    try{window.print();}finally{setJob(undefined);}
  }
  if(!job)return {print,sheet:null};
  const {width,bars}=labelBars(job.code);
  const sheet=createPortal(Array.from({length:job.copies},(_,i)=>
    <section key={i} className={css.labelSheet} aria-label="Receiving label">
      <strong>{job.title}</strong>
      <svg role="img" aria-label={job.code} viewBox={"0 0 "+width+" 60"} shapeRendering="crispEdges">
        {bars.map(b=><rect key={b.x} x={b.x} width={b.width} height="60" fill="black"/>)}
      </svg>
      <div>{job.code}</div>
    </section>),document.body);
  return {print,sheet};
}
