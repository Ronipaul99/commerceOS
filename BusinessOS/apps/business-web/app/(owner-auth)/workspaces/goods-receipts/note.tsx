import { useContext } from "react";
import { NavigationContext } from "../navigation/context";
import Link from "next/link";
import type { GoodsReceiptDetail } from "@businessos/api-contracts";
import { Panel } from "@businessos/ui-web";
import css from "../purchase-orders/orders.module.css";

export const progress={OPEN:"Awaiting delivery",PARTIALLY_RECEIVED:"Partially received",RECEIVED:"Received",CLOSED:"Closed"};

export function Note({receipt:r,print,disabled}:{receipt:GoodsReceiptDetail;print:()=>void;disabled:boolean}) {
  const bills=useContext(NavigationContext)?.allowed.has("bills");
  return <div className={css.stack}>
    <Panel className={css.document}>
      <div className={css.between}>
        <h2>Goods receipt · {r.number}</h2><strong>{progress[r.progressAtPost]} at posting</strong>
      </div>
      <div className={css.grid}>
        <div><small>Supplier</small>{r.supplierName}</div>
        <div><small>Order</small>{r.orderNumber} · Version {r.poVersion}</div>
        <div><small>Received at</small>{r.branchName} · {r.locationName}</div>
        <div><small>Delivery reference</small>{r.deliveryReference}</div>
        <div><small>Invoice reference</small>{r.invoiceReference||"None"}</div>
        <div><small>Received by member {r.actorMembershipId.slice(0,8)}</small>{new Date(r.postedAt).toLocaleString()}</div>
      </div>
      {r.lines.map(line=><article className={css.row} key={line.id}>
        <div><strong>{line.sku} · {line.unit}</strong><small>{line.label} {line.lotReference && "· Lot "+line.lotReference}</small></div>
        <div><small>Delivered</small>{line.received}</div>
        <div><small>Accepted</small>{line.accepted}</div>
        <div><small>Isolated</small>{line.damaged} damaged · {line.rejected} rejected</div>
        <div><small>Still due</small>{line.openAfter}</div>
      </article>)}
    </Panel>
    <Panel className={css.stack}>
      <div className={css.between}>
        <h2>Stock and inspection</h2>
        {bills && <Link href={"/workspaces/supplier-bills?receipt="+r.id}>Supplier bill</Link>}
        <button disabled={disabled} onClick={print}>Print receipt</button>
      </div>
      {r.lines.map(l=><div key={l.id} className={css.stack}>
        <div className={css.between}>
          <strong>{l.sku}</strong>
          {l.movementId?<Link href={"/workspaces/inventory?branch="+r.branchId+"&location="+r.locationId+
            "&variant="+l.variantId+"&reference=GRN%2F"+l.id.toUpperCase()}>View stock movement</Link>:<span>No sellable stock added</span>}
        </div>
        {l.inspectionNote && <p>Private note · {l.inspectionNote}</p>}
        {l.dispositions.map(d=><div key={d.sourceId} className={css.between}>
          <div>{d.quantity} {l.unit} · {d.condition==="DAMAGED"?"Damaged":"Defective"}
            <small>{d.quarantineId?"Quarantine posted":d.state==="PENDING"?"Isolated · awaiting review":
              "Isolated · "+d.state.toLowerCase()+" · check decision and request review"}</small></div>
          <Link href={"/workspaces/inventory/adjustments?variantId="+l.variantId+"&locationId="+r.locationId+
            "&requestId="+d.adjustmentId}>View inspection</Link>
        </div>)}
      </div>)}
    </Panel>
  </div>;
}
