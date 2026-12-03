import { NextResponse } from "next/server";
import Stripe from "stripe";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

function authedClient(token) {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { global: { headers: { Authorization: `Bearer ${token}` } } }
  );
}

function serviceClient() {
  return createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Verify the caller is an owner of the company. Returns { user, company }
// (company carries the Stripe ids) or { error }.
async function verifyOwner(req, companyId, { needSubscription = true } = {}) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return { error: NextResponse.json({ error: "Sign in required" }, { status: 401 }) };
  const sb = authedClient(token);
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { error: NextResponse.json({ error: "Sign in required" }, { status: 401 }) };

  const { data: member } = await sb
    .from("company_members")
    .select("role")
    .eq("company_id", companyId)
    .eq("user_id", user.id)
    .single();
  if (!member || member.role !== "owner") {
    return { error: NextResponse.json({ error: "Only the owner can manage billing" }, { status: 403 }) };
  }

  // Stripe IDs are hidden from browser-role reads (column-level grants),
  // so this read uses the service role. The caller was already verified
  // as an owner of this company above via their own member row.
  const { data: company, error: companyError } = await serviceClient()
    .from("companies")
    .select("stripe_customer_id, stripe_subscription_id, tier, subscription_status, is_complimentary")
    .eq("id", companyId)
    .single();
  if (companyError) return { error: NextResponse.json({ error: "Could not verify billing account" }, { status: 503 }) };
  if (company?.is_complimentary) return { error: NextResponse.json({ error: "Complimentary access does not require a purchase" }, { status: 409 }) };
  if (!company?.stripe_customer_id) {
    return { error: NextResponse.json({ error: "No billing account yet" }, { status: 400 }) };
  }
  if (needSubscription && !company?.stripe_subscription_id) {
    return { error: NextResponse.json({ error: "No active subscription" }, { status: 400 }) };
  }
  return { user, company };
}

function cardSummary(pm) {
  if (!pm || pm.type !== "card" || !pm.card) return null;
  return {
    brand: pm.card.brand || "card",
    last4: pm.card.last4 || "",
    expMonth: pm.card.exp_month || null,
    expYear: pm.card.exp_year || null,
  };
}

