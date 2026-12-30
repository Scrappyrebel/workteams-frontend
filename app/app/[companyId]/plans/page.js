"use client";
// Cache-bust redeploy 2026-12-09: force recompilation of this page so the merged PR #317 owner-exemption code is what production serves (the 06:40 build served a stale copy of this page).

import { useEffect, useState } from "react";
import Link from "next/link";
import BillingCardForm from "../../../../components/BillingCardForm";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { TIERS } from "../../../../lib/tiers";
import { getPublicTierPrices } from "../../../../lib/product";
import { WORKTEAMS_PUBLIC_SALES_OPEN } from "../../../../lib/public-preview-release.mjs";

export default function PlansPage() {
  const { company, member, loading } = useCompany();
  const [busy, setBusy] = useState(false);
  const [prices, setPrices] = useState(null);
  const [billing, setBilling] = useState(null);
  // Two-tap inline confirmation for subscribing. Native window.confirm()
  // is unreliable in some mobile browsers, so the first tap arms the
  // button ("Tap again to confirm") and the second tap starts checkout.
  const [confirmKey, setConfirmKey] = useState(null);
  // In-app cancellation state. cancelInfo is null until checked; then
  // { cancelAtPeriodEnd, currentPeriodEnd }.
  const [cancelInfo, setCancelInfo] = useState(null);
  const [cancelArmed, setCancelArmed] = useState(false);
  // In-app billing (Wendy, 2026-11-06): plan changes and card updates
  // happen on this page — the owner is never sent off-site to Stripe.
  const [billingSummary, setBillingSummary] = useState(null);
  const [switchKey, setSwitchKey] = useState(null);
  const [cardFormOpen, setCardFormOpen] = useState(false);
  const [billingNotice, setBillingNotice] = useState("");

  async function apiGet(path) {
    const { data: { session } } = await supabase().auth.getSession();
    const res = await fetch(path, {
      headers: { Authorization: `Bearer ${session?.access_token || ""}` },
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Request failed");
    return json;
  }

  useEffect(() => {
    getPublicTierPrices().then(setPrices);
  }, []);

  const isOwner = member && member.role === "owner";
  const tier = billing?.tier || company?.tier || "starter";
  // A live billing relationship exists when Stripe reports one; the raw
  // Stripe subscription ID is never sent to the browser.
  const hasSubscription = !!billing?.subscription_status && billing.subscription_status !== "none";
  const status = billing?.subscription_status || "none";
  // Owner exemption (Wendy, 2026-11-16): a complimentary company — the
  // product owner's own — is on the owner plan (Pro Plus). It has no
  // subscription to manage, cancel, or pay for, whatever an old
  // trial's leftover subscription_status says.
  const isComplimentary = !!(billing?.is_complimentary ?? company?.is_complimentary);

  // A tier picked on the home page / signup is remembered on this
  // device; when this company's owner has no subscription yet, arm
  // that plan's subscribe button so buying takes one more tap, and
  // say plainly why it is armed. Cleared once a subscription exists.
  const [homePick, setHomePick] = useState(null);
  useEffect(() => {
    if (!isOwner) return;
    try {
      const key = localStorage.getItem("workteams:chosen-tier");
      if (hasSubscription) {
        if (key) localStorage.removeItem("workteams:chosen-tier");
        return;
      }
      if (WORKTEAMS_PUBLIC_SALES_OPEN && key && TIERS[key]) {
        setHomePick(key);
        setConfirmKey(key);
      }
    } catch { /* no remembered pick */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOwner, hasSubscription]);

  useEffect(() => {
    if (!company?.id) return;
    supabase()
      .from("companies")
      .select("tier,subscription_status,is_complimentary")
      .eq("id", company.id)
      .single()
      .then(({ data }) => setBilling(data));
  }, [company?.id]);


  // Check whether cancellation is already scheduled (owner + active sub only).
  useEffect(() => {
    if (!company?.id || !isOwner || !hasSubscription) return;
    apiGet(`/api/stripe/cancel?companyId=${company.id}`)
      .then(setCancelInfo)
      .catch(() => setCancelInfo(null));
  }, [company?.id, isOwner, hasSubscription]);

  // Load the billing summary (card on file + next charge) in-app.
  // A failed load must say so (Wendy's rule): billingSummary stays null
  // both while loading and after a failure, so the failure gets its own
  // state — otherwise the section would sit on "Loading…" forever.
  const [billingFailed, setBillingFailed] = useState(false);
  useEffect(() => {
    if (!company?.id || !isOwner || !hasSubscription) return;
    apiGet(`/api/stripe/billing?companyId=${company.id}`)
      .then((summary) => { setBillingSummary(summary); setBillingFailed(false); })
      .catch(() => { setBillingSummary(null); setBillingFailed(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company?.id, isOwner, hasSubscription]);

  async function api(path, body) {
    const { data: { session } } = await supabase().auth.getSession();
    const res = await fetch(path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session?.access_token || ""}`,
      },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || "Request failed");
    return json;
  }

  async function subscribe(key) {
    // A company with no paid subscription may subscribe to any tier,
    // including its current one (e.g. a new company on the default
    // Starter tier buying Starter). With an active subscription, plan
    // changes happen in-app below (changePlan) — the owner is never
    // sent off-site. The first purchase is in-app too (W25): the API
    // creates the subscription and it starts on this page;
    // the card is then added with the billing section's own form.
    if (!WORKTEAMS_PUBLIC_SALES_OPEN || !isOwner || (key === tier && hasSubscription)) return;
    if (confirmKey !== key) {
      setConfirmKey(key);
      return;
    }
    setConfirmKey(null);
    setBusy(true);
    setBillingNotice("");
    try {
      const res = await api("/api/stripe/subscribe", { companyId: company.id, tier: key });
      setBilling((b) => ({ ...(b || {}), tier: key, subscription_status: res.status || "active" }));
      setBillingNotice(
        `Your ${TIERS[key].name} subscription has started. Add a card below so your plan can be charged.`
      );
      setCardFormOpen(true);
    } catch (e) {
      alert("Could not start your subscription: " + e.message);
    }
    setBusy(false);
  }

  // Switch plans in-app: two-tap confirm (same pattern as subscribe
  // and cancel), then the API moves the subscription to the new
  // tier's price. No portal, no leaving the app.
  async function changePlan(key) {
    if (!WORKTEAMS_PUBLIC_SALES_OPEN || !isOwner || key === tier) return;
    if (switchKey !== key) {
      setSwitchKey(key);
      return;
    }
    setSwitchKey(null);
    setBusy(true);
    setBillingNotice("");
    try {
      const res = await api("/api/stripe/change-plan", { companyId: company.id, tier: key });
      setBilling((b) => ({ ...(b || {}), tier: key, subscription_status: res.status || b?.subscription_status }));
      setBillingNotice(res.alreadyOnPlan ? "You are already on that plan." : `Plan changed to ${TIERS[key].name}.`);
      const summary = await apiGet(`/api/stripe/billing?companyId=${company.id}`).catch(() => null);
      if (summary) setBillingSummary(summary);
    } catch (e) {
      alert("Could not change plan: " + e.message);
    }
    setBusy(false);
  }

  function cardSaved(card) {
    setCardFormOpen(false);
    setBillingSummary((s) => (s ? { ...s, card } : s));
    setBillingNotice(card ? `Card updated — ${card.brand} ending in ${card.last4}.` : "Card updated.");
  }

  // In-app cancellation: schedules the Stripe subscription to end at the
  // end of the current billing period. Same two-tap inline confirmation as
  // subscribing — native window.confirm() is unreliable on mobile.
  async function cancelSubscription() {
    if (!cancelArmed) {
      setCancelArmed(true);
      return;
    }
    setCancelArmed(false);
    setBusy(true);
    try {
      const { currentPeriodEnd } = await api("/api/stripe/cancel", { companyId: company.id });
      setCancelInfo({ cancelAtPeriodEnd: true, currentPeriodEnd });
    } catch (e) {
      alert("Could not cancel subscription: " + e.message);
    }
    setBusy(false);
  }

  function periodEndDate() {
    if (!cancelInfo?.currentPeriodEnd) return "";
    return new Date(cancelInfo.currentPeriodEnd * 1000).toLocaleDateString();
  }

  if (loading || !company) return <p>Loading…</p>;

  return (
    <div>
      <p className="eyebrow">PLANS</p>
      <h2 style={{ fontSize: "1.8rem" }}>Plans</h2>
      <p style={{ color: "var(--muted)" }}>
        {isComplimentary
          ? "Your company is on the owner plan — Pro Plus. Everything is included, and there is no subscription or card to manage."
          : hasSubscription
            ? `Subscription status: ${status}. Your plan and card are managed right here on this page.`
            : "Explore the plans. New subscriptions are not available during public preview."}
      </p>
      {!isComplimentary && !hasSubscription && (
        <p style={{
          background: "var(--primary-bg)",
          border: "1px solid var(--primary)",
          borderRadius: 8,
          padding: "10px 14px",
          marginTop: 8,
          fontSize: "0.92rem",
        }}>
          Purchases and plan changes are on hold during public preview. No free trials.
          See our <Link href="/terms">Terms</Link> for details.
        </p>
      )}
      {isOwner && !isComplimentary && hasSubscription && (
        <section className="panel" style={{ padding: 20, marginTop: 16, textAlign: "center" }}>
          <h3 style={{ margin: "0 0 8px" }}>Billing</h3>
          {billingNotice && <p role="status" style={{ fontWeight: 700 }}>{billingNotice}</p>}
          {billingSummary ? (
            <>
              <p style={{ margin: "6px 0" }}>
                {billingSummary.card
                  ? <>💳 Card on file: <strong>{billingSummary.card.brand} ending in {billingSummary.card.last4}</strong>
                      {billingSummary.card.expMonth ? ` (expires ${billingSummary.card.expMonth}/${billingSummary.card.expYear})` : ""}</>
                  : "No card on file yet."}
              </p>
              {billingSummary.nextCharge && billingSummary.nextCharge.amountCents != null && (
                <p style={{ margin: "6px 0", color: "var(--muted)" }}>
                  Next charge: <strong>${(billingSummary.nextCharge.amountCents / 100).toFixed(2)}</strong>
                  {billingSummary.nextCharge.date
                    ? ` on ${new Date(billingSummary.nextCharge.date * 1000).toLocaleDateString()}`
                    : ""}
                </p>
              )}
            </>
          ) : billingFailed ? (
            <p style={{ color: "var(--muted)", margin: "6px 0" }}>Your billing details couldn&apos;t load just now. Check your connection and reload this page.</p>
          ) : (
            <p style={{ color: "var(--muted)", margin: "6px 0" }}>Loading your billing details…</p>
          )}
          {cardFormOpen ? (
            <BillingCardForm
              companyId={company.id}
              onSaved={cardSaved}
              onCancel={() => setCardFormOpen(false)}
            />
          ) : (
            <button
              onClick={() => setCardFormOpen(true)}
              disabled={busy}
              style={{ ...button, width: "auto", padding: "12px 28px", marginTop: 8 }}
            >
              {billingSummary?.card ? "Update card" : "Add a card"}
            </button>
          )}
        </section>
      )}
      {isOwner && !isComplimentary && hasSubscription && status === "active" && (
        cancelInfo?.cancelAtPeriodEnd ? (
          <p style={{ color: "var(--muted)", marginTop: 12 }}>
            Subscription ends {periodEndDate()}. You keep full access until then.
          </p>
        ) : (
          <div style={{ marginTop: 12 }}>
            <button
              onClick={cancelSubscription}
              disabled={busy}
              style={{ ...button, width: "auto", padding: "12px 28px", background: "transparent", color: "var(--muted)", border: "1px solid var(--muted)" }}
            >
              {busy ? "Working…" : cancelArmed ? "Tap again to confirm cancellation" : "Cancel subscription"}
            </button>
            {cancelArmed && (
              <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 8 }}>
                Your subscription will end at the end of the billing period. You keep full access until then.
              </p>
            )}
          </div>
        )
      )}

      {WORKTEAMS_PUBLIC_SALES_OPEN && !isComplimentary && homePick && !hasSubscription && TIERS[homePick] && (
        <p role="status" style={{ background: "var(--primary-bg)", border: "1px solid var(--primary)", borderRadius: 8, padding: "10px 14px", marginTop: 16, fontSize: "0.92rem" }}>
          You picked <strong>{TIERS[homePick].name}</strong> on the home page — its button below is ready. Tap it once more to start.
        </p>
      )}

      <div className="portal-grid" style={{ marginTop: 20 }}>
        {Object.keys(TIERS).map((key) => {
          const t = TIERS[key];
          const isCurrent = isComplimentary ? key === "pro" : tier === key;
          // "Current" means actually paying for it. An unpaid company sits on
          // the default Starter tier without a subscription — show that
          // honestly instead of "CURRENT". A complimentary (owner) company
          // is current on Pro — its owner plan, Pro Plus — by exemption,
          // not by payment.
          const isPaidCurrent = (hasSubscription || isComplimentary) && isCurrent;
          const isDefaultTier = !isComplimentary && !hasSubscription && isCurrent;
          return (
            <div
              className="portal-card"
              key={key}
              style={isPaidCurrent ? { border: "2px solid var(--brand)", minHeight: 0 } : { minHeight: 0 }}
            >
              <span className="card-kicker">{t.name}{isPaidCurrent ? " • CURRENT" : isDefaultTier ? " • DEFAULT ACCESS" : ""}</span>
              <h2 style={{ margin: "8px 0" }}>
                {prices && typeof prices[key] === "number" ? <>${prices[key]}<span style={{ fontSize: "1rem", fontWeight: 400, color: "var(--muted)" }}>/mo</span></> : "Current price unavailable"}
              </h2>
              <p>{t.tagline}</p>
              <ul style={{ paddingLeft: 20, margin: "10px 0 20px" }}>
                {t.features.map((f) => (
                  <li key={f} style={{ marginBottom: 6 }}>{f}</li>
                ))}
              </ul>
              {isComplimentary ? (
                <p style={{ color: "var(--muted)", fontSize: "0.88rem" }}>
                  {isCurrent
                    ? "This is your plan — the owner plan (Pro Plus). Everything is included."
                    : "Included in your owner plan — Pro Plus covers every tier."}
                </p>
              ) : isOwner ? (
                hasSubscription ? (
                  isCurrent ? (
                    <p style={{ color: "var(--muted)", fontSize: "0.88rem" }}>This is your current plan.</p>
                  ) : (
                    <button onClick={() => changePlan(key)} disabled={!WORKTEAMS_PUBLIC_SALES_OPEN || busy} style={button}>
                      {!WORKTEAMS_PUBLIC_SALES_OPEN ? "Plan changes on hold" : switchKey === key ? "Tap again to confirm switch" : `Switch to ${t.name}`}
                    </button>
                  )
                ) : (
                  <button
                    onClick={() => subscribe(key)}
                    disabled={!WORKTEAMS_PUBLIC_SALES_OPEN || busy}
                    style={button}
                  >
                    {!WORKTEAMS_PUBLIC_SALES_OPEN ? "Purchases on hold" : confirmKey === key
                      ? "Tap again to confirm"
                      : `Subscribe to ${t.name}`}
                  </button>
                )
              ) : (
                <p style={{ color: "var(--muted)", fontSize: "0.88rem" }}>Only an owner can change the tier.</p>
              )}
            </div>
          );
        })}
      </div>

      <section className="panel" style={{ padding: 20, marginTop: 20 }}>
        <span className="card-kicker">COMPANION APPS</span>
        <h3 style={{ margin: "8px 0" }}>Add Accounting or Office — save 10% on each</h3>
        <p style={{ color: "var(--muted)", margin: "6px 0 14px" }}>
          While your WorkTeams subscription is active, add Ridgefront Accounting,
          Ridgefront Office, or both, and save 10% on each companion for as long as
          you keep both. Your WorkTeams price never changes. Each companion is its
          own subscription, billed inside that app — and if your WorkTeams
          subscription ends, the companion returns to its regular price.
        </p>
        <div style={{ display: "grid", gap: 12 }}>
          <div style={{ border: "1px solid var(--border, #ddd)", borderRadius: 8, padding: "12px 14px" }}>
            <strong>Ridgefront Accounting</strong>
            <p style={{ margin: "6px 0", color: "var(--muted)" }}>
              Your books, invoices and taxes in one place. Plans run $25–$125/mo —
              <strong> $22.50–$112.50/mo</strong> with the companion saving.
            </p>
            <a href="https://ridgefrontaccounting.com" target="_blank" rel="noopener noreferrer" style={{ fontWeight: 700 }}>
              Open Ridgefront Accounting
            </a>
          </div>
          <div style={{ border: "1px solid var(--border, #ddd)", borderRadius: 8, padding: "12px 14px" }}>
            <strong>Ridgefront Office</strong>
            <p style={{ margin: "6px 0", color: "var(--muted)" }}>
              Documents, spreadsheets and business email for your company. Plans run
              $4.99–$9.99/mo — <strong>from $4.49/mo</strong> with the companion saving.
            </p>
            <a href="https://ridgefrontoffice.com" target="_blank" rel="noopener noreferrer" style={{ fontWeight: 700 }}>
              Open Ridgefront Office
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}

const button = {
  width: "100%",
  padding: "12px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer",
};
