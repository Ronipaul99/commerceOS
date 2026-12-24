export type Action="REQUEST"|"APPROVE"|"PICK"|"DISPATCH"|"RECEIVE"|"CANCEL"|"EXCEPTION"|"RESOLVE";
type Endpoint={branchId:string;locationId:string;label:string};
export type Route={id:string;source:Endpoint;destination:Endpoint;policyVersion:number;maxLines:number;
  variants:string[];grants:Record<string,Action[]>};
export type TransferPolicy={enabled:(tenant:string)=>boolean;accepting:(tenant:string)=>boolean;routes:(tenant:string)=>Route[]};
