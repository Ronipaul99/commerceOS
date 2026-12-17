import type { Position } from "./position.js";

export type Grant = "make"|"smallWrite"|"details"|"approve"|"reject"|"clear";
export type Binding = Position & {
  branchLabel:string; locationLabel:string; version:number; reviewFrom:string;
  grants:Readonly<Record<string,readonly Grant[]>>;
  inspected:readonly {id:string;reference:string;quantity:string;unit:string;reason:"DAMAGED"|"DEFECTIVE"}[];
  verifiedErrors:readonly string[];
};
export type AdjustmentFixture = {
  enabled(tenant:string):boolean;
  accepting(tenant:string):boolean;
  positions(tenant:string):readonly Binding[];
};
