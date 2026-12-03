import { NextResponse } from "next/server";
import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function admin() {
  return createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

function authedClient(token) {
  return createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}

const held = () => NextResponse.json({ error: "Purchase awaits reconciliation. No additional subscription was submitted." }, { status: 409 });

async function finishPurchase(db, companyId, pending, before, sub) {
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
  if (customer !== pending.customer_id || sub.metadata?.company_id !== companyId ||
      sub.metadata?.ridgefront_app !== "workteams" || sub.metadata?.tier !== pending.tier ||
      sub.metadata?.ridgefront_purchase_attempt_id !== pending.id ||
      (pending.stripe_subscription_id && pending.stripe_subscription_id !== sub.id) ||
      sub.items.has_more || sub.items.data.length !== 1 ||
      sub.items.data[0]?.price?.id !== pending.price_id ||
      !["active", "trialing"].includes(sub.status)) return held();

  let result = db.from("workteams_purchase_attempts").update({ stripe_subscription_id: sub.id })
    .eq("id", pending.id).eq("company_id", companyId).is("completed_at", null);
  result = pending.stripe_subscription_id ? result.eq("stripe_subscription_id", pending.stripe_subscription_id) : result.is("stripe_subscription_id", null);
  const { data: recorded, error: recordError } = await result.select("id").maybeSingle();
  if (recordError || !recorded) return held();
  let update = db.from("companies").update({
    tier: pending.tier, stripe_subscription_id: sub.id, subscription_status: sub.status,
  }).eq("id", companyId);
  for (const key of ["stripe_customer_id","stripe_subscription_id","subscription_status","tier","is_complimentary"]) {
    const v = before[key];
    update = v == null ? update.is(key,null) : update.eq(key,v);
  }
  const { data: saved, error: saveError } = await update.select("id").maybeSingle();
  if (saveError || !saved) return held();
  const { data: complete, error: completeError } = await db.from("workteams_purchase_attempts")
    .update({ completed_at: new Date().toISOString() }).eq("id", pending.id).eq("company_id", companyId)
    .eq("stripe_subscription_id", sub.id).is("completed_at", null).select("id").maybeSingle();
  if (completeError || !complete) return held();
  return NextResponse.json({ ok: true, tier: pending.tier, status: sub.status, trialEnd: sub.trial_end || null });
}

async function recoverPurchase(db, stripe, companyId, pending) {
  const { data: before, error } = await db.from("companies")
    .select("id,stripe_customer_id,stripe_subscription_id,subscription_status,tier,is_complimentary")
    .eq("id", companyId).maybeSingle();
  if (error || !before || before.is_complimentary || before.stripe_customer_id !== pending.customer_id ||
      !["starter","plus","pro"].includes(pending.tier)) return held();
  const { data: price, error: priceError } = await db.from("product_tiers")
    .select("stripe_price_id").eq("tier", pending.tier).maybeSingle();
  if (priceError || price?.stripe_price_id !== pending.price_id) return held();
  const list = await stripe.subscriptions.list({ customer: pending.customer_id, status: "all", limit: 100 });
  if (list.has_more) return held();
  const matches = list.data.filter(sub => sub.metadata?.ridgefront_purchase_attempt_id === pending.id);
  if (matches.length !== 1 || (pending.stripe_subscription_id && matches[0].id !== pending.stripe_subscription_id)) return held();
  const id = matches[0].id;
  if (before.stripe_subscription_id !== pending.previous_subscription_id && before.stripe_subscription_id !== id) return held();
  if (list.data.some(sub => sub.id !== id && !["canceled","incomplete_expired"].includes(sub.status))) return held();
  const sub = await stripe.subscriptions.retrieve(id, { expand: ["items.data.price"] });
  if (sub.id !== id) return held();
  return await finishPurchase(db, companyId, pending, before, sub);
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
    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

    const { data: company, error: companyErr } = await db
      .from("companies")
      .select("id,name,stripe_customer_id,stripe_subscription_id,subscription_status,tier,is_complimentary")
      .eq("id", companyId)
      .single();
    if (companyErr || !company) return NextResponse.json({ error: "Company not found" }, { status: 404 });

    if (company.is_complimentary) return NextResponse.json({ error: "This company has complimentary access. No purchase is needed." }, { status: 409 });
    const { data: pending, error: pendingErr } = await db.from("workteams_purchase_attempts")
      .select("id,tier,price_id,customer_id,previous_subscription_id,trial_eligible,stripe_subscription_id")
      .eq("company_id", companyId).is("completed_at", null).maybeSingle();
    if (pendingErr) return NextResponse.json({ error: "Purchase safety setup is unavailable" }, { status: 503 });
    if (pending) return await recoverPurchase(db, stripe, companyId, pending);

    // Duplicate-subscription guard: an active/trialing subscription
    // means the customer changes plans on the Plans page instead of
    // starting a second subscription.
    if (company.stripe_subscription_id) {
      try {
        const existing = await stripe.subscriptions.retrieve(company.stripe_subscription_id);
        if (!["canceled", "incomplete_expired"].includes(existing.status)) {
          return NextResponse.json(
            { error: "This company already has an active subscription. Change plans on the Plans page." },
            { status: 409 }
          );
        }
      } catch (e) {
        return NextResponse.json({ error: "Could not verify existing subscription" }, { status: 503 });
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
        metadata: { company_id: companyId, ridgefront_app: "workteams" },
      }, { idempotencyKey: `wt-customer-${companyId}` });
      if (!customer.id || customer.metadata?.company_id !== companyId || customer.metadata?.ridgefront_app !== "workteams") {
        return NextResponse.json({ error: "New billing account ownership could not be verified" }, { status: 409 });
      }
      customerId = customer.id;
      const { data: bound, error: custErr } = await db
        .from("companies")
        .update({ stripe_customer_id: customerId })
        .eq("id", companyId).is("stripe_customer_id", null).select("id").maybeSingle();
      if (custErr || !bound) {
        console.error("subscribe: could not establish customer binding");
        return NextResponse.json({ error: "Could not start subscription" }, { status: 500 });
      }
    }

    // A local customer ID alone is not authorization to create a charge
    // on the shared Stripe account. Unmarked legacy customers require
    // verified reconciliation before a new purchase.
    const verifiedCustomer = await stripe.customers.retrieve(customerId);
    if (verifiedCustomer.deleted || verifiedCustomer.id !== customerId ||
        verifiedCustomer.metadata?.company_id !== companyId ||
        verifiedCustomer.metadata?.ridgefront_app !== "workteams") {
      return NextResponse.json({ error: "Billing account ownership requires reconciliation. No purchase was submitted." }, { status: 409 });
    }
    const known = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
    const open = await stripe.checkout.sessions.list({ customer: customerId, status: "open", limit: 100 });
    if (known.has_more || open.has_more || open.data.some(session => session.mode === "subscription") ||
        known.data.some(sub => !["canceled", "incomplete_expired"].includes(sub.status))) {
      return NextResponse.json({ error: "An existing Stripe purchase requires reconciliation" }, { status: 409 });
    }
    // No trial-used column in this database. Do not invent a repeat trial or
    // initiate a paid re-subscription until historical eligibility is resolved.
    const { data: history, error: historyError } = await db.from("workteams_purchase_attempts")
      .select("id").eq("company_id", companyId).not("completed_at", "is", null).limit(1);
    if (historyError) return NextResponse.json({ error: "Could not verify trial eligibility" }, { status: 503 });
    if (known.data.length || history?.length || company.stripe_subscription_id) {
      return NextResponse.json({ error: "Previous subscription found. Contact billing support before starting another subscription." }, { status: 409 });
    }

    const attemptId = randomUUID();
    const { data: attempt, error: attemptErr } = await db.from("workteams_purchase_attempts")
      .insert({ id: attemptId, company_id: companyId, tier, price_id: priceRow.stripe_price_id,
        customer_id: customerId, previous_subscription_id: company.stripe_subscription_id, trial_eligible: true })
      .select("id").single();
    if (attemptErr || attempt?.id !== attemptId) {
      return NextResponse.json({ error: "Could not reserve purchase; no subscription submitted" }, { status: attemptErr?.code === "23505" ? 409 : 503 });
    }
    const { data: before, error: beforeError } = await db.from("companies")
      .select("id,stripe_customer_id,stripe_subscription_id,subscription_status,tier,is_complimentary")
      .eq("id", companyId).maybeSingle();
    if (beforeError || !before || before.is_complimentary || before.stripe_customer_id !== customerId ||
        before.stripe_subscription_id !== company.stripe_subscription_id ||
        before.subscription_status !== company.subscription_status || before.tier !== company.tier) return held();

    const subscription = await stripe.subscriptions.create({
      customer: customerId,
      items: [{ price: priceRow.stripe_price_id }],
      trial_period_days: 7,
      trial_settings: { end_behavior: { missing_payment_method: "cancel" } },
      metadata: { company_id: companyId, tier, ridgefront_app: "workteams", ridgefront_purchase_attempt_id: attemptId },
    }, { idempotencyKey: `wt-subscribe-attempt-${attemptId}` });

    // Both the original response and recovery use the same verification.
    return await finishPurchase(db, companyId, {
      id: attemptId, tier, price_id: priceRow.stripe_price_id, customer_id: customerId,
      previous_subscription_id: company.stripe_subscription_id, stripe_subscription_id: null,
    }, before, subscription);
  } catch (e) {
    console.error("stripe subscribe error", e);
    return NextResponse.json({ error: "Could not start subscription" }, { status: 500 });
  }
}
