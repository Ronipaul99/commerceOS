"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BusinessOSApiClient } from "@businessos/api-client";

export function MonitorLink({version}:{version:number}){
  const [allowed,setAllowed]=useState<number>();
  useEffect(()=>{
    const controller=new AbortController();
    const client=new BusinessOSApiClient(window.location.origin,()=>"");
    void client.listMonitorLocations({workspaceContextVersion:version,signal:controller.signal}).then(result=>{
      if(!controller.signal.aborted&&result.items.length)setAllowed(version);
    }).catch(()=>{if(!controller.signal.aborted)setAllowed(undefined);});
    return ()=>controller.abort();
  },[version]);
  return allowed===version?<Link href="/workspaces/inventory/monitor">Stock monitoring</Link>:null;
}
