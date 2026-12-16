"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import site from "./WorkTeamsPublicSite.module.css";
import WorkTeamsWebAccess from "./WorkTeamsWebAccess";
import { TIERS } from "../lib/tiers";
import { SUPPORT_EMAIL } from "../lib/app-url";
import { getTierPrices } from "../lib/product";

// Signed-out WorkTeams website. App, sign-in, and installed-app routes stay the same.
// No purchase calls to action while public launch awaits owner approval.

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
export default function LandingContent() {
  const tierKeys = ["starter", "plus", "pro"];
  const [prices, setPrices] = useState(null);

  useEffect(() => {
    getTierPrices().then(setPrices);
  }, []);

  return (
    <div className={`wt2-m-site ${site.website}`}>
      <a className={site.skip} href="#main-content">Skip to content</a>
      <SiteNav />
      <main id="main-content" tabIndex={-1}>
      <Hero />
      <CrewSignInStrip />
      <BadgeStrip />
      <Features />
      <Solutions />
      <HowItWorks />
      <WorkTeamsWebAccess />
      <Staffing />
      {/* Testimonials section goes here once real, approved quotes exist. */}
      <Assurance />
      <Pricing tierKeys={tierKeys} prices={prices} />
      <Faq />
      <FounderStrip />
      <FinalCta />
      </main>
      <SiteFooter />
    </div>
  );
}

const navigation = [
  ["Workflows", "/features"],
  ["Who it's for", "#solutions"],
  ["How it works", "#how"],
  ["Use WorkTeams", "#access"],
  ["Pricing", "#pricing"],
  ["Staffing status", "#staffing"],
  ["Help center", "/help"],
];

function SiteNav() {
  return (
    <header className={site.header}>
      <div className={site.headerInner}>
        <Link href="/product" className={site.brand} aria-label="WorkTeams home">
          <span className={site.mark} aria-hidden="true">WT</span>
          WorkTeams
        </Link>
        <nav className={site.nav} aria-label="Website">
          {navigation.map(([label, href]) => <Link key={href} href={href}>{label}</Link>)}
        </nav>
        <div className={site.account}>
          <Link href="/login" className={site.login}>Sign in</Link>
        </div>
      </div>
    </header>
  );
}

function Hero() {
  return (
    <section className={site.hero} aria-labelledby="workteams-headline">
      <div className={site.heroInner}>
        <div className={site.heroCopy}>
          <p className={site.kicker}>For cleaning and janitorial companies</p>
          <h1 id="workteams-headline">Manage cleaning crews and client jobs in one place.</h1>
          <p className={site.heroLead}>
            Walk the building, quote the work, schedule your team and review recorded hours
            without juggling separate tools. In the office and on the job site, everyone
            works from the same WorkTeams account system.
          </p>
          <div className={site.heroActions}>
            <Link href="/features" className={site.buttonPrimary}>Explore the workflows</Link>
            <a href="#pricing" className={site.buttonSecondary}>See plans and pricing</a>
          </div>
          <p className={site.trialNote}>New subscriptions are not being offered through this website. Existing teams can still sign in.</p>
        </div>
        <figure className={site.heroFigure}>
          {/* Tiger Lily, Pexels #4484155. Illustrative, not a customer endorsement. */}
          <Image
            className={site.heroPhoto}
            src="/workteams/field-operations.webp"
            width={1350}
            height={900}
            alt="Field worker holding a tablet"
            loading="eager"
            unoptimized
          />
          <figcaption><span>WORKTEAMS</span> For the office and the job site</figcaption>
        </figure>
      </div>
    </section>
  );
}

/* Crew front door: returning crew land on this marketing page first, and
   the only way in used to be the small nav link. This strip says it in
   plain words, right under the hero, and goes straight to /login. */
function CrewSignInStrip() {
  return (
    <section className="wt2-m-crewstrip" aria-label="Crew sign in">
      <div className="wt2-m-crewstrip-inner">
        <p>
          <strong>Already use WorkTeams with your crew?</strong>{" "}
          Sign in to see your shifts and clock in.
        </p>
        <Link href="/login" className="wt2-m-btn wt2-m-btn-primary wt2-m-crewstrip-btn">
          Sign in {I.arrow}
        </Link>
      </div>
    </section>
  );
}

const BADGES = [
  "Schedules and recorded hours",
  "Same account on desktop and phone",
  "Built for cleaning & janitorial teams",
  "Browser access and optional installation",
];

