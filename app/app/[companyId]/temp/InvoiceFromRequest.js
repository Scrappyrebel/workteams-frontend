"use client";

import { useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { tempInvoiceReadiness } from "../../../../lib/temp-invoice-readiness.mjs";

async function getToken() {
  const { data: session } = await supabase().auth.getSession();
  return session?.session?.access_token || "";
}

// Creates the draft invoice for one job order from its client-confirmed
// hours (the A3 bridge into the app's invoice system). Renders nothing
// until the client has confirmed hours — there is nothing honest to
// bill before that.
export function InvoiceFromRequest({ companyId, request, assignments = [] }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  if (request.engagement_type !== "direct_hire" && request.hours_confirmed == null) return null;
  const readiness = tempInvoiceReadiness(request, assignments);

  async function create() {
    setBusy(true);
    setMsg("");
    const token = await getToken();
    const r = await fetch("/api/temp/invoices", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ companyId, jobRequestId: request.id }),
    });
    const j = await r.json();
    setBusy(false);
    if (!r.ok) { setMsg(j.error || "Could not create the invoice."); return; }
    if (j.already) {
      setMsg(`Already invoiced — invoice #${j.invoice.invoice_number} (${j.invoice.status}).`);
    } else {
      setMsg(readiness.mode === "direct_hire" ? `Draft placement-fee invoice #${j.invoice.invoice_number} created. Issue or adjust it under Invoices.` : `Draft invoice #${j.invoice.invoice_number} created from ${request.hours_confirmed} confirmed hr. Issue or adjust it under Invoices.`);
    }
  }

  return (
    <div style={{ marginTop: 10, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
      <div style={{ fontSize: 13, marginBottom: 6 }}><strong>Invoice readiness:</strong> {readiness.ready ? "ready" : `HOLD — ${readiness.blockers.join("; ")}`}</div>
      <button className="btn-ghost" style={{ padding: "6px 14px" }} onClick={create} disabled={busy || !readiness.ready}>
        {busy ? "Creating…" : readiness.mode === "direct_hire" ? "Create placement-fee invoice" : "Create invoice from confirmed hours"}
      </button>
      {msg && <span style={{ fontSize: 13, color: "var(--muted)" }}>{msg}</span>}
    </div>
  );
}
