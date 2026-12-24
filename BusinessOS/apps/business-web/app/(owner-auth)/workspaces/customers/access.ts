import type { BusinessOSApiClient } from "@businessos/api-client";

export type Access={signal:AbortSignal;workspaceContextVersion:number;csrfToken:string};
export type Work=(api:BusinessOSApiClient,access:Access)=>Promise<void>;
