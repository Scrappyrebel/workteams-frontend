"use client";

import { useEffect, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { DUTY_KEYS } from "../../../../lib/temp-agreement";
import { tempAgreementReadiness, tempClientReadiness } from "../../../../lib/temp-client-readiness.mjs";

async function getToken() {
  const { data: session } = await supabase().auth.getSession();
  return session?.session?.access_token || "";
}

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const input = { width: "100%", padding: 8, marginTop: 4, fontSize: 14 };
const label = { display: "block", fontSize: 13, fontWeight: 600, marginBottom: 2 };
const STATUS_LABEL = { draft: "Draft", sent: "Sent", signed: "Signed", void: "Void" };

export function AgreementsPanel({ companyId, profile }) {
  const [agreements, setAgreements] = useState([]);
  const [msg, setMsg] = useState("");
  const [openId, setOpenId] = useState(null);
  const [showTextId, setShowTextId] = useState(null);
  const [signForm, setSignForm] = useState(null);
  const [terms, setTerms] = useState(null);

  async function load() {
    const token = await getToken();
    const r = await fetch(
      `/api/temp/agreements?companyId=${companyId}&clientProfileId=${profile.id}`,
      { headers: authHeaders(token) }
    );
    const j = await r.json();
    if (j.agreements) setAgreements(j.agreements);
    else if (j.error) setMsg(j.error);
  }
  useEffect(() => { load(); }, [companyId, profile.id]);

  async function call(method, body, query) {
    const token = await getToken();
    const r = await fetch(`/api/temp/agreements${query || ""}`, {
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
    const j = await call("POST", { companyId, clientProfileId: profile.id });
    if (j) { setMsg("Draft agreement created."); load(); }
  }

  async function act(id, action, extra) {
    setMsg("");
    const j = await call("PUT", { id, companyId, action, ...(extra || {}) });
    if (j) { setSignForm(null); setTerms(null); load(); }
    return j;
  }

  async function remove(id) {
    if (!window.confirm("Delete this draft agreement?")) return;
    const token = await getToken();
    const r = await fetch(`/api/temp/agreements?id=${id}&companyId=${companyId}`, {
      method: "DELETE",
      headers: authHeaders(token),
    });
    const j = await r.json();
    setMsg(j.ok ? "Draft deleted." : j.error || "Delete failed.");
    if (j.ok) load();
  }

  function startTerms(a) {
    setTerms({
      id: a.id,
      client_legal_name: a.client_legal_name || "",
      markup_percent: a.markup_percent ?? "",
      ot_bill_multiplier: a.ot_bill_multiplier ?? 1.5,
      min_hours_per_shift: a.min_hours_per_shift ?? 4,
      payment_terms: a.payment_terms || "",
      conversion_fee_percent: a.conversion_fee_percent ?? "",
      conversion_waive_hours: a.conversion_waive_hours ?? "",
      duties: { ...(a.duties || {}) },
    });
    setOpenId(a.id);
  }

  const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
  const clientReadiness = tempClientReadiness(profile);

  return (
    <div style={{ marginTop: 12, borderTop: "1px solid var(--border, #ddd)", paddingTop: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <strong style={{ fontSize: 14 }}>Service agreement</strong>
        <button className="btn-ghost" style={{ padding: "6px 14px" }} onClick={create} disabled={!clientReadiness.ready}>New agreement</button>
      </div>
      <p style={{ color: "var(--muted)", fontSize: 12, margin: "6px 0" }}>
        The agreement wording is a <strong>draft pending attorney review</strong>. A signed agreement is
        frozen — it can be voided, never edited.
      </p>
      {!clientReadiness.ready && <p style={{ color: "#b91c1c", fontSize: 12 }}>Agreement HOLD — complete client intake first: {clientReadiness.blockers.join("; ")}.</p>}
      {msg && <p style={{ color: "var(--muted)", fontSize: 13 }}>{msg}</p>}
      {agreements.length === 0 && (
        <p style={{ color: "var(--muted)", fontSize: 13 }}>No agreement yet for this client.</p>
      )}
      {agreements.map((a) => {
        const readiness = tempAgreementReadiness(a);
        return (
        <div key={a.id} className="card" style={{ padding: 12, marginBottom: 8, fontSize: 14 }}>
          <div style={{ color: readiness.ready ? "#167348" : "#b91c1c", fontSize: 13, marginBottom: 6 }}><strong>Agreement readiness:</strong> {readiness.ready ? "ready to send or sign" : `HOLD — ${readiness.blockers.join("; ")}`}</div>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <div>
              <span className="badge">{STATUS_LABEL[a.status] || a.status}</span>
              <span style={{ color: "var(--muted)", fontSize: 13, marginLeft: 8 }}>
                {new Date(a.created_at).toLocaleDateString()}
                {a.status === "signed" && a.signer_name ? ` · signed by ${a.signer_name}` : ""}
                {a.status === "void" && a.void_reason ? ` · ${a.void_reason}` : ""}
              </span>
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button className="btn-ghost" style={{ padding: "4px 10px" }}
                onClick={() => setShowTextId(showTextId === a.id ? null : a.id)}>
                {showTextId === a.id ? "Hide text" : "View text"}
              </button>
              {a.status === "draft" && (
                <>
                  <button className="btn-ghost" style={{ padding: "4px 10px" }} onClick={() => startTerms(a)}>Edit terms</button>
                  <button className="btn-ghost" style={{ padding: "4px 10px" }} disabled={!readiness.ready} onClick={() => act(a.id, "mark_sent")}>Mark sent</button>
                  <button className="btn-ghost" style={{ padding: "4px 10px" }} onClick={() => remove(a.id)}>Delete</button>
                </>
              )}
              {(a.status === "draft" || a.status === "sent") && (
                <button className="btn-ghost" style={{ padding: "4px 10px" }}
                  disabled={!readiness.ready}
                  onClick={() => setSignForm(signForm === a.id ? null : a.id)}>Record signature</button>
              )}
              {a.status !== "void" && (
                <button className="btn-ghost" style={{ padding: "4px 10px" }}
                  onClick={() => {
                    const reason = window.prompt("Reason for voiding this agreement?");
                    if (reason !== null) act(a.id, "void", { reason });
                  }}>Void</button>
              )}
            </div>
          </div>

          {showTextId === a.id && (
            <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, background: "var(--surface-muted, #f6f6f6)", padding: 12, marginTop: 10, maxHeight: 420, overflow: "auto" }}>
              {a.agreement_text}
            </pre>
          )}

          {terms && terms.id === a.id && (
            <form
              style={{ display: "grid", gap: 10, marginTop: 12, maxWidth: 560 }}
              onSubmit={(e) => {
                e.preventDefault();
                act(a.id, "update_terms", {
                  client_legal_name: terms.client_legal_name,
                  markup_percent: num(terms.markup_percent),
                  ot_bill_multiplier: num(terms.ot_bill_multiplier) || 1.5,
                  min_hours_per_shift: num(terms.min_hours_per_shift) || 4,
                  payment_terms: terms.payment_terms,
                  conversion_fee_percent: num(terms.conversion_fee_percent),
                  conversion_waive_hours: terms.conversion_waive_hours === "" ? null : parseInt(terms.conversion_waive_hours, 10),
                  duties: terms.duties,
                });
              }}
            >
              <label style={label}>Client legal name
                <input style={input} value={terms.client_legal_name}
                  onChange={(e) => setTerms((t) => ({ ...t, client_legal_name: e.target.value }))} />
              </label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={label}>Markup %
                  <input style={input} type="number" step="0.01" value={terms.markup_percent}
                    onChange={(e) => setTerms((t) => ({ ...t, markup_percent: e.target.value }))} />
                </label>
                <label style={label}>Overtime bill multiplier
                  <input style={input} type="number" step="0.05" value={terms.ot_bill_multiplier}
                    onChange={(e) => setTerms((t) => ({ ...t, ot_bill_multiplier: e.target.value }))} />
                </label>
                <label style={label}>Minimum hours per shift
                  <input style={input} type="number" step="0.5" value={terms.min_hours_per_shift}
                    onChange={(e) => setTerms((t) => ({ ...t, min_hours_per_shift: e.target.value }))} />
                </label>
                <label style={label}>Payment terms
                  <input style={input} value={terms.payment_terms}
                    onChange={(e) => setTerms((t) => ({ ...t, payment_terms: e.target.value }))} />
                </label>
                <label style={label}>Conversion fee %
                  <input style={input} type="number" step="0.01" value={terms.conversion_fee_percent}
                    onChange={(e) => setTerms((t) => ({ ...t, conversion_fee_percent: e.target.value }))} />
                </label>
                <label style={label}>Conversion waived after (billed hours)
                  <input style={input} type="number" step="1" value={terms.conversion_waive_hours}
                    onChange={(e) => setTerms((t) => ({ ...t, conversion_waive_hours: e.target.value }))} />
                </label>
              </div>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Who handles what</div>
                {DUTY_KEYS.map(([key, text]) => (
                  <label key={key} style={{ ...label, fontWeight: 400, display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                    <span>{text}</span>
                    <select
                      value={terms.duties[key] || "shared"}
                      onChange={(e) => setTerms((t) => ({ ...t, duties: { ...t.duties, [key]: e.target.value } }))}
                      style={{ padding: 6, fontSize: 13 }}
                    >
                      <option value="agency">Agency</option>
                      <option value="client">Client</option>
                      <option value="shared">Shared</option>
                    </select>
                  </label>
                ))}
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn-primary" style={{ padding: "8px 16px" }} type="submit">Save terms</button>
                <button className="btn-ghost" style={{ padding: "8px 16px" }} type="button" onClick={() => setTerms(null)}>Cancel</button>
              </div>
            </form>
          )}

          {signForm === a.id && (
            <form
              style={{ display: "grid", gap: 10, marginTop: 12, maxWidth: 480 }}
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.target);
                act(a.id, "record_signature", {
                  signerName: fd.get("signerName"),
                  signerTitle: fd.get("signerTitle"),
                  signerEmail: fd.get("signerEmail"),
                });
              }}
            >
              <p style={{ fontSize: 13, color: "var(--muted)", margin: 0 }}>
                Record the signature from the signed copy you hold. Once recorded, the agreement is frozen.
              </p>
              <label style={label}>Signer name
                <input style={input} name="signerName" required />
              </label>
              <label style={label}>Signer title
                <input style={input} name="signerTitle" />
              </label>
              <label style={label}>Signer email
                <input style={input} name="signerEmail" type="email" />
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn-primary" style={{ padding: "8px 16px" }} type="submit">Record signature</button>
                <button className="btn-ghost" style={{ padding: "8px 16px" }} type="button" onClick={() => setSignForm(null)}>Cancel</button>
              </div>
            </form>
          )}
        </div>
      );})}
    </div>
  );
}
