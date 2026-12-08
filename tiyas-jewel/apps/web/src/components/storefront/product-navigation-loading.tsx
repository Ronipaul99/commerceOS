"use client";
import { useLinkStatus } from "next/link";
import { createPortal } from "react-dom";
import { ProductPageSkeleton } from "./storefront-skeletons";

export function ProductNavigationLoading() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return createPortal(
    <div className="loading-product-navigation">
      <ProductPageSkeleton />
    </div>,
    document.body,
  );
}
