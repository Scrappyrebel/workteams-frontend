"use client";

import { useState } from "react";
import { supabase } from "../../../../lib/supabase";

async function getToken() {
  const { data: session } = await supabase().auth.getSession();
  return session?.session?.access_token || "";
}

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const input = { width: "100%", padding: 8, marginTop: 4, fontSize: 14 };
const label = { display: "block", fontSize: 13, fontWeight: 600, marginBottom: 2 };
const STATUS_LABEL = { draft: "Draft", issued: "Issued", superseded: "Superseded", void: "Void" };

// Per-request rate confirmations: the written, numbered paper for the
// order's rates. Issuing freezes it; a rate change means a new version.
export function RateConfirmations({ companyId, request }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [msg, setMsg] = useState("");
  const [showTextId, setShowTextId] = useState(null);
  const [draft, setDraft] = useState(null);

  async function load() {
    const token = await getToken();
    const r = await fetch(
      `/api/temp/confirmations?companyId=${companyId}&jobRequestId=${request.id}`,
      { headers: authHeaders(token) }
    );
    const j = await r.json();
    if (j.confirmations) { setRows(j.confirmations); setLoaded(true); }
    else if (j.error) setMsg(j.error);
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !loaded) load();
  }

  async function call(method, body, query) {
    const token = await getToken();
    const r = await fetch(`/api/temp/confirmations${query || ""}`, {
      method,
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const j = await r.json();
    if (!r.ok) { setMsg(j.error || "That didn't work."); return null; }
    return j;
  }

  async function create() {
    setMsg("");
    const j = await call("POST", { companyId, jobRequestId: request.id });
    if (j) { setMsg("Draft confirmation created."); load(); }
  }

  async function act(id, action, extra) {
    setMsg("");
    const j = await call("PUT", { id, companyId, action, ...(extra || {}) });
    if (j) { setDraft(null); load(); }
  }

  async function remove(id) {
    if (!window.confirm("Delete this draft confirmation?")) return;
    const token = await getToken();
    const r = await fetch(`/api/temp/confirmations?id=${id}&companyId=${companyId}`, {
      method: "DELETE",
      headers: authHeaders(token),
    });
    const j = await r.json();
    setMsg(j.ok ? "Draft deleted." : j.error || "Delete failed.");
    if (j.ok) load();
  }

  const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));

  return (
    <div style={{ marginTop: 10 }}>
      <button className="btn-ghost" style={{ padding: "6px 14px" }} onClick={toggle}>
        {open ? "Hide rate confirmation" : "Rate confirmation"}
      </button>
      {open && (
        <div style={{ marginTop: 10, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <strong style={{ fontSize: 13 }}>Rate confirmations for this order</strong>
            <button className="btn-ghost" style={{ padding: "4px 10px" }} onClick={create}>New version</button>
          </div>
          <p style={{ color: "var(--muted)", fontSize: 12, margin: "6px 0" }}>
            The written rates the client was quoted. An issued confirmation is frozen — a rate change is a new version.
          </p>
          {msg && <p style={{ color: "var(--muted)", fontSize: 13 }}>{msg}</p>}
          {loaded && rows.length === 0 && (
            <p style={{ color: "var(--muted)", fontSize: 13 }}>None yet. Create the first draft.</p>
          )}
          {rows.map((c) => (
            <div key={c.id} className="card" style={{ padding: 10, marginBottom: 8, fontSize: 13 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <div>
                  <span className="badge">{STATUS_LABEL[c.status] || c.status}</span>
                  <span style={{ marginLeft: 8 }}>
                    #{c.version} · Bill {c.bill_rate != null ? `$${Number(c.bill_rate).toFixed(2)}/hr` : "—"}
                    {c.pay_rate != null ? ` · Pay $${Number(c.pay_rate).toFixed(2)}/hr` : ""}
                    {c.issued_at ? ` · issued ${new Date(c.issued_at).toLocaleDateString()}` : ""}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <button className="btn-ghost" style={{ padding: "4px 10px" }}
                    onClick={() => setShowTextId(showTextId === c.id ? null : c.id)}>
                    {showTextId === c.id ? "Hide text" : "View text"}
                  </button>
                  {c.status === "draft" && (
                    <>
                      <button className="btn-ghost" style={{ padding: "4px 10px" }}
                        onClick={() => setDraft(draft && draft.id === c.id ? null : {
                          id: c.id,
                          pay_rate: c.pay_rate ?? "",
                          bill_rate: c.bill_rate ?? "",
                          ot_bill_multiplier: c.ot_bill_multiplier ?? 1.5,
                          min_hours_per_shift: c.min_hours_per_shift ?? 4,
                          payment_terms: c.payment_terms || "",
                        })}>Edit rates</button>
                      <button className="btn-ghost" style={{ padding: "4px 10px" }} onClick={() => act(c.id, "issue")}>Issue</button>
                      <button className="btn-ghost" style={{ padding: "4px 10px" }} onClick={() => remove(c.id)}>Delete</button>
                    </>
                  )}
                  {c.status !== "void" && c.status !== "superseded" && (
                    <button className="btn-ghost" style={{ padding: "4px 10px" }}
                      onClick={() => {
                        const reason = window.prompt("Reason for voiding this confirmation?");
                        if (reason !== null) act(c.id, "void", { reason });
                      }}>Void</button>
                  )}
                </div>
              </div>
              {showTextId === c.id && (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, background: "var(--surface-muted, #f6f6f6)", padding: 12, marginTop: 10, maxHeight: 380, overflow: "auto" }}>
                  {c.confirmation_text}
                </pre>
              )}
              {draft && draft.id === c.id && (
                <form
                  style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 10, maxWidth: 480 }}
                  onSubmit={(e) => {
                    e.preventDefault();
                    act(c.id, "update_draft", {
                      pay_rate: num(draft.pay_rate),
                      bill_rate: num(draft.bill_rate),
                      ot_bill_multiplier: num(draft.ot_bill_multiplier) || 1.5,
                      min_hours_per_shift: num(draft.min_hours_per_shift) || 4,
                      payment_terms: draft.payment_terms,
                    });
                  }}
                >
                  <label style={label}>Pay $/hr
                    <input style={input} type="number" step="0.01" value={draft.pay_rate}
                      onChange={(e) => setDraft((d) => ({ ...d, pay_rate: e.target.value }))} />
                  </label>
                  <label style={label}>Bill $/hr
                    <input style={input} type="number" step="0.01" value={draft.bill_rate}
                      onChange={(e) => setDraft((d) => ({ ...d, bill_rate: e.target.value }))} />
                  </label>
                  <label style={label}>Overtime multiplier
                    <input style={input} type="number" step="0.05" value={draft.ot_bill_multiplier}
                      onChange={(e) => setDraft((d) => ({ ...d, ot_bill_multiplier: e.target.value }))} />
                  </label>
                  <label style={label}>Shift minimum (hrs)
                    <input style={input} type="number" step="0.5" value={draft.min_hours_per_shift}
                      onChange={(e) => setDraft((d) => ({ ...d, min_hours_per_shift: e.target.value }))} />
                  </label>
                  <label style={{ ...label, gridColumn: "1 / -1" }}>Payment terms
                    <input style={input} value={draft.payment_terms}
                      onChange={(e) => setDraft((d) => ({ ...d, payment_terms: e.target.value }))} />
                  </label>
                  <div style={{ display: "flex", gap: 8, gridColumn: "1 / -1" }}>
                    <button className="btn-primary" style={{ padding: "8px 16px" }} type="submit">Save rates</button>
                    <button className="btn-ghost" style={{ padding: "8px 16px" }} type="button" onClick={() => setDraft(null)}>Cancel</button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
