import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

async function companyIdFor(subscription, sb) {
  const metaId = subscription?.metadata?.company_id;
  if (metaId) return metaId;
  const customerId = typeof subscription.customer === "string"
    ? subscription.customer
    : subscription.customer?.id;
  if (!customerId) return null;
  const { data, error } = await sb
    .from("companies")
    .select("id")
    .eq("stripe_customer_id", customerId)
    .single();
  if (error) throw new Error("company lookup failed: " + error.message);
  return data?.id || null;
}

// Authoritative tier comes from the actual Stripe Price ID on the
// subscription's line item, looked up in product_tiers. Subscription
// metadata is NOT trusted (it can go stale after portal plan changes).
async function tierForPriceId(priceId, sb) {
  if (!priceId) return null;
  const { data, error } = await sb
    .from("product_tiers")
    .select("tier")
    .eq("stripe_price_id", priceId)
    .maybeSingle();
  if (error) throw new Error("tier lookup failed: " + error.message);
  return data?.tier || null;
}

async function tierForSubscription(subscription, sb, stripe) {
  let sub = subscription;
  // Make sure line items (with prices) are present.
  if (!sub.items?.data?.length) {
    sub = await stripe.subscriptions.retrieve(sub.id, { expand: ["items.data.price"] });
  }
  const priceId =
    sub.items?.data?.[0]?.price?.id ||
    (typeof sub.items?.data?.[0]?.price === "string" ? sub.items.data[0].price : null);
  const tier = await tierForPriceId(priceId, sb);
  if (!tier) {
    console.error(`stripe webhook: unknown price id ${priceId} on subscription ${sub.id}; tier NOT changed`);
  }
  return tier;
}

function statusFor(stripeStatus) {
  if (stripeStatus === "trialing") return "trialing";
  if (stripeStatus === "past_due" || stripeStatus === "unpaid") return "past_due";
  if (stripeStatus === "active") return "active";
  return stripeStatus;
}

async function updateCompany(sb, companyId, patch) {
  const { error } = await sb.from("companies").update(patch).eq("id", companyId);
  if (error) throw new Error("companies update failed: " + error.message);
}


/** Shared Stripe account: require an app-owned price and stored customer /
 * subscription binding. Metadata alone is not an authorization boundary. */
async function ownsSubscriptionEvent(event, sb, stripe) {
  const type = event.type;
  const object = event.data.object;
  const checkout = type === "checkout.session.completed";
  // Existing one-time staffing handler has its own booking/session checks.
  if (checkout && object.metadata?.temp_job_request_id) return true;
  const lifecycle = type === "customer.subscription.updated" || type === "customer.subscription.deleted";
  const invoice = type === "invoice.payment_failed" || type === "invoice.payment_succeeded";
  if (!checkout && !lifecycle && !invoice) return false;
  const ref = lifecycle ? object.id : object.subscription ?? object.parent?.subscription_details?.subscription;
  const subscriptionId = typeof ref === "string" ? ref : ref?.id;
  if (!subscriptionId || (checkout && object.mode !== "subscription")) return false;
  const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["items.data.price"] });
  if (sub.id !== subscriptionId || sub.items.data.length !== 1) return false;
  const price = sub.items.data[0]?.price?.id;
  if (!price) return false;
  const { data: tier, error: tierError } = await sb.from("product_tiers").select("tier").eq("stripe_price_id", price).maybeSingle();
  if (tierError) throw new Error("Stripe price lookup failed");
  if (!tier) return false;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
  if (!customer) return false;
  const { data: binding, error: bindingError } = await sb.from("companies")
    .select("id,stripe_subscription_id").eq("stripe_customer_id", customer).maybeSingle();
  if (bindingError) throw new Error("Stripe customer binding lookup failed");
  if (!binding || (sub.metadata?.company_id && sub.metadata.company_id !== binding.id)) return false;
  if (object.metadata?.company_id && object.metadata.company_id !== binding.id) return false;
  if (checkout) return !["canceled", "incomplete_expired"].includes(sub.status) && (!binding.stripe_subscription_id || binding.stripe_subscription_id === sub.id);
  return binding.stripe_subscription_id === sub.id;
}

