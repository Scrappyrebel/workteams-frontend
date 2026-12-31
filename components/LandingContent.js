"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { TIERS } from "../lib/tiers";
import { SUPPORT_EMAIL } from "../lib/app-url";
import { getPublicTierPrices } from "../lib/product";
import { PublicLangProvider, LangSwitch, usePublicLang } from "./PublicLang";

// Public national sales page for WorkTeams — restyled 2026-10-20 to the
// owner's approved mockup layout (deep-navy hero, dual phone mockups, badge
// strip, filled featured pricing card), executed in the WorkTeams royal-blue
// brand palette (--brand / --brand-deep / ink). Presentation only: nothing here is invented —
// every pricing, trial, and feature claim traces to the live product and to
// lib/tiers.js exactly.
//
// TESTIMONIALS: when real customer quotes are approved for use, build a
// <Testimonials /> section here (between <Staffing /> and <Pricing />) with
// three quote cards: quote text, reviewer first name + company type only.
// Do NOT invent quotes, names, or customer counts — slots stay empty until
// real, approved words exist.

/* ---------- inline SVG icons (stroke style, inherit currentColor) ------- */
const Svg = ({ children, size = 24 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);

const I = {
  calendar: (
    <Svg>
      <rect x="3" y="4.5" width="18" height="17" rx="2.5" />
      <path d="M8 2.5v4M16 2.5v4M3 9.5h18" />
    </Svg>
  ),
  clockPin: (
    <Svg>
      <path d="M12 21.5s-7-5.6-7-11a7 7 0 1 1 14 0c0 5.4-7 11-7 11z" />
      <path d="M12 7v3.4l2.3 1.6" />
    </Svg>
  ),
  ruler: (
    <Svg>
      <path d="M2.8 15.2 15.2 2.8a1.8 1.8 0 0 1 2.5 0l3.5 3.5a1.8 1.8 0 0 1 0 2.5L8.8 21.2a1.8 1.8 0 0 1-2.5 0l-3.5-3.5a1.8 1.8 0 0 1 0-2.5z" />
      <path d="M7.5 13.5l1.8 1.8M10.5 10.5l1.8 1.8M13.5 7.5l1.8 1.8" />
    </Svg>
  ),
  tag: (
    <Svg>
      <path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z" />
      <circle cx="7.5" cy="7.5" r="1.4" fill="currentColor" stroke="none" />
    </Svg>
  ),
  fileSign: (
    <Svg>
      <path d="M14 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8.5z" />
      <path d="M14 2.5v6h6" />
      <path d="M8.5 17.5c1-2 2-2 3 0 .7 1.4 1.7 1.2 2.5-.5" />
    </Svg>
  ),
  target: (
    <Svg>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
    </Svg>
  ),
  bell: (
    <Svg>
      <path d="M18 8.5a6 6 0 1 0-12 0c0 6.5-2.7 8-2.7 8h17.4s-2.7-1.5-2.7-8" />
      <path d="M10.4 20.5a2 2 0 0 0 3.2 0" />
    </Svg>
  ),
  chat: (
    <Svg>
      <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 20.5l1.6-5.3A8.5 8.5 0 1 1 21 11.5z" />
    </Svg>
  ),
  report: (
    <Svg>
      <path d="M16 4h2.5A1.5 1.5 0 0 1 20 5.5v13A1.5 1.5 0 0 1 18.5 20h-13A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4H8" />
      <rect x="8" y="2" width="8" height="4" rx="1" />
      <path d="M8.5 15.5v2M12 13v4.5M15.5 11v6.5" />
    </Svg>
  ),
  chart: (
    <Svg>
      <path d="M3 3v16.5A1.5 1.5 0 0 0 4.5 21H21" />
      <path d="M7.5 15.5 11.5 10l3 3 4.5-5.5" />
      <path d="M15.5 7.5H19V11" />
    </Svg>
  ),
  camera: (
    <Svg>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.5A2.5 2.5 0 0 1 4.5 6h3L9.5 3h5L16.5 6h3A2.5 2.5 0 0 1 22 8.5z" />
      <circle cx="12" cy="13" r="3.8" />
    </Svg>
  ),
  box: (
    <Svg>
      <path d="M21 16.5v-8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8.5v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4a2 2 0 0 0 1-1.73z" />
      <path d="M3.3 7 12 12l8.7-5M12 22V12" />
    </Svg>
  ),
  portal: (
    <Svg>
      <rect x="3" y="4" width="18" height="16.5" rx="2" />
      <path d="M3 8.8h18" />
      <circle cx="6.4" cy="6.4" r=".9" fill="currentColor" stroke="none" />
      <circle cx="9.6" cy="6.4" r=".9" fill="currentColor" stroke="none" />
      <path d="M7 13h6M7 16.5h9" />
    </Svg>
  ),
  users: (
    <Svg>
      <path d="M16.5 20.5v-1.7a4.3 4.3 0 0 0-4.3-4.3H6a4.3 4.3 0 0 0-4.3 4.3v1.7" />
      <circle cx="9.1" cy="7.3" r="3.8" />
      <path d="M21.5 20.5v-1.7a4.3 4.3 0 0 0-3-4M15.5 3.7a3.8 3.8 0 0 1 0 7.2" />
    </Svg>
  ),
  check: (
    <Svg size={18}>
      <path d="M20 6.5 9.2 17.5 4 12.3" />
    </Svg>
  ),
  checkCircle: (
    <Svg size={22}>
      <circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" opacity=".16" />
      <circle cx="12" cy="12" r="9" />
      <path d="M8.4 12.4 11 15l4.6-4.9" />
    </Svg>
  ),
  shield: (
    <Svg>
      <path d="M12 21.5s7.5-3.8 7.5-9.5V5.2L12 2.5 4.5 5.2V12c0 5.7 7.5 9.5 7.5 9.5z" />
      <path d="M9 11.6l2.2 2.2 4-4.2" />
    </Svg>
  ),
  phone: (
    <Svg>
      <rect x="7" y="2" width="10" height="20" rx="2.5" />
      <path d="M11 18.5h2" />
    </Svg>
  ),
  switchTiers: (
    <Svg>
      <path d="M4 7.5h13M13.5 3.8 17.2 7.5l-3.7 3.7M20 16.5H7M10.5 12.8 6.8 16.5l3.7 3.7" />
    </Svg>
  ),
  door: (
    <Svg>
      <path d="M14.5 3h4A1.5 1.5 0 0 1 20 4.5v15A1.5 1.5 0 0 1 18.5 21h-4" />
      <path d="M10 17.5 14.8 12 10 6.5M14.8 12H3" />
    </Svg>
  ),
  book: (
    <Svg>
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    </Svg>
  ),
  folder: (
    <Svg>
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </Svg>
  ),
  pen: (
    <Svg>
      <path d="M12 20h8.5" />
      <path d="M16.6 3.6a2.1 2.1 0 0 1 3 3L7.5 18.7 3.5 19.7l1-4z" />
    </Svg>
  ),
  arrow: (
    <Svg size={20}>
      <path d="M4.5 12h14M13 6l6 6-6 6" />
    </Svg>
  ),
  pin: (
    <Svg size={20}>
      <path d="M12 21.5s-7-5.6-7-11a7 7 0 1 1 14 0c0 5.4-7 11-7 11z" />
      <circle cx="12" cy="10.5" r="2.6" />
    </Svg>
  ),
};

/* ------------------------------- page ---------------------------------- */
// Bilingual (Kelly, 2026-12-19): every visible string comes from
// lib/public-i18n.mjs (English unchanged + Spanish), picked by the
// English/Español switch in the nav. Links, anchors, prices and tier keys
// are the same in both languages.
export default function LandingContent({ homeHref = "/" } = {}) {
  return (
    <PublicLangProvider page="home">
      <LandingBody homeHref={homeHref} />
    </PublicLangProvider>
  );
}

function LandingBody({ homeHref }) {
  const { lang, t } = usePublicLang();
  const tierKeys = ["starter", "plus", "pro"];
  const [prices, setPrices] = useState(null);

  useEffect(() => {
    let mounted = true;
    getPublicTierPrices().then(result => { if (mounted) setPrices(result ?? false); });
    return () => { mounted = false; };
  }, []);

  return (
    <main className="wt2-m-site">
      <div style={{ background: "#0d47a1", color: "#fff", textAlign: "center", padding: "9px 12px", fontWeight: 600, fontSize: "14px", lineHeight: 1.35 }}>
        {t.banner}
      </div>
      <SiteNav homeHref={homeHref} />
      <Hero />
      <section aria-labelledby="wt-demo-heading" style={{maxWidth: 960, margin: "2.5rem auto", padding: "0 1rem", textAlign: "center", boxSizing: "border-box"}}>
        <h2 id="wt-demo-heading">{lang === "es" ? "Vea WorkTeams en acción" : "Watch WorkTeams in action"}</h2>
        <p>{lang === "es" ? "Un recorrido de cuatro minutos y medio con una empresa de ejemplo: una orden de trabajo creada y localizada de nuevo, una inspección calificada, un mensaje a la cuadrilla y el cálculo de ganancias al final. Narración en inglés." : "A four-and-a-half-minute walk through WorkTeams with a sample company — a work order created and found again, an inspection scored, a crew message sent, and the profit figured at the end."}</p>
        <video controls preload="none" playsInline aria-labelledby="wt-demo-heading" poster="/demo-workteams-poster.jpg?v=4a54521df90d" src="/demo-workteams.mp4?v=193865e37d61" style={{width: "100%", height: "auto", aspectRatio: "8 / 5", borderRadius: 12, background: "#000"}} />
      </section>
      <CrewSignInStrip />
      <BadgeStrip />
      <FounderStrip />
      <Features />
      <HowItWorks />
      <Staffing />
      {/* Testimonials section goes here once real, approved quotes exist. */}
      <Assurance />
      <Companions />
      <Pricing tierKeys={tierKeys} prices={prices} />
      <Faq />
      <FinalCta />
      <SiteFooter />
    </main>
  );
}

function SiteNav({ homeHref }) {
  const { t } = usePublicLang();
  return (
    <header className="wt2-m-nav">
      <Link href={homeHref} className="wt2-m-nav-brand">
        <span className="wt2-m-mark" aria-hidden="true">WT</span>
        <span>WorkTeams</span>
      </Link>
      <nav className="wt2-m-nav-links" aria-label={t.nav.aria}>
        <a href="#features">{t.nav.features}</a>
        <a href="#how">{t.nav.how}</a>
        <a href="#staffing">{t.nav.staffing}</a>
        <a href="#pricing">{t.nav.pricing}</a>
        <a href="#faq">{t.nav.faq}</a>
      </nav>
      <div className="wt2-m-nav-cta">
        <Link href="/login" className="wt2-m-btn wt2-m-btn-navghost">{t.nav.signIn}</Link>
        <Link href="/signup" className="wt2-m-btn wt2-m-btn-primary">{t.nav.signupPreview}</Link>
      </div>
      <LangSwitch className="wt2-m-nav-lang" />
    </header>
  );
}

/* Two stylized phones rendering the crew app — illustrative UI built from
   divs so it stays crisp at any size. Sample shift rows are generic. */
function HeroPhones() {
  const { t } = usePublicLang();
  const p = t.phones;
  return (
    <div className="wt2-m-phones" aria-hidden="true">
      <div className="wt2-m-phone wt2-m-phone-back">
        <div className="wt2-m-phone-head wt2-m-phone-head-brand">
          <strong>{p.schedule}</strong>
          <small>{p.today}</small>
        </div>
        <div className="wt2-m-shift">
          <span className="wt2-m-shift-dot wt2-m-dot-live" />
          <div className="wt2-m-shift-body">
            <strong>{p.shift1}</strong>
            <p>9:00–11:00 AM · Alex R.</p>
            <span className="wt2-m-pill wt2-m-pill-live">{p.inProgress}</span>
          </div>
        </div>
        <div className="wt2-m-shift">
          <span className="wt2-m-shift-dot wt2-m-dot-next" />
          <div className="wt2-m-shift-body">
            <strong>{p.shift2}</strong>
            <p>1:30–3:30 PM · Maria L.</p>
            <span className="wt2-m-pill">{p.scheduled}</span>
          </div>
        </div>
        <p className="wt2-m-phone-link">{p.viewAll}</p>
      </div>
      <div className="wt2-m-phone wt2-m-phone-front">
        <div className="wt2-m-phone-head wt2-m-phone-head-brand wt2-m-phone-head-center">
          <span className="wt2-m-head-pin">{I.pin}</span>
          <strong>{p.clockIn}</strong>
        </div>
        <div className="wt2-m-clock-body">
          <p className="wt2-m-clocked">
            {p.clockedIn} <span className="wt2-m-clocked-time">9:03 AM</span>
            <span className="wt2-m-verified">{I.checkCircle}</span>
          </p>
          <p className="wt2-m-clock-loc">{p.location}</p>
          <div className="wt2-m-map">
            <span className="wt2-m-map-park" />
            <span className="wt2-m-map-pin">{I.clockPin}</span>
          </div>
          <p className="wt2-m-clock-note">{p.note}</p>
          <div className="wt2-m-clock-btn">{p.clockOut}</div>
        </div>
      </div>
    </div>
  );
}

function Hero() {
  const { t } = usePublicLang();
  const h = t.hero;
  return (
    <section className="wt2-m-hero">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="wt2-m-hero-photo"
        src="/images/landing/crew-office-night.jpg"
        alt={t.images.hero}
        width={1200}
        height={675}
        fetchPriority="high"
      />
      <div className="wt2-m-hero-inner">
        <div className="wt2-m-hero-copy">
          <p className="wt2-m-eyebrow-hero">{h.eyebrow}</p>
          <h1>
            {h.lines.map((line) => (
              <span key={line} className="wt2-m-line">{line}</span>
            ))}
          </h1>
          <p className="wt2-m-lede">{h.lede}</p>
          <div className="wt2-m-cta-row">
            <a href="#features" className="wt2-m-btn wt2-m-btn-primary wt2-m-btn-lg wt2-m-btn-glow">
              {h.cta}
            </a>
            <a href="#pricing" className="wt2-m-btn wt2-m-btn-hero-outline wt2-m-btn-lg">{h.seePlans}</a>
          </div>
          <p className="wt2-m-cta-note">{h.note}</p>
          <p className="wt2-m-sample-label">{h.sample}</p>
        </div>
        <HeroPhones />
        <div className="wt2-m-hero-collage">
          {/* eslint-disable @next/next/no-img-element */}
          <img src="/images/landing/glass-wipe.jpg" alt={t.images.glassWipe} width={1000} height={722} loading="lazy" />
          <img src="/images/landing/glass-squeegee.jpg" alt={t.images.glassSqueegee} width={1000} height={667} loading="lazy" />
          <img src="/images/landing/cafe-mop.jpg" alt={t.images.cafeMop} width={1000} height={676} loading="lazy" />
          {/* eslint-enable @next/next/no-img-element */}
        </div>
      </div>
    </section>
  );
}

/* Crew front door: returning crew land on this marketing page first, and
   the only way in used to be the small nav link. This strip says it in
   plain words, right under the hero, and goes straight to /login. */
function CrewSignInStrip() {
  const { t } = usePublicLang();
  return (
    <section className="wt2-m-crewstrip" aria-label={t.crew.aria}>
      <div className="wt2-m-crewstrip-inner">
        <p>
          <strong>{t.crew.lead}</strong>{" "}
          {t.crew.rest}
        </p>
        <Link href="/login" className="wt2-m-btn wt2-m-btn-primary wt2-m-crewstrip-btn">
          {t.crew.button} {I.arrow}
        </Link>
      </div>
    </section>
  );
}

function BadgeStrip() {
  const { t } = usePublicLang();
  return (
    <section className="wt2-m-badges" aria-label={t.badges.aria}>
      <div className="wt2-m-badges-inner">
        {t.badges.items.map((b) => (
          <span key={b} className="wt2-m-badge">
            <span className="wt2-m-badge-ic">{I.checkCircle}</span>
            {b}
          </span>
        ))}
      </div>
    </section>
  );
}

function FounderStrip() {
  const { t } = usePublicLang();
  return (
    <section className="wt2-m-founder">
      <div className="wt2-m-founder-inner">
        <span className="wt2-m-quote-mark" aria-hidden="true">&ldquo;</span>
        <div>
          <p className="wt2-m-eyebrow wt2-m-eyebrow-dark">{t.founder.eyebrow}</p>
          <h2>{t.founder.title}</h2>
          <p>{t.founder.body}</p>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="wt2-m-founder-photo"
          src="/images/landing/window-pole.jpg"
          alt={t.images.windowPole}
          width={800}
          height={1200}
          loading="lazy"
        />
      </div>
    </section>
  );
}

// Icons line up with the feature list in lib/public-i18n.mjs, in order.
const FEATURE_ICONS = [I.calendar, I.clockPin, I.camera, I.chat, I.target, I.bell, I.fileSign, I.ruler, I.report, I.box, I.portal, I.chart];

// The first three feature cards lead with a photograph (picture-card
// treatment, like the Suite's photo cards); the rest keep their icon chip.
const FEATURE_PHOTOS = [
  { src: "/images/landing/cafe-mop.jpg", altKey: "cafeMop", width: 1000, height: 676 },
  { src: "/images/landing/crew-office-night.jpg", altKey: "hero", width: 1200, height: 675 },
  { src: "/images/landing/glass-wipe.jpg", altKey: "glassWipe", width: 1000, height: 722 },
];

function Features() {
  const { t } = usePublicLang();
  return (
    <section id="features" className="wt2-m-section">
      <p className="wt2-m-eyebrow">{t.features.eyebrow}</p>
      <h2 className="wt2-m-h2">{t.features.title}</h2>
      <div className="wt2-m-feat-grid">
        {t.features.items.map(([title, desc], i) => (
          <article key={title} className="wt2-m-feat-card">
            {FEATURE_PHOTOS[i] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className="wt2-m-feat-photo"
                src={FEATURE_PHOTOS[i].src}
                alt={t.images[FEATURE_PHOTOS[i].altKey]}
                width={FEATURE_PHOTOS[i].width}
                height={FEATURE_PHOTOS[i].height}
                loading="lazy"
              />
            )}
            <span className="wt2-m-feat-ic">{FEATURE_ICONS[i]}</span>
            <strong>{title}</strong>
            <p>{desc}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

const STEP_ICONS = [I.door, I.ruler, I.tag, I.pen];

// Photos that run alongside the four steps, in step order.
const STEP_PHOTOS = [
  { src: "/images/landing/window-pole.jpg", altKey: "windowPole", width: 800, height: 1200 },
  { src: "/images/landing/crew-tools.jpg", altKey: "crewTools", width: 1000, height: 620 },
  { src: "/images/landing/cafe-mop.jpg", altKey: "cafeMop", width: 1000, height: 676 },
  { src: "/images/landing/glass-squeegee.jpg", altKey: "glassSqueegee", width: 1000, height: 667 },
];

function HowItWorks() {
  const { t } = usePublicLang();
  return (
    <section id="how" className="wt2-m-how">
      <div className="wt2-m-how-inner">
        <p className="wt2-m-eyebrow">{t.how.eyebrow}</p>
        <h2 className="wt2-m-h2">{t.how.title}</h2>
        <ol className="wt2-m-steps">
          {t.how.steps.map(([title, desc], i) => (
            <li key={title} className="wt2-m-step">
              <span className="wt2-m-step-badge">
                <span className="wt2-m-step-ic">{STEP_ICONS[i]}</span>
                <span className="wt2-m-step-num" aria-hidden="true">{i + 1}</span>
              </span>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                className="wt2-m-step-photo"
                src={STEP_PHOTOS[i].src}
                alt={t.images[STEP_PHOTOS[i].altKey]}
                width={STEP_PHOTOS[i].width}
                height={STEP_PHOTOS[i].height}
                loading="lazy"
              />
              <strong>{title}</strong>
              <p>{desc}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Staffing() {
  const { lang, t } = usePublicLang();
  const s = t.staffing;
  return (
    <section id="staffing" className="wt2-m-staffing">
      <div className="wt2-m-staffing-inner">
        <div className="wt2-m-staffing-copy">
          <p className="wt2-m-eyebrow wt2-m-eyebrow-on-dark">{s.eyebrow}</p>
          <h2>{s.title}</h2>
          <p>{s.body}</p>
          {lang === "en" ? (
          <p>
            🚧 <strong>Under construction:</strong> the temp agency is still being
            built and tested. Temporary staffing remains closed. It will be
            available at a later date.
          </p>
          ) : (
            <p>
              🚧 <strong>{s.constructionLabel}</strong> {s.constructionText}
            </p>
          )}
          <div className="wt2-m-lane-row" aria-label={s.lanesAria}>
            {s.lanes.map((lane) => (
              <span key={lane} className="wt2-m-lane">{lane}</span>
            ))}
          </div>
        </div>
        <div className="wt2-m-staffing-card">
          <span className="wt2-m-staffing-ic">{I.users}</span>
          <h3>{s.cardTitle}</h3>
          {lang === "en" ? (
          <p>
            Lilly B&apos;s Temp Cleaning Staffing — temp cleaners on demand — is
            being built on this same app, from client requests to confirmed hours.
          </p>
          ) : (
            <p>{s.cardBody}</p>
          )}
          <Link href="/temp" className="wt2-m-btn wt2-m-btn-primary wt2-m-btn-block">
            {s.cardButton} {I.arrow}
          </Link>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="wt2-m-staffing-photo"
          src="/images/landing/team-pair.jpg"
          alt={t.images.teamPair}
          width={800}
          height={1200}
          loading="lazy"
        />
      </div>
    </section>
  );
}

const ASSURANCE_ICONS = [I.shield, I.phone, I.switchTiers];

function Assurance() {
  const { t } = usePublicLang();
  return (
    <section className="wt2-m-section wt2-m-assurance">
      <p className="wt2-m-eyebrow">{t.assurance.eyebrow}</p>
      <h2 className="wt2-m-h2">{t.assurance.title}</h2>
      <div className="wt2-m-assure-grid">
        {t.assurance.items.map(([title, desc], i) => (
          <article key={title} className="wt2-m-assure-card">
            <span className="wt2-m-assure-ic">{ASSURANCE_ICONS[i]}</span>
            <strong>{title}</strong>
            <p>{desc}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

/* Companion apps (Dec 26, 2026, Sammy's direction via Wendy): Ridgefront
   Accounting and Ridgefront Office are separate Ridgefront apps made to
   sit alongside WorkTeams. This section only encourages adding them and
   links out to their own sites — informational links only: no prices, no
   bundle numbers, no sign-up or purchase happens here, and nothing here
   claims the apps exchange data. Wording lives in lib/public-i18n.mjs
   (English + Spanish), like every other string on this page. */
const COMPANION_CARDS = [
  { key: "accounting", icon: I.book, href: "https://ridgefrontaccounting.com" },
  { key: "office", icon: I.folder, href: "https://ridgefrontoffice.com" },
];

function Companions() {
  const { t } = usePublicLang();
  const c = t.companions;
  return (
    <section className="wt2-m-section wt2-m-companions">
      <p className="wt2-m-eyebrow">{c.eyebrow}</p>
      <h2 className="wt2-m-h2">{c.title}</h2>
      <p className="wt2-m-section-sub">{c.body}</p>
      <div className="wt2-m-companion-grid">
        {COMPANION_CARDS.map(({ key, icon, href }) => (
          <article key={key} className="wt2-m-assure-card">
            <span className="wt2-m-assure-ic">{icon}</span>
            <strong>{c[`${key}Title`]}</strong>
            <p>{c[`${key}Body`]}</p>
            <p className="wt2-m-companion-linkrow">
              <a href={href} target="_blank" rel="noopener noreferrer" className="wt2-m-companion-link">
                {c[`${key}Link`]} {I.arrow}
              </a>
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Pricing({ tierKeys, prices }) {
  const { t } = usePublicLang();
  const pr = t.pricing;
  return (
    <section id="pricing" className="wt2-m-section wt2-m-pricing">
      <p className="wt2-m-eyebrow">{pr.eyebrow}</p>
      <h2 className="wt2-m-h2">{pr.title}</h2>
      <p className="wt2-m-section-sub">{pr.sub}</p>
      <div className="wt2-m-tiers">
        {tierKeys.map((key) => {
          const tier = TIERS[key];
          const price = prices && typeof prices[key] === "number" ? prices[key] : null;
          const featured = key === "plus";
          return (
            <article key={key} className={featured ? "wt2-m-tier wt2-m-tier-featured" : "wt2-m-tier"}>
              {featured && <span className="wt2-m-tier-badge">{pr.badge}</span>}
              <h3>{tier.name}</h3>
              <p className="wt2-m-tier-price">
                {price === null ? <span role="status">{prices === null ? pr.loadingPrice : pr.unavailablePrice}</span> : <>
                  <span className="wt2-m-price">${price}</span>
                  <span className="wt2-m-per">{pr.perMonth}</span>
                </>}
              </p>
              <p className="wt2-m-tier-tag">{pr.taglines[key] || tier.tagline}</p>
              <ul>
                {tier.features.map((f) => (
                  <li key={f}>
                    <span className="wt2-m-check">{I.check}</span>
                    <span>{pr.features[f] || f}</span>
                  </li>
                ))}
              </ul>
              <p className="wt2-m-tier-preview-status">{pr.closed}</p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Faq() {
  const { t } = usePublicLang();
  return (
    <section id="faq" className="wt2-m-section wt2-m-faq">
      <p className="wt2-m-eyebrow">{t.faq.eyebrow}</p>
      <h2 className="wt2-m-h2">{t.faq.title}</h2>
      <div className="wt2-m-faq-list">
        {t.faq.items.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function FinalCta() {
  const { t } = usePublicLang();
  return (
    <section className="wt2-m-final">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        className="wt2-m-final-photo"
        src="/images/landing/crew-office-night.jpg"
        alt=""
        aria-hidden="true"
        width={1200}
        height={675}
        loading="lazy"
      />
      <h2>{t.final.title}</h2>
      <p>{t.final.body}</p>
      <a href="#pricing" className="wt2-m-btn wt2-m-btn-white wt2-m-btn-lg">
        {t.final.cta}
      </a>
      <p className="wt2-m-final-note">{t.final.note}</p>
    </section>
  );
}

function SiteFooter() {
  const { t } = usePublicLang();
  const f = t.footer;
  return (
    <footer className="wt2-m-footer">
      <div className="wt2-m-footer-inner">
        <span className="wt2-m-nav-brand">
          <span className="wt2-m-mark" aria-hidden="true">WT</span>
          <span>WorkTeams</span>
        </span>
        <p>{f.tagline}</p>
        <p>{f.questions} <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
        <span className="wt2-m-footer-links">
          <Link href="/temp">{f.temp}</Link>
          <Link href="/privacy">{f.privacy}</Link>
          <Link href="/terms">{f.terms}</Link>
          <Link href="/login">{f.signIn}</Link>
        </span>
      </div>
    </footer>
  );
}
