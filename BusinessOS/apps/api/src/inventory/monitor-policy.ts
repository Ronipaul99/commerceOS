export type MonitorLocation={
  branchId:string;
  locationId:string;
  label:string;
  investigators:readonly string[];
};
export type MonitorPolicy={
  recoveryOperator?(tx:import("../owner-auth/types.js").Sql,caller:unknown,tenant:string,job:string):
    Promise<import("./position.js").Owner|undefined>;
  tenants():readonly string[];
  locations(tenant:string):readonly MonitorLocation[];
  accepting(tenant:string):boolean;
  pageSize:number;
  intervalSeconds:number;
};