export async function POST(req) {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
  const sig = req.headers.get("stripe-signature");
  const raw = await req.text();

  let event;
  try {
    event = stripe.webhooks.constructEvent(raw, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    console.error("stripe webhook signature failed", e.message);
    return NextResponse.json({ error: "Bad signature" }, { status: 400 });
  }

  const sb = admin();
  try {
    if (!await ownsSubscriptionEvent(event, sb, stripe)) {
      return NextResponse.json({ received: true, ignored: true });
    }
  } catch {
    return NextResponse.json({ error: "Subscription verification failed" }, { status: 500 });
  }

  // Idempotency, done safely: the event row is inserted with processed_at
  // NULL *before* handling. Only after the handler succeeds do we stamp
  // processed_at. If the handler throws (500 below), Stripe retries and the
  // retry finds processed_at still NULL, so it processes for real instead of
  // being wrongly skipped as a "duplicate". This does not serialize
  // concurrent deliveries; atomic database reconciliation remains a release gate.
  const { data: existing, error: logErr } = await sb
    .from("stripe_webhook_events")
    .upsert(
      { event_id: event.id, type: event.type, processed_at: null },
      { onConflict: "event_id", ignoreDuplicates: true }
    )
    .select("event_id, processed_at");
  if (logErr) {
    console.error("stripe webhook event-log failed", logErr);
    return NextResponse.json({ error: "Event log failed" }, { status: 500 });
  }
  if (existing && existing.length > 0 && existing[0].processed_at) {
    return NextResponse.json({ received: true, duplicate: true });
  }
  // Also handle the case where the row already existed from an earlier
  // attempt: fetch its state (the upsert above returns nothing for it).
  if (!existing || existing.length === 0) {
    const { data: prior, error: priorErr } = await sb
      .from("stripe_webhook_events")
      .select("processed_at")
      .eq("event_id", event.id)
      .maybeSingle();
    if (priorErr) {
      console.error("stripe webhook event-log read failed", priorErr);
      return NextResponse.json({ error: "Event log failed" }, { status: 500 });
    }
    if (prior?.processed_at) {
      return NextResponse.json({ received: true, duplicate: true });
    }
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;
        // Temp staffing booking (one-time payment, no subscription).
        // Credit is verified end-to-end before anything is marked paid:
        // the session must be the exact checkout recorded on the booking
        // row, the session metadata's company must be the booking's own
        // company, and the amount paid must equal the server-quoted
        // cents. Any mismatch: log loudly, mark nothing, let a human
        // reconcile — never credit on a guess.
        if (session.metadata?.temp_job_request_id) {
          const jobId = session.metadata.temp_job_request_id;
          const { data: job, error: jobErr } = await sb
            .from("temp_job_requests")
            .select("id, company_id, quoted_cents, stripe_checkout_session_id")
            .eq("id", jobId)
            .maybeSingle();
          const problems = [];
          if (jobErr || !job) {
            problems.push("booking row not found");
          } else {
            if (!session.metadata.company_id || session.metadata.company_id !== job.company_id) {
              problems.push("company mismatch");
            }
            if (job.stripe_checkout_session_id !== session.id) {
              problems.push("checkout session mismatch");
            }
            if (
              typeof session.amount_total === "number" &&
              job.quoted_cents != null &&
              session.amount_total !== job.quoted_cents
            ) {
              problems.push("amount mismatch");
            }
          }
          if (problems.length > 0) {
            console.error(
              `stripe webhook: temp job ${jobId} NOT marked paid — verification failed (${problems.join(", ")}) for session ${session.id}`
            );
            break;
          }
          const { error: payErr } = await sb
            .from("temp_job_requests")
            .update({ status: "paid", updated_at: new Date().toISOString() })
            .eq("id", jobId)
            .eq("status", "pending");
          if (payErr) {
            console.error(
              `stripe webhook: failed to mark temp job ${jobId} paid`,
              payErr.message
            );
          }
          break;
        }
        if (!session.subscription) break;
        const subscription = await stripe.subscriptions.retrieve(typeof session.subscription === "string" ? session.subscription : session.subscription.id, {
          expand: ["items.data.price"],
        });
        if (["canceled", "incomplete_expired"].includes(subscription.status)) break;
        const companyId = subscription.metadata?.company_id || session.metadata?.company_id;
        const tier = await tierForSubscription(subscription, sb, stripe);
        if (companyId && tier) {
          await updateCompany(sb, companyId, {
            tier,
            stripe_customer_id: typeof session.customer === "string" ? session.customer : session.customer?.id,
            stripe_subscription_id: subscription.id,
            subscription_status: statusFor(subscription.status),
          });
        } else if (companyId) {
          console.error(`stripe webhook: checkout.session.completed for company ${companyId} with unresolvable tier`);
        }
        break;
      }
      case "customer.subscription.updated": {
        const subscription = await stripe.subscriptions.retrieve(event.data.object.id);
        const companyId = await companyIdFor(subscription, sb);
        if (companyId) {
          const tier = await tierForSubscription(subscription, sb, stripe);
          const patch = { subscription_status: statusFor(subscription.status) };
          if (tier) patch.tier = tier;
          await updateCompany(sb, companyId, patch);
        }
        break;
      }
      case "customer.subscription.deleted": {
        const subscription = event.data.object;
        const companyId = await companyIdFor(subscription, sb);
        if (companyId) {
          await updateCompany(sb, companyId, {
            tier: "starter",
            stripe_subscription_id: null,
            subscription_status: "canceled",
          });
        }
        break;
      }
      case "invoice.payment_failed": {
        const invoice = event.data.object;
        const ref = invoice.subscription ?? invoice.parent?.subscription_details?.subscription;
        const subscriptionId = typeof ref === "string" ? ref : ref?.id;
        if (subscriptionId) {
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          const companyId = await companyIdFor(subscription, sb);
          if (companyId) {
            await updateCompany(sb, companyId, { subscription_status: statusFor(subscription.status) });
          }
        }
        break;
      }
      case "invoice.payment_succeeded": {
        const invoice = event.data.object;
        const ref = invoice.subscription ?? invoice.parent?.subscription_details?.subscription;
        const subscriptionId = typeof ref === "string" ? ref : ref?.id;
        if (subscriptionId) {
          const subscription = await stripe.subscriptions.retrieve(subscriptionId);
          const companyId = await companyIdFor(subscription, sb);
          if (companyId) {
            await updateCompany(sb, companyId, { subscription_status: statusFor(subscription.status) });
          }
        }
        break;
      }
      default:
        break;
    }
  } catch (e) {
    // Non-2xx so Stripe retries. processed_at stays NULL, so the retry
    // will actually process instead of being skipped as a duplicate.
    console.error("stripe webhook handler error", e);
    return NextResponse.json({ error: "Handler failed" }, { status: 500 });
  }

  const { error: markErr } = await sb
    .from("stripe_webhook_events")
    .update({ processed_at: new Date().toISOString() })
    .eq("event_id", event.id);
  if (markErr) {
    console.error("stripe webhook processed_at update failed for", event.id, markErr);
    return NextResponse.json({ error: "Event completion update failed" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
