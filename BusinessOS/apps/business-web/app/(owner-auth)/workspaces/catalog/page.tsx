import { notFound } from "next/navigation";
import { CatalogTaxonomy } from "./taxonomy";

export default function CatalogTaxonomyPage() {
  if (process.env.BUSINESSOS_STAGE_GOOGLE_AUTH === "1" || process.env.BUSINESSOS_WORKSPACES_FIXTURE_UI !== "1"
      || process.env.BUSINESSOS_CATALOG_TAXONOMY_FIXTURE_UI !== "1") notFound();
  return <CatalogTaxonomy />;
}
