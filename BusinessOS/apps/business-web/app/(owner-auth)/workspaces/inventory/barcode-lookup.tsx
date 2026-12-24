import { useEffect, useRef, useState } from "react";
import { ApiError, type BusinessOSApiClient } from "@businessos/api-client";
import type { StockBalance } from "@businessos/api-contracts";
import { BarcodeLookup } from "@businessos/ui-web";
import local from "./inventory.module.css";

type Props = {
  client: () => BusinessOSApiClient;
  workspaceContextVersion: number;
  branchId: string;
  locationId: string;
  site: string;
  disabled: boolean;
  onAccessChange: () => void;
};
type Result = { name: string; balance: StockBalance; checkedAt: string };
const noMatch = "No active match here. Check the barcode and location, or search by SKU.";

export function InventoryBarcodeLookup({
  client, workspaceContextVersion, branchId, locationId, site, disabled, onAccessChange,
}: Props) {
  const lookupPanel = useRef<HTMLDivElement>(null);
  const active = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result>();
  useEffect(() => () => active.current?.abort(), []);

  useEffect(() => {
    const panel = lookupPanel.current;
    if ((result || error) && panel?.contains(document.activeElement)) {
      panel.scrollIntoView({ block: "nearest" });
    }
  }, [result, error]);

  function clear() {
    active.current?.abort();
    active.current = null;
    setResult(undefined);
    setError("");
    setPending(false);
  }

  async function lookup(code: string) {
    if (disabled || active.current) return;
    const request = new AbortController();
    active.current = request;
    const { signal } = request;
    let checkingStock = false;
    const options = { workspaceContextVersion, signal };
    setPending(true);
    setError("");
    setResult(undefined);
    try {
      const api = client();
      const { product, variantId } = await api.lookupCatalogBarcode({ code }, options);
      if (signal.aborted) return;
      const variant = product.variants.find(item => item.id === variantId);
      if (product.status !== "ACTIVE" || variant?.status !== "ACTIVE") return setError(noMatch);

      // An exact catalog hit alone cannot establish a position at this location.
      checkingStock = true;
      const page = await api.listStockBalances({ branchId, locationId, variantId }, options);
      if (signal.aborted) return;
      const [balance] = page.items;
      if (page.items.length !== 1 || page.nextCursor || !balance || balance.branchId !== branchId ||
          balance.locationId !== locationId || balance.variantId !== variantId || balance.sku !== variant.sku) {
        return setError(noMatch);
      }
      setResult({ name: product.name + " · " + variant.label, balance, checkedAt: page.checkedAt });
    } catch (cause) {
      if (signal.aborted) return;
      if (cause instanceof ApiError) {
        if ([401, 403].includes(cause.status) || cause.envelope.code === "VERSION_CONFLICT") return onAccessChange();
        if (cause.status === 404) return checkingStock ? onAccessChange() : setError(noMatch);
        if (cause.status === 422) return setError(checkingStock ? "Check the stock unit for this item." : noMatch);
        if (cause.status === 429) return setError("Too many requests. Wait a moment and scan again.");
        if (cause.status === 409) return setError("Could not confirm this position. Review the barcode and stock history.");
      }
      setError("Could not check stock. Check your connection and scan again.");
    } finally {
      if (!signal.aborted) {
        active.current = null;
        setPending(false);
      }
    }
  }

  const stock = result?.balance;
  return <div ref={lookupPanel} className={local.lookup}>
    <BarcodeLookup className={local.row} disabled={disabled} pending={pending} error={error}
      onChange={clear} onLookup={lookup} />
    <div role="status" aria-label="Barcode stock result" aria-atomic="true">
      {result && stock && <div className={local.position}>
        <strong>{result.name} · {stock.sku}</strong>
        <small>{site} · Checked {new Date(result.checkedAt).toLocaleString()}</small>
        {stock.status === "MISMATCH" || stock.available === null
          ? <strong>Needs review. Check stock history before relying on this balance.</strong>
          : <>
            <b>Available {stock.available} {stock.unit}</b>
            <div className={local.row}>
              <span>On hand {stock.onHand} {stock.unit}</span>
              <span>Reserved {stock.reserved} {stock.unit}</span>
              <span>Other unavailable {stock.allocated} {stock.unit}</span>
            </div>
            {stock.status === "EMPTY" && <small>No movements recorded at this location.</small>}
          </>}
      </div>}
    </div>
  </div>;
}
