import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function admin() {
  return createClient(SUPABASE_URL, SERVICE_KEY);
}

function authedClient(token) {
  return createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

// POST { companyId, tier } -> { ok, tier, status, trialEnd }  (owner only)
// In-app first purchase (Wendy, 2026-11-06; W25, 2026-11-29): the
// subscription is created through the Stripe API and the trial starts
// on the Plans page — the customer is never sent to hosted checkout.
// Terms are identical to the hosted flow this replaces: 7-day trial,
// and if no payment method is on file when the trial ends, the
// subscription cancels (trial_settings end_behavior). Activation
// writes the same four companies fields the webhook writes on
// checkout.session.completed; customer.subscription.updated keeps
// the row in sync from there, exactly as with a hosted purchase.
export async function POST(req) {
  try {
    const rl = checkRateLimit(`stripe-subscribe:${clientIp(req)}`, { limit: 10, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    let body;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request" }, { status: 400 }); }
    const { companyId, tier } = body || {};
    if (!companyId || !["starter", "plus", "pro"].includes(tier)) {
      return NextResponse.json({ error: "Bad request" }, { status: 400 });
    }

    const token = (req.headers.get("authorization") || "").replace(/^Bearer /i, "");
    if (!token) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    const sb = authedClient(token);
    const { data: { user } } = await sb.auth.getUser();
    if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });

    const { data: member } = await sb
      .from("company_members")
      .select("role")
      .eq("company_id", companyId)
      .eq("user_id", user.id)
      .single();
    if (!member || member.role !== "owner") {
      return NextResponse.json({ error: "Only the owner can subscribe" }, { status: 403 });
    }

    // Billing writes go through the service role (a DB trigger blocks
    // client writes to billing columns).
    const db = admin();

    const { data: company, error: companyErr } = await db
      .from("companies")
      .select("id,name,stripe_customer_id,stripe_subscription_id,subscription_status")
      .eq("id", companyId)
      .single();
    if (companyErr || !company) return NextResponse.json({ error: "Company not found" }, { status: 404 });

    // Duplicate-subscription guard: an active/trialing subscription
    // means the customer changes plans on the Plans page instead of
    // starting a second subscription.
    if (company.stripe_subscription_id) {
      try {
        const existing = await stripe.subscriptions.retrieve(company.stripe_subscription_id);
        if (existing.status === "active" || existing.status === "trialing") {
          return NextResponse.json(
            { error: "This company already has an active subscription. Change plans on the Plans page." },
            { status: 409 }
          );
        }
      } catch (e) {
        // If Stripe can't find it, treat as stale and continue.
        console.error("subscribe: existing subscription lookup failed", e.message);
      }
    }

    const { data: priceRow } = await db
      .from("product_tiers")
      .select("stripe_price_id")
      .eq("tier", tier)
      .single();
    if (!priceRow?.stripe_price_id) {
      return NextResponse.json({ error: "Price not configured yet" }, { status: 400 });
    }

    let customerId = company.stripe_customer_id;
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email,
        name: company.name,
        metadata: { company_id: companyId },
      });
      customerId = customer.id;
      const { error: custErr } = await db
        .from("companies")
        .update({ stripe_customer_id: customerId })
        .eq("id", companyId);
      if (custErr) {
        console.error("subscribe: could not save customer id", custErr.message);
        return NextResponse.json({ error: "Could not start subscription" }, { status: 500 });
      }
    }

    const subscription = await stripe.subscriptions.create(
      {
        customer: customerId,
        items: [{ price: priceRow.stripe_price_id }],
        trial_period_days: 7,
        trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
        metadata: { company_id: companyId, tier },
      },
      { idempotencyKey: `wt-subscribe-${companyId}-${tier}-${Date.now()}` }
    );

    // The same four fields, with the same values, that the webhook
    // writes when a hosted checkout completes. The tier is the one
    // whose product_tiers price the subscription was created with —
    // the same resolution the webhook performs from the price id.
    const { error: subErr } = await db
      .from("companies")
      .update({
        tier,
        stripe_customer_id: customerId,
        stripe_subscription_id: subscription.id,
        subscription_status: "active",
      })
      .eq("id", companyId);
    if (subErr) {
      console.error("subscribe: could not save subscription", subErr.message);
      return NextResponse.json({ error: "Could not start subscription" }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      tier,
      status: "active",
      trialEnd: subscription.trial_end || null,
    });
  } catch (e) {
    console.error("stripe subscribe error", e);
    return NextResponse.json({ error: "Could not start subscription" }, { status: 500 });
  }
}
