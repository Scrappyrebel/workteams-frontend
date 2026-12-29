"use client";

import { usePathname } from "next/navigation";

// Companion-app encouragement inside the signed-in app (Dec 26, 2026,
// Sammy's direction via Wendy). One consistent strip under the photo
// band on the same 19 section-hub landings that carry a band — and
// nowhere else: protected and working screens (time clock, schedule
// family, payroll, temp pay, comm book, shift videos, emergency alerts,
// notifications, settings, plans, app sales, tier prices, temp staffing,
// every detail/sub-route, the company picker) get NO strip, on purpose,
// exactly like the photo bands.
//
// Wording only: the strip encourages adding the two Ridgefront
// companion apps and links out to their own sites. The links are
// informational — no prices, no bundle numbers, no sign-up or purchase
// happens here, and nothing here claims the apps exchange data (a
// website link alone is not a working integration; connection
// verification is separate work). The signed-in app is English-only in
// this tree, so the strip is English-only like the rest of the shell.
const HUB_SUFFIXES = [
  "",
  "/team",
  "/locations",
  "/inspections",
  "/walkthroughs",
  "/bids",
  "/contracts",
  "/work-orders",
  "/janitorial",
  "/supplies",
  "/documents",
  "/client-portal",
  "/messages",
  "/training",
  "/connections",
  "/invoices",
  "/profitability",
  "/location-money",
  "/ask",
];

const COMPANION_LINKS = [
  { name: "Ridgefront Accounting", href: "https://ridgefront-accounting.pages.dev" },
  { name: "Ridgefront Office", href: "https://ridgefront-office.pages.dev" },
];

export default function CompanionAppsStrip({ companyId }) {
  const pathname = usePathname();
  if (!companyId || !pathname) return null;
  const base = `/app/${companyId}`;
  if (!HUB_SUFFIXES.some((suffix) => pathname === base + suffix)) return null;
  return (
    <section className="wt3-companions" aria-label="Companion apps">
      <p className="wt3-companions-title">Companion apps, made to go with WorkTeams</p>
      <p className="wt3-companions-body">
        Ridgefront Accounting is the bookkeeping home for your business, and Ridgefront
        Office handles documents, spreadsheets, and everyday office work. Add either
        one — or both — alongside WorkTeams whenever you&apos;re ready. Each companion
        is its own app, on its own site.
      </p>
      <div className="wt3-companions-links">
        {COMPANION_LINKS.map((link) => (
          <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
            {link.name} →
          </a>
        ))}
      </div>
    </section>
  );
}
