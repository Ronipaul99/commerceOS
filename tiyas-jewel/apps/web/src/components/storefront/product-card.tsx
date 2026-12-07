"use client";
import Link from "next/link";
import { ProductNavigationLoading } from "./product-navigation-loading";
import { useId, useState, type CSSProperties } from "react";
import {
  Heart,
  Handbag,
  ShoppingBag,
  Check,
  Eye,
  Star,
  Layers,
  Leaf,
  Ruler,
  Palette,
} from "lucide-react";
import type { DisplayProduct } from "@/lib/catalog-presentation";
import {
  cardImages,
  cardSelection,
  formatCardPrice,
  defaultColorVariant,
  verifiedCardDetails,
  type ProductCardDetails,
} from "@/lib/product-card";
import { formatINR } from "@/lib/money";
import { ResponsiveImage } from "@/components/ui/responsive-image";
import { Modal } from "@/components/ui/modal";
import { useStorefront } from "./storefront-provider";

export function WishlistButton({ product }: { product: DisplayProduct }) {
  const { saved, toggleSaved } = useStorefront();
  const active = saved.includes(product.id);
  return (
    <button
      className={`icon-button wishlist-button ${active ? "is-saved" : ""}`}
      disabled={product.source === "demo"}
      aria-label={`${active ? "Remove" : "Save"} ${product.name}${active ? " from" : " to"} wishlist`}
      aria-pressed={active}
      onClick={() => toggleSaved(product)}
    >
      <Heart
        size={19}
        strokeWidth={1.5}
        fill={active ? "currentColor" : "none"}
        aria-hidden="true"
      />
    </button>
  );
}
export function CartButton() {
  const { cartRefs, setPanel } = useStorefront();
  const count = cartRefs.reduce((sum, item) => sum + item.quantity, 0);
  return (
    <button
      className="icon-button cart-button"
      aria-haspopup="dialog"
      aria-label={`Open bag, ${count} items`}
      onClick={() => setPanel("bag")}
    >
      <ShoppingBag size={20} strokeWidth={1.3} aria-hidden="true" />
      {count > 0 && (
        <span className="header-count" aria-hidden="true">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </button>
  );
}

function NecklaceSizeIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 4c1 12 17 12 18 0M12 13v3" />
      <circle cx="12" cy="19" r="3" />
    </svg>
  );
}

