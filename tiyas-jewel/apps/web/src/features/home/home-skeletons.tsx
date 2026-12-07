export function HomeProductSkeleton({
  arrivals = false,
}: {
  arrivals?: boolean;
}) {
  return (
    <div
      className={arrivals ? "tj-home-arrivals-loading" : undefined}
      role="status"
      aria-label="Loading current jewellery"
    >
      {arrivals && (
        <div
          className="loading-block loading-home-toolbar"
          aria-hidden="true"
        />
      )}
      <div
        className={`tj-product-skeleton ${arrivals ? "tj-arrivals-rail" : "loading-showcase-cards"}`}
        aria-hidden="true"
      >
        {Array.from({ length: arrivals ? 6 : 3 }, (_, index) => (
          <div key={index}>
            <span className="loading-block" />
            <i className="loading-block" />
            <i className="loading-block" />
            <b className="loading-block" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function HomeShowcasesSkeleton({ count }: { count: number }) {
  if (!count) return null;
  return (
    <div className="tj-showcases tj-shell">
      {Array.from({ length: count }, (_, index) => (
        <div
          key={index}
          className={`tj-showcase ${index % 2 ? "tj-showcase-reverse" : ""}`}
        >
          <div
            className="tj-showcase-banner loading-block loading-showcase-banner"
            aria-hidden="true"
          />
          <div className="tj-showcase-products">
            <div
              className="loading-block loading-home-toolbar"
              aria-hidden="true"
            />
            <HomeProductSkeleton />
          </div>
        </div>
      ))}
    </div>
  );
}

export function HomeTypesSkeleton() {
  return (
    <div
      className="tj-type-links"
      role="status"
      aria-label="Loading jewellery types"
    >
      {Array.from({ length: 4 }, (_, index) => (
        <span
          className="loading-block loading-home-type"
          aria-hidden="true"
          key={index}
        />
      ))}
    </div>
  );
}

export function HomeReelsSkeleton({ count = 5 }: { count?: number }) {
  if (!count) return null;
  return (
    <div
      className="experience-reels loading-home-reels"
      role="status"
      aria-label="Loading Instagram reels"
    >
      <div className="experience-reels-shell" aria-hidden="true">
        <div className="loading-home-heading">
          <span className="loading-block" />
          <span className="loading-block" />
          <span className="loading-block" />
        </div>
        <div className="experience-reels-carousel">
          <ul className="experience-reel-rail">
            {Array.from({ length: Math.min(5, count) }, (_, index) => (
              <li className="loading-home-reel" key={index}>
                <span className="loading-block" />
              </li>
            ))}
          </ul>
        </div>
        <span className="loading-block loading-home-reels-button" />
      </div>
    </div>
  );
}
