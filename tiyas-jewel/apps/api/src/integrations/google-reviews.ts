import { createHash } from "node:crypto";
import { z } from "zod";
import {
  contentValueSchema,
  googleReviewSchema,
  type GoogleReview,
} from "@tiyas/shared";
import type { ApiConfig } from "../config/env.js";
import { AdminError } from "../modules/admin/errors.js";

const responseSchema = z.object({
  reviews: z.array(z.unknown()).max(5).default([]),
});
const placeReviewSchema = z.object({
  name: z.string().min(1),
  rating: z.number(),
  text: z.object({ text: z.string() }).optional(),
  originalText: z.object({ text: z.string() }).optional(),
  relativePublishTimeDescription: z.string().optional(),
  googleMapsUri: z.string(),
  authorAttribution: z.object({
    displayName: z.string(),
    uri: z.string().optional(),
    photoUri: z.string().optional(),
  }),
});

export async function fetchGoogleReviews(
  config: Pick<ApiConfig, "GOOGLE_PLACE_ID" | "GOOGLE_PLACES_API_KEY">,
): Promise<GoogleReview[]> {
  const { GOOGLE_PLACE_ID: placeId, GOOGLE_PLACES_API_KEY: apiKey } = config;
  if (!placeId || !apiKey)
    throw new AdminError(
      "GOOGLE_REVIEWS_NOT_CONFIGURED",
      "Set the Google Place ID and Places API key on the server.",
      503,
    );

  try {
    const response = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=en`,
      {
        headers: { "X-Goog-Api-Key": apiKey, "X-Goog-FieldMask": "reviews" },
        cache: "no-store",
        signal: AbortSignal.timeout(3500),
      },
    );
    if (!response.ok) throw Error("Places request failed");
    const place = responseSchema.parse(await response.json());
    return place.reviews.flatMap((entry) => {
      const parsed = placeReviewSchema.safeParse(entry);
      if (!parsed.success) return [];
      const review = parsed.data;
      const text = review.originalText?.text ?? review.text?.text ?? "";
      // Keep only the shop's approval reference. An edit to the text or rating needs a fresh approval.
      const approval = createHash("sha256")
        .update(
          JSON.stringify([
            placeId,
            review.name,
            review.rating,
            text,
            review.authorAttribution.displayName,
          ]),
        )
        .digest("hex");
      const item = googleReviewSchema.safeParse({
        approval,
        rating: review.rating,
        text,
        published: review.relativePublishTimeDescription ?? "",
        url: review.googleMapsUri,
        author: {
          name: review.authorAttribution.displayName,
          url: review.authorAttribution.uri || undefined,
          photo: review.authorAttribution.photoUri || undefined,
        },
      });
      return item.success ? [item.data] : [];
    });
  } catch {
    throw new AdminError(
      "GOOGLE_REVIEWS_UNAVAILABLE",
      "Google reviews could not be loaded. Check the Place ID, the Places API key and billing, then try again.",
      503,
    );
  }
}

export function publishedGoogleApprovals(
  published: unknown,
  sectionId: string,
) {
  const value = contentValueSchema.safeParse(published);
  if (!value.success || value.data.type !== "homepage") return [];
  return (
    value.data.content.sections.find(
      (section) =>
        section.enabled &&
        section.kind === "reviews" &&
        section.id === sectionId,
    )?.googleReviewApprovals ?? []
  );
}
