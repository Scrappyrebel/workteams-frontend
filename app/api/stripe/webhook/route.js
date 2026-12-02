import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );
}

function statusFor(stripeStatus) {
  if (stripeStatus === "trialing") return "trialing";
  if (stripeStatus === "past_due") return "past_due";
  if (stripeStatus === "active") return "active";
  return stripeStatus;
}

async function updateCompany(sb, binding, patch) {
  // Compare the verified snapshot in the same UPDATE statement. A conflicting
  // billing write must retry from Stripe rather than overwrite a newer state.
  let query = sb.from("companies").update(patch).eq("id", binding.id);
  for (const key of ["stripe_customer_id", "stripe_subscription_id", "subscription_status", "tier", "is_complimentary"]) {
    const value = binding[key];
    query = value == null ? query.is(key, null) : query.eq(key, value);
  }
  const { data, error } = await query.select("id").maybeSingle();
  if (error || !data) throw new Error("Company billing snapshot changed or update failed");
}

/** Shared Stripe account: require an app-owned price and stored customer /
 * subscription binding. Metadata alone is not an authorization boundary. */
async function ownsSubscriptionEvent(event, sb, stripe) {
  const type = event.type;
  const object = event.data.object;
  const checkout = type === "checkout.session.completed";
  const lifecycle = type === "customer.subscription.updated" || type === "customer.subscription.deleted";
  const invoice = type === "invoice.payment_failed" || type === "invoice.payment_succeeded";
  if (!checkout && !lifecycle && !invoice) return null;
  const ref = lifecycle ? object.id : object.subscription ?? object.parent?.subscription_details?.subscription;
  const subscriptionId = typeof ref === "string" ? ref : ref?.id;
  if (!subscriptionId || (checkout && object.mode !== "subscription")) return null;
  const initial = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["items.data.price"] });
  const customer = typeof initial.customer === "string" ? initial.customer : initial.customer?.id;
  if (initial.id !== subscriptionId || !customer) return null;
  const eventCustomer = typeof object.customer === "string" ? object.customer : object.customer?.id;
  if (eventCustomer && eventCustomer !== customer) return null;
  const { data: binding, error: bindingError } = await sb.from("companies")
    .select("id,stripe_customer_id,stripe_subscription_id,subscription_status,tier,is_complimentary").eq("stripe_customer_id", customer).maybeSingle();
  if (bindingError) throw new Error("Stripe customer binding lookup failed");
  if (!binding || binding.is_complimentary || (object.metadata?.company_id && object.metadata.company_id !== binding.id) ||
      (object.metadata?.ridgefront_app && object.metadata.ridgefront_app !== "workteams")) return null;
  if (checkout ? !!binding.stripe_subscription_id && binding.stripe_subscription_id !== subscriptionId : binding.stripe_subscription_id !== subscriptionId) return null;
  // Refresh AFTER taking the DB snapshot; no later reads of unverified event metadata.
  const sub = await stripe.subscriptions.retrieve(subscriptionId, { expand: ["items.data.price"] });
  const verifiedCustomer = typeof sub.customer === "string" ? sub.customer : sub.customer?.id;
  if (sub.id !== subscriptionId || verifiedCustomer !== customer || (sub.metadata?.company_id && sub.metadata.company_id !== binding.id) ||
      (sub.metadata?.ridgefront_app && sub.metadata.ridgefront_app !== "workteams")) return null;
  if (sub.items.data.length !== 1 || sub.items.has_more) return null;
  const price = sub.items.data[0]?.price?.id;
  if (!price) return null;
  const { data: tier, error: tierError } = await sb.from("product_tiers").select("tier").eq("stripe_price_id", price).maybeSingle();
  if (tierError) throw new Error("Stripe price lookup failed");
  if (!tier) return null;
  if (checkout && ["canceled", "incomplete_expired"].includes(sub.status) && binding.stripe_subscription_id !== sub.id) return null;
  return { binding, sub, price, tier: tier.tier };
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
  let verified;
  const staffing = event.type === "checkout.session.completed" && !!event.data.object.metadata?.temp_job_request_id;
  try {
    verified = staffing ? null : await ownsSubscriptionEvent(event, sb, stripe);
    if (!staffing && !verified) return NextResponse.json({ received: true, ignored: true });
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
    if (staffing) {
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
        break;
      }
      }
    } else if (verified) {
      const { binding, sub, tier } = verified;
      const terminal = ["canceled", "incomplete_expired"].includes(sub.status);
      // The existing WorkTeams access rule grants paid features only for
      // active/trialing subscriptions. Keep that rule and the real Stripe status.
      const entitled = ["active", "trialing"].includes(sub.status) ? tier : "starter";
      const patch = terminal ? {
        tier: "starter", stripe_subscription_id: null, subscription_status: statusFor(sub.status),
      } : {
        tier: entitled, stripe_subscription_id: sub.id, subscription_status: statusFor(sub.status),
      };
      await updateCompany(sb, binding, patch);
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
