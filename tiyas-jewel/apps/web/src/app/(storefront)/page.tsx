import { Suspense } from "react";
import { Homepage } from "@/features/home/homepage";
import { ContentHomepage } from "@/features/home/content-homepage";
import { publishedContentWithMedia } from "@/lib/content-server";
import { PublicMediaProvider } from "@/components/ui/responsive-image";
import { HomePageSkeleton } from "@/components/storefront/storefront-skeletons";
export const dynamic = "force-dynamic";
export default function HomePage() {
  return <Suspense fallback={<HomePageSkeleton />}><HomeContent /></Suspense>;
}

async function HomeContent() {
  const published = await publishedContentWithMedia("homepage");
  if (published?.data?.type !== "homepage") return <Homepage />;
  return (
    <PublicMediaProvider value={published.media ?? {}}>
      <ContentHomepage content={published.data.content} />
    </PublicMediaProvider>
  );
}
