"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

export function ReviewRail({ children }: { children: ReactNode }) {
  const id = useId();
  const track = useRef<HTMLUListElement>(null);
  const [navigation, setNavigation] = useState({ pages: 1, current: 0 });

  useEffect(() => {
    const element = track.current;
    if (!element) return;
    const update = () => {
      const end = element.scrollWidth - element.clientWidth;
      const step =
        element.clientWidth +
        (parseFloat(getComputedStyle(element).columnGap) || 0);
      const pages = Math.max(1, Math.ceil((end - 2) / step) + 1);
      const current =
        element.scrollLeft >= end - 2
          ? pages - 1
          : Math.round(element.scrollLeft / step);
      setNavigation((old) =>
        old.pages === pages && old.current === current
          ? old
          : { pages, current },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    element.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener("scroll", update);
    };
  }, []);

  function goTo(page: number) {
    const element = track.current;
    if (!element || navigation.pages < 2) return;
    const step =
      element.clientWidth +
      (parseFloat(getComputedStyle(element).columnGap) || 0);
    const left = Math.min(
      element.scrollWidth - element.clientWidth,
      page * step,
    );
    element.scrollTo({
      left,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }

  return (
    <div className="tj-review-carousel">
      <ul
        ref={track}
        id={id}
        className="tj-review-track"
        tabIndex={0}
        aria-label="Featured Google reviews"
      >
        {children}
      </ul>
      {navigation.pages > 1 && (
        <div className="tj-review-controls">
          <button
            className="tj-review-arrow"
            type="button"
            aria-label="Previous reviews"
            aria-controls={id}
            disabled={!navigation.current}
            onClick={() => goTo(navigation.current - 1)}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <div className="tj-review-dots">
            {Array.from({ length: navigation.pages }, (_, page) => (
              <button
                type="button"
                key={page}
                aria-label={`Show review page ${page + 1}`}
                aria-controls={id}
                aria-current={page === navigation.current ? "true" : undefined}
                onClick={() => goTo(page)}
              />
            ))}
          </div>
          <button
            className="tj-review-arrow"
            type="button"
            aria-label="Next reviews"
            aria-controls={id}
            disabled={navigation.current === navigation.pages - 1}
            onClick={() => goTo(navigation.current + 1)}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
