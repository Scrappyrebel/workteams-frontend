import { NextResponse } from "next/server";
import Stripe from "stripe";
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
  return createClient(SUPABASE_URL, SERVICE_KEY);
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
    .select("stripe_customer_id, stripe_subscription_id, is_complimentary")
    .eq("id", companyId)
    .single();
  if (companyError) return { error: NextResponse.json({ error: "Could not verify billing account" }, { status: 503 }) };
  if (company?.is_complimentary) return { error: NextResponse.json({ error: "Complimentary access does not require a payment method" }, { status: 409 }) };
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

// POST { companyId, paymentMethodId, setupIntentId } -> make this card the default
// for the customer and the subscription (owner only). Called after
// Elements confirms the SetupIntent in the browser.
export async function POST(req) {
  try {
    const rl = checkRateLimit(`stripe-set-payment-method:${clientIp(req)}`, { limit: 10, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
    }
    let body;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request" }, { status: 400 }); }
    const { companyId, paymentMethodId, setupIntentId } = body || {};
    if (!companyId || typeof paymentMethodId !== "string" || !paymentMethodId.startsWith("pm_") || typeof setupIntentId !== "string" || !setupIntentId.startsWith("seti_")) return NextResponse.json({ error: "Bad request" }, { status: 400 });
    const v = await verifyOwner(req, companyId, { needSubscription: false });
    if (v.error) return v.error;

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    const idOf = value => typeof value === "string" ? value : value?.id;
    const mismatch = () => NextResponse.json({ error: "Payment method ownership could not be verified" }, { status: 409 });
    const customerId = v.company.stripe_customer_id;
    const customer = await stripe.customers.retrieve(customerId);
    if (customer.deleted || customer.id !== customerId || customer.metadata?.company_id !== companyId ||
        (customer.metadata?.ridgefront_app && customer.metadata.ridgefront_app !== "workteams")) return mismatch();

    // Stripe Elements attaches the method after confirming a customer-bound
    // SetupIntent. Never attach a caller-supplied unverified method ID.
    const intent = await stripe.setupIntents.retrieve(setupIntentId);
    if (intent.id !== setupIntentId || intent.status !== "succeeded" || intent.usage !== "off_session" ||
        idOf(intent.customer) !== customerId || idOf(intent.payment_method) !== paymentMethodId ||
        intent.metadata?.company_id !== companyId || intent.metadata?.ridgefront_app !== "workteams") return mismatch();
    const pm = await stripe.paymentMethods.retrieve(paymentMethodId);
    if (pm.id !== paymentMethodId || idOf(pm.customer) !== customerId || !cardSummary(pm)) return mismatch();

    const db = serviceClient();
    const list = await stripe.subscriptions.list({ customer: customerId, status: "all", limit: 100 });
    if (list.has_more) return mismatch();
    // Customer-level defaults must not affect another app's active subscription.
    const live = list.data.filter(sub => !["canceled", "incomplete_expired"].includes(sub.status));
    for (const sub of live) {
      if (sub.id !== v.company.stripe_subscription_id || idOf(sub.customer) !== customerId ||
          (sub.metadata?.company_id && sub.metadata.company_id !== companyId) ||
          (sub.metadata?.ridgefront_app && sub.metadata.ridgefront_app !== "workteams") ||
          sub.items?.has_more || sub.items?.data?.length !== 1 || !sub.items.data[0]?.price?.id) return mismatch();
      const { data: price, error } = await db.from("product_tiers").select("tier")
        .eq("stripe_price_id", sub.items.data[0].price.id).maybeSingle();
      if (error) throw new Error("Price verification failed");
      if (!price || !["starter","plus","pro"].includes(price.tier)) return mismatch();
    }
    if (v.company.stripe_subscription_id && live.length !== 1) return mismatch();
    if (!v.company.stripe_subscription_id && customer.metadata?.ridgefront_app !== "workteams") return mismatch();

    const { data: current, error: currentError } = await db.from("companies")
      .select("stripe_customer_id,stripe_subscription_id,is_complimentary").eq("id", companyId).maybeSingle();
    if (currentError || !current || current.is_complimentary || current.stripe_customer_id !== customerId ||
        current.stripe_subscription_id !== v.company.stripe_subscription_id) return mismatch();
    const updatedCustomer = await stripe.customers.update(customerId, {
      invoice_settings: { default_payment_method: paymentMethodId },
    });
    if (updatedCustomer.id !== customerId || idOf(updatedCustomer.invoice_settings?.default_payment_method) !== paymentMethodId) {
      return NextResponse.json({ error: "Card confirmation requires reconciliation" }, { status: 503 });
    }
    if (v.company.stripe_subscription_id) {
      const updated = await stripe.subscriptions.update(v.company.stripe_subscription_id, {
        default_payment_method: paymentMethodId,
      });
      if (updated.id !== v.company.stripe_subscription_id || idOf(updated.customer) !== customerId ||
          idOf(updated.default_payment_method) !== paymentMethodId) {
        return NextResponse.json({ error: "Subscription card confirmation requires reconciliation" }, { status: 503 });
      }
    }
    return NextResponse.json({ ok: true, card: cardSummary(pm) });
  } catch (e) {
    console.error("stripe set-payment-method error", e);
    return NextResponse.json({ error: "Could not save the card" }, { status: 500 });
  }
}
