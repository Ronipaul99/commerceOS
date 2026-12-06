import Image from "next/image";
import { Star } from "lucide-react";
import { googleReviewsResponseSchema, type GoogleReview } from "@tiyas/shared";
import { apiOrigin } from "@/lib/api-server";
import { ProductRail } from "@/features/home/product-rail";
export async function HomeReviews({
  title,
  sectionId,
  previewItems,
}: {
  title: string;
  sectionId: string;
  previewItems?: GoogleReview[];
}) {
  const items = previewItems ?? await fetch(
    `${apiOrigin()}/api/v1/homepage/google-reviews/${encodeURIComponent(sectionId)}`,
    { cache: "no-store", signal: AbortSignal.timeout(5000) },
  )
    .then(async (response) =>
      response.ok
        ? googleReviewsResponseSchema.parse(await response.json()).data
        : [],
    )
    .catch(() => []);
  if (!items.length) return null;

  return (
    <section className="tj-shell tj-home-section experience-home-reviews">
      <div className="experience-section-heading">
        <div>
          <h2>{title || "Customer Reviews"}</h2>
          <p className="google-review-selection">
            Selected by Tiyas Jewel. Ordered by Google Maps relevance.
          </p>
        </div>
        <span className="google-maps-attribution" translate="no">
          Google Maps
        </span>
      </div>
      <ProductRail label="Selected Google Maps reviews">
        {items.map((review) => (
          <article className="experience-review" key={review.approval}>
            <div>
              <span
                className="experience-rating"
                aria-label={`${review.rating} out of 5`}
              >
                <Star size={16} fill="currentColor" aria-hidden="true" />
                {review.rating.toFixed(1)}
              </span>
              {review.published && <small>{review.published}</small>}
            </div>
            {review.text && <p>{review.text}</p>}
            <footer>
              <span className="google-review-author">
                {review.author.photo && (
                  <Image
                    src={review.author.photo}
                    width={30}
                    height={30}
                    alt=""
                    unoptimized
                  />
                )}
                {review.author.url ? (
                  <a href={review.author.url} target="_blank" rel="noreferrer">
                    {review.author.name}
                  </a>
                ) : (
                  <strong>{review.author.name}</strong>
                )}
              </span>
              <a href={review.url} target="_blank" rel="noreferrer">
                View on Google Maps
              </a>
            </footer>
          </article>
        ))}
      </ProductRail>
    </section>
  );
}
