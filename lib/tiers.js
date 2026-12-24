// Original tier definitions for WorkTeams. Example prices only — the owner sets real pricing.
import { roleRank } from "./roles";
export const TIERS = {
  starter: {
    name: "Starter",
    tagline: "Get your crew scheduled and your hours counted.",
    examplePrice: 45,
    features: [
      "Locations",
      "Scheduling",
      "GPS time clock",
      "Payroll-ready hour reports",
      "Late & no-show alerts",
    ],
  },
  plus: {
    name: "Plus",
    tagline: "Add quality checks and team communication.",
    examplePrice: 90,
    features: [
      "Everything in Starter",
      "Inspections with photos",
      "Crew messaging",
      "Geofenced clock-in",
    ],
  },
  pro: {
    name: "Pro",
    tagline: "Run the whole business — from bid to profitability.",
    examplePrice: 150,
    features: [
      "Everything in Plus",
      "Bids & proposals",
      "Room-by-room walkthroughs",
      "Work orders",
      "Supply tracking",
      "Client portal",
      "Job profitability",
    ],
  },
};

export const tierRank = { starter: 0, plus: 1, pro: 2 };

// Which tier unlocks each feature group.
export const featureTier = {
  locations: "starter",
  scheduling: "starter",
  timeclock: "starter",
  payroll: "starter",
  alerts: "starter",
  plans: "starter",
  connections: "starter",
  inspections: "plus",
  messaging: "plus",
  geofencing: "plus",
  bidding: "pro",
  walkthroughs: "pro",
  workorders: "pro",
  supplies: "pro",
  portal: "pro",
  profitability: "pro",
  contracts: "pro",
};

export function canUse(companyTier, featureKey) {
  const required = featureTier[featureKey] || "starter";
  const have = tierRank[companyTier] ?? 0;
  return have >= tierRank[required];
}

export function tierLabel(tier) {
  return TIERS[tier] ? TIERS[tier].name : "Starter";
}

// How a company's plan is NAMED on screen (Wendy, 2026-11-16): an
// owner-exempt (complimentary) company — the product owner's own —
// reads "Pro Plus", never the raw tier, so her screens name the top
// plan instead of the lowest. Display only: entitlement math
// (entitledTier / canUse / canUseWithRole) is unchanged, and paying
// companies keep their real tier name.
export function planDisplayName(company) {
  if (company?.is_complimentary) return "Pro Plus";
  return tierLabel(company?.effectiveTier || company?.tier || "starter");
}

// Paid entitlement derived from the trusted subscription record, not from
// the tier label alone. `tier` can only be changed by the billing webhook /
// service role (database trigger blocks client writes), and
// `subscription_status` is written by the Stripe webhook from live Stripe
// state. A company whose subscription lapses loses paid features even if
// the tier label has not been downgraded yet.
//
// Rules (mirrored by company_tier_meets() in the database, which enforces
// the same rule in RLS so the UI and the DB can never disagree):
//   - starter tier            -> starter (nothing paid to grant)
//   - is_complimentary        -> pro, the top tier, outright (the
//                                product owner's own company; only the
//                                service role can set this flag). The
//                                tier column and subscription status
//                                are never consulted for it — until
//                                2026-12-09 this branch merely
//                                "trusted" the tier column, so the
//                                owner's own company, whose column
//                                still said "starter", was locked to
//                                Starter like any unpaid account.
//   - active                  -> paid tier applies
//   - past_due, unpaid, canceled, incomplete, incomplete_expired,
//     paused, trialing, none, anything else -> starter (no paid access).
//     "trialing" no longer counts: no trial subscriptions are created
//     anymore (Wendy, 2026-12-22: no free trials).
export const PAID_SUBSCRIPTION_STATUSES = ["active"];

export function entitledTier(company) {
  if (!company) return "starter";
  if (company.is_complimentary) return "pro";
  const tier = company.tier || "starter";
  if (tier !== "plus" && tier !== "pro") return "starter";
  return PAID_SUBSCRIPTION_STATUSES.includes(company.subscription_status) ? tier : "starter";
}

// Audit fix, 2026-11-15 (Sebastian §6 — Wendy's Option A: the
// database is the product truth). This gate used to let owners and
// managers bypass every tier lock, while the database
// (company_tier_meets in RLS) has never had a role bypass — so a
// Starter company's owner was shown Pro pages the database would
// not serve: the page opened, no data loaded, every write denied.
// The paid tier now gates everyone alike, exactly as the database
// enforces, and a feature the tier does not include shows its
// normal locked state instead of an empty page. Supervisors are
// additionally kept out of profitability and contracts at this
// gate, matching lib/roles.js (team visibility without financial
// power) — the database's owner/admin policies already deny them
// the data; now the pages agree instead of opening empty.
// Complimentary companies (the owner's own) are unaffected:
// entitledTier already resolves their full tier before this gate.
const SUPERVISOR_NEVER = new Set(["profitability", "contracts"]);

export function canUseWithRole(tier, key, role) {
  if ((roleRank(role) || 0) === 1 && SUPERVISOR_NEVER.has(key)) return false;
  return canUse(tier, key);
}
