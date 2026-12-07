import { Suspense } from "react";
import { notFound } from "next/navigation";
import { slugSchema } from "@tiyas/shared";
import { CatalogPage } from "@/features/shopping/catalog-page";
import { CatalogPageSkeleton } from "@/components/storefront/storefront-skeletons";
export default async function Page({
  params,
}: {
  params: Promise<{ category?: string[] }>;
}) {
  const { category } = await params;
  if (
    category &&
    (category.length > 1 || !slugSchema.safeParse(category[0]).success)
  )
    notFound();
  return (
    <Suspense fallback={<CatalogPageSkeleton />}>
      <CatalogPage categorySlug={category?.[0]} />
    </Suspense>
  );
}