// POST { companyId, tier } -> switch the subscription to the tier's
// price, in-app (owner only). Prorations are created by Stripe so a
// mid-period switch is charged/credited fairly. The companies row is
// updated here so the app reflects the switch at once; the webhook
// re-derives the same tier from the price and confirms it.
export async function POST(req) {
  try {
    const rl = checkRateLimit(`stripe-change-plan:${clientIp(req)}`, { limit: 10, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
    }
    let body;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request" }, { status: 400 }); }
    const { companyId, tier } = body || {};
    if (!companyId || !["starter", "plus", "pro"].includes(tier)) return NextResponse.json({ error: "Bad request" }, { status: 400 });
    const v = await verifyOwner(req, companyId);
    if (v.error) return v.error;

    const db = serviceClient();
    const { data: pending, error: pendingError } = await db.from("workteams_purchase_attempts")
      .select("id").eq("company_id", companyId).is("completed_at", null).maybeSingle();
    if (pendingError) return NextResponse.json({ error: "Could not verify purchase state" }, { status: 503 });
    if (pending) return NextResponse.json({ error: "Reconcile the pending purchase first" }, { status: 409 });
    const hold = () => NextResponse.json({ error: "Plan change awaits reconciliation. Refresh billing before retrying; no additional change was submitted." }, { status: 409 });
    const { data: plan, error: planError } = await db.from("workteams_plan_changes")
      .select("*").eq("company_id", companyId).is("completed_at", null).maybeSingle();
    if (planError) return NextResponse.json({ error: "Plan change safety setup unavailable" }, { status: 503 });
    const { data: priceRow, error: priceError } = await db
      .from("product_tiers")
      .select("stripe_price_id")
      .eq("tier", tier)
      .single();
    if (priceError) return NextResponse.json({ error: "Could not verify target price" }, { status: 503 });
    if (!priceRow?.stripe_price_id) {
      return NextResponse.json({ error: "Price not configured yet" }, { status: 400 });
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const sub = await stripe.subscriptions.retrieve(v.company.stripe_subscription_id, { expand: ["items.data.price"] });
    const customer = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
    const item = sub.items?.data?.[0];
    if (sub.id !== v.company.stripe_subscription_id || customer !== v.company.stripe_customer_id ||
        (sub.metadata?.company_id && sub.metadata.company_id !== companyId) ||
        (sub.metadata?.ridgefront_app && sub.metadata.ridgefront_app !== "workteams") ||
        sub.items?.has_more || sub.items?.data?.length !== 1 || !item?.id || !item.price?.id) {
      return NextResponse.json({ error: "Subscription ownership could not be verified" }, { status: 409 });
    }
    const { data: currentPrice, error: currentError } = await db.from("product_tiers")
      .select("tier").eq("stripe_price_id", item.price.id).maybeSingle();
    if (currentError) return NextResponse.json({ error: "Could not verify current price" }, { status: 503 });
    if (!currentPrice || !["starter", "plus", "pro"].includes(currentPrice.tier)) {
      return NextResponse.json({ error: "Current subscription price requires reconciliation" }, { status: 409 });
    }
    if (!["active", "trialing"].includes(sub.status)) {
      return NextResponse.json({ error: "Resolve subscription payment status before changing plans" }, { status: 409 });
    }
    if (sub.cancel_at_period_end || sub.pending_update) return hold();
    const alreadyOnPlan = item.price.id === priceRow.stripe_price_id && !plan;
    let attempt = plan;
    let updated = sub;
    if (attempt) {
      // An uncertain provider result never grants permission to repeat a charge.
      if (attempt.company_id !== companyId || attempt.customer_id !== customer ||
          attempt.subscription_id !== sub.id || attempt.item_id !== item.id ||
          attempt.target_tier !== tier || attempt.target_price_id !== priceRow.stripe_price_id ||
          item.price.id !== attempt.target_price_id ||
          sub.metadata?.ridgefront_plan_change_id !== attempt.id) return hold();
    } else if (!alreadyOnPlan) {
      attempt = { id: randomUUID(), company_id: companyId, customer_id: customer,
        subscription_id: sub.id, item_id: item.id, previous_price_id: item.price.id,
        target_price_id: priceRow.stripe_price_id, target_tier: tier };
      const { data: reserved, error: reserveError } = await db.from("workteams_plan_changes")
        .insert(attempt).select("id").single();
      if (reserveError || reserved?.id !== attempt.id) return hold();
      const { data: fresh, error: freshError } = await db.from("companies")
        .select("stripe_customer_id,stripe_subscription_id,tier,subscription_status,is_complimentary")
        .eq("id", companyId).maybeSingle();
      const keys = ["stripe_customer_id","stripe_subscription_id","tier","subscription_status","is_complimentary"];
      if (freshError || !fresh || keys.some(key => fresh[key] !== v.company[key])) return hold();
      const current = await stripe.subscriptions.retrieve(sub.id, { expand: ["items.data.price"] });
      const currentCustomer = typeof current.customer === "string" ? current.customer : current.customer?.id;
      if (current.id !== sub.id || currentCustomer !== customer || current.items?.has_more ||
          current.items?.data?.length !== 1 || current.items.data[0]?.id !== attempt.item_id ||
          current.items.data[0]?.price?.id !== attempt.previous_price_id ||
          !["active", "trialing"].includes(current.status) || current.cancel_at_period_end || current.pending_update ||
          (current.metadata?.company_id && current.metadata.company_id !== companyId) ||
          (current.metadata?.ridgefront_app && current.metadata.ridgefront_app !== "workteams")) return hold();
      updated = await stripe.subscriptions.update(sub.id, {
        items: [{ id: attempt.item_id, price: attempt.target_price_id }],
        proration_behavior: "create_prorations",
        metadata: { ...current.metadata, company_id: companyId, ridgefront_app: "workteams", ridgefront_plan_change_id: attempt.id },
      }, { idempotencyKey: "wt-plan-change-" + attempt.id });
    }
    const updatedCustomer = typeof updated.customer === "string" ? updated.customer : updated.customer?.id;
    if (updated.id !== sub.id || updatedCustomer !== customer || updated.items?.has_more ||
        updated.items?.data?.length !== 1 || updated.items.data[0]?.price?.id !== priceRow.stripe_price_id ||
        !["active", "trialing"].includes(updated.status) || updated.cancel_at_period_end || updated.pending_update ||
        (attempt && (updated.items.data[0]?.id !== attempt.item_id ||
          updated.metadata?.ridgefront_plan_change_id !== attempt.id ||
          updated.metadata?.company_id !== companyId || updated.metadata?.ridgefront_app !== "workteams"))) {
      return NextResponse.json({ error: "Plan change requires reconciliation; refresh billing" }, { status: 409 });
    }

    let query = db.from("companies").update({ tier, subscription_status: updated.status }).eq("id", companyId);
    for (const key of ["stripe_customer_id","stripe_subscription_id","tier","subscription_status","is_complimentary"]) {
      const value = v.company[key];
      query = value == null ? query.is(key, null) : query.eq(key, value);
    }
    const { data: saved, error: updErr } = await query.select("id").maybeSingle();
    if (updErr || !saved) {
      return NextResponse.json({ error: "Plan confirmation awaits reconciliation; refresh billing before retrying" }, { status: 503 });
    }
    if (attempt) {
      const { data: done, error: doneError } = await db.from("workteams_plan_changes")
        .update({ completed_at: new Date().toISOString() }).eq("id", attempt.id)
        .eq("company_id", companyId).is("completed_at", null).select("id").maybeSingle();
      if (doneError || !done) return NextResponse.json({ error: "Plan confirmation awaits reconciliation; refresh billing before retrying" }, { status: 503 });
    }
    return NextResponse.json({
      ok: true, alreadyOnPlan, tier, status: updated.status,
      currentPeriodEnd: updated.current_period_end || updated.items.data[0]?.current_period_end || null,
    });
  } catch (e) {
    console.error("stripe change-plan error", e);
    return NextResponse.json({ error: "Could not change plan" }, { status: 500 });
  }
}