function BadgeStrip() {
  return (
    <section className="wt2-m-badges" aria-label="Highlights">
      <div className="wt2-m-badges-inner">
        {BADGES.map((b) => (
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
  return (
    <section className="wt2-m-founder">
      <div className="wt2-m-founder-inner">
        <span className="wt2-m-quote-mark" aria-hidden="true">&ldquo;</span>
        <div>
          <p className="wt2-m-eyebrow wt2-m-eyebrow-dark">Why it&apos;s different</p>
          <h2>Built by a cleaning company owner.</h2>
          <p>
            WorkTeams was created around the way a cleaning business works: assess the
            space, decide what the job needs, price it, schedule the crew and review
            the hours. The website and mobile app are two ways into the same system.
          </p>
        </div>
      </div>
    </section>
  );
}

const FEATURES = [
  [I.calendar, "Scheduling", "Build shifts in seconds. Your crew sees them on their phones."],
  [I.clockPin, "GPS time clock", "Record time from the job site when location access and company settings allow."],
  [I.camera, "Inspections with photos", "Quality checks your clients can see."],
  [I.chat, "Crew messaging", "Reach the whole team without group-text chaos."],
  [I.target, "Geofenced clock-in", "Set a location radius to check where a clock-in occurs."],
  [I.bell, "Late & no-show alerts", "Review configured attendance alerts and follow up on missing punches."],
  [I.fileSign, "Bids & proposals", "Send a clean online quote and get the contract signed."],
  [I.ruler, "Room-by-room walkthroughs", "Type in each room's measurements and check off the scope as you tour the building."],
  [I.report, "Work orders", "Track jobs without the spreadsheet."],
  [I.box, "Supply tracking", "Track stock without the spreadsheet."],
  [I.portal, "Client portal", "Give customers a professional window into their service."],
  [I.chart, "Job profitability", "See what each contract actually earned after labor and supplies."],
];

function Features() {
  return (
    <section id="features" className="wt2-m-section">
      <p className="wt2-m-eyebrow">Features designed for cleaning teams</p>
      <h2 className="wt2-m-h2">Everything you need to manage your crews</h2>
      <div className="wt2-m-feat-grid">
        {FEATURES.map(([icon, title, desc]) => (
          <article key={title} className="wt2-m-feat-card">
            <span className="wt2-m-feat-ic">{icon}</span>
            <strong>{title}</strong>
            <p>{desc}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

const audiences = [
  ["Business owners", "crew-planning", "Keep an eye on jobs, hours and what each contract costs to deliver.", ["Review hours before payroll", "Compare labor and supply costs", "Manage locations and company access"]],
  ["Operations managers", "field-operations", "Coordinate the week’s work from a desktop and keep job details in one place.", ["Build crew schedules", "Track work orders and supplies", "Review inspections and client requests"]],
  ["Crew members", "cleaning-crew", "Use your own assigned sign-in to check shifts and record time on site.", ["See your own schedule", "Record time from a supported device", "Use mobile proof when required by your company"]],
];

function Solutions() {
  return (
    <section id="solutions" className={site.solutions} aria-labelledby="wt-solutions-title">
      <p className={site.kicker}>Who it’s for</p>
      <h2 id="wt-solutions-title">The right tools for each part of the job.</h2>
      <p>Available tools depend on your permission level and your company’s plan.</p>
      <div className={site.solutionGrid}>
        {audiences.map(([title, photo, copy, examples]) => (
          <article key={title}>
            <Image src={`/workteams/${photo}.webp`} className={site.solutionPhoto} alt="" width={512} height={340} unoptimized />
            <div className={site.solutionBody}>
            <h3>{title}</h3>
            <p>{copy}</p>
            <details><summary>See what&apos;s included <span aria-hidden="true">→</span></summary><ul>{examples.map((example) => <li key={example}>{example}</li>)}</ul></details>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

const STEPS = [
  [I.door, "Walk in", "Capture the lead and confirm the tour — the job starts at the front door."],
  [I.ruler, "Measure & scope", "Type each room's dimensions and check off exactly what gets cleaned."],
  [I.tag, "Price it right", "Per hour, per square foot, or base rate. The math follows your trade, not the other way around."],
  [I.pen, "Quote & sign", "Send the online quote, get the contract signed, schedule the crew."],
];

function HowItWorks() {
  return (
    <section id="how" className="wt2-m-how">
      <div className="wt2-m-how-inner">
        <p className="wt2-m-eyebrow">How it works</p>
        <h2 className="wt2-m-h2">From walkthrough to paycheck in four steps.</h2>
        <ol className="wt2-m-steps">
          {STEPS.map(([icon, title, desc], i) => (
            <li key={title} className="wt2-m-step">
              <span className="wt2-m-step-badge">
                <span className="wt2-m-step-ic">{icon}</span>
                <span className="wt2-m-step-num" aria-hidden="true">{i + 1}</span>
              </span>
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
  return (
    <section id="staffing" className="wt2-m-staffing">
      <div className="wt2-m-staffing-inner">
        <div className="wt2-m-staffing-copy">
          <p className="wt2-m-eyebrow wt2-m-eyebrow-on-dark">Availability</p>
          <h2>Temporary staffing is closed.</h2>
          <p>The staffing tools are still being tested. WorkTeams is not accepting staffing bookings or applications.</p>
        </div>
        <div className="wt2-m-staffing-card">
          <h3>Already use WorkTeams?</h3>
          <p>Your regular crew account and client portal are separate from the staffing service.</p>
          <Link href="/help" className="wt2-m-btn wt2-m-btn-primary wt2-m-btn-block">
            Find your sign-in {I.arrow}
          </Link>
        </div>
      </div>
    </section>
  );
}

const ASSURANCES = [
  [I.shield, "Access by role", "Your company and assigned role determine which records you can open. Clients have a separate portal for information shared with them."],
  [I.phone, "Use a browser or the installed app", "Open WorkTeams with the same account on desktop or on a supported phone. Installation is optional."],
  [I.switchTiers, "Switch tiers anytime", "Move up when you add services, move down in a slow season. Your data stays put."],
];

function Assurance() {
  return (
    <section className="wt2-m-section wt2-m-assurance">
      <p className="wt2-m-eyebrow">Straight dealing</p>
      <h2 className="wt2-m-h2">Built to be trusted with your business.</h2>
      <div className="wt2-m-assure-grid">
        {ASSURANCES.map(([icon, title, desc]) => (
          <article key={title} className="wt2-m-assure-card">
            <span className="wt2-m-assure-ic">{icon}</span>
            <strong>{title}</strong>
            <p>{desc}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function Pricing({ tierKeys, prices }) {
  return (
    <section id="pricing" className="wt2-m-section wt2-m-pricing">
      <p className="wt2-m-eyebrow">Pricing</p>
      <h2 className="wt2-m-h2">Simple, transparent pricing</h2>
      <p className="wt2-m-section-sub">
        Compare the WorkTeams plans. New subscriptions are not being offered through this website.
      </p>
      <div className="wt2-m-tiers">
        {tierKeys.map((key) => {
          const tier = TIERS[key];
          const price = prices ? prices[key] : tier.examplePrice;
          const featured = key === "plus";
          return (
            <article key={key} className={featured ? "wt2-m-tier wt2-m-tier-featured" : "wt2-m-tier"}>
              {featured && <span className="wt2-m-tier-badge">For growing teams</span>}
              <h3>{tier.name}</h3>
              <p className="wt2-m-tier-price">
                <span className="wt2-m-price">${price}</span>
                <span className="wt2-m-per">/month</span>
              </p>
              <p className="wt2-m-tier-tag">{tier.tagline}</p>
              <ul>
                {tier.features.map((f) => (
                  <li key={f}>
                    <span className="wt2-m-check">{I.check}</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const FAQS = [
  [
    "Does WorkTeams do payroll?",
    "No. Managers can review time records and export hours. Confirm hours before processing payroll in your payroll service.",
  ],
  [
    "Do my cleaners need an expensive phone?",
    "WorkTeams can be opened in a supported mobile browser. Installation is optional; camera and location features depend on your device and permissions.",
  ],
  [
    "I've never used crew software. Is this overkill?",
    "If you're still texting schedules and guessing at bids, this is exactly for you. Start with Starter: schedules, the GPS time clock, and hour reports. Add the rest when you're ready.",
  ],
  [
    "Can I switch tiers later?",
    "Anytime. Move up when you add services, move down in a slow season. Your data stays put.",
  ],
  [
    "Who sees my business data?",
    "Access depends on your company and role. Invited clients use a separate portal and only see records your company shares with them.",
  ],
];

function Faq() {
  return (
    <section id="faq" className="wt2-m-section wt2-m-faq">
      <p className="wt2-m-eyebrow">Questions</p>
      <h2 className="wt2-m-h2">Straight answers.</h2>
      <div className="wt2-m-faq-list">
        {FAQS.map(([q, a]) => (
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
  return (
    <section className="wt2-m-final">
      <h2>Ready to organize your cleaning operations?</h2>
      <p>Already on a WorkTeams crew? Open your existing account.</p>
      <Link href="/login" className="wt2-m-btn wt2-m-btn-white wt2-m-btn-lg">Team sign-in</Link>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="wt2-m-footer">
      <div className="wt2-m-footer-inner">
        <span className="wt2-m-nav-brand">
          <span className="wt2-m-mark" aria-hidden="true">WT</span>
          <span>WorkTeams</span>
        </span>
        <p>Built by a cleaner, for cleaners. © 2026 WorkTeams.</p>
        <p>Questions? <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a></p>
        <span className="wt2-m-footer-links">
          <Link href="/features">Workflows</Link>
          <Link href="/help">Help center</Link>
          <Link href="/customer-login">Client portal</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/login">Sign in</Link>
        </span>
      </div>
    </footer>
  );
}
