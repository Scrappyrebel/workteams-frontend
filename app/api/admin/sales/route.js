import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";

export const dynamic = "force-dynamic";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const STRIPE_KEY = process.env.STRIPE_SECRET_KEY;

function productOwnerEmail() {
  const email = (process.env.PRODUCT_OWNER_EMAIL || "").trim().toLowerCase();
  if (!email) throw new Error("PRODUCT_OWNER_EMAIL is not configured");
  return email;
}

async function callerIsProductOwner(req) {
  const ownerEmail = productOwnerEmail();
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/, "");
  if (!token) return { ok: false, status: 401, error: "Sign in required" };
  const sb = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: { user } } = await sb.auth.getUser();
  if (!user || (user.email || "").toLowerCase() !== ownerEmail) {
    return { ok: false, status: 403, error: "Not authorized" };
  }
  return { ok: true, user };
}

const TIER_ORDER = ["starter", "plus", "pro"];
const PAGE_LIMIT = 100;
const MAX_PAGES_PER_PRICE = 3;
const INVOICE_LIMIT = 25;
const money = (n) => Number.isSafeInteger(n) && n > 0;
const id = (s, prefix) => typeof s === "string" && s.startsWith(prefix) && s.length > prefix.length;
const list = (v, limit) => Array.isArray(v?.data) && typeof v.has_more === "boolean" && v.data.length <= limit;
const complete = (v) => list(v, 100) && !v.has_more &&
  (v.total_count === undefined || v.total_count === v.data.length);

function configuredPrices(rows) {
  if (!Array.isArray(rows) || rows.length !== TIER_ORDER.length) return null;
  const prices = new Map();
  const tiers = new Set();
  for (const row of rows) {
    if (!TIER_ORDER.includes(row?.tier) || tiers.has(row.tier) ||
        !id(row.stripe_price_id, "price_") || prices.has(row.stripe_price_id)) return null;
    tiers.add(row.tier);
    prices.set(row.stripe_price_id, row.tier);
  }
  return prices;
}

// A single fixed-price USD subscription, not a count of subscription items.
// List-price estimate only: no assertion of payment, earned revenue or access.
function monthlyCents(s, priceId, live) {
  if (s.status !== "active" || s.livemode !== live || s.currency !== "usd" ||
      !complete(s.items) || s.items.data.length !== 1) return null;
  const item = s.items.data[0];
  const price = item?.price;
  const rec = price?.recurring;
  if (price?.id !== priceId || price.livemode !== live ||
      price.currency !== "usd" || price.type !== "recurring" ||
      price.billing_scheme !== "per_unit" || price.transform_quantity != null ||
      !money(price.unit_amount) || !money(item.quantity) ||
      rec?.usage_type !== "licensed" || !money(rec.interval_count) ||
      !["month", "year"].includes(rec.interval)) return null;
  const cents = price.unit_amount * item.quantity;
  const months = rec.interval_count * (rec.interval === "year" ? 12 : 1);
  if (!money(cents) || !money(months)) return null;
  return cents / months;
}

function matchingInvoice(inv, prices, live) {
  if (inv?.status !== "paid" || inv.livemode !== live || inv.currency !== "usd" ||
      !complete(inv.lines) || inv.lines.data.length !== 1 ||
      !money(inv.amount_paid) || inv.amount_paid !== inv.total ||
      inv.starting_balance !== 0 || inv.amount_remaining !== 0 ||
      !money(inv.status_transitions?.paid_at)) return null;
  const line = inv.lines.data[0];
  // Current API uses pricing.price_details.price; older API objects use price.id.
  // Reject conflicts, incomplete line sets, adjustments and cross-product invoices.
  const modern = line?.pricing?.type === "price_details" ? line.pricing.price_details?.price : null;
  const legacy = line?.price?.id;
  if ((line?.pricing != null && !id(modern, "price_")) ||
      (modern && legacy && modern !== legacy)) return null;
  const tier = prices.get(modern || legacy);
  const isSubscriptionLine = line?.parent?.type === "subscription_item_details"
    ? line.parent.subscription_item_details?.proration === false
    : line?.parent == null && line?.type === "subscription" && line.proration === false;
  if (!tier || !isSubscriptionLine || line.currency !== "usd" ||
      line.amount !== inv.amount_paid) return null;
  const date = new Date(inv.status_transitions.paid_at * 1000);
  if (!Number.isFinite(date.getTime())) return null;
  return { date: date.toISOString().slice(0, 10), tier, amount: inv.amount_paid / 100, status: "paid" };
}

