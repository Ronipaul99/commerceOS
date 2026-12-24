"use client";

import { useId } from "react";
import type { CatalogAttribute, ProductStatus, ProductVariant } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./products.module.css";

export function newVariant(): ProductVariant {
  return { id: crypto.randomUUID(), sku: "", label: "", barcode: null, status: "DRAFT", onePiece: false, attributes: {} };
}

function AttributeField({ attribute, value, update }: {
  attribute: CatalogAttribute; value: unknown; update: (value: string | boolean | null) => void;
}) {
  const id = useId();
  const label = attribute.label + (attribute.unit ? " (" + attribute.unit + ")" : "");
  const displayed = typeof value === "string" || typeof value === "boolean" ? String(value) : "";
  return <div className={local.field}>
    <label htmlFor={id}>{label}{attribute.required && " · Required to activate"}</label>
    {attribute.type === "BOOLEAN" || attribute.type === "CHOICE"
      ? <select id={id} value={displayed} onChange={event => {
        const input = event.target.value;
        update(!input ? null : attribute.type === "BOOLEAN" ? input === "true" : input);
      }}>
        <option value="">Choose a value</option>
        {attribute.type === "BOOLEAN" ? <><option value="true">Yes</option><option value="false">No</option></>
          : attribute.options.map(option => <option key={option}>{option}</option>)}
      </select>
      : <input id={id} value={displayed} inputMode={attribute.type === "DECIMAL" ? "decimal" : undefined}
        maxLength={attribute.type === "DECIMAL" ? 20 : 500} onChange={event => update(event.target.value || null)} />}
  </div>;
}

export function VariantFields({ item, editing, productStatus, savedStatus, attributes, index, update, remove }: {
  item: ProductVariant; editing: boolean; productStatus: ProductStatus; savedStatus: ProductStatus | undefined;
  attributes: CatalogAttribute[]; index: number; update: (variant: ProductVariant) => void; remove: () => void;
}) {
  const id = useId();
  const locked = !editing || savedStatus === "ARCHIVED";
  return <fieldset className={local.fields + " " + local.variant} disabled={locked}>
    <legend>Variant {index + 1}{item.label && " · " + item.label}</legend>
    <label>Variant name <input required maxLength={120} value={item.label}
      onChange={event => update({ ...item, label: event.target.value })} /></label>
    <label>SKU <input required maxLength={48} readOnly={savedStatus !== undefined} value={item.sku}
      onChange={event => update({ ...item, sku: event.target.value })} /></label>
    {productStatus === "ACTIVE" && savedStatus && savedStatus !== "ARCHIVED"
      ? <div className={local.field}><label htmlFor={id}>Variant status</label><select id={id} value={item.status}
        onChange={event => update({ ...item, status: event.target.value as ProductStatus })}>
        <option value={savedStatus}>{savedStatus === "DRAFT" ? "Draft" : "Active"}</option>
        {savedStatus === "DRAFT" ? <option value="ACTIVE">Active</option> : <option value="ARCHIVED">Archive</option>}
      </select></div>
      : <p className={local.status}>{item.status}</p>}
    <div className={local.field}>
      <label htmlFor={id + "-barcode"}>Barcode (optional)</label>
      <input id={id + "-barcode"} value={item.barcode ?? ""} maxLength={48} autoComplete="off"
        aria-describedby={id + "-hint"} spellCheck={false}
        onChange={event => update({ ...item, barcode: event.target.value || null })} />
      <small id={id + "-hint"} role="status">{item.barcode
        ? /^AMV-[0-9A-F]{20}$/.test(item.barcode) ? "Internal variant code" : "Check this code against the manufacturer’s label."
        : "Enter the manufacturer’s code or generate one if this variant has none."}</small>
      {!item.barcode && !locked && <button type="button" data-variant="ghost" onClick={() => {
        const barcode = "AMV-" + crypto.randomUUID().replaceAll("-", "").slice(0, 20).toUpperCase();
        update({ ...item, barcode });
        document.getElementById(id + "-barcode")?.focus();
      }}>Generate barcode</button>}
    </div>
    <details>
      <summary>Attributes and stock settings</summary>
      <div className={styles.form}>
        <label><input type="checkbox" checked={item.onePiece} onChange={event => update({ ...item, onePiece: event.target.checked })} /> One-piece stock</label>
        {attributes.map(attribute => <AttributeField key={attribute.key} attribute={attribute} value={item.attributes[attribute.key]}
          update={value => {
            const attributes = { ...item.attributes };
            if (value === null) delete attributes[attribute.key];
            else attributes[attribute.key] = value;
            update({ ...item, attributes });
          }} />)}
      </div>
    </details>
    {editing && !savedStatus && index > 0 && <button type="button" onClick={remove}>Remove unsaved variant {index + 1}</button>}
  </fieldset>;
}
