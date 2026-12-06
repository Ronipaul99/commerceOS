"use client";

import { useState } from "react";
import {
  adminProductsResponseSchema,
  type AdminLinkedVersionInput,
  type AdminProduct,
} from "@tiyas/shared";
import { AdminLink } from "./activity";
import { useAdmin } from "./shell";

type Presentation = Pick<AdminLinkedVersionInput, "label" | "swatch">;
type VersionDraft = AdminLinkedVersionInput | null | undefined;

function defaultPresentation(
  name: string,
  colours?: { name: string; hex: string }[],
): Presentation {
  const colour = colours?.length === 1 ? colours[0] : undefined;
  return {
    label: colour?.name ?? (name.trim().slice(0, 80) || "This version"),
    swatch: colour?.hex ?? null,
  };
}

function VersionFields({
  title,
  value,
  onChange,
}: {
  title: string;
  value: Presentation;
  onChange: (value: Presentation) => void;
}) {
  return (
    <fieldset className="admin-version-fields">
      <legend>{title}</legend>
      <label>
        Version label
        <input
          required
          maxLength={80}
          value={value.label}
          onChange={(event) =>
            onChange({ ...value, label: event.target.value })
          }
        />
      </label>
      <div className="admin-version-colour">
        <label className="admin-check">
          <input
            type="checkbox"
            checked={value.swatch !== null}
            onChange={(event) =>
              onChange({
                ...value,
                swatch: event.target.checked ? "#650f2a" : null,
              })
            }
          />
          Show a colour swatch
        </label>
        {value.swatch !== null && (
          <label>
            Swatch colour
            <input
              type="color"
              value={value.swatch}
              onChange={(event) =>
                onChange({ ...value, swatch: event.target.value })
              }
            />
          </label>
        )}
      </div>
    </fieldset>
  );
}

export function LinkedProductVersions({
  product,
  productName,
  colours,
  value,
  onChange,
}: {
  product?: AdminProduct;
  productName: string;
  colours: { name: string; hex: string }[];
  value: VersionDraft;
  onChange: (value: VersionDraft) => void;
}) {
  const { request } = useAdmin();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AdminProduct[] | null>(null);
  const [selected, setSelected] = useState<AdminProduct | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const linked = product?.linkedProducts ?? [];

  async function search() {
    if (!query.trim() || searching) return;
    setSearching(true);
    setError("");
    setResults(null);
    try {
      const { data } = await request(
        `/products?${new URLSearchParams({ q: query.trim(), limit: "20" })}`,
        adminProductsResponseSchema,
      );
      setResults(
        data.filter(
          (item) =>
            item.id !== product?.id &&
            !linked.some((member) => member.id === item.id),
        ),
      );
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : "Product search failed. Try again.",
      );
    } finally {
      setSearching(false);
    }
  }

  function select(target: AdminProduct) {
    setSelected(target);
    setResults(null);
    onChange({
      ...(value ?? defaultPresentation(productName, colours)),
      target: {
        productId: target.id,
        version: target.version,
        presentation: target.linkedVersion
          ? undefined
          : defaultPresentation(target.name, target.details?.colors),
      },
    });
  }

  return (
    <section
      className="admin-linked-versions"
      aria-label="Linked versions"
      aria-busy={searching}
    >
      <h3>Linked versions</h3>
      <p className="admin-muted">
        Link separate products so shoppers can switch between colours or
        finishes.
      </p>
      {value === null ? (
        <div>
          <p role="status">
            This product will leave its version group when you save.
          </p>
          <button
            type="button"
            className="admin-button admin-button-light"
            onClick={() => onChange(product?.linkedVersion ?? undefined)}
          >
            Keep linked versions
          </button>
        </div>
      ) : (
        <>
          {linked.length > 0 && (
            <ul
              className="admin-version-list"
              aria-label="Currently linked products"
            >
              {linked.map((item) => (
                <li key={item.id}>
                  <AdminLink href={`/admin/products/${item.id}/edit`}>
                    {item.name}
                  </AdminLink>
                  <small>
                    {item.label}
                    {!item.active && " · Draft or archived"}
                  </small>
                </li>
              ))}
            </ul>
          )}
          {value && (
            <VersionFields
              title="This product"
              value={value}
              onChange={(presentation) =>
                onChange({ ...value, ...presentation })
              }
            />
          )}
          {value?.target && selected ? (
            <>
              <p role="status">Save to link {selected.name}.</p>
              {value.target.presentation && (
                <VersionFields
                  title={selected.name}
                  value={value.target.presentation}
                  onChange={(presentation) => {
                    if (value.target)
                      onChange({
                        ...value,
                        target: { ...value.target, presentation },
                      });
                  }}
                />
              )}
              <button
                type="button"
                className="admin-button admin-button-light"
                onClick={() => {
                  setSelected(null);
                  onChange(
                    product?.linkedVersion
                      ? { label: value.label, swatch: value.swatch }
                      : undefined,
                  );
                }}
              >
                Cancel pending link
              </button>
            </>
          ) : (
            <>
              <div className="admin-version-search">
                <label>
                  Find a product by name or SKU
                  <input
                    type="search"
                    maxLength={100}
                    value={query}
                    disabled={searching}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setResults(null);
                      setError("");
                    }}
                    onKeyDown={(event) => {
                      if (
                        event.key === "Enter" &&
                        !event.nativeEvent.isComposing
                      ) {
                        event.preventDefault();
                        void search();
                      }
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="admin-button admin-button-light"
                  disabled={searching || !query.trim()}
                  onClick={() => void search()}
                >
                  {searching ? "Searching…" : "Search products"}
                </button>
              </div>
              {error && <p role="alert">{error}</p>}
              {results?.length === 0 && (
                <p role="status">No other matching products.</p>
              )}
              {results && results.length > 0 && (
                <ul
                  className="admin-version-list"
                  aria-label="Matching products"
                >
                  {results.map((item) => (
                    <li key={item.id}>
                      <button
                        type="button"
                        className="admin-button admin-button-light"
                        onClick={() => select(item)}
                      >
                        Link {item.name}
                      </button>
                      <small>
                        {[
                          item.sku,
                          item.linkedVersion?.label,
                          item.active ? null : "Draft or archived",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </small>
                    </li>
                  ))}
                </ul>
              )}
              {product?.linkedVersion && (
                <button
                  type="button"
                  className="admin-button admin-button-light"
                  onClick={() => {
                    setResults(null);
                    onChange(null);
                  }}
                >
                  Unlink this product
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
