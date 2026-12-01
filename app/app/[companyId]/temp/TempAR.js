"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../../../lib/supabase";

async function getToken() {
  const { data: session } = await supabase().auth.getSession();
  return session?.session?.access_token || "";
}

function money(n) {
  return "$" + Number(n || 0).toFixed(2);
}

// Temp accounts receivable: what temp clients owe, how old it is, and
// who is on stop-supply (30+ days overdue). Reads /api/temp/invoices,
// which reads the app's real invoice ledger (061) — not a second set
// of books.
export function TempAR({ companyId }) {
  const [ar, setAr] = useState(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    (async () => {
      const token = await getToken();
      const r = await fetch(`/api/temp/invoices?companyId=${companyId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const j = await r.json();
      if (j.error) setErr(j.error);
      else setAr(j);
    })();
  }, [companyId]);

  if (err) {
    return (
      <section className="panel" style={{ padding: 24, marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Accounts receivable</h2>
        <p role="alert" style={{ color: "var(--danger, #c00)", fontSize: 14 }}>{err}</p>
      </section>
    );
  }
  if (!ar) return null;

  const stopList = (ar.clients || []).filter((c) => c.stop_supply);
  return (
    <section className="panel" style={{ padding: 24, marginTop: 16 }}>
      <h2 style={{ marginTop: 0 }}>Accounts receivable — temp clients</h2>
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 14 }}>
        <div>Outstanding: <strong>{money(ar.outstanding)}</strong></div>
        <div>Overdue: <strong>{money(ar.overdue_total)}</strong></div>
        <div style={{ color: "var(--muted)" }}>
          1–30d {money(ar.buckets.d1_30)} · 31–60d {money(ar.buckets.d31_60)} · 61–90d {money(ar.buckets.d61_90)} · 90d+ {money(ar.buckets.over90)}
          {ar.buckets.noDueDate ? ` · no due date ${money(ar.buckets.noDueDate)}` : ""}
        </div>
      </div>
      {stopList.length > 0 && (
        <p style={{ color: "var(--danger, #c00)", fontSize: 14, marginTop: 10 }}>
          Stop-supply (30+ days overdue): {stopList.map((c) => `${c.client_name} (${money(c.owed)})`).join(", ")}
        </p>
      )}
      {(ar.clients || []).length > 0 && (
        <div style={{ marginTop: 10, fontSize: 14 }}>
          {ar.clients.map((c) => (
            <div key={c.temp_client_profile_id || c.client_name} style={{ display: "flex", justifyContent: "space-between", padding: "4px 0" }}>
              <span>{c.client_name}{c.stop_supply ? " — stop-supply" : ""}</span>
              <span>{money(c.owed)}{c.oldest_days_overdue ? ` · oldest ${c.oldest_days_overdue}d overdue` : ""}</span>
            </div>
          ))}
        </div>
      )}
      {ar.outstanding === 0 && (
        <p style={{ color: "var(--muted)", fontSize: 14, marginTop: 8 }}>Nothing outstanding on temp invoices.</p>
      )}
    </section>
  );
}
