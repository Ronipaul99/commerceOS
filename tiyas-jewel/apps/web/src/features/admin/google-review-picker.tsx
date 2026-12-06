"use client";

import { useState } from "react";
import { googleReviewsResponseSchema, type GoogleReview } from "@tiyas/shared";
import { useAdmin } from "./shell";

export function GoogleReviewPicker({
  approvals,
  onChange,
}: {
  approvals: string[];
  onChange: (approvals: string[]) => void;
}) {
  const { request } = useAdmin();
  const [reviews, setReviews] = useState<GoogleReview[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const { data } = await request(
        "/content/google-reviews",
        googleReviewsResponseSchema,
      );
      setReviews(data);
    } catch (failure) {
      setReviews(null);
      setError(
        failure instanceof Error
          ? failure.message
          : "Google reviews could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }

  const available = new Set(reviews?.map((review) => review.approval));
  const unavailable =
    reviews === null
      ? 0
      : approvals.filter((approval) => !available.has(approval)).length;
  return (
    <div className="cms-google-reviews" aria-busy={loading}>
      <p>
        Select the Google reviews to show, then publish the homepage. Approval
        applies to the review text and rating you see here.
      </p>
      <div className="admin-actions">
        <button
          type="button"
          className="admin-button admin-button-light"
          onClick={load}
          disabled={loading}
        >
          {loading ? "Loading Google reviews…" : "Load Google reviews"}
        </button>
        {approvals.length > 0 && (
          <button
            type="button"
            className="admin-button admin-button-light"
            onClick={() => onChange([])}
          >
            Clear selection
          </button>
        )}
      </div>
      <p role="status">{approvals.length} selected</p>
      {error && (
        <p role="alert" className="admin-error">
          {error}
        </p>
      )}
      {reviews?.length === 0 && (
        <p>Google returned no reviews for this listing.</p>
      )}
      {unavailable > 0 && (
        <p>
          {unavailable} selected{" "}
          {unavailable === 1 ? "review is" : "reviews are"} unavailable in the
          current Google results.{" "}
          <button
            type="button"
            className="admin-link"
            onClick={() =>
              onChange(approvals.filter((approval) => available.has(approval)))
            }
          >
            Remove unavailable selections
          </button>
        </p>
      )}
      {reviews?.map((review) => {
        const checked = approvals.includes(review.approval);
        return (
          <article className="cms-google-review" key={review.approval}>
            <label className="admin-check">
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && approvals.length >= 5}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...approvals, review.approval]
                      : approvals.filter((id) => id !== review.approval),
                  )
                }
              />
              Include review by {review.author.name} ({review.rating}/5)
            </label>
            {review.text && <p>{review.text}</p>}
            <a
              className="admin-link"
              href={review.url}
              target="_blank"
              rel="noreferrer"
            >
              View on Google Maps
            </a>
          </article>
        );
      })}
    </div>
  );
}
