"use client";

import { useId } from "react";
import type { CatalogAttribute, CatalogAttributeType, CatalogTranslation } from "@businessos/api-contracts";
import styles from "../workspace.module.css";
import local from "./taxonomy.module.css";

const types: Record<CatalogAttributeType, string> = { TEXT: "Text", DECIMAL: "Decimal", BOOLEAN: "Yes or no", CHOICE: "Choice" };
export const emptyAttribute = (): CatalogAttribute => ({
  key: "", label: "", type: "TEXT", required: false, translations: [], unit: null, options: [],
});

export function Translations({ name, values, update }: {
  name: string; values: CatalogTranslation[]; update: (value: CatalogTranslation[]) => void;
}) {
  return <fieldset className={local.fields}>
    <legend>{name} translations</legend>
    {values.map((row, index) => <div key={index} className={styles.form}>
      <label>Language tag {index + 1} <input placeholder="en-IN" required maxLength={35} value={row.locale}
        onChange={event => update(values.map((item, i) => i === index ? { ...item, locale: event.target.value } : item))} /></label>
      <label>Translated label {index + 1} <input required maxLength={120} value={row.label}
        onChange={event => update(values.map((item, i) => i === index ? { ...item, label: event.target.value } : item))} /></label>
      <button type="button" onClick={() => update(values.filter((_, i) => i !== index))}>Remove translation {index + 1}</button>
    </div>)}
    <button type="button" disabled={values.length >= 8} onClick={() => update([...values, { locale: "", label: "" }])}>Add {name.toLowerCase()} translation</button>
  </fieldset>;
}

export function AttributeFields({ row, index, update, remove }: {
  row: CatalogAttribute; index: number; update: (value: CatalogAttribute) => void; remove: () => void;
}) {
  const typeId = useId();
  return <fieldset className={local.fields + " " + local.card}>
    <legend>Attribute {index + 1}{row.label && " · " + row.label}</legend>
    <label>Attribute label <input required maxLength={120} value={row.label}
      onChange={event => update({ ...row, label: event.target.value })} /></label>
    <label>Attribute code <input required maxLength={40} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" value={row.key}
      onChange={event => update({ ...row, key: event.target.value })} /></label>
    <div className={local.field}><label htmlFor={typeId}>Value type</label><select id={typeId} value={row.type} onChange={event => {
      const type = event.target.value as CatalogAttributeType;
      update({ ...row, type, unit: null, options: type === "CHOICE" ? [""] : [] });
    }}>
      {Object.entries(types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></div>
    {row.type === "DECIMAL" && <label>Unit (optional) <input maxLength={24} value={row.unit ?? ""}
      onChange={event => update({ ...row, unit: event.target.value || null })} /></label>}
    {row.type === "CHOICE" && <fieldset className={local.fields}>
      <legend>Choices</legend>
      {row.options.map((option, i) => <div className={styles.form} key={i}>
        <label>Choice {i + 1} <input required maxLength={80} value={option}
          onChange={event => update({ ...row, options: row.options.map((value, j) => j === i ? event.target.value : value) })} /></label>
        {row.options.length > 1 && <button type="button" onClick={() => update({ ...row, options: row.options.filter((_, j) => j !== i) })}>Remove choice {i + 1}</button>}
      </div>)}
      <button type="button" disabled={row.options.length >= 16} onClick={() => update({ ...row, options: [...row.options, ""] })}>Add choice</button>
    </fieldset>}
    <label><input type="checkbox" checked={row.required} onChange={event => update({ ...row, required: event.target.checked })} /> Required for this category</label>
    <details className={local.section}>
      <summary>Attribute translations</summary>
      <Translations name="Attribute" values={row.translations} update={translations => update({ ...row, translations })} />
    </details>
    <button type="button" onClick={remove}>Remove attribute {index + 1}</button>
  </fieldset>;
}
