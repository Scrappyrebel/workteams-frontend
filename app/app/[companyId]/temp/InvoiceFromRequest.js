"use client";

import { useState } from "react";
import { supabase } from "../../../../lib/supabase";

async function getToken() {
  const { data: session } = await supabase().auth.getSession();
  return session?.session?.access_token || "";
}

// Creates the draft invoice for one job order from its client-confirmed
// hours (the A3 bridge into the app's invoice system). Renders nothing
// until the client has confirmed hours — there is nothing honest to
// bill before that.
export function InvoiceFromRequest({ companyId, request }) {
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  if (request.hours_confirmed == null) return null;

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
      setMsg(`Draft invoice #${j.invoice.invoice_number} created from ${request.hours_confirmed} confirmed hr. Issue or adjust it under Invoices.`);
    }
  }

  return (
    <div style={{ marginTop: 10, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <button className="btn-ghost" style={{ padding: "6px 14px" }} onClick={create} disabled={busy}>
        {busy ? "Creating…" : "Create invoice from confirmed hours"}
      </button>
      {msg && <span style={{ fontSize: 13, color: "var(--muted)" }}>{msg}</span>}
    </div>
  );
}
