"use client";

import { usePathname } from "next/navigation";

// Interior section photo bands (look-only pass, Dec 25, 2026).
//
// One distinct licensed photograph at the top of each main section hub
// inside the signed-in app, matched to that section's subject — the
// picture-led look now runs through the whole site, not just the
// landing page. Presentation only: the band renders no links, buttons,
// or wording of its own, changes no behavior, and appears only on the
// exact hub paths listed below. Detail/working screens (record pages,
// editors, form builders) and every protected screen — time clock,
// schedule, my schedule, payroll, temp pay, comm book, shift videos,
// emergency alerts, notifications, settings, plans, app sales, tier
// prices, temp staffing — get NO band, on purpose.
//
// Photos live in public/images/app/. Every photo is a real licensed
// photograph (Pexels License, confirmed on its source page); the full
// record — file, placement, subject, source URL, license — is in the
// v3-interior package's LICENSES.md. No photo is used twice anywhere
// on the site; the landing page's seven photographs are not repeated
// here.
const BANDS = [
  { suffix: "", file: "section-dashboard.jpg", pos: "50% 72%", alt: "Our cleaner mopping the showroom floor inside a client building, seen from above" },
  { suffix: "/team", file: "section-team.jpg", alt: "Hands and notebooks around a table as the team plans the day's work, seen from above" },
  { suffix: "/locations", file: "section-locations.jpg", alt: "A client showroom and sitting area our crew cleans, seen from above" },
  { suffix: "/inspections", file: "section-inspections.jpg", alt: "Gloved hands checking off an inspection list on a clipboard" },
  { suffix: "/walkthroughs", file: "section-walkthroughs.jpg", pos: "50% 55%", alt: "Walking a client building corridor with a clipboard during a walkthrough" },
  { suffix: "/bids", file: "section-bids.jpg", alt: "A client conference room with a long table and chairs, clipboard in hand at the edge of the frame" },
  { suffix: "/contracts", file: "section-contracts.jpg", alt: "Two people in suits passing a pen over a contract on a desk" },
  { suffix: "/work-orders", file: "section-work-orders.jpg", alt: "Gloved hands spraying cleaner on a restroom faucet and sink" },
  { suffix: "/janitorial", file: "section-janitorial.jpg", alt: "Our cleaner wiping down a conference room table inside a client building" },
  { suffix: "/supplies", file: "section-supplies.jpg", pos: "50% 78%", alt: "Our cleaning caddy with a mop bucket, spray bottles, and gloves, seen from above" },
  { suffix: "/documents", file: "section-documents.jpg", alt: "Ring binders and papers spread on an office desk" },
  { suffix: "/client-portal", file: "section-client-portal.jpg", pos: "50% 62%", alt: "A modern front desk in a client reception area, empty and freshly cleaned" },
  { suffix: "/messages", file: "section-messages.jpg", alt: "Hands holding a phone with a text message thread open" },
  { suffix: "/training", file: "section-training.jpg", pos: "50% 18%", alt: "Hands taking notes in a notebook next to a laptop during training" },
  { suffix: "/connections", file: "section-connections.jpg", alt: "Two people shaking hands over a desk with a laptop" },
  { suffix: "/invoices", file: "section-invoices.jpg", alt: "Hands using a calculator over a printed invoice" },
  { suffix: "/profitability", file: "section-profitability.jpg", alt: "A calculator resting on a printed chart with rising lines" },
  { suffix: "/location-money", file: "section-location-money.jpg", alt: "Skyscrapers seen from below against the sky" },
  { suffix: "/ask", file: "section-ask.jpg", alt: "A person at a laptop seen from behind, getting an answer" },
];

export default function SectionPhotoBand({ companyId }) {
  const pathname = usePathname();
  if (!companyId || !pathname) return null;
  const base = `/app/${companyId}`;
  const band = BANDS.find((b) => pathname === base + b.suffix);
  if (!band) return null;
  return (
    <div className="wt3-band">
      <img
        className="wt3-band-img"
        src={`/images/app/${band.file}`}
        alt={band.alt}
        style={band.pos ? { objectPosition: band.pos } : undefined}
        decoding="async"
      />
    </div>
  );
}
