"use client";
import Link from "next/link";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import type { Product } from "@tiyas/shared";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Expand,
  Gem,
  Heart,
  House,
  RotateCcw,
  Ruler,
  ShieldCheck,
  ShoppingBag,
  Truck,
} from "lucide-react";
import { ResponsiveImage } from "@/components/ui/responsive-image";
import { Modal } from "@/components/ui/modal";
import { QuantitySelector } from "@/components/storefront/quantity-selector";
import { ProductCard } from "@/components/storefront/product-card";
import { useStorefront } from "@/components/storefront/storefront-provider";
import { api } from "@/lib/api-client";
import { presentProduct } from "@/lib/catalog-presentation";
import { formatINR } from "@/lib/money";
import { Reviews, RatingSummary } from "@/features/reviews/reviews";

const gallerySizes = "(max-width: 699px) 92vw, 50vw";
const hoverZoomSizes = "(max-width: 599px) 160vw, 90vw";

function resetHoverZoom(event: PointerEvent<HTMLButtonElement>) {
  delete event.currentTarget.dataset.hoverZoom;
}

function ProductGallery({
  product,
  imageId,
}: {
  product: Product;
  imageId?: string | null;
}) {
  const presentation = presentProduct(product);
  const images: Product["images"] = product.images.length
    ? product.images
    : [
        {
          id: "pending",
          url: presentation.image,
          alt: presentation.alt,
          position: 0,
          concept: true,
        },
      ];
  const initial = Math.max(
    0,
    images.findIndex((image) => image.id === imageId),
  );
  const [active, setActive] = useState(initial);
  const [zoomIndex, setZoomIndex] = useState<number | null>(null);
  const [detailedImageId, setDetailedImageId] = useState<string | null>(null);
  const zoomImage = zoomIndex === null ? undefined : images[zoomIndex];
  const track = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (track.current)
      track.current.scrollLeft = initial * track.current.clientWidth;
  }, [initial]);
  function go(index: number) {
    track.current?.scrollTo({
      left: index * track.current.clientWidth,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }

  function moveHoverZoom(
    event: PointerEvent<HTMLButtonElement>,
    imageId: string,
  ) {
    if (event.pointerType !== "mouse") return;
    const slide = event.currentTarget;
    const alreadyZooming = slide.dataset.hoverZoom === "true";
    if (
      !alreadyZooming &&
      !window.matchMedia("(any-hover: hover) and (any-pointer: fine)").matches
    )
      return;

    const { left, top, width, height } = slide.getBoundingClientRect();
    const x = Math.max(
      0,
      Math.min(100, ((event.clientX - left) / width) * 100),
    );
    const y = Math.max(
      0,
      Math.min(100, ((event.clientY - top) / height) * 100),
    );
    slide.style.setProperty("--gallery-zoom-origin", `${x}% ${y}%`);
    if (!alreadyZooming) {
      slide.dataset.hoverZoom = "true";
      setDetailedImageId(imageId);
    }
  }

  function imageSource(url: string) {
    return url.endsWith("catalog-placeholder.svg") ? presentation.image : url;
  }

  return (
    <div className="product-gallery">
      <div className="gallery-main">
        <div
          className="product-image-track"
          ref={track}
          onScroll={(event) => {
            const { scrollLeft, clientWidth } = event.currentTarget;
            if (clientWidth > 0) {
              const index = Math.round(scrollLeft / clientWidth);
              setActive(Math.max(0, Math.min(index, images.length - 1)));
            }
          }}
          aria-label="Product photographs"
        >
          {images.map((image, index) => (
            <button
              className="gallery-slide"
              key={image.id}
              aria-label={`Zoom image ${index + 1} of ${product.name}`}
              onClick={() => setZoomIndex(index)}
              onPointerEnter={(event) => moveHoverZoom(event, image.id)}
              onPointerMove={(event) => moveHoverZoom(event, image.id)}
              onPointerLeave={resetHoverZoom}
              onPointerCancel={resetHoverZoom}
            >
              <ResponsiveImage
                src={imageSource(image.url)}
                alt={image.alt}
                publicMedia={image.publicMedia}
                preload={index === initial}
                sizes={
                  image.id === detailedImageId ? hoverZoomSizes : gallerySizes
                }
              />
            </button>
          ))}
        </div>
        <button
          className="icon-button zoom-trigger"
          aria-label="Zoom current product image"
          onClick={() => setZoomIndex(active)}
        >
          <Expand size={20} />
        </button>
        {images.length > 1 ? (
          <div className="gallery-arrows">
            <button
              className="icon-button"
              disabled={active === 0}
              onClick={() => go(active - 1)}
              aria-label="Previous product image"
            >
              <ChevronLeft size={20} />
            </button>
            <button
              className="icon-button"
              disabled={active === images.length - 1}
              onClick={() => go(active + 1)}
              aria-label="Next product image"
            >
              <ChevronRight size={20} />
            </button>
          </div>
        ) : null}
        {images.length > 1 && (
          <div
            className="gallery-pagination"
            role="group"
            aria-label="Photo position"
          >
            {images.map((image, index) => (
              <button
                key={image.id}
                type="button"
                aria-label={`Go to photo ${index + 1}`}
                aria-pressed={index === active}
                onClick={() => go(index)}
              />
            ))}
          </div>
        )}
      </div>
      <div className="gallery-thumbnails" aria-label="Select a product image">
        {images.map((image, index) => (
          <button
            key={image.id}
            className={active === index ? "selected" : ""}
            aria-label={`Show product image ${index + 1}`}
            aria-pressed={active === index}
            onClick={() => go(index)}
          >
            <ResponsiveImage
              src={imageSource(image.url)}
              alt=""
              publicMedia={image.publicMedia}
              sizes="72px"
            />
          </button>
        ))}
      </div>
      {presentation.conceptImage ? (
        <p className="gallery-disclosure">
          Concept imagery. Actual product photography is pending.
        </p>
      ) : null}
      {zoomImage ? (
        <Modal title="A closer look." onClose={() => setZoomIndex(null)}>
          <p className="panel-note">
            Scroll to explore the detail. Use your browser zoom to look closer.
          </p>
          <div
            className="zoom-scroll"
            tabIndex={0}
            aria-label="Zoomed product photograph"
          >
            <div className="zoom-canvas">
              <ResponsiveImage
                src={imageSource(zoomImage.url)}
                alt={zoomImage.alt}
                publicMedia={zoomImage.publicMedia}
                sizes="1200px"
              />
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
function ProductVersions({ product }: { product: Product }) {
  const versions = product.linkedVersions;
  const colours = product.details?.colors;
  if (!versions || versions.length < 2) {
    if (!colours?.length) return null;
    return (
      <div className="pdp-colours">
        <p className="pdp-option-label">
          {colours.length === 1 ? "Colour" : "Colours"}
        </p>
        <ul>
          {colours.map((colour, index) => (
            <li key={index}>
              <span
                className="linked-version-swatch"
                style={{ backgroundColor: colour.hex }}
                aria-hidden="true"
              />
              {colour.name}
            </li>
          ))}
        </ul>
      </div>
    );
  }

  const selected = versions.find((item) => item.slug === product.slug);
  return (
    <div
      className="linked-product-versions"
      role="group"
      aria-label="Product versions"
    >
      <p className="pdp-option-label">
        Colour / finish{selected ? `: ${selected.label}` : ""}
      </p>
      <ul>
        {versions.map((item) => {
          const current = item.slug === product.slug;
          const image =
            product.linkedVersionImages?.[item.slug] ??
            (current ? product.images[0] : undefined);
          const hasPhoto =
            image && !image.url.endsWith("catalog-placeholder.svg");
          const choice = (
            <>
              <span className="pdp-version-photo">
                {hasPhoto ? (
                  <ResponsiveImage
                    src={image.url}
                    alt=""
                    publicMedia={image.publicMedia}
                    sizes="104px"
                  />
                ) : (
                  <span
                    className="linked-version-swatch"
                    style={{ backgroundColor: item.swatch ?? undefined }}
                    aria-hidden="true"
                  >
                    {!item.swatch && item.label.slice(0, 1)}
                  </span>
                )}
                {current && (
                  <span className="pdp-version-check">
                    <Check size={12} aria-hidden="true" />
                  </span>
                )}
              </span>
              <span>
                {item.label}
                {!item.available && <small>Out of stock</small>}
              </span>
            </>
          );
          return (
            <li key={item.slug}>
              {current ? (
                <span className="linked-version-choice" aria-current="page">
                  {choice}
                </span>
              ) : (
                <Link
                  className="linked-version-choice"
                  href={`/products/${item.slug}`}
                  prefetch={false}
                  title={item.name}
                >
                  {choice}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function ProductInformationPanels({ product }: { product: Product }) {
  const { details } = product;
  const specifications = [
    ["Material", details?.material],
    ["Size", details?.size],
    [
      "Weight",
      details?.weightGrams ? `Approx. ${details.weightGrams} g` : null,
    ],
    ["Colours", details?.colors?.map((colour) => colour.name).join(", ")],
    ["Category", product.category.name],
    ["SKU", product.sku],
  ].filter(([, value]) => Boolean(value));

  return (
    <div className="pdp-details-panels">
      <section
        className="pdp-detail-panel pdp-description-panel"
        id="product-description"
      >
        <h2>About this piece</h2>
        <p>{product.description}</p>
      </section>
      <section className="pdp-detail-panel" id="product-specifications">
        <h2 className="sr-only">Specifications</h2>
        <dl className="pdp-specifications">
          {specifications.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export function ProductDetail({
  product,
  moveFromWishlist = false,
}: {
  product: Product;
  moveFromWishlist?: boolean;
}) {
  const { saved, toggleSaved, addToBag, removeSaved } = useStorefront();
  const [variantId, setVariantId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [related, setRelated] = useState<Product[]>([]);
  const variant = product.variants.find((item) => item.id === variantId);
  const hasVariants = product.variants.length > 0;
  const selected = !hasVariants || Boolean(variant);
  const available =
    selected && product.available && (!variant || variant.available);
  const max = variant?.maxQuantity ?? product.maxQuantity ?? 0;
  const price = variant?.pricePaise ?? product.pricePaise;
  const comparison =
    product.compareAtPaise && product.compareAtPaise > price
      ? product.compareAtPaise
      : null;
  const discount = comparison
    ? Math.round(((comparison - price) / comparison) * 100)
    : 0;
  const isSaved = saved.includes(product.id);
  const sku = variant?.sku ?? product.sku;

  useEffect(() => {
    const abort = new AbortController();
    api
      .catalog({ category: product.category.slug, limit: "5" }, abort.signal)
      .then((response) =>
        setRelated(
          response.data.filter((item) => item.id !== product.id).slice(0, 4),
        ),
      )
      .catch(() => {});
    return () => abort.abort();
  }, [product.category.slug, product.id]);

  return (
    <div className="shell product-detail-page">
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link href="/" aria-label="Home">
          <House size={16} aria-hidden="true" />
        </Link>
        <ChevronRight size={13} aria-hidden="true" />
        <Link href="/shop">Shop</Link>
        <ChevronRight size={13} aria-hidden="true" />
        <Link href={`/shop/${product.category.slug}`}>
          {product.category.name}
        </Link>
        <ChevronRight size={13} aria-hidden="true" />
        <span aria-current="page">{product.name}</span>
      </nav>
      <div className="product-detail-layout">
        <ProductGallery
          key={variantId ?? "base"}
          product={product}
          imageId={variant?.imageId}
        />
        <div className="product-information">
          <p className="eyebrow">The Tiyas edit / {product.category.name}</p>
          <h1>{product.name}</h1>
          <div className="pdp-rating-row">
            {product.ratingSummary && (
              <RatingSummary
                average={product.ratingSummary.value}
                count={product.ratingSummary.count}
                stars
              />
            )}
            <a className="detail-review-link" href="#customer-reviews">
              Reviews &amp; ratings <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
          <div className="detail-price">
            <strong>
              {hasVariants && !selected && <span>From </span>}
              {formatINR(price)}
            </strong>
            {comparison && <del>{formatINR(comparison)}</del>}
            {discount > 0 && (
              <span className="pdp-discount">{discount}% off</span>
            )}
          </div>
          <p className="product-description">{product.description}</p>
          <ProductVersions product={product} />
          {hasVariants && (
            <fieldset className="pdp-variant-picker">
              <legend className="pdp-option-label">Size / option</legend>
              <div className="pdp-variant-options">
                {product.variants.map((item) => (
                  <label key={item.id}>
                    <input
                      type="radio"
                      className="sr-only"
                      name="product-variant"
                      value={item.id}
                      checked={variantId === item.id}
                      onChange={() => {
                        setVariantId(item.id);
                        setQuantity(1);
                      }}
                    />
                    <span>
                      {item.name}
                      {!item.available && <small>Out of stock</small>}
                    </span>
                  </label>
                ))}
              </div>
              {product.details?.size && (
                <a className="pdp-size-guide" href="#product-specifications">
                  <Ruler size={17} aria-hidden="true" /> Sizing details
                </a>
              )}
            </fieldset>
          )}
          {product.details?.material && (
            <div className="pdp-material">
              <p className="pdp-option-label">Material</p>
              <p>
                <Gem size={20} aria-hidden="true" /> {product.details.material}
              </p>
            </div>
          )}
          <div className="pdp-selection-status">
            <p
              className={`availability ${available ? "in-stock" : ""}`}
              role="status"
            >
              {!selected
                ? "Choose an option to see availability."
                : available
                  ? "In stock"
                  : "This selection is currently out of stock."}
            </p>
            {sku && <p className="sku">SKU: {sku}</p>}
          </div>
        </div>
      </div>
      <div className="purchase-controls">
        <QuantitySelector
          value={quantity}
          max={max}
          disabled={!available || busy}
          onChange={setQuantity}
        />
        <button
          className="action detail-add"
          disabled={!available || busy}
          onClick={async () => {
            setBusy(true);
            try {
              const added = await addToBag(product, variantId, quantity);
              if (added && moveFromWishlist) removeSaved(product.id);
            } finally {
              setBusy(false);
            }
          }}
        >
          <ShoppingBag size={20} aria-hidden="true" />
          {busy
            ? "Checking availability..."
            : !selected
              ? "Choose an option"
              : !available
                ? "Out of stock"
                : "Add to bag"}
        </button>
        <button
          className="detail-save"
          aria-pressed={isSaved}
          onClick={() => toggleSaved(product)}
        >
          <Heart
            size={22}
            fill={isSaved ? "currentColor" : "none"}
            strokeWidth={1.5}
            aria-hidden="true"
          />
          {isSaved ? "Saved to wishlist" : "Save to wishlist"}
        </button>
      </div>
      <ul
        className="pdp-service-list"
        aria-label="Delivery, payment and returns"
      >
        <li>
          <Truck aria-hidden="true" />
          <span>
            <strong>Delivery</strong>Check availability at checkout
          </span>
        </li>
        <li>
          <ShieldCheck aria-hidden="true" />
          <span>
            <strong>Payment</strong>See payment options at checkout
          </span>
        </li>
        <li>
          <RotateCcw aria-hidden="true" />
          <span>
            <strong>Returns</strong>
            <Link href="/info/shipping-returns">View the returns policy</Link>
          </span>
        </li>
      </ul>
      <ProductInformationPanels product={product} />
      <Reviews product={{ id: product.id, slug: product.slug }} />
      {related.length > 0 && (
        <section
          className="related-products"
          aria-labelledby="related-products-heading"
        >
          <h2 id="related-products-heading">You may also like</h2>
          <div className="product-grid">
            {related.map((item) => (
              <ProductCard key={item.id} product={presentProduct(item)} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
