"use client";

import { useState, type FormEvent } from "react";
import { z } from "zod";
import {
  adminAssetSchema,
  googleBusinessListingUrlSchema,
  googleReviewLinkSchema,
  googleReviewSummarySchema,
  type GoogleReviewLink,
  type GoogleReviewSummary,
} from "@tiyas/shared";
import { useAdmin } from "./shell";
import { AdminImage } from "./image";

const ratings = [5, 4, 3, 2, 1] as const;

export function GoogleReviewLinks({
  links,
  summary,
  listingUrl,
  onChange,
}: {
  links: GoogleReviewLink[];
  summary?: GoogleReviewSummary;
  listingUrl?: string;
  onChange: (fields: {
    googleReviewLinks?: GoogleReviewLink[];
    googleReviewSummary?: GoogleReviewSummary;
    googleReviewsUrl?: string;
  }) => void;
}) {
  const { request } = useAdmin();
  const [editing, setEditing] = useState<GoogleReviewLink>();
  const [photo, setPhoto] = useState("");
  const [uploading, setUploading] = useState(false);
  const [reviewError, setReviewError] = useState("");
  const [summaryError, setSummaryError] = useState("");

  function editReview(review?: GoogleReviewLink) {
    setEditing(review);
    setPhoto(review?.details?.photo ?? "");
    setReviewError("");
  }

  async function uploadPhoto(file?: File) {
    if (!file) return;
    setUploading(true);
    setReviewError("");
    try {
      const { data } = await request(
        "/images",
        z.object({ data: adminAssetSchema }),
        {
          method: "POST",
          file,
        },
      );
      setPhoto(data.url);
    } catch (error) {
      setReviewError(
        error instanceof Error ? error.message : "Could not upload the photo.",
      );
    } finally {
      setUploading(false);
    }
  }

  function saveReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const comment = String(fields.get("comment") ?? "").trim();
    const stars = Number(fields.get("stars"));
    const date = String(fields.get("date") ?? "");
    const result = googleReviewLinkSchema.safeParse({
      label: fields.get("name"),
      url: fields.get("link"),
      details:
        comment || stars || date || photo
          ? { comment, stars, date: date || undefined, photo }
          : undefined,
    });
    if (!result.success) {
      setReviewError(
        result.error.issues[0]?.message ?? "Check the review fields.",
      );
      return;
    }
    if (
      links.some(
        (review) =>
          review.url === result.data.url && review.url !== editing?.url,
      )
    ) {
      setReviewError("This Google review link has already been added.");
      return;
    }
    onChange({
      googleReviewLinks: editing
        ? links.map((review) =>
            review.url === editing.url ? result.data : review,
          )
        : [...links, result.data],
    });
    form.reset();
    editReview();
  }

  function saveSummary(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const url = String(fields.get("listingUrl") ?? "").trim();
    const rating = String(fields.get("rating") ?? "");
    const count = String(fields.get("count") ?? "");
    const counts = ratings.map((stars) =>
      String(fields.get(`stars-${stars}`) ?? ""),
    );
    const hasCounts = counts.some(Boolean);
    if (hasCounts && counts.some((value) => value === "")) {
      setSummaryError(
        "Enter a count for all five star levels. Use zero for a level with no reviews.",
      );
      return;
    }
    const listing = googleBusinessListingUrlSchema
      .optional()
      .safeParse(url || undefined);
    const result = googleReviewSummarySchema.optional().safeParse(
      rating || count || hasCounts
        ? {
            rating: rating ? Number(rating) : undefined,
            count: Number(count),
            starCounts: hasCounts ? counts.map(Number) : undefined,
          }
        : undefined,
    );
    if (!listing.success) {
      setSummaryError("Enter the Google Maps link for your business listing.");
      return;
    }
    if (!result.success) {
      setSummaryError(
        result.error.issues[0]?.message ?? "Check the rating details.",
      );
      return;
    }
    setSummaryError("");
    onChange({
      googleReviewSummary: result.data,
      googleReviewsUrl: listing.data,
    });
  }

  return (
    <div className="cms-google-reviews">
      <form className="cms-google-review-fields" onSubmit={saveSummary}>
        <h3>Google listing</h3>
        <label>
          Google business listing link
          <input
            name="listingUrl"
            type="url"
            defaultValue={listingUrl}
            maxLength={2048}
          />
        </label>
        <div className="cms-google-review-grid">
          <label>
            Total Google reviews
            <input
              name="count"
              type="number"
              min="1"
              max="100000000"
              defaultValue={summary?.count}
            />
          </label>
          <label>
            Overall rating out of 5 (optional)
            <input
              name="rating"
              type="number"
              min="1"
              max="5"
              step="0.1"
              defaultValue={summary?.rating}
            />
          </label>
        </div>
        <details open={!!summary?.starCounts}>
          <summary>Review counts by star level</summary>
          <div className="cms-google-review-grid">
            {ratings.map((stars, index) => (
              <label key={stars}>
                {stars}-star reviews
                <input
                  name={`stars-${stars}`}
                  type="number"
                  min="0"
                  max="100000000"
                  defaultValue={summary?.starCounts?.[index]}
                />
              </label>
            ))}
          </div>
        </details>
        {summaryError && (
          <p role="alert" className="admin-error">
            {summaryError}
          </p>
        )}
        <div>
          <button className="admin-button admin-button-light" type="submit">
            Update Google listing
          </button>
        </div>
      </form>

      <h3>Featured Google reviews</h3>
      {links.map((review) => (
        <div
          className="cms-google-review"
          key={review.url}
          role="group"
          aria-label={review.label || review.url}
        >
          <div>
            <strong>{review.label || "Google review"}</strong>
            <small>
              {review.details
                ? `${review.details.stars} / 5`
                : review.label
                  ? "Link only"
                  : "Waiting for review details"}
            </small>
            {!review.label && (
              <small className="cms-google-review-url">{review.url}</small>
            )}
          </div>
          <div className="admin-actions">
            <a
              className="admin-link"
              href={review.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open on Google Maps
            </a>
            <button
              className="admin-link"
              type="button"
              disabled={uploading}
              onClick={() => editReview(review)}
              aria-label={
                review.label ? `Edit ${review.label}` : "Edit review link"
              }
            >
              Edit
            </button>
            <button
              className="admin-link"
              type="button"
              disabled={uploading}
              onClick={() => {
                if (editing?.url === review.url) editReview();
                onChange({
                  googleReviewLinks: links.filter(
                    ({ url }) => url !== review.url,
                  ),
                });
              }}
              aria-label={
                review.label ? `Remove ${review.label}` : "Remove review link"
              }
            >
              Remove
            </button>
          </div>
        </div>
      ))}
      {(editing || links.length < 24) && (
        <form
          className="cms-google-review-fields"
          key={editing?.url ?? "new"}
          onSubmit={saveReview}
        >
          <h3>
            {editing
              ? `Edit ${editing.label || "review link"}`
              : "Add a Google review"}
          </h3>
          <p>
            Copy the individual link using <strong>Share review</strong> on
            Google Maps.
          </p>
          <label>
            Google review link
            <input
              name="link"
              type="url"
              defaultValue={editing?.url}
              maxLength={2048}
              required
            />
          </label>
          <details
            className="cms-google-review-details"
            open={Boolean(editing?.details || editing?.label || reviewError)}
          >
            <summary>Review details (optional)</summary>
            <div>
              <label>
                Reviewer name
                <input
                  name="name"
                  defaultValue={editing?.label}
                  maxLength={80}
                />
              </label>
              <label>
                Original review
                <textarea
                  name="comment"
                  rows={4}
                  maxLength={4000}
                  defaultValue={editing?.details?.comment}
                />
              </label>
              <div className="cms-google-review-grid">
                <label>
                  Review rating
                  <select
                    name="stars"
                    defaultValue={editing?.details?.stars ?? ""}
                  >
                    <option value="">Select stars</option>
                    {ratings.map((stars) => (
                      <option key={stars} value={stars}>
                        {stars} / 5
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Review date (optional)
                  <input
                    name="date"
                    type="date"
                    defaultValue={editing?.details?.date}
                  />
                </label>
              </div>
              <label>
                Reviewer photo (optional)
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={uploading}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    void uploadPhoto(file);
                  }}
                />
              </label>
              {photo && (
                <div className="admin-actions">
                  <AdminImage
                    className="cms-google-review-avatar"
                    src={photo}
                    alt="Reviewer photo preview"
                    width={48}
                    height={48}
                    unoptimized
                  />
                  <button
                    className="admin-link"
                    type="button"
                    disabled={uploading}
                    onClick={() => setPhoto("")}
                  >
                    Remove photo
                  </button>
                </div>
              )}
            </div>
          </details>
          {reviewError && (
            <p role="alert" className="admin-error">
              {reviewError}
            </p>
          )}
          <div className="admin-actions">
            <button
              className="admin-button admin-button-light"
              type="submit"
              disabled={uploading}
            >
              {uploading
                ? "Uploading photo…"
                : editing
                  ? "Update review"
                  : "Add review link"}
            </button>
            {editing && (
              <button
                className="admin-link"
                type="button"
                disabled={uploading}
                onClick={() => editReview()}
              >
                Cancel edit
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
