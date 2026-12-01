"use client";

import { useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { FCRA_SUMMARY_RIGHTS_NOTE } from "../../../../lib/temp-fcra";

async function getToken() {
  const { data: session } = await supabase().auth.getSession();
  return session?.session?.access_token || "";
}

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const input = { width: "100%", padding: 8, marginTop: 4, fontSize: 14 };
const label = { display: "block", fontSize: 13, fontWeight: 600, marginBottom: 2 };
const EMPTY = {
  stage: "pre_adverse", reason: "", report_provider: "", report_ref: "",
  notice_sent_at: "", report_copy_enclosed: false,
  summary_of_rights_enclosed: false, waiting_period_days: "",
  final_decision: "declined", notes: "",
};

// The FCRA adverse-action log for one worker: the two-step process the
// law requires before a background report costs someone the job.
export function AdverseActions({ companyId, application }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [msg, setMsg] = useState("");
  const [showDisclosure, setShowDisclosure] = useState(false);

  async function load() {
    const token = await getToken();
    const r = await fetch(
      `/api/temp/adverse-actions?companyId=${companyId}&applicationId=${application.id}`,
      { headers: authHeaders(token) }
    );
    const j = await r.json();
    if (j.error) setMsg(j.error);
    else setData(j);
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !data) load();
  }

  async function submit(e) {
    e.preventDefault();
    setMsg("");
    const token = await getToken();
    const r = await fetch("/api/temp/adverse-actions", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({
        companyId, applicationId: application.id, ...form,
        waiting_period_days: form.waiting_period_days === "" ? null : Number(form.waiting_period_days),
        notice_sent_at: form.notice_sent_at || null,
      }),
    });
    const j = await r.json();
    if (!r.ok) { setMsg(j.error || "Could not record that step."); return; }
    setMsg(j.warning || "Recorded.");
    setForm(EMPTY);
    load();
  }

  return (
    <div style={{ marginTop: 10 }}>
      <button className="btn-ghost" style={{ padding: "6px 14px" }} onClick={toggle}>
        {open ? "Hide background-check file" : "Background-check file (FCRA)"}
      </button>
      {open && (
        <div style={{ marginTop: 10, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
          {msg && <p style={{ fontSize: 13, color: "var(--muted)" }}>{msg}</p>}
          {!data && <p style={{ fontSize: 13, color: "var(--muted)" }}>Loading…</p>}
          {data && (
            <>
              <p style={{ fontSize: 13, color: "var(--muted)", marginTop: 0 }}>
                If a background report will cost this worker the job, federal law requires two steps:
                first a pre-adverse notice with a copy of the report and the summary of rights, then a
                waiting period, then the final notice. The log below is the proof each step happened.
              </p>
              <p style={{ fontSize: 13 }}>
                Disclosure shown at application:{" "}
                {data.application.bg_check_disclosure_text ? (
                  <button className="btn-ghost" style={{ padding: "2px 10px" }} onClick={() => setShowDisclosure(!showDisclosure)}>
                    {showDisclosure ? "Hide the exact text" : "View the exact text"}
                  </button>
                ) : (
                  <span style={{ color: "var(--muted)" }}>not snapshotted (applied before the snapshot existed)</span>
                )}
              </p>
              {showDisclosure && data.application.bg_check_disclosure_text && (
                <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, background: "var(--surface-muted, #f6f6f6)", padding: 12, maxHeight: 300, overflow: "auto" }}>
                  {data.application.bg_check_disclosure_text}
                </pre>
              )}
              {data.actions.length === 0 && (
                <p style={{ fontSize: 13, color: "var(--muted)" }}>No adverse-action steps recorded for this worker.</p>
              )}
              {data.actions.map((a) => (
                <div key={a.id} className="card" style={{ padding: 10, marginBottom: 8, fontSize: 13 }}>
                  <strong>{a.stage === "pre_adverse" ? "Step 1 — Pre-adverse notice" : "Step 2 — Final notice"}</strong>
                  {a.notice_sent_at ? ` · sent ${a.notice_sent_at}` : ""}
                  {a.stage === "pre_adverse" && (
                    <div style={{ color: "var(--muted)" }}>
                      Report copy enclosed: {a.report_copy_enclosed ? "yes" : "NO"} · Summary of rights enclosed: {a.summary_of_rights_enclosed ? "yes" : "NO"}
                    </div>
                  )}
                  {a.stage === "final" && (
                    <div style={{ color: "var(--muted)" }}>
                      Decision: {a.final_decision === "declined" ? "Declined based on the report" : "Proceeded anyway"}
                      {a.waiting_period_days != null ? ` · waited ${a.waiting_period_days} day(s)` : ""}
                    </div>
                  )}
                  {a.reason && <div>Reason: {a.reason}</div>}
                  {a.report_provider && <div style={{ color: "var(--muted)" }}>Provider: {a.report_provider}{a.report_ref ? ` · ref ${a.report_ref}` : ""}</div>}
                  {a.notes && <div style={{ color: "var(--muted)" }}>{a.notes}</div>}
                </div>
              ))}
              <form onSubmit={submit} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, maxWidth: 520, marginTop: 8 }}>
                <label style={label}>Step
                  <select style={input} value={form.stage} onChange={(e) => setForm((f) => ({ ...f, stage: e.target.value }))}>
                    <option value="pre_adverse">Step 1 — Pre-adverse notice</option>
                    <option value="final">Step 2 — Final notice</option>
                  </select>
                </label>
                <label style={label}>Notice sent on
                  <input style={input} type="date" value={form.notice_sent_at}
                    onChange={(e) => setForm((f) => ({ ...f, notice_sent_at: e.target.value }))} />
                </label>
                <label style={{ ...label, gridColumn: "1 / -1" }}>Reason (what in the report)
                  <input style={input} value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} />
                </label>
                <label style={label}>Report provider
                  <input style={input} value={form.report_provider} onChange={(e) => setForm((f) => ({ ...f, report_provider: e.target.value }))} />
                </label>
                <label style={label}>Report reference
                  <input style={input} value={form.report_ref} onChange={(e) => setForm((f) => ({ ...f, report_ref: e.target.value }))} />
                </label>
                {form.stage === "pre_adverse" && (
                  <>
                    <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
                      <input type="checkbox" checked={form.report_copy_enclosed}
                        onChange={(e) => setForm((f) => ({ ...f, report_copy_enclosed: e.target.checked }))} />
                      Copy of the report enclosed
                    </label>
                    <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center" }}>
                      <input type="checkbox" checked={form.summary_of_rights_enclosed}
                        onChange={(e) => setForm((f) => ({ ...f, summary_of_rights_enclosed: e.target.checked }))} />
                      Summary of rights enclosed
                    </label>
                    <p style={{ fontSize: 12, color: "var(--muted)", gridColumn: "1 / -1", margin: 0 }}>{FCRA_SUMMARY_RIGHTS_NOTE}</p>
                  </>
                )}
                {form.stage === "final" && (
                  <>
                    <label style={label}>Decision
                      <select style={input} value={form.final_decision} onChange={(e) => setForm((f) => ({ ...f, final_decision: e.target.value }))}>
                        <option value="declined">Declined based on the report</option>
                        <option value="proceeded_anyway">Proceeded anyway</option>
                      </select>
                    </label>
                    <label style={label}>Waiting period (days)
                      <input style={input} type="number" min="0" value={form.waiting_period_days}
                        onChange={(e) => setForm((f) => ({ ...f, waiting_period_days: e.target.value }))} />
                    </label>
                  </>
                )}
                <label style={{ ...label, gridColumn: "1 / -1" }}>Notes
                  <input style={input} value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
                </label>
                <div style={{ gridColumn: "1 / -1" }}>
                  <button className="btn-primary" style={{ padding: "8px 16px" }} type="submit">Record this step</button>
                </div>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
