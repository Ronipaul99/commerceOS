"use client";

import { useEffect, useRef } from "react";
import { LandingIcon } from "./landing-icon";
import styles from "./retail-story.module.css";

const clamp = (value: number) => Math.min(1, Math.max(0, value));

export function RetailStory() {
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLElement>(null);
  const sale = useRef<HTMLElement>(null);
  const receipt = useRef<HTMLElement>(null);

  useEffect(() => {
    const timeline = track.current;
    const canvas = stage.current;
    const first = sale.current;
    const second = receipt.current;
    if (!timeline || !canvas || !first || !second) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const mobile = window.matchMedia("(max-width: 48rem)");
    let frame = 0;
    let previousProgress = -1;

    const update = () => {
      frame = 0;
      if (reduced.matches) {
        delete timeline.dataset.motion;
        canvas.style.removeProperty("--story-progress");
        canvas.style.removeProperty("--story-reveal");
        canvas.dataset.chapter = "sale";
        previousProgress = -1;
        return;
      }
      if (!timeline.dataset.motion) timeline.dataset.motion = "on";
      const bounds = timeline.getBoundingClientRect();
      if (bounds.bottom < 0 || bounds.top > window.innerHeight) return;
      const start = first.getBoundingClientRect();
      const end = second.getBoundingClientRect();
      const startCenter = start.top + start.height * .4;
      const endCenter = end.top + end.height * .4;
      const readingLine = window.innerHeight * (mobile.matches ? .73 : .5);
      const progress = clamp((readingLine - startCenter) / Math.max(1, endCenter - startCenter));
      if (Math.abs(progress - previousProgress) < .001) return;
      previousProgress = progress;
      canvas.style.setProperty("--story-progress", progress.toFixed(4));
      const reveal = clamp((progress - .16) / .68);
      canvas.style.setProperty("--story-reveal", (reveal * reveal * (3 - 2 * reveal)).toFixed(4));
      canvas.dataset.chapter = progress >= .55 ? "receipt" : "sale";
    };

    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    schedule();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    reduced.addEventListener("change", schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      reduced.removeEventListener("change", schedule);
    };
  }, []);

  return <section className={styles.story} id="retail-story" aria-labelledby="retail-story-title">
    <header className={styles.storyIntro}>
      <p className={styles.kicker}>A day behind the counter</p>
      <h2 id="retail-story-title">A sale is only the <em>beginning.</em></h2>
      <p>Follow one item from the checkout counter to the work your team does next.</p>
    </header>
    <div ref={track} className={styles.track}>
      <div className={styles.steps}>
        <article ref={sale} id="at-the-counter">
          <span className={styles.stepIcon}><LandingIcon name="store" /></span>
          <p className={styles.kicker}>At the counter</p>
          <h3>There’s a customer in front of you.</h3>
          <p>A customer picks an item. While you help them, your team is already thinking about what’s left on the shelf.</p>
        </article>
        <article ref={receipt} id="after-the-sale">
          <span className={styles.stepIcon}><LandingIcon name="box" /></span>
          <p className={styles.kicker}>After the sale</p>
          <h3>The receipt is just one part of the handoff.</h3>
          <p>Once the sale is recorded, someone needs to check stock and decide what to replenish. Start with a workspace that gives each location and teammate a clear role.</p>
          <a href="#workspace-tour">Explore BusinessOS <LandingIcon name="arrow" /></a>
        </article>
      </div>

      <figure ref={stage} className={styles.stage} data-chapter="sale" aria-hidden="true">
        <div className={styles.stageTop}><span>Retail workflow illustration</span><span><i /> Sample transaction</span></div>
        <div className={styles.floor} />
        <svg className={styles.trail} viewBox="0 0 820 500" preserveAspectRatio="none" fill="none">
          <defs>
            <linearGradient id="retail-story-trail" x1="200" y1="370" x2="670" y2="130" gradientUnits="userSpaceOnUse">
              <stop stopColor="#3368ff" /><stop offset=".6" stopColor="#6eb9ff" /><stop offset="1" stopColor="#d5fff7" />
            </linearGradient>
            <linearGradient id="retail-story-orbit" x1="100" y1="470" x2="685" y2="130" gradientUnits="userSpaceOnUse">
              <stop stopColor="#19335f" /><stop offset=".65" stopColor="#416ba5" /><stop offset="1" stopColor="#27406b" stopOpacity=".1" />
            </linearGradient>
          </defs>
          <path d="M58 399C146 464 536 466 732 355C846 291 727 221 521 233C342 243 119 279 58 399Z" stroke="url(#retail-story-orbit)" />
          <path d="M65 413C192 478 531 466 721 371" stroke="#396498" strokeOpacity=".28" strokeDasharray="3 7" />
          <path className={styles.trailGhost} d="M266 342C363 407 537 416 646 339C740 272 703 191 615 170" pathLength="1" />
          <path className={styles.trailProgress} d="M266 342C363 407 537 416 646 339C740 272 703 191 615 170" pathLength="1" stroke="url(#retail-story-trail)" />
          <circle cx="266" cy="342" r="5" fill="#82baff" />
          <circle className={styles.trailDestination} cx="615" cy="170" r="6" fill="#adf8ed" />
          <path d="M105 135v18m-9-9h18m612-42v14m-7-7h14m-41 322v14m-7-7h14" stroke="#6098dc" strokeOpacity=".44" />
        </svg>

        <div className={styles.objectSpace}>
          <div className={styles.terminal}>
            <div className={styles.terminalStand} />
            <div className={styles.terminalBack} />
            <div className={styles.terminalFace}>
              <div className={styles.terminalScreen}>
                <div className={styles.terminalHeader}><LandingIcon name="store" /><span>Shop counter</span></div>
                <strong>Today’s sale</strong>
                <div className={styles.terminalItem}>
                  <span className={styles.itemIcon}><LandingIcon name="box" /></span>
                  <span>Everyday tote<small>1 item</small></span><b>₹480</b>
                </div>
                <div className={styles.terminalTotal}><span>Total</span><strong>₹480</strong></div>
              </div>
            </div>
          </div>
          <div className={styles.receipt}>
            <div className={styles.receiptMark}><LandingIcon name="check" /></div>
            <p>Sale recorded</p><strong>Receipt</strong>
            <div className={styles.receiptLine}><span>Everyday tote × 1</span><span>₹480</span></div>
            <div className={styles.receiptTotal}><span>Total</span><b>₹480</b></div>
          </div>
        </div>

        <div className={styles.stageBottom}>
          <span data-label="sale">Counter</span><span className={styles.stageProgress}><i /></span><span data-label="receipt">Receipt</span>
        </div>
      </figure>
    </div>
  </section>;
}
