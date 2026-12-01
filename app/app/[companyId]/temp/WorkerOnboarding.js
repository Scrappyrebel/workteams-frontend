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
const DOC_TYPES = [
  ["i9", "Form I-9"], ["w4_federal", "Federal W-4"], ["w4_mo", "MO W-4"],
  ["id_document", "ID document"], ["drug_result", "Drug test result"],
  ["bg_report", "Background report"], ["certificate", "Certificate"], ["other", "Other"],
];
const STATUS_STYLE = {
  done: { color: "var(--ok, #1a7f37)" },
  overdue: { color: "var(--danger, #c00)", fontWeight: 700 },
  due_soon: { color: "var(--warn, #b45309)", fontWeight: 700 },
  pending: { color: "var(--muted)" },
};
const STATUS_TEXT = { done: "Done", overdue: "OVERDUE", due_soon: "Due soon", pending: "Pending" };

// The worker's employment paperwork: hire date, W-4s, I-9, the legal
// clocks they start, the drug test result, and the document file.
export function WorkerOnboarding({ companyId, application }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState("");
  const [docType, setDocType] = useState("i9");
  const [uploading, setUploading] = useState(false);

  async function load() {
    const token = await getToken();
    const r = await fetch(
      `/api/temp/onboarding?companyId=${companyId}&applicationId=${application.id}`,
      { headers: authHeaders(token) }
    );
    const j = await r.json();
    if (j.error) { setMsg(j.error); return; }
    setData(j);
    const a = j.application;
    setForm({
      hire_date: a.hire_date || "",
      w4_federal_received_at: a.w4_federal_received_at || "",
      w4_mo_received_at: a.w4_mo_received_at || "",
      mo_w4_sent_to_dor_at: a.mo_w4_sent_to_dor_at || "",
      new_hire_reported_at: a.new_hire_reported_at || "",
      i9_section1_date: a.i9_section1_date || "",
      i9_section2_date: a.i9_section2_date || "",
      i9_documents_notes: a.i9_documents_notes || "",
      drug_test_status: a.drug_test_status || "not_required",
      drug_test_date: a.drug_test_date || "",
      drug_test_provider: a.drug_test_provider || "",
      separated_at: a.separated_at || "",
      separation_type: a.separation_type || "",
    });
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !data) load();
  }

  async function save(e) {
    e.preventDefault();
    setMsg("");
    const token = await getToken();
    const r = await fetch("/api/temp/onboarding", {
      method: "PUT",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ companyId, applicationId: application.id, ...form }),
    });
    const j = await r.json();
    if (!r.ok) { setMsg(j.error || "Save failed."); return; }
    setMsg("Onboarding record saved.");
    load();
  }

  async function upload(file) {
    if (!file) return;
    setUploading(true);
    setMsg("");
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const key = `${companyId}/${application.id}/${Date.now()}-${safe}`;
    const sb = supabase();
    const { error: upErr } = await sb.storage
      .from("temp-worker-documents")
      .upload(key, file, { contentType: file.type || undefined });
    if (upErr) { setUploading(false); setMsg("Upload failed: " + upErr.message); return; }
    const token = await getToken();
    const r = await fetch("/api/temp/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({
        companyId, action: "add_document", applicationId: application.id,
        docType, title: file.name, storageKey: key, fileName: file.name,
        mimeType: file.type || "", sizeBytes: file.size,
      }),
    });
    const j = await r.json();
    setUploading(false);
    if (!r.ok) { setMsg(j.error || "Could not record the document."); return; }
    setMsg("Document saved to the worker's file.");
    load();
  }

  async function view(docId) {
    const token = await getToken();
    const r = await fetch("/api/temp/onboarding", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ companyId, action: "view_document", documentId: docId }),
    });
    const j = await r.json();
    if (j.url) window.open(j.url, "_blank", "noopener");
    else setMsg(j.error || "Could not open the document.");
  }

  async function removeDoc(docId) {
    if (!window.confirm("Delete this document from the worker's file?")) return;
    const token = await getToken();
    const r = await fetch(`/api/temp/onboarding?companyId=${companyId}&documentId=${docId}`, {
      method: "DELETE",
      headers: authHeaders(token),
    });
    const j = await r.json();
    setMsg(j.ok ? "Document deleted." : j.error || "Delete failed.");
    if (j.ok) load();
  }

  const dateField = (key, text) => (
    <label style={label}>{text}
      <input style={input} type="date" value={form[key]}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
    </label>
  );

  return (
    <div style={{ marginTop: 10 }}>
      <button className="btn-ghost" style={{ padding: "6px 14px" }} onClick={toggle}>
        {open ? "Hide onboarding paperwork" : "Onboarding paperwork"}
      </button>
      {open && (
        <div style={{ marginTop: 10, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
          {!data && <p style={{ fontSize: 13, color: "var(--muted)" }}>Loading…</p>}
          {msg && <p style={{ fontSize: 13, color: "var(--muted)" }}>{msg}</p>}
          {data && form && (
            <>
              {data.note && <p style={{ fontSize: 13, color: "var(--muted)" }}>{data.note}</p>}
              {data.clocks.length > 0 && (
                <div style={{ fontSize: 13, marginBottom: 10 }}>
                  {data.clocks.map((c) => (
                    <div key={c.key} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "2px 0" }}>
                      <span>{c.label}</span>
                      <span style={STATUS_STYLE[c.status] || {}}>
                        {STATUS_TEXT[c.status] || c.status}
                        {c.status === "done" ? ` · ${c.done_date}` : c.due ? ` · due ${c.due}` : ""}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {data.finalPay && data.finalPay.status !== "not_separated" && (
                <p style={{ fontSize: 13, margin: "4px 0 10px", color: data.finalPay.status === "overdue" || data.finalPay.status === "due_today" ? "#b91c1c" : "var(--muted)" }}>
                  <strong>Final pay:</strong>{" "}
                  {data.finalPay.status === "overdue" && `OVERDUE — was due ${data.finalPay.dueDate}. `}
                  {data.finalPay.status === "due_today" && `DUE TODAY (${data.finalPay.dueDate}). `}
                  {data.finalPay.note}
                </p>
              )}
              {(data.retention || []).length > 0 && (
                <div style={{ fontSize: 13, marginBottom: 10 }}>
                  {data.retention.map((r) => (
                    <div key={r.label} style={{ padding: "2px 0" }}>
                      Keep {r.label} until {r.keepUntil || "—"} — {r.basis}
                    </div>
                  ))}
                </div>
              )}
              <form onSubmit={save} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, maxWidth: 520 }}>
                {dateField("hire_date", "Hire date (first day of work)")}
                {dateField("i9_section1_date", "I-9 Section 1 signed")}
                {dateField("i9_section2_date", "I-9 Section 2 — documents examined")}
                {dateField("w4_federal_received_at", "Federal W-4 received")}
                {dateField("w4_mo_received_at", "MO W-4 received")}
                {dateField("mo_w4_sent_to_dor_at", "MO W-4 copy sent to DOR")}
                {dateField("new_hire_reported_at", "New-hire report filed")}
                <label style={label}>I-9 documents seen
                  <input style={input} value={form.i9_documents_notes}
                    onChange={(e) => setForm((f) => ({ ...f, i9_documents_notes: e.target.value }))}
                    placeholder="e.g. U.S. passport; or driver's license + SS card" />
                </label>
                <label style={label}>Drug test
                  <select style={input} value={form.drug_test_status}
                    onChange={(e) => setForm((f) => ({ ...f, drug_test_status: e.target.value }))}>
                    <option value="not_required">Not required</option>
                    <option value="pending">Pending</option>
                    <option value="negative">Negative (passed)</option>
                    <option value="positive">Positive</option>
                    <option value="refused">Refused</option>
                  </select>
                </label>
                {dateField("drug_test_date", "Drug test date")}
                <label style={{ ...label, gridColumn: "1 / -1" }}>Drug test provider / lab
                  <input style={input} value={form.drug_test_provider}
                    onChange={(e) => setForm((f) => ({ ...f, drug_test_provider: e.target.value }))} />
                </label>
                {dateField("separated_at", "Separation date (last day / discharge)")}
                <label style={label}>How it ended
                  <select style={input} value={form.separation_type}
                    onChange={(e) => setForm((f) => ({ ...f, separation_type: e.target.value }))}>
                    <option value="">— still working / not separated —</option>
                    <option value="discharged">Discharged (fired)</option>
                    <option value="resigned">Resigned (quit)</option>
                    <option value="assignment_ended">Assignment ended</option>
                  </select>
                </label>
                <div style={{ gridColumn: "1 / -1" }}>
                  <button className="btn-primary" style={{ padding: "8px 16px" }} type="submit">Save paperwork</button>
                </div>
              </form>

              <div style={{ fontSize: 13, fontWeight: 600, marginTop: 14, marginBottom: 4 }}>
                Documents on file ({data.documents.length})
              </div>
              {data.documents.map((d) => (
                <div key={d.id} style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 13, padding: "3px 0" }}>
                  <span>{(DOC_TYPES.find(([k]) => k === d.doc_type) || [])[1] || d.doc_type} — {d.title || d.file_name}</span>
                  <span style={{ display: "flex", gap: 6 }}>
                    <button className="btn-ghost" style={{ padding: "2px 10px" }} onClick={() => view(d.id)}>View</button>
                    <button className="btn-ghost" style={{ padding: "2px 10px" }} onClick={() => removeDoc(d.id)}>Delete</button>
                  </span>
                </div>
              ))}
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
                <select style={{ padding: 8, fontSize: 14 }} value={docType} onChange={(e) => setDocType(e.target.value)}>
                  {DOC_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <label className="btn-ghost" style={{ padding: "6px 14px", cursor: "pointer" }}>
                  {uploading ? "Uploading…" : "Upload document"}
                  <input type="file" style={{ display: "none" }} disabled={uploading}
                    onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
                </label>
              </div>
              <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>
                Files are private — only this company's managers can see them.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
