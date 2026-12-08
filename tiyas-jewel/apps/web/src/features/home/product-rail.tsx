"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
export function ProductRail({
  children,
  label,
  className = "",
  heading,
  description,
  viewAll,
}: {
  children: ReactNode;
  label: string;
  className?: string;
  heading?: string;
  description?: string;
  viewAll?: { href: string; label: string };
}) {
  const track = useRef<HTMLDivElement>(null);
  const id = useId();
  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const updateEdges = () => {
      const start = el.scrollLeft <= 2;
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 3;
      setEdges((previous) =>
        start === previous.start && end === previous.end
          ? previous
          : { start, end },
      );
    };
    updateEdges();
    el.addEventListener("scroll", updateEdges, { passive: true });
    const observer = new ResizeObserver(updateEdges);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", updateEdges);
      observer.disconnect();
    };
  }, [children]);
  function move(delta: number) {
    const el = track.current;
    if (el) {
      const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
      el.scrollBy({
        left: delta * (el.clientWidth + gap),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
    }
  }
  const controls = (
    <div
      className="tj-rail-controls"
      hidden={!viewAll && edges.start && edges.end}
    >
      <button
        type="button"
        className="tj-carousel-arrow"
        aria-label={`Previous ${label.toLowerCase()}`}
        aria-controls={id}
        disabled={edges.start}
        onClick={() => move(-1)}
      >
        <ChevronLeft size={19} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="tj-carousel-arrow"
        aria-label={`Next ${label.toLowerCase()}`}
        aria-controls={id}
        disabled={edges.end}
        onClick={() => move(1)}
      >
        <ChevronRight size={19} aria-hidden="true" />
      </button>
    </div>
  );
  return (
    <div className={`tj-rail-wrap ${className}`}>
      {viewAll && (
        <header className="tj-rail-toolbar">
          {heading && (
            <div className="tj-rail-heading">
              <h3>{heading}</h3>
              {description && <p>{description}</p>}
            </div>
          )}
          <div className="tj-rail-actions">
            {controls}
            <Link
              className="tj-rail-view-all"
              href={viewAll.href}
              aria-label={viewAll.label}
            >
              View all
            </Link>
          </div>
        </header>
      )}
      <div
        className="tj-product-rail"
        id={id}
        ref={track}
        role="group"
        aria-label={label}
        tabIndex={0}
        onFocusCapture={(event) => {
          const el = event.currentTarget;
          const card = (event.target as HTMLElement).closest<HTMLElement>(
            ".tj-product-card",
          );
          const first = el.querySelector<HTMLElement>(
            ":scope > .tj-product-card",
          );
          if (!card || !first || card.parentElement !== el) return;
          const left = card.offsetLeft - first.offsetLeft;
          if (
            left >= el.scrollLeft - 1 &&
            left + card.offsetWidth <= el.scrollLeft + el.clientWidth + 1
          )
            return;
          el.scrollTo({
            left: left < el.scrollLeft ? left : left + card.offsetWidth - el.clientWidth,
            behavior: "instant",
          });
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            move(event.key === "ArrowRight" ? 1 : -1);
          }
        }}
      >
        {children}
      </div>
      {!viewAll && controls}
    </div>
  );
}