// GET -> sales dashboard data for the product owner only.
// No customer names or emails ever leave this route.
export async function GET(req) {
  try {
    const rl = checkRateLimit(`admin-sales:${clientIp(req)}`, { limit: 20, windowMs: 60_000 });
    if (!rl.ok) return NextResponse.json({ error: "Too many requests." }, { status: 429 });
    const auth = await callerIsProductOwner(req);
    if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });
    if (!STRIPE_KEY) return NextResponse.json({ error: "Stripe is not connected yet." }, { status: 503 });
    const live = /^(sk|rk)_live_/.test(STRIPE_KEY);
    if (!live && !/^(sk|rk)_test_/.test(STRIPE_KEY)) {
      return NextResponse.json({ error: "Stripe reporting mode is unverified." }, { status: 503 });
    }
    const sb = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: tierRows, error: tierError, count } = await sb.from("product_tiers")
      .select("tier, stripe_price_id", { count: "exact" });
    const prices = !tierError && count === tierRows?.length ? configuredPrices(tierRows) : null;
    if (!prices) return NextResponse.json({ error: "WorkTeams price mapping is incomplete or ambiguous." }, { status: 503 });
    const stripe = new Stripe(STRIPE_KEY, { timeout: 5000, maxNetworkRetries: 0 });
    const seen = new Map();
    let capped = false;
    for (const [priceId, tier] of prices) {
      let cursor;
      const perPrice = new Set();
      for (let i = 0; i < MAX_PAGES_PER_PRICE; i++) {
        const page = await stripe.subscriptions.list({
          status: "active", price: priceId, limit: PAGE_LIMIT,
          ...(cursor ? { starting_after: cursor } : {}),
        });
        if (!list(page, PAGE_LIMIT) || (page.has_more && page.data.length === 0)) throw new Error("Incomplete subscription response");
        for (const s of page.data) {
          if (!id(s?.id, "sub_") || perPrice.has(s.id)) throw new Error("Invalid subscription pagination");
          perPrice.add(s.id);
          // A subscription overlapping filtered price lists is ambiguous, never counted twice.
          const cents = monthlyCents(s, priceId, live);
          seen.set(s.id, seen.has(s.id) ? null : cents === null ? null : { tier, cents });
        }
        if (!page.has_more) break;
        cursor = page.data.at(-1).id;
        if (i === MAX_PAGES_PER_PRICE - 1) capped = true;
      }
    }
    const byTier = Object.fromEntries(TIER_ORDER.map(t => [t, { count: 0, cents: 0 }]));
    let totalActive = 0;
    let excluded = 0;
    for (const s of seen.values()) {
      if (!s) { excluded++; continue; }
      byTier[s.tier].count++;
      byTier[s.tier].cents += s.cents;
      totalActive++;
    }
    let totalCents = 0;
    for (const t of TIER_ORDER) {
      const cents = Math.round(byTier[t].cents);
      if (!Number.isSafeInteger(cents) || !Number.isSafeInteger(totalCents + cents)) throw new Error("Estimate out of range");
      totalCents += cents;
      byTier[t] = { count: byTier[t].count, mrr: cents / 100 };
    }
    // No unsupported invoice-line price expansion on current Stripe APIs.
    // This is only a bounded provider-marked invoice sample, not settlement evidence.
    const invoices = await stripe.invoices.list({ limit: INVOICE_LIMIT, status: "paid" });
    if (!list(invoices, INVOICE_LIMIT) || (invoices.has_more && invoices.data.length === 0)) throw new Error("Incomplete invoice response");
    const invoiceIds = new Set();
    const recent = [];
    for (const inv of invoices.data) {
      if (!id(inv?.id, "in_") || invoiceIds.has(inv.id)) throw new Error("Invalid invoice response");
      invoiceIds.add(inv.id);
      const row = matchingInvoice(inv, prices, live);
      if (row) recent.push(row);
    }
    return NextResponse.json({
      mrr: totalCents / 100, totalActive, byTier, recent, capped, excluded,
      sourceMode: live ? "live" : "test", invoiceLimit: INVOICE_LIMIT,
      generatedAt: new Date().toISOString(),
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    // Provider errors can carry customer and request information. Never log the raw object.
    console.error("admin sales read failed");
    return NextResponse.json({ error: "Could not load sales data." }, { status: 500 });
  }
}
