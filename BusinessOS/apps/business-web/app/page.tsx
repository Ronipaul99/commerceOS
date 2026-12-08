import type { Metadata } from "next";
import localFont from "next/font/local";
import Image from "next/image";
import Link from "next/link";
import brandMark from "./(owner-auth)/sign-in/businessos-mark.svg";
import heroArtwork from "./landing/retail-hero.webp";
import { LandingIcon, type LandingIconName } from "./landing/landing-icon";
import { RetailStory } from "./landing/retail-story";
import { WorkspaceTour } from "./landing/workspace-tour";
import styles from "./landing/landing.module.css";

const body = localFont({ src: "./landing/fonts/manrope-latin.woff2", weight: "400 800", variable: "--landing-font", display: "swap" });
const preview = localFont({ src: "./landing/fonts/space-grotesk-latin.woff2", weight: "500 700", variable: "--preview-font", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "Amibey BusinessOS | Retail and small business workspace",
  description: "A workspace for retailers and small businesses. Organize branches and manage team access with Amibey BusinessOS.",
  icons: { icon: { url: brandMark.src, type: "image/svg+xml" } },
};

const challenges = [
  ["Scattered handoffs", "It’s easy to lose a customer request between the counter and the back office."],
  ["Missed orders", "Paper slips and separate spreadsheets make open orders hard to track."],
  ["Inventory confusion", "It’s hard to tell what’s available, booked or already sold."],
  ["Payment headaches", "Tracking deposits and outstanding balances takes time away from selling."],
  ["Delivery pressure", "Packing, dispatch, delivery and returns all need someone’s attention."],
  ["No time to grow", "You spend your day managing operations instead of building the business."],
];

const industries: ReadonlyArray<{ icon: LandingIconName; title: string; description: string }> = [
  { icon: "jewel", title: "Jewellery", description: "Collections & boutiques" },
  { icon: "apparel", title: "Fashion", description: "Apparel & accessories" },
  { icon: "leaf", title: "Beauty & wellness", description: "Personal care & essentials" },
  { icon: "home", title: "Home & living", description: "Décor & housewares" },
  { icon: "gift", title: "Gifts", description: "Curated & handmade goods" },
];

function Wordmark() {
  return <Link className={styles.wordmark} href="/" aria-label="Amibey BusinessOS home">
    <Image src={brandMark} alt="" width={50} height={42} unoptimized />
    <span>Amibey<strong>BusinessOS</strong></span>
  </Link>;
}

export default function HomePage() {
  return (
    <div className={`${styles.landing} ${body.variable} ${preview.variable}`}>
      <a className={styles.skip} href="#main-content">Skip to content</a>
      <header className={styles.header}>
        <div className={`${styles.wrap} ${styles.headerInner}`}>
          <div className={styles.brand}><Wordmark /><p>The business workspace<br /> for retail and small business</p></div>
          <nav className={styles.nav} aria-label="Main navigation">
            <a href="#retail-story">The story</a>
            <a href="#workspace-tour">Product</a>
            <a href="#industries">Solutions</a>
            <a href="#resources">Resources</a>
          </nav>
          <div className={styles.headerActions}>
            <Link className={`${styles.button} ${styles.outline}`} href="/sign-in">Log in</Link>
            <Link className={`${styles.button} ${styles.primary} ${styles.headerCta}`} href="/register">Get started <LandingIcon name="arrow" /></Link>
          </div>
        </div>
      </header>

      <main id="main-content">
        <section className={styles.hero} aria-labelledby="landing-title">
          <div className={`${styles.wrap} ${styles.heroInner}`}>
            <div className={styles.heroCopy}>
              <p className={styles.eyebrow}><LandingIcon name="store" /> For retail and small business</p>
              <h1 id="landing-title">The work behind <em>every sale.</em></h1>
              <p className={styles.heroDescription}>Your shop, locations and team in one workspace. Amibey BusinessOS brings structure to the work that keeps your business moving.</p>
              <div className={styles.heroActions}>
                <Link className={`${styles.button} ${styles.primary}`} href="/register">Get started <LandingIcon name="arrow" /></Link>
                <a className={`${styles.button} ${styles.secondary}`} href="#retail-story">Follow one sale <span aria-hidden="true">↓</span></a>
              </div>
            </div>
            <div className={styles.heroArtwork}>
              <Image src={heroArtwork} alt="A shop owner with a parcel and checkout terminal at the counter" preload unoptimized className={styles.heroImage} />
              <svg className={styles.heroOrbit} viewBox="0 0 1160 630" fill="none" aria-hidden="true" preserveAspectRatio="none">
                <defs><linearGradient id="retail-hero-orbit" x1="180" y1="480" x2="1040" y2="80" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#f3fbff" stopOpacity="0" /><stop offset=".47" stopColor="#effaff" /><stop offset="1" stopColor="#4c85ff" stopOpacity=".18" />
                </linearGradient></defs>
                <path d="M215 506C401 604 894 576 1030 399C1184 197 887 98 662 168" stroke="url(#retail-hero-orbit)" strokeWidth="2.4" />
                <path d="M236 520C459 607 889 578 1022 416" stroke="#d3e9ff" strokeOpacity=".55" strokeDasharray="5 9" />
                <circle cx="1030" cy="399" r="6" fill="#f0faff" stroke="#5290ff" strokeWidth="1.4" />
              </svg>
            </div>
          </div>
        </section>

        <RetailStory />

        <section className={`${styles.section} ${styles.challenges}`} aria-labelledby="challenge-title">
          <div className={styles.wrap}>
            <header className={styles.sectionHeading}>
              <p className={styles.eyebrow}>Business challenges</p>
              <h2 id="challenge-title">Serving customers is only <em>part of the day.</em></h2>
              <p>Orders, stock, payments and deliveries still need attention when the counter gets busy.</p>
            </header>
            <div className={styles.challengeGrid}>
              {challenges.map(([title, description], index) => (
                <article key={title} className={styles.challengeCard}>
                  <span className={styles.challengeArt} data-tile={index} aria-hidden="true" />
                  <div><h3>{title}</h3><p>{description}</p></div>
                </article>
              ))}
            </div>
            <div className={styles.challengeAction}>
              <a className={`${styles.button} ${styles.primary}`} href="#workspace-tour">See the BusinessOS approach <LandingIcon name="arrow" /></a>
            </div>
          </div>
        </section>

        <WorkspaceTour />

        <section id="industries" className={`${styles.section} ${styles.industries}`} aria-labelledby="industry-title">
          <div className={styles.wrap}>
            <header className={styles.sectionHeading}>
              <p className={styles.eyebrow}><LandingIcon name="store" /> Built for small business</p>
              <h2 id="industry-title">A workspace for shops <em>of all kinds</em></h2>
              <p>Organize your business around the way your team sells and works.</p>
            </header>
            <div className={styles.industryGrid}>
              {industries.map(({ icon, title, description }) => <article key={title}>
                <span className={styles.industryIcon}><LandingIcon name={icon} /></span>
                <h3>{title}</h3><p>{description}</p>
              </article>)}
            </div>
          </div>
        </section>

        <section className={styles.closing} aria-labelledby="closing-title">
          <div className={`${styles.wrap} ${styles.closingInner}`}>
            <div><h2 id="closing-title">Give your business a workspace.</h2>
              <p>Create an account to get started with Amibey BusinessOS.</p></div>
            <Link className={`${styles.button} ${styles.primary}`} href="/register">Create an account <LandingIcon name="arrow" /></Link>
          </div>
        </section>
      </main>

      <footer id="resources" className={styles.footer}>
        <div className={`${styles.wrap} ${styles.footerInner}`}>
          <Wordmark />
          <nav aria-label="Policies">
            <a href="/privacy">Privacy policy</a>
            <a href="/terms">Terms of service</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
