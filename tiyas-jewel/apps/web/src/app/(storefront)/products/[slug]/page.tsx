import { notFound } from "next/navigation";
import { slugSchema } from "@tiyas/shared";
import { serverApi } from "@/lib/api-server";
import { ApiClientError } from "@/lib/api-client";
import { ProductDetail } from "@/features/shopping/product-detail";
import "@fontsource/cormorant-garamond/latin-500.css";
import "@fontsource/cormorant-garamond/latin-500-italic.css";
import "@fontsource/cormorant-garamond/latin-600.css";
import "../../../product-detail.css";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  if (!slugSchema.safeParse(slug).success) notFound();
  const response = await serverApi()
    .product(slug)
    .catch((error) => {
      if (error instanceof ApiClientError && error.status === 404) notFound();
      throw error;
    });
  return (
    <ProductDetail
      key={response.data.id}
      product={response.data}
      moveFromWishlist={query.moveFromWishlist === "true"}
    />
  );
}
