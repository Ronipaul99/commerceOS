import { ArrowUpRight } from "lucide-react";
import type { ContentSection, GoogleReviewSummary } from "@tiyas/shared";
import { ResponsiveImage } from "@/components/ui/responsive-image";
import { ReviewRail } from "./review-rail";

const countFormat = new Intl.NumberFormat("en-IN");
const reviewDate = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeZone: "UTC",
});

function Stars({ rating }: { rating: number }) {
  return (
    <span
      className="tj-review-stars"
      role="img"
      aria-label={`${rating} out of 5 stars`}
    >
      <span aria-hidden="true">★★★★★</span>
      <span aria-hidden="true" style={{ width: `${rating * 20}%` }}>
        ★★★★★
      </span>
    </span>
  );
}

function RatingSummary({ summary }: { summary: GoogleReviewSummary }) {
  return (
    <div className="tj-review-scoreboard">
      <p className="tj-review-source">
        Google <span>Reviews</span>
      </p>
      <div className="tj-review-overall">
        {summary.rating === undefined ? (
          <>
            <p>
              <strong>{countFormat.format(summary.count)}</strong>
            </p>
            <p className="tj-review-count">
              {summary.count === 1 ? "Google review" : "Google reviews"}
            </p>
          </>
        ) : (
          <>
            <p>
              <strong>{summary.rating.toFixed(1)}</strong> / 5
            </p>
            <Stars rating={summary.rating} />
            <p className="tj-review-count">
              Based on {countFormat.format(summary.count)}{" "}
              {summary.count === 1 ? "review" : "reviews"}
            </p>
          </>
        )}
      </div>
      {summary.starCounts && (
        <ul
          className="tj-review-breakdown"
          aria-label="Google review breakdown"
        >
          {summary.starCounts.map((count, index) => {
            const stars = 5 - index;
            const percent = (100 * count) / summary.count;
            return (
              <li key={stars}>
                <span>
                  {stars}{" "}
                  <span className="tj-review-gold" aria-hidden="true">
                    ★
                  </span>
                </span>
                <meter
                  min={0}
                  max={summary.count}
                  value={count}
                  aria-label={`${stars}-star reviews: ${count}`}
                />
                <span>{Math.round(percent)}%</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function HomeReviews({ section }: { section: ContentSection }) {
  const {
    id,
    title,
    googleReviewLinks = [],
    googleReviewSummary: summary,
    googleReviewsUrl,
  } = section;
  const links = googleReviewLinks.filter(({ label }) => label);
  if (!links.length && !summary && !googleReviewsUrl) return null;
  return (
    <section className="tj-google-reviews" aria-labelledby={`reviews-${id}`}>
      <div className="tj-shell">
        <header className="tj-review-intro">
          <p>{title || "Customer Reviews"}</p>
          <h2 id={`reviews-${id}`}>
            Loved by <em>Our Customers</em>
          </h2>
          <span>Real reviews from our customers on Google</span>
        </header>

        {summary && <RatingSummary summary={summary} />}

        {links.length > 0 && (
          <ReviewRail>
            {links.map(({ label, url, details }) => (
              <li key={url} className="tj-google-review-card">
                <div className="tj-review-card-head">
                  {details?.photo ? (
                    <div className="tj-review-avatar">
                      <ResponsiveImage
                        src={details.photo}
                        alt=""
                        sizes="56px"
                      />
                    </div>
                  ) : (
                    details && (
                      <span
                        className="tj-review-avatar tj-review-initials"
                        aria-hidden="true"
                      >
                        {label
                          .split(/\s+/)
                          .slice(0, 2)
                          .map((word) => Array.from(word)[0])
                          .join("")
                          .toLocaleUpperCase()}
                      </span>
                    )
                  )}
                  <div className="tj-review-byline">
                    <strong>{label}</strong>
                    {details && (
                      <div className="tj-review-meta">
                        <Stars rating={details.stars} />
                        {details.date && (
                          <time dateTime={details.date}>
                            {reviewDate.format(new Date(details.date))}
                          </time>
                        )}
                      </div>
                    )}
                  </div>
                  {details && (
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="tj-review-source-link"
                      aria-label={`Read ${label}'s review on Google Maps`}
                    >
                      <ArrowUpRight size={18} aria-hidden="true" />
                    </a>
                  )}
                </div>
                {details ? (
                  <blockquote>{details.comment}</blockquote>
                ) : (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tj-review-link"
                  >
                    Read review on Google Maps
                  </a>
                )}
              </li>
            ))}
          </ReviewRail>
        )}

        {googleReviewsUrl && (
          <a
            className="tj-review-all"
            href={googleReviewsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            View All Google Reviews{" "}
            <ArrowUpRight size={18} aria-hidden="true" />
          </a>
        )}
      </div>
    </section>
  );
}
