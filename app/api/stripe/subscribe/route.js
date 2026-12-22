import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { checkRateLimit, clientIp } from "../../../../lib/rate-limit";
import { confirmedPaidInvoice } from "../../../../lib/stripe-paid-invoice.mjs";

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

// POST { companyId, tier, confirmPayment } (owner only). No free trials.
// Prepare the billing customer without a charge when confirmPayment is absent.
// A confirmed purchase requires a saved payment method; only active provider status with a positive paid invoice unlocks new paid access.
const terminal = (status) => status === "canceled" || status === "incomplete_expired";
const knownStatus = new Set(["trialing", "active", "past_due", "unpaid", "canceled", "incomplete", "incomplete_expired", "paused"]);
const statusFor = (status) => status === "unpaid" ? "past_due" : status;
const customerOf = (sub) => typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
const priceOf = (sub) => typeof sub.items?.data?.[0]?.price === "string" ? sub.items.data[0].price : sub.items?.data?.[0]?.price?.id;
async function rpc(db, name, args) {
  const {data,error} = await db.rpc(name,args);
  if (error) throw new Error("Billing state unavailable");
  return data;
}
async function allSubscriptions(stripe, customer) {
  const subscriptions = [];
  for await (const sub of stripe.subscriptions.list({customer,status:"all",limit:100})) {
    subscriptions.push(sub);
    if (subscriptions.length > 1000) throw new Error("Subscription reconciliation exceeds limit");
  }
  return subscriptions;
}
async function hasOpenCheckout(stripe, customer) {
  let count=0;
  for await (const session of stripe.checkout.sessions.list({customer,status:"open",limit:100})) {
    if (++count > 1000) throw new Error("Checkout reconciliation exceeds limit");
    if (session.mode === "subscription") return true;
  }
  return false;
}
const unavailable = () => NextResponse.json({error:"Billing could not be verified. No new subscription will be started until the prior attempt is resolved. Please retry later."},{status:503});
export async function POST(req) {
  try {
    const rl = checkRateLimit(`stripe-subscribe:${clientIp(req)}`, { limit: 10, windowMs: 60_000 });
    if (!rl.ok) {
      return NextResponse.json({ error: "Too many requests. Try again shortly." }, { status: 429 });
    }

    const stripe = new Stripe(process.env.STRIPE_SECRET_KEY, { timeout: 15_000, maxNetworkRetries: 0 });
    let body;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Bad request" }, { status: 400 }); }
    const { companyId, tier, confirmPayment, confirmedAmountCents } = body || {};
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

    // Owner authorization is verified before accessing durable billing state.
    const db = admin();

    const {data:priceRow,error:priceError} = await db.from("product_tiers").select("stripe_price_id").eq("tier",tier).single();
    if (priceError || !priceRow?.stripe_price_id) return NextResponse.json({error:"Price not configured yet"},{status:400});

    // One persisted operation per company. Failed/ambiguous calls release
    // only the lease, never the operation or provider idempotency keys.
    const claim = await rpc(db,"wt_billing_claim",{p_company:companyId,p_tier:tier,p_price:priceRow.stripe_price_id,p_email:user.email || null});
    if (claim.outcome === "missing") return NextResponse.json({error:"Company not found"},{status:404});
    if (claim.outcome === "complimentary") return NextResponse.json({error:"This company has complimentary access and cannot subscribe."},{status:409});
    if (claim.outcome !== "claimed") return NextResponse.json({error:"A subscription attempt is already pending. Retry the original plan or contact support."},{status:409});
    const a=claim.attempt;
    const lock={p_company:companyId,p_attempt:a.attempt_id,p_lease:a.lease_token};
    let clear=false;
    try {
      const company=claim.company;
      let customerId=company.stripe_customer_id;
      // Any lookup failure, including a 404, is not proof that a new
      // subscription is safe. Never fall through into provider creation.
      let knownSubscription=null;
      if (company.stripe_subscription_id) {
        const existing=await stripe.subscriptions.retrieve(company.stripe_subscription_id);
        if (!knownStatus.has(existing.status) || !customerId || customerOf(existing)!==customerId) return unavailable();
        knownSubscription=existing;
        if (!terminal(existing.status) && existing.metadata?.billing_attempt_id!==a.attempt_id) {
          clear=true;
          return NextResponse.json({error:"This company already has a subscription. Manage it on the Plans page."},{status:409});
        }
      }
      if (!customerId) {
        if (!claim.can_create || !await rpc(db,"wt_billing_authorize_create",lock)) return unavailable();
        const customer=await stripe.customers.create({
          ...(a.customer_email ? {email:a.customer_email}:{}),
          ...(a.customer_name ? {name:a.customer_name}:{}),
          metadata:{company_id:companyId,billing_attempt_id:a.attempt_id},
        },{idempotencyKey:`wt-customer-${a.attempt_id}`});
        customerId=customer.id;
        if (!await rpc(db,"wt_billing_save_customer",{...lock,p_customer:customerId})) return unavailable();
      }
      // Check old open hosted sessions before listing subscriptions, so
      // a session completing during preflight cannot slip between checks.
      if(await hasOpenCheckout(stripe,customerId)) return unavailable();
      const subscriptions=await allSubscriptions(stripe,customerId);
      if (knownSubscription && !subscriptions.some(s=>s.id===knownSubscription.id)) subscriptions.push(knownSubscription);
      if (subscriptions.some(s=>!knownStatus.has(s.status))) return unavailable();
      const matches=subscriptions.filter(s=>s.metadata?.billing_attempt_id===a.attempt_id);
      const others=subscriptions.filter(s=>!terminal(s.status) && s.metadata?.billing_attempt_id!==a.attempt_id);
      if(matches.length>1 || others.length>0) return unavailable();
      let subscription=matches[0];
      if (!subscription) {
        // A billing account may be prepared without charging. A prior
        // subscription, including a historical trial, is reconciled above.
        const customer = await stripe.customers.retrieve(customerId);
        if (!customer || customer.deleted) return unavailable();
        const defaultMethod = customer.invoice_settings?.default_payment_method;
        const methodId = typeof defaultMethod === "string" ? defaultMethod : defaultMethod?.id;
        if (confirmPayment !== true || !methodId) {
          return NextResponse.json({error:"Save a card and explicitly confirm the paid subscription before purchase.",setupRequired:!methodId,confirmationRequired:true},{status:409});
        }
        const price = await stripe.prices.retrieve(a.price_id);
        if (price.active !== true || price.currency !== "usd" || price.recurring?.interval !== "month" ||
            price.recurring?.interval_count !== 1 || !Number.isSafeInteger(confirmedAmountCents) ||
            confirmedAmountCents <= 0 || price.unit_amount !== confirmedAmountCents) {
          return NextResponse.json({error:"The confirmed monthly price could not be verified. Reload Plans before purchasing."},{status:409});
        }
        const method = await stripe.paymentMethods.retrieve(methodId);
        if ((typeof method.customer === "string" ? method.customer : method.customer?.id) !== customerId || method.type !== "card") return unavailable();
        // Provider keys can be pruned after 24h. Never create with an
        // expired key; a positive reconciliation is still allowed.
        if (!claim.can_create || !await rpc(db,"wt_billing_authorize_create",lock)) return unavailable();
        subscription=await stripe.subscriptions.create({
          customer:customerId,
          items:[{price:a.price_id}],
          default_payment_method:methodId,
          payment_behavior:"error_if_incomplete",
          metadata:{company_id:companyId,tier:a.tier,billing_attempt_id:a.attempt_id},
        },{idempotencyKey:`wt-subscribe-${a.attempt_id}`});
      }
      // Re-read the authoritative current subscription before writing.
      // A lifecycle event can race even the successful creation response.
      const expectedSubscriptionId=subscription.id;
      subscription=await stripe.subscriptions.retrieve(expectedSubscriptionId);
      // Do not trust a mismatched provider response or stale tier.
      if (subscription.id!==expectedSubscriptionId || !knownStatus.has(subscription.status) || customerOf(subscription)!==customerId ||
          priceOf(subscription)!==a.price_id || subscription.metadata?.billing_attempt_id!==a.attempt_id ||
          subscription.metadata?.company_id!==companyId) return unavailable();
      const status=statusFor(subscription.status);
      const paidInvoice = status === "active" ? await confirmedPaidInvoice(stripe, subscription, customerId, a.price_id) : null;
      if (status === "active" && !paidInvoice) {
        // Keep the durable attempt. Retries reconcile this exact provider
        // subscription rather than creating another one or granting access.
        return NextResponse.json({error:"Payment has not been confirmed. Contact support or retry the original plan; no paid access has been granted.",status:"payment_unverified"},{status:409});
      }
      if (!await rpc(db,"wt_billing_finish",{...lock,p_customer:customerId,p_subscription:subscription.id,p_status:status,p_paid_invoice:paidInvoice})) return unavailable();
      if(status!=="active") return NextResponse.json({error:"Subscription is not active. Check the Plans page before trying again.",status},{status:409});
      return NextResponse.json({ok:true,tier:a.tier,status});
    } catch (e) {
      console.error("subscribe: billing reconciliation required",e?.type || "unknown");
      return unavailable();
    } finally {
      // Completion deleted the operation atomically. Otherwise retain it.
      try {await rpc(db,"wt_billing_release",{...lock,p_clear:clear});} catch {console.error("subscribe: billing lease release failed");}
    }
  } catch (e) {
    console.error("stripe subscribe error",e?.type || "unknown");
    return unavailable();
  }
}
