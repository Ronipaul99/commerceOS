import { cache } from "react";
import { unstable_cache } from "next/cache";
import { reelsResponseSchema, type ReelLink } from "@tiyas/shared";
import { apiOrigin } from "@/lib/api-server";
import { ReelGallery, type ReelCard } from "./reels";
import { fetchReelMetadata } from "./reel-cover";

const publicReelMetadata = unstable_cache(
  fetchReelMetadata,
  ["instagram-reel-metadata"],
  {
    revalidate: 900,
  },
);
export const legacyReels = cache(async () =>
  fetch(`${apiOrigin()}/api/v1/reels`, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  })
    .then(async (response) =>
      response.ok ? reelsResponseSchema.parse(await response.json()).data : [],
    )
    .catch(() => []),
);

export async function HomeReels({
  title = "Shop Our Reels",
  description,
  ids = [],
  links,
}: {
  title?: string;
  description?: string;
  ids?: string[];
  links?: ReelLink[];
}) {
  let items: ReelCard[];
  if (links) {
    items = await Promise.all(
      links.map(async (link) => ({
        ...link,
        id: link.instagramUrl,
        ...(await publicReelMetadata(link.instagramUrl)),
      })),
    );
  } else {
    const all = await legacyReels();
    items = ids.length
      ? ids.flatMap((id) => all.filter((r) => r.id === id))
      : all.slice(0, 8);
  }
  return <ReelGallery items={items} title={title} description={description} />;
}
