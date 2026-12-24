import type {BusinessOSApiClient} from "@businessos/api-client";

type Access={signal:AbortSignal;workspaceContextVersion:number;csrfToken:string};
export type Work=(api:BusinessOSApiClient,options:Access)=>Promise<void>;
