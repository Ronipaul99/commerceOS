"use client";
import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Instagram,
  Play,
} from "lucide-react";
import type { ReelLink } from "@tiyas/shared";
import { LotusMark } from "@/components/storefront/brand-mark";
import { imageSkeletonProps, ResponsiveImage } from "@/components/ui/responsive-image";

export type ReelCard = ReelLink & {
  id: string;
  poster?: string;
  duration?: number;
};

const instagramReels = "https://www.instagram.com/tiyasjewel/reels/";
const reelImageSizes =
  "(min-width: 1600px) 18vw, (min-width: 768px) 24vw, 33vw";

function pageStep(track: HTMLUListElement) {
  return (
    track.clientWidth + (parseFloat(getComputedStyle(track).columnGap) || 0)
  );
}

function ReelCover({ src }: { src: string }) {
  const [unavailable, setUnavailable] = useState(false);
  if (unavailable) return null;
  if (src.startsWith("/"))
    return <ResponsiveImage src={src} alt="" sizes={reelImageSizes} skeleton />;

  return (
    <Image
      {...imageSkeletonProps()}
      src={src}
      alt=""
      fill
      sizes={reelImageSizes}
      unoptimized
      referrerPolicy="no-referrer"
      onError={() => setUnavailable(true)}
      className="experience-reel-cover"
    />
  );
}

function ReelMark({ className }: { className: string }) {
  return (
    <span className={className} aria-hidden="true">
      <Clapperboard />
      <Play fill="currentColor" />
    </span>
  );
}

export function ReelGallery({
  items,
  title,
  description,
}: {
  items: ReelCard[];
  title: string;
  description?: string;
}) {
  const rail = useRef<HTMLUListElement>(null);
  const railId = useId();
  const [navigation, setNavigation] = useState({ pages: 1, current: 0 });

  useEffect(() => {
    const track = rail.current;
    if (!track) return;
    const update = () => {
      const end = track.scrollWidth - track.clientWidth;
      const step = pageStep(track);
      if (!step) return;
      const pages = Math.max(1, Math.ceil((end - 2) / step) + 1);
      const current =
        track.scrollLeft >= end - 2
          ? pages - 1
          : Math.min(
              pages - 1,
              Math.round(Math.max(0, track.scrollLeft) / step),
            );
      setNavigation((previous) =>
        previous.pages === pages && previous.current === current
          ? previous
          : { pages, current },
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(track);
    track.addEventListener("scroll", update, { passive: true });
    return () => {
      observer.disconnect();
      track.removeEventListener("scroll", update);
    };
  }, [items.length]);

  function goTo(page: number) {
    const track = rail.current;
    if (!track || navigation.pages < 2) return;
    track.scrollTo({
      left: Math.min(
        track.scrollWidth - track.clientWidth,
        Math.max(0, page) * pageStep(track),
      ),
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }

  if (!items.length) return null;
  return (
    <section className="experience-reels" aria-label={title}>
      <div className="experience-reels-shell">
        <header className="experience-reels-intro">
          <LotusMark className="experience-reels-lotus" />
          <p className="experience-reels-eyebrow">
            {title === "Shop Our Reels" ? "Shop by our reels" : title}
          </p>
          <h2>
            <ReelMark className="experience-reels-heading-icon" />
            <span>
              Jewellery in <em>Motion</em>
            </span>
          </h2>
          <p className="experience-reels-description">
            {description &&
            description !== "Watch & shop the latest saree looks" &&
            description !== "Watch our latest jewellery reels on Instagram."
              ? description
              : "Watch our latest designs, styling ideas and real looks on Instagram Reels"}
          </p>
        </header>

        <div className="experience-reels-carousel">
          <ul
            className="experience-reel-rail"
            id={railId}
            ref={rail}
            aria-label="Instagram Reels"
            tabIndex={navigation.pages > 1 ? 0 : undefined}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              const direction =
                event.key === "ArrowRight"
                  ? 1
                  : event.key === "ArrowLeft"
                    ? -1
                    : 0;
              if (!direction) return;
              event.preventDefault();
              goTo(navigation.current + direction);
            }}
          >
            {items.map((reel) => (
              <li key={reel.id}>
                <a
                  className="experience-reel-card"
                  href={reel.instagramUrl}
                  aria-label={`Watch ${reel.title} on Instagram`}
                >
                  {reel.poster && (
                    <ReelCover key={reel.poster} src={reel.poster} />
                  )}
                  <ReelMark className="experience-reel-badge" />
                  {reel.duration && (
                    <span
                      className="experience-reel-duration"
                      aria-hidden="true"
                    >
                      {Math.floor(reel.duration / 60)}:
                      {String(reel.duration % 60).padStart(2, "0")}
                    </span>
                  )}
                  <span className="experience-play" aria-hidden="true">
                    <Play fill="currentColor" />
                  </span>
                  <strong>{reel.title}</strong>
                </a>
              </li>
            ))}
          </ul>
          {navigation.pages > 1 && (
            <>
              <button
                type="button"
                className="experience-reel-arrow"
                aria-label="Previous reels"
                aria-controls={railId}
                disabled={!navigation.current}
                onClick={() => goTo(navigation.current - 1)}
              >
                <ChevronLeft aria-hidden="true" />
              </button>
              <button
                type="button"
                className="experience-reel-arrow"
                aria-label="Next reels"
                aria-controls={railId}
                disabled={navigation.current === navigation.pages - 1}
                onClick={() => goTo(navigation.current + 1)}
              >
                <ChevronRight aria-hidden="true" />
              </button>
            </>
          )}
        </div>
        {navigation.pages > 1 && (
          <div
            className="experience-reel-dots"
            role="group"
            aria-label="Reel pages"
          >
            {Array.from({ length: navigation.pages }, (_, page) => (
              <button
                key={page}
                type="button"
                aria-label={`Show reel page ${page + 1}`}
                aria-controls={railId}
                aria-current={page === navigation.current ? "true" : undefined}
                onClick={() => goTo(page)}
              />
            ))}
          </div>
        )}
        <a className="experience-reels-more" href={instagramReels}>
          <Instagram aria-hidden="true" />
          <span>Watch More Reels on Instagram</span>
          <ArrowUpRight aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
