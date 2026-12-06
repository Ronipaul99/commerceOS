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
import { ArrowDown, ChevronLeft, ChevronRight, Expand, Heart } from "lucide-react";
import { ResponsiveImage } from "@/components/ui/responsive-image";
import { Modal } from "@/components/ui/modal";
import { QuantitySelector } from "@/components/storefront/quantity-selector";
import { ProductCard } from "@/components/storefront/product-card";
import { useStorefront } from "@/components/storefront/storefront-provider";
import { api } from "@/lib/api-client";
import { presentProduct } from "@/lib/catalog-presentation";
import { formatINR } from "@/lib/money";
import { Reviews, RatingSummary } from "@/features/reviews/reviews";

const gallerySizes = "(max-width: 599px) 90vw, 50vw";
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
    const x = Math.max(0, Math.min(100, ((event.clientX - left) / width) * 100));
    const y = Math.max(0, Math.min(100, ((event.clientY - top) / height) * 100));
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
            <span>
              {active + 1} / {images.length}
            </span>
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
        <Link href="/shop">Shop</Link>
        <span>/</span>
        <Link href={`/shop/${product.category.slug}`}>
          {product.category.name}
        </Link>
        <span>/</span>
        <span>{product.name}</span>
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
          <a className="detail-review-link" href="#customer-reviews">
            {product.ratingSummary ? (
              <RatingSummary average={product.ratingSummary.value} count={product.ratingSummary.count} />
            ) : "Reviews & ratings"}
            <ArrowDown size={14} aria-hidden="true" />
          </a>
          <div className="detail-price">
            {hasVariants && !selected ? <span>From </span> : null}
            {formatINR(price)}
            {product.compareAtPaise && product.compareAtPaise > price ? (
              <del>{formatINR(product.compareAtPaise)}</del>
            ) : null}
          </div>
          <p className="product-description">{product.description}</p>
          {product.details && (
            <dl className="detail-specifications">
              {product.details.material && (
                <div>
                  <dt>Material</dt>
                  <dd>{product.details.material}</dd>
                </div>
              )}
              {product.details.weightGrams && (
                <div>
                  <dt>Weight</dt>
                  <dd>Approx. {product.details.weightGrams} g</dd>
                </div>
              )}
              {product.details.size && (
                <div>
                  <dt>Size</dt>
                  <dd>{product.details.size}</dd>
                </div>
              )}
              {product.details.colors?.length ? (
                <div>
                  <dt>Colours</dt>
                  <dd>
                    {product.details.colors.map((c) => c.name).join(", ")}
                  </dd>
                </div>
              ) : null}
            </dl>
          )}
          {product.linkedVersions && product.linkedVersions.length > 1 && (
            <div className="linked-product-versions" role="group" aria-label="Product versions">
              <p>Colour or version</p>
              <ul>
                {product.linkedVersions.map((item) => {
                  const choice = (
                    <>
                      {item.swatch && <span className="linked-version-swatch" style={{ backgroundColor: item.swatch }} aria-hidden="true" />}
                      <span>{item.label}{!item.available && <small>Out of stock</small>}</span>
                    </>
                  );
                  return (
                    <li key={item.slug}>
                      {item.slug === product.slug ? (
                        <span className="linked-version-choice" aria-current="page">{choice}</span>
                      ) : (
                        <Link className="linked-version-choice" href={`/products/${item.slug}`} prefetch={false} title={item.name}>
                          {choice}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {hasVariants ? (
            <div className="variant-picker">
              <label htmlFor="product-variant">Size or option</label>
              <select
                id="product-variant"
                value={variantId ?? ""}
                onChange={(event) => {
                  setVariantId(event.target.value || null);
                  setQuantity(1);
                }}
              >
                <option value="">Choose your option</option>
                {product.variants.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {!item.available ? " / Out of stock" : ""}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <p
            className={`availability ${available ? "in-stock" : ""}`}
            role="status"
          >
            {!selected
              ? "Choose an option to see availability."
              : available
                ? "Available for your bag."
                : "This selection is currently out of stock."}
          </p>
          <p className="sku">
            {variant?.sku
              ? `SKU: ${variant.sku}`
              : product.sku
                ? `SKU: ${product.sku}`
                : ""}
          </p>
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
                const added = await addToBag(product, variantId, quantity);
                if (added && moveFromWishlist) removeSaved(product.id);
                setBusy(false);
              }}
            >
              {busy
                ? "Checking availability..."
                : !selected
                  ? "Choose an option"
                  : !available
                    ? "Out of stock"
                    : "Add to bag"}
            </button>
          </div>
          <button
            className="detail-save"
            aria-pressed={saved.includes(product.id)}
            onClick={() => toggleSaved(product)}
          >
            <Heart
              size={19}
              fill={saved.includes(product.id) ? "currentColor" : "none"}
              strokeWidth={1.3}
              aria-hidden="true"
            />
            {saved.includes(product.id)
              ? "Saved to your wishlist"
              : "Save to wishlist"}
          </button>
          <p className="shopping-disclaimer">
            Your bag is saved on this browser. Review delivery and payment
            options at checkout.
          </p>
          <div className="product-accordions">
            <details open>
              <summary>Jewellery care</summary>
              <p>
                Store each piece separately, away from moisture and perfume.
                Wipe gently with a soft, dry cloth. Follow the material-specific
                care notes supplied with your piece.
              </p>
            </details>
            <details>
              <summary>Delivery & returns</summary>
              <p>
                Delivery eligibility and the return window will be confirmed
                before orders open. Visit{" "}
                <Link href="/info/shipping-returns">shipping & returns</Link>{" "}
                for current information.
              </p>
            </details>
          </div>
        </div>
      </div>
      <Reviews product={{ id: product.id, slug: product.slug }} />
      {related.length ? (
        <section className="related-products">
          <p className="eyebrow">The considered pairing</p>
          <h2>Another piece of you.</h2>
          <div className="product-grid">
            {related.map((item) => (
              <ProductCard key={item.id} product={presentProduct(item)} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
