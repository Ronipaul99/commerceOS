import { PurchaseSteps } from "./purchase-ui";
import { HomeProductSkeleton } from "@/features/home/home-skeletons";

function Lines() {
  return (
    <>
      <span className="loading-block loading-title" />
      <span className="loading-block loading-line" />
      <span className="loading-block loading-line loading-short" />
    </>
  );
}

export function CatalogCardsSkeleton({
  view = "grid",
}: {
  view?: "grid" | "list";
}) {
  return (
    <div
      className={`cl-product-grid catalog-skeleton ${view === "list" ? "cl-list-view" : ""}`}
      role="status"
      aria-label="Loading products"
    >
      {Array.from({ length: view === "list" ? 3 : 12 }, (_, index) => (
        <div className="loading-catalog-card" aria-hidden="true" key={index}>
          <span className="loading-block loading-catalog-photo" />
          <div className="loading-catalog-copy">
            <Lines />
            <span className="loading-block loading-control" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function CatalogPageSkeleton() {
  return (
    <div className="cl-page loading-catalog-page">
      <div className="cl-shell">
        <div
          className="loading-block loading-catalog-banner"
          aria-hidden="true"
        />
        <div className="catalog-layout cl-catalog-layout">
          <div className="desktop-filters loading-panel" aria-hidden="true">
            <Lines />
            <Lines />
          </div>
          <div className="catalog-results">
            <div className="loading-catalog-toolbar" aria-hidden="true">
              <span className="loading-block loading-title" />
              <span className="loading-block loading-control" />
            </div>
            <CatalogCardsSkeleton />
          </div>
        </div>
      </div>
    </div>
  );
}

export function HomePageSkeleton() {
  return (
    <div
      className="festival-home loading-home"
      role="status"
      aria-label="Loading the homepage"
    >
      <div className="loading-block loading-home-banner" aria-hidden="true" />
      <div className="tj-shell loading-home-links" aria-hidden="true">
        {Array.from({ length: 8 }, (_, index) => (
          <span className="loading-block" key={index} />
        ))}
      </div>
      <div className="tj-shell tj-home-section" aria-hidden="true">
        <div className="loading-home-heading">
          <span className="loading-block" />
          <span className="loading-block" />
        </div>
        <div className="loading-home-editorial">
          {[0, 1, 2].map((index) => <span className="loading-block" key={index} />)}
        </div>
      </div>
      <div className="tj-shell tj-home-section" aria-hidden="true">
        <div className="loading-home-heading"><span className="loading-block" /></div>
        <HomeProductSkeleton arrivals />
      </div>
    </div>
  );
}

export function ProductPageSkeleton() {
  return (
    <div
      className="loading-product"
      role="status"
      aria-label="Loading product details"
    >
      <span
        className="loading-block loading-line loading-product-path"
        aria-hidden="true"
      />
      <div className="loading-product-layout" aria-hidden="true">
        <div className="loading-product-photos">
          <div className="loading-product-thumbs">
            {[0, 1, 2].map((index) => (
              <span className="loading-block" key={index} />
            ))}
          </div>
          <span className="loading-block loading-product-photo" />
        </div>
        <div className="loading-product-copy">
          <Lines />
          <span className="loading-block loading-title" />
          <Lines />
          <div className="loading-product-options">
            {[0, 1, 2].map((index) => (
              <span className="loading-block loading-control" key={index} />
            ))}
          </div>
          <span className="loading-block loading-control loading-product-buy" />
        </div>
      </div>
    </div>
  );
}

export function PurchaseBodySkeleton({
  checkout = false,
}: {
  checkout?: boolean;
}) {
  return (
    <div
      className={
        checkout
          ? "checkout-grid loading-purchase"
          : "bag-layout loading-purchase"
      }
      role="status"
      aria-label={
        checkout
          ? "Preparing your checkout"
          : "Checking your bag against the current catalogue"
      }
    >
      <div className="loading-panel" aria-hidden="true">
        {checkout ? (
          <>
            <Lines />
            <div className="loading-form-fields">
              {[0, 1, 2, 3].map((index) => (
                <span className="loading-block loading-control" key={index} />
              ))}
            </div>
            <Lines />
          </>
        ) : (
          <div className="loading-bag-line">
            <span className="loading-block loading-catalog-photo" />
            <div>
              <Lines />
              <span className="loading-block loading-control" />
            </div>
          </div>
        )}
      </div>
      <div
        className="loading-panel loading-purchase-summary"
        aria-hidden="true"
      >
        <Lines />
        <span className="loading-block loading-control" />
      </div>
    </div>
  );
}

export function PurchasePageSkeleton({
  checkout = false,
}: {
  checkout?: boolean;
}) {
  return (
    <div
      className={`purchase-page ${checkout ? "checkout-redesign" : "bag-page"}`}
    >
      <div className="purchase-shell">
        <PurchaseSteps current={checkout ? "checkout" : "bag"} />
        <header className={checkout ? "checkout-intro" : "bag-heading"}>
          <h1>{checkout ? "Secure Checkout" : "Shopping Bag"}</h1>
        </header>
        <PurchaseBodySkeleton checkout={checkout} />
      </div>
    </div>
  );
}

export function OrderSkeleton() {
  return (
    <section className="purchase-page order-result-page">
      <div
        className="purchase-shell loading-order"
        role="status"
        aria-label="Retrieving your private order"
      >
        <div className="loading-panel" aria-hidden="true">
          <span className="loading-block loading-order-seal" />
          <Lines />
        </div>
        <div className="loading-panel" aria-hidden="true">
          <Lines />
          <Lines />
        </div>
      </div>
    </section>
  );
}
