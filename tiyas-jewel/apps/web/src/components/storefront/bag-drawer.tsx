"use client";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowRight,
  Heart,
  Info,
  LockKeyhole,
  PackageOpen,
  ShoppingBag,
  Trash2,
  Truck,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { ResponsiveImage } from "@/components/ui/responsive-image";
import { presentProduct } from "@/lib/catalog-presentation";
import { formatINR } from "@/lib/money";
import { cartKey } from "@/lib/shopping-storage";
import { LotusMark } from "./brand-mark";
import { QuantitySelector } from "./quantity-selector";
import { useStorefront } from "./storefront-provider";

const bagTitle = "Your bag.";

export function BagDrawer({ onClose }: { onClose: () => void }) {
  const {
    cart,
    cartRefs,
    cartStatus,
    cartError,
    storageWarning,
    removeFromBag,
    moveToWishlist,
    updateQuantity,
    refreshCart,
  } = useStorefront();
  const [wishlistMessage, setWishlistMessage] = useState<{
    text: string;
    error: boolean;
  } | null>(null);
  const count = cartRefs.reduce((total, line) => total + line.quantity, 0);
  const canCheckout =
    cart.items.length > 0 &&
    cart.items.every((line) => line.status === "ready");

  return (
    <Modal
      title={bagTitle}
      className="bag-drawer"
      onClose={onClose}
      side
      heading={(titleId) => (
        <>
          <div className="bag-drawer-brand">
            <div>
              <LotusMark />
              <span>
                Tiyas <small>Jewels</small>
              </span>
            </div>
          </div>
          <div className="bag-drawer-title">
            <h2 id={titleId} aria-label={bagTitle}>
              Your Bag
            </h2>
            <span aria-live="polite">
              ({count} {count === 1 ? "item" : "items"})
            </span>
          </div>
        </>
      )}
    >
      {wishlistMessage && (
        <p
          className={
            wishlistMessage.error ? "shopping-warning" : "bag-drawer-message"
          }
          role={wishlistMessage.error ? "alert" : "status"}
        >
          {wishlistMessage.text}
        </p>
      )}
      {storageWarning && (
        <p className="shopping-warning" role="status">
          {storageWarning}
        </p>
      )}
      {cartStatus === "loading" ? (
        <p className="bag-drawer-state" role="status">
          Checking your bag against the current catalogue...
        </p>
      ) : cartStatus === "error" ? (
        <div className="bag-drawer-state" role="alert">
          <h3>Your selection is safe.</h3>
          <p>{cartError}</p>
          <button
            className="bag-drawer-button"
            type="button"
            onClick={refreshCart}
          >
            Try again
          </button>
        </div>
      ) : !cartRefs.length ? (
        <div className="bag-drawer-state">
          <ShoppingBag size={34} aria-hidden="true" />
          <h3>A little room for something lovely.</h3>
          <p>Your bag is waiting for a piece that feels like you.</p>
          <Link className="bag-drawer-button" href="/shop" onClick={onClose}>
            Discover the collection <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      ) : (
        <>
          <div className="cart-lines bag-drawer-lines">
            {cart.items.map((line) => {
              const key = cartKey(line);
              const product = line.product;
              const display = product ? presentProduct(product) : null;
              const variant = product?.variants.find(
                (item) => item.id === line.variantId,
              );
              const photo = product?.images.find(
                (image) => image.id === variant?.imageId,
              );
              const mainPhoto = product?.images[0];
              const colors = product?.details?.colors;
              const finish =
                (colors?.length === 1 ? colors[0]?.name : undefined) ??
                (product?.details?.subtitle || product?.details?.material);
              const href = product ? `/products/${product.slug}` : null;
              const name = product?.name ?? "unavailable item";

              return (
                <article className="bag-drawer-line" key={key}>
                  {display && href ? (
                    <Link
                      className="bag-drawer-image"
                      href={href}
                      onClick={onClose}
                    >
                      <ResponsiveImage
                        src={photo?.url ?? display.image}
                        alt={photo?.alt || display.alt}
                        publicMedia={
                          (
                            photo ??
                            (mainPhoto?.url === display.image
                              ? mainPhoto
                              : undefined)
                          )?.publicMedia
                        }
                        sizes="(max-width: 599px) 27vw, 220px"
                      />
                    </Link>
                  ) : (
                    <div className="bag-drawer-image bag-drawer-image-missing">
                      <ShoppingBag aria-hidden="true" />
                    </div>
                  )}
                  <div className="bag-drawer-line-detail">
                    <h3>
                      {href ? (
                        <Link href={href} onClick={onClose}>
                          {name}
                        </Link>
                      ) : (
                        "This piece is no longer listed"
                      )}
                    </h3>
                    {(finish || variant) && (
                      <p className="bag-drawer-finish">
                        {finish}
                        {variant &&
                          variant.name !== finish &&
                          (finish ? ` · ${variant.name}` : variant.name)}
                      </p>
                    )}
                    <p className="bag-drawer-price">
                      {line.quantity > 0
                        ? formatINR(line.lineTotalPaise)
                        : "Unavailable"}
                    </p>
                    {line.status !== "ready" && (
                      <p className="shopping-warning">
                        {line.status === "adjusted"
                          ? `Only ${line.quantity} available. The subtotal reflects this quantity.`
                          : line.status === "variant_required"
                            ? "Choose a size or option on the product page."
                            : "This selection is currently unavailable and is excluded from the subtotal."}
                      </p>
                    )}
                    <div className="bag-drawer-line-actions">
                      {line.quantity > 0 && (
                        <QuantitySelector
                          value={line.quantity}
                          max={line.maxQuantity}
                          label={`Quantity for ${name}`}
                          onChange={(quantity) => {
                            void updateQuantity(key, quantity);
                          }}
                        />
                      )}
                      <button
                        className="bag-drawer-line-action"
                        type="button"
                        aria-label={`Remove ${name} from bag`}
                        onClick={() => removeFromBag(key)}
                      >
                        <Trash2 aria-hidden="true" /> Remove
                      </button>
                    </div>
                    {product && (
                      <button
                        className="bag-drawer-line-action bag-drawer-save"
                        type="button"
                        onClick={() => {
                          const error = moveToWishlist(key, product);
                          setWishlistMessage({
                            error: Boolean(error),
                            text: error ?? `${name} moved to your wishlist.`,
                          });
                        }}
                      >
                        <Heart aria-hidden="true" /> Move to Wishlist
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <p className="bag-drawer-delivery">
            <Truck aria-hidden="true" /> Check delivery to your PIN code at
            checkout.
          </p>
          <section
            className="cart-summary bag-drawer-summary"
            aria-label="Order summary"
          >
            <h3>Order Summary</h3>
            <dl>
              <div>
                <dt>Subtotal</dt>
                <dd>{formatINR(cart.subtotalPaise)}</dd>
              </div>
              <div>
                <dt>
                  Estimated Shipping <Info aria-hidden="true" />
                </dt>
                <dd>Calculated at checkout</dd>
              </div>
              <div>
                <dt>
                  Taxes <Info aria-hidden="true" />
                </dt>
                <dd>Confirmed at checkout</dd>
              </div>
              <div className="bag-drawer-total">
                <dt>Estimated total</dt>
                <dd>
                  <strong>{formatINR(cart.subtotalPaise)}</strong>
                </dd>
              </div>
            </dl>
          </section>
          <div className="bag-drawer-links">
            {canCheckout ? (
              <Link
                className="bag-drawer-button bag-drawer-checkout"
                href="/checkout"
                onClick={onClose}
              >
                <LockKeyhole aria-hidden="true" />
                <span>Proceed to Checkout</span>
                <ArrowRight aria-hidden="true" />
              </Link>
            ) : (
              <p className="shopping-warning">
                Review unavailable or adjusted selections before checkout.
              </p>
            )}
            <Link
              className="bag-drawer-button bag-drawer-button-outline"
              href="/cart"
              onClick={onClose}
            >
              View Bag
            </Link>
          </div>
          <div className="bag-drawer-divider">
            <LotusMark />
          </div>
          <ul className="bag-drawer-benefits" aria-label="Shopping information">
            <li>
              <LockKeyhole aria-hidden="true" /> <span>Secure Payments</span>
            </li>
            <li>
              <Link href="/info/shipping-returns" onClick={onClose}>
                <PackageOpen aria-hidden="true" />{" "}
                <span>Returns Information</span>
              </Link>
            </li>
            <li>
              <Truck aria-hidden="true" /> <span>Delivery in India</span>
            </li>
          </ul>
        </>
      )}
    </Modal>
  );
}
