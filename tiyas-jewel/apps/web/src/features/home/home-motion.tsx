"use client";
import { useEffect } from "react";

const sectionSelector = [
  ":scope > section:not(.tj-hero)",
  "[data-preview-selected] > section:not(.tj-hero)",
  ".tj-showcases > section",
  ".tj-arrivals-rail.tj-rail-wrap",
  "nav.tj-type-links",
].join(", ");

export function HomeMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".festival-home");
    if (!root || !("IntersectionObserver" in window)) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let observer: IntersectionObserver | undefined;
    let mutations: MutationObserver | undefined;
    let heroObserver: IntersectionObserver | undefined;
    let frame = 0;
    let heroVisible = false;
    const hero = root.querySelector<HTMLElement>(".tj-hero");
    const pending = new Set<HTMLElement>();
    const seen = new WeakSet<HTMLElement>();
    const scroll = () => {
      if (!heroVisible || frame || media.matches) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (hero) {
          const rect = hero.getBoundingClientRect();
          hero.style.setProperty(
            "--hero-shift",
            `${Math.min(22, Math.max(0, -rect.top * 0.055))}px`,
          );
        }
      });
    };
    const stop = () => {
      observer?.disconnect();
      mutations?.disconnect();
      heroObserver?.disconnect();
      cancelAnimationFrame(frame);
      frame = 0;
      heroVisible = false;
      hero?.style.removeProperty("--hero-shift");
      for (const section of pending) {
        delete section.dataset.scrollReveal;
        seen.delete(section);
      }
      pending.clear();
    };
    const setup = () => {
      stop();
      if (media.matches) return;

      const watch = () => {
        const viewport = document.documentElement.clientHeight;
        root.querySelectorAll<HTMLElement>(sectionSelector).forEach((section) => {
          if (seen.has(section)) return;
          if (section.parentElement?.closest('[data-scroll-reveal="pending"]')) return;

          const bounds = section.getBoundingClientRect();
          seen.add(section);
          if (bounds.top < viewport || !bounds.height) return;

          section.dataset.scrollReveal = "pending";
          pending.add(section);
          observer?.observe(section);
        });
      };
      observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const section = entry.target as HTMLElement;
            if (!pending.has(section)) continue;
            section.dataset.scrollReveal = "visible";
            pending.delete(section);
            observer?.unobserve(section);
          }
          watch();
        },
        { rootMargin: "0px 0px -40px 0px" },
      );
      watch();
      mutations = new MutationObserver(() => {
        for (const section of pending) {
          if (root.contains(section)) continue;
          observer?.unobserve(section);
          pending.delete(section);
        }
        watch();
      });
      mutations.observe(root, { childList: true, subtree: true });
      if (hero) {
        heroObserver = new IntersectionObserver(([entry]) => {
          heroVisible = entry?.isIntersecting ?? false;
        });
        heroObserver.observe(hero);
      }
    };
    setup();
    media.addEventListener("change", setup);
    window.addEventListener("scroll", scroll, { passive: true });
    return () => {
      stop();
      media.removeEventListener("change", setup);
      window.removeEventListener("scroll", scroll);
    };
  }, []);
  return null;
}
