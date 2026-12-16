import { notFound } from "next/navigation";
import { Products } from "./products";

export default function ProductsPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI !== "1" || process.env.BUSINESSOS_CATALOG_PRODUCTS_FIXTURE_UI !== "1") notFound();
  return <Products pricingEnabled={process.env.BUSINESSOS_PRICING_FIXTURE_UI === "1"} mediaEnabled={process.env.BUSINESSOS_CATALOG_MEDIA_FIXTURE_UI === "1"} />;
}
