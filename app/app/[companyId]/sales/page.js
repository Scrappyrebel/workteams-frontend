"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { isProductOwner } from "../../../../lib/product";
import { TIERS } from "../../../../lib/tiers";

const TIER_ORDER = ["starter", "plus", "pro"];
const countValid = n => Number.isSafeInteger(n) && n >= 0;
const amountValid = n => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER / 100;

function reportValid(v) {
  if (!v || !amountValid(v.mrr) || !countValid(v.totalActive) ||
      !countValid(v.excluded) || typeof v.capped !== "boolean" ||
      !["live", "test"].includes(v.sourceMode) || v.invoiceLimit !== 25 ||
      typeof v.generatedAt !== "string" || !Number.isFinite(Date.parse(v.generatedAt)) ||
      !v.byTier || !Array.isArray(v.recent) || v.recent.length > v.invoiceLimit ||
      !TIER_ORDER.every(k => countValid(v.byTier[k]?.count) && amountValid(v.byTier[k]?.mrr))) return false;
  return TIER_ORDER.reduce((n,k) => n + v.byTier[k].count, 0) === v.totalActive &&
    TIER_ORDER.reduce((n,k) => n + Math.round(v.byTier[k].mrr * 100), 0) === Math.round(v.mrr * 100) &&
    v.recent.every(r => TIER_ORDER.includes(r?.tier) && r.status === "paid" &&
      amountValid(r.amount) && r.amount > 0 && typeof r.date === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(Date.parse(r.date)));
}

export default function SalesPage() {
  const { company, loading } = useCompany();
  const [owner, setOwner] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    isProductOwner().then(setOwner).catch(() => { setOwner(false); });
  }, []);

  useEffect(() => {
    if (owner !== true) return;
    let cancelled = false;
    setData(null);
    setError("");
    (async () => {
      try {
        const { data: { session } } = await supabase().auth.getSession();
        const res = await fetch("/api/admin/sales", {
          cache: "no-store",
          headers: { Authorization: `Bearer ${session?.access_token || ""}` },
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !reportValid(json)) throw new Error("Sales report unavailable or unverified. Please try again.");
        if (!cancelled) setData(json);
      } catch (e) {
        if (!cancelled) setError("Sales report unavailable or unverified. Please try again.");
      }
    })();
    return () => { cancelled = true; };
  }, [owner]);

  if (loading || owner === null) return <p>Loading…</p>;
  if (owner === false) return <p>Not authorized.</p>;

  return (
    <div>
      <p className="eyebrow">PRODUCT OWNER</p>
      <h2 style={{ fontSize: "1.8rem" }}>App Sales dashboard</h2>
      <p style={{ color: "var(--muted)" }}>
        Read-only figures for the three currently configured WorkTeams prices. They do not establish sales, cash received, or paid access. Customer identities stay in Stripe.
      </p>

      {!data && !error && <p>Loading report…</p>}
      {error && <p style={{ color: "#a33", fontWeight: 700 }}>{error}</p>}

      {data && (
        <>
          {data.generatedAt && (
            <p style={{ color: "var(--muted)", fontSize: "0.9rem" }}>
              Figures as of {new Date(data.generatedAt).toLocaleString()}.
            </p>
          )}
          {data.sourceMode === "test" && (
            <p role="status" style={{ fontWeight: 700 }}>Test-mode data only. These are not real sales.</p>
          )}
          {(data.capped || data.excluded > 0) && (
            <p style={{ background: "#fffbeb", border: "1px solid #fde68a", borderRadius: 10, padding: "10px 14px", fontWeight: 600 }}>
              Report incomplete. {data.capped && "The bounded subscription scan did not finish. "}
              {data.excluded > 0 && "Some matching records were ambiguous or unsupported and were excluded. "}
              These figures describe only the checked, eligible records; they are not the full subscription total.
            </p>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, margin: "18px 0" }}>
            <section className="panel" style={{ padding: 22, textAlign: "center" }}>
              <div style={{ fontSize: "0.85rem", color: "var(--muted)", fontWeight: 800 }}>MONTHLY LIST-PRICE ESTIMATE</div>
              <div style={{ fontSize: "2.2rem", fontWeight: 900, color: "var(--brand-deep)" }}>
                ${data.mrr.toFixed(2)}
              </div>
            </section>
            <section className="panel" style={{ padding: 22, textAlign: "center" }}>
              <div style={{ fontSize: "0.85rem", color: "var(--muted)", fontWeight: 800 }}>MATCHING ACTIVE SUBSCRIPTIONS</div>
              <div style={{ fontSize: "2.2rem", fontWeight: 900, color: "var(--brand-deep)" }}>
                {data.totalActive}
              </div>
            </section>
          </div>

          <p style={{ color: "var(--muted)" }}>Before discounts, taxes, refunds and collection costs. Legacy or unmapped prices, mixed products and unsupported pricing are not included.</p>
          <h3 style={{ margin: "18px 0 10px" }}>By tier</h3>
          <div style={{ display: "grid", gap: 8 }}>
            {TIER_ORDER.map((key) => {
              const t = data.byTier[key] || { count: 0, mrr: 0 };
              return (
                <div key={key} className="portal-card" style={{ minHeight: 0, padding: "14px 18px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ flex: 1 }}>
                      <strong>{TIERS[key]?.name || key}</strong>
                      <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                        {t.count} active • ${t.mrr.toFixed(2)}/mo
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <h3 style={{ margin: "22px 0 10px" }}>Matching paid-status invoice records</h3>
          <p style={{ color: "var(--muted)" }}>Checked the latest {data.invoiceLimit} provider-marked paid invoices by creation date, including only unambiguous single-line WorkTeams subscription records. These are not confirmed settlements or new sales.</p>
          <div style={{ display: "grid", gap: 8 }}>
            {data.recent.length === 0 && <p style={{ color: "var(--muted)" }}>No matching invoice records in the checked sample.</p>}
            {data.recent.map((r, i) => (
              <div key={i} className="portal-card" style={{ minHeight: 0, padding: "12px 16px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <div style={{ flex: 1 }}>
                    <strong>{TIERS[r.tier]?.name || r.tier}</strong>
                    <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>{r.date}</div>
                  </div>
                  <span style={{ fontWeight: 800, fontSize: "1.1rem" }}>${r.amount.toFixed(2)}</span>
                </div>
              </div>
            ))}
          </div>

          <p style={{ color: "var(--muted)", fontSize: "0.9rem", marginTop: 18 }}>
            Need customer names or receipts? Those live in your{" "}
            <a href="https://dashboard.stripe.com" target="_blank" rel="noreferrer" style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
              Stripe dashboard
            </a>
            .
          </p>
        </>
      )}
    </div>
  );
}