/** One card system for homepage rails, listings, favourites and related products. */
export function ProductCard({
  product,
  wishlistMode = false,
  variant = "default",
  details,
}: {
  product: DisplayProduct;
  wishlistMode?: boolean;
  /** Placement only. All placements share the same card design and interactions. */
  variant?: "default" | "campaign" | "listing";
  details?: ProductCardDetails;
}) {
  const { addToBag, removeSaved } = useStorefront();
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState("");
  const [quickView, setQuickView] = useState(false);
  const [variantId, setVariantId] = useState<string | null>(() =>
    defaultColorVariant(product, details ?? product.cardDetails),
  );
  const [imageIndex, setImageIndex] = useState(0);
  const [alternateReady, setAlternateReady] = useState(false);
  const selectId = useId();
  const facts = verifiedCardDetails(details ?? product.cardDetails);
  const selection = cardSelection(product, variantId);
  const images = cardImages(product);
  const activeImage =
    images[Math.min(imageIndex, images.length - 1)] ?? images[0];
  const variants = product.raw?.variants ?? [];
  const href =
    product.source === "demo" ? "/shop" : `/products/${product.slug}`;
  const collection =
    product.raw?.collections[0]?.name ?? product.raw?.category.name;
  const rating = facts.rating;
  const unavailable =
    !product.available || (Boolean(selection.variant) && !selection.available);
  const description = facts.subtitle || product.raw?.description;
  const discount =
    selection.discountPercent > 0 ? `${selection.discountPercent}% OFF` : null;

  function chooseVariant(id: string) {
    setVariantId(id || null);
    setAdded(false);
    setError("");
    const imageId = variants.find((item) => item.id === id)?.imageId;
    const index = images.findIndex((image) => image.id === imageId);
    if (index >= 0) setImageIndex(index);
  }
  async function add() {
    if (busy || unavailable || product.source === "demo") return;
    if (selection.from) {
      setQuickView(true);
      return;
    }
    setBusy(true);
    setError("");
    setQuickView(false);
    try {
      const success = await addToBag(product, variantId);
      setAdded(success);
      if (success && wishlistMode) removeSaved(product.id);
      if (!success)
        setError(
          "Could not add this selection. Please check availability and try again.",
        );
    } catch {
      setError("Could not add this selection. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  function media(inDialog = false) {
    return (
      <div className="tj-pc-media">
        <Link
          href={href}
          className="tj-pc-image-link"
          aria-label={`View ${product.name}`}
          onPointerEnter={(event) => {
            if (event.pointerType === "mouse") setAlternateReady(true);
          }}
          onFocus={() => setAlternateReady(true)}
        >
          <ResponsiveImage
            src={activeImage.url}
            publicMedia={activeImage.publicMedia}
            alt={product.conceptImage ? product.alt : activeImage.alt}
            className="tj-pc-photo"
            skeleton={!inDialog && variant === "campaign"}
            sizes={
              inDialog
                ? "(max-width: 767px) 90vw, 400px"
                : variant === "listing"
                  ? "(max-width: 559px) 33vw, (max-width: 1023px) 25vw, 280px"
                  : "(max-width: 767px) 48vw, (max-width: 1199px) 30vw, 25vw"
            }
          />
          {!inDialog && alternateReady && imageIndex === 0 && images[1] && (
            <ResponsiveImage
              className="tj-pc-alternate"
              src={images[1].url}
              publicMedia={images[1].publicMedia}
              alt={`${product.name}, alternate view`}
              sizes="(max-width: 767px) 48vw, 25vw"
            />
          )}
          {!inDialog && <ProductNavigationLoading />}
        </Link>
        {discount && (
          <span className="tj-pc-badge" aria-hidden="true">
            {discount}
          </span>
        )}
        <WishlistButton product={product} />
        {product.conceptImage && (
          <span className="tj-pc-provenance">
            {product.source === "demo"
              ? "Sample / concept image"
              : "Concept image"}
          </span>
        )}
        {images.length > 1 && (
          <div
            className="tj-pc-dots"
            role="group"
            aria-label={`Photographs of ${product.name}`}
          >
            {images.map((image, index) => (
              <button
                key={image.id}
                type="button"
                aria-label={`Show image ${index + 1} of ${product.name}`}
                aria-pressed={imageIndex === index}
                onClick={() => setImageIndex(index)}
              >
                <span />
              </button>
            ))}
          </div>
        )}
        {!inDialog && (
          <button
            type="button"
            className="tj-pc-quick"
            aria-label={`Quick View ${product.name}`}
            aria-haspopup="dialog"
            title="Quick View"
            onClick={() => setQuickView(true)}
          >
            <Eye size={18} aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }
  function attributes() {
    const rich = Boolean(facts.colors.length || facts.size);
    if (
      !facts.material &&
      !facts.weightGrams &&
      !facts.size &&
      !facts.colors.length
    )
      return null;
    const material = facts.material ? (
      <div className="tj-pc-fact">
        <Layers aria-hidden="true" />
        <dl>
          <dt>Material</dt>
          <dd title={facts.material}>{facts.material}</dd>
        </dl>
      </div>
    ) : null;
    const weight = facts.weightGrams ? (
      <div className="tj-pc-fact">
        <Leaf aria-hidden="true" />
        <dl>
          <dt>Weight</dt>
          <dd>&#8776; {facts.weightGrams} g</dd>
        </dl>
      </div>
    ) : null;
    const colors = facts.colors.length ? (
      <div className="tj-pc-fact">
        <Palette aria-hidden="true" />
        <dl>
          <dt>Colours available</dt>
          <dd className="tj-pc-colors">
            {facts.colors.map((color) => {
              const option = variants.find(
                (item) => item.id === color.variantId,
              );
              return option ? (
                <button
                  type="button"
                  key={color.name}
                  title={color.name}
                  aria-label={
                    color.name +
                    " colour" +
                    (option.available ? "" : ", out of stock")
                  }
                  aria-pressed={variantId === option.id}
                  disabled={!product.available || !option.available}
                  onClick={() => chooseVariant(option.id)}
                  style={{ backgroundColor: color.hex }}
                >
                  {variantId === option.id && (
                    <Check size={14} aria-hidden="true" />
                  )}
                </button>
              ) : (
                <span
                  key={color.name}
                  role="img"
                  title={color.name}
                  aria-label={color.name + " colour"}
                  style={{ backgroundColor: color.hex }}
                />
              );
            })}
          </dd>
        </dl>
      </div>
    ) : null;
    const size = facts.size ? (
      <div className="tj-pc-fact">
        {product.raw?.category.slug === "necklaces" ? (
          <NecklaceSizeIcon />
        ) : (
          <Ruler aria-hidden="true" />
        )}
        <dl>
          <dt>
            {product.raw?.category.slug === "necklaces"
              ? "Necklace size"
              : "Size"}
          </dt>
          <dd title={facts.size}>{facts.size}</dd>
        </dl>
      </div>
    ) : null;
    return (
      <div
        className={
          "tj-pc-attributes " +
          (rich ? "tj-pc-attributes-full" : "tj-pc-attributes-essential")
        }
      >
        {(material || (rich ? colors : weight)) && (
          <div className="tj-pc-fact-row">
            {material}
            {rich ? colors : weight}
          </div>
        )}
        {rich && (weight || size) && (
          <div className="tj-pc-fact-row tj-pc-fact-band">
            {weight}
            {size}
          </div>
        )}
      </div>
    );
  }
  function price(inDialog = false) {
    const format = inDialog ? formatINR : formatCardPrice;
    return (
      <div className="tj-pc-price">
        <strong>
          {selection.from && <small>From </small>}
          {format(selection.pricePaise)}
        </strong>
        {selection.compareAtPaise && (
          <del>{format(selection.compareAtPaise)}</del>
        )}
        {discount && <span className="tj-pc-discount">{discount}</span>}
      </div>
    );
  }
  function addButton(inDialog = false) {
    return (
      <button
        type="button"
        className="tj-pc-add"
        disabled={
          busy ||
          unavailable ||
          product.source === "demo" ||
          (inDialog && selection.from)
        }
        aria-label={
          inDialog && selection.from
            ? `Choose options for ${product.name}`
            : wishlistMode
              ? `Move ${product.name} to bag`
              : inDialog
                ? `Add ${product.name} to bag`
                : `Add to Bag: ${product.name}`
        }
        aria-haspopup={!inDialog && selection.from ? "dialog" : undefined}
        onClick={add}
      >
        {added ? <Check aria-hidden="true" /> : <Handbag aria-hidden="true" />}
        <span>
          {busy
            ? "Checking..."
            : product.source === "demo"
              ? "Preview only"
              : unavailable
                ? "Out of stock"
                : inDialog && selection.from
                  ? "Choose options"
                  : added
                    ? "Added to bag"
                    : wishlistMode
                      ? "Move to bag"
                      : "Add to Bag"}
        </span>
      </button>
    );
  }
  return (
    <article
      className={`product-card tj-product-card ${variant === "default" ? "" : `product-card-${variant}`} ${added ? "just-added" : ""}`}
      data-context={variant}
    >
      <div className="tj-pc-frame">
        {media()}
        <div className="tj-pc-body">
          <div className="tj-pc-summary">
            <h3>
              <Link href={href}>
                {product.name}
                <ProductNavigationLoading />
              </Link>
            </h3>
            {description && <p className="tj-pc-description">{description}</p>}
            <p className="tj-pc-rating">
              <span
                className={
                  rating ? "tj-pc-stars" : "tj-pc-stars tj-pc-stars-empty"
                }
                aria-hidden="true"
              >
                {[0, 1, 2, 3, 4].map((index) => (
                  <span
                    key={index}
                    style={
                      rating
                        ? ({
                            "--star-fill": `${Math.max(0, Math.min(1, rating.value - index)) * 100}%`,
                          } as CSSProperties)
                        : undefined
                    }
                  >
                    <Star />
                    {rating && <Star />}
                  </span>
                ))}
              </span>
              {rating ? (
                <>
                  <strong>
                    {rating.value.toFixed(1)}
                    <span className="sr-only"> out of 5</span>
                  </strong>
                  <span>
                    ({rating.count.toLocaleString("en-IN")}{" "}
                    {rating.count === 1 ? "Review" : "Reviews"})
                  </span>
                </>
              ) : (
                <span>Not yet rated</span>
              )}
            </p>
          </div>
          <div className="tj-pc-actions">
            {price()}
            {addButton()}
          </div>
          {error && (
            <p className="tj-pc-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
      {quickView && (
        <Modal
          title={`Quick view: ${product.name}`}
          onClose={() => setQuickView(false)}
        >
          <div className="tj-pc-preview">
            {media(true)}
            <div className="tj-pc-preview-body">
              {collection && <p className="tj-pc-collection">{collection}</p>}
              <h3>{product.name}</h3>
              {price(true)}
              {description && <p>{description}</p>}
              {attributes()}
              {variants.length > 0 && (
                <div className="tj-pc-variant-field">
                  <label htmlFor={selectId}>Size or option</label>
                  <select
                    id={selectId}
                    value={variantId ?? ""}
                    onChange={(event) => chooseVariant(event.target.value)}
                  >
                    <option value="">Choose your option</option>
                    {variants.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.name}
                        {!option.available ? " / Out of stock" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {selection.variant && (
                <p className="tj-pc-sku">SKU: {selection.variant.sku}</p>
              )}
              <p className="tj-pc-availability" role="status">
                {unavailable
                  ? "Currently out of stock"
                  : selection.from
                    ? "Choose a size or option to check availability"
                    : "Available"}
              </p>
              {addButton(true)}
              <Link
                className="tj-pc-details-link"
                href={wishlistMode ? `${href}?moveFromWishlist=true` : href}
              >
                View full product details
              </Link>
            </div>
          </div>
        </Modal>
      )}
    </article>
  );
}
