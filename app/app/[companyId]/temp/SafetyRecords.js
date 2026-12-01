"use client";

import { useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { INCIDENT_TYPES } from "../../../../lib/temp-safety";

async function getToken() {
  const { data: session } = await supabase().auth.getSession();
  return session?.session?.access_token || "";
}

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const input = { width: "100%", padding: 8, marginTop: 4, fontSize: 14 };
const label = { display: "block", fontSize: 13, fontWeight: 600, marginBottom: 2 };
const EMPTY_INCIDENT = {
  incident_date: "", incident_type: "injury", description: "",
  osha_recordable: false, reported_to_client_at: "", action_taken: "", status: "open",
};

// Per-order safety records: the workers' comp class code, who owed
// which training for each assignment (agency vs host — OSHA joint
// responsibility), and the injury / incident log for the order.
export function SafetyRecords({ companyId, request, assignments, nameFor }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [splitEdits, setSplitEdits] = useState({});
  const [incident, setIncident] = useState(EMPTY_INCIDENT);

  async function load() {
    const token = await getToken();
    const r = await fetch(`/api/temp/safety?companyId=${companyId}&jobRequestId=${request.id}`, {
      headers: authHeaders(token),
    });
    const j = await r.json();
    if (j.error) { setMsg(j.error); return; }
    setData(j);
    setCode(j.workers_comp_class_code || "");
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !data) load();
  }

  async function post(body) {
    const token = await getToken();
    const r = await fetch("/api/temp/safety", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(token) },
      body: JSON.stringify({ companyId, ...body }),
    });
    const j = await r.json();
    if (!r.ok) { setMsg(j.error || "That didn't work."); return null; }
    return j;
  }

  const splitsFor = (assignmentId) => (data?.splits || []).filter((s) => s.assignment_id === assignmentId);

  return (
    <div style={{ marginTop: 10 }}>
      <button className="btn-ghost" style={{ padding: "6px 14px" }} onClick={toggle}>
        {open ? "Hide safety records" : "Safety records"}
      </button>
      {open && (
        <div style={{ marginTop: 10, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
          {msg && <p style={{ fontSize: 13, color: "var(--muted)" }}>{msg}</p>}
          {!data && <p style={{ fontSize: 13, color: "var(--muted)" }}>Loading…</p>}
          {data && (
            <>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap", maxWidth: 480 }}>
                <label style={{ ...label, flex: 1 }}>Workers' comp class code for this order
                  <input style={input} value={code} onChange={(e) => setCode(e.target.value)}
                    placeholder="e.g. 9014 — janitorial" />
                </label>
                <button className="btn-ghost" style={{ padding: "8px 14px" }}
                  onClick={async () => { if (await post({ action: "set_comp_code", jobRequestId: request.id, code })) setMsg("Class code saved."); }}>
                  Save
                </button>
              </div>
              <p style={{ fontSize: 12, color: "var(--muted)" }}>
                The class code prices this order's risk — it belongs on the order, not just the policy.
              </p>

              {(assignments || []).map((a) => {
                const rows = splitsFor(a.id);
                return (
                  <div key={a.id} className="card" style={{ padding: 10, marginTop: 10 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13 }}>Training split — {nameFor ? nameFor(a.member_id) : "Temp"} ({a.status})</strong>
                      {rows.length === 0 && (
                        <button className="btn-ghost" style={{ padding: "4px 10px" }}
                          onClick={async () => { if (await post({ action: "seed_split", assignmentId: a.id })) { setMsg("Training split started with the standard agency/host duties."); load(); } }}>
                          Start the split record
                        </button>
                      )}
                    </div>
                    {rows.length > 0 && (
                      <p style={{ fontSize: 12, color: "var(--muted)", margin: "4px 0" }}>
                        OSHA holds the agency and the host jointly responsible. The record shows who owed
                        each piece and when it was done — agreed before work starts, not argued after.
                      </p>
                    )}
                    {rows.map((s) => {
                      const edit = splitEdits[s.id] || {
                        responsible: s.responsible,
                        completed_at: s.completed_at || "",
                        completed_by_name: s.completed_by_name || "",
                      };
                      return (
                        <div key={s.id} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr 1.4fr auto", gap: 6, alignItems: "end", marginTop: 6 }}>
                          <span style={{ fontSize: 13 }}>{s.topic}</span>
                          <select style={{ padding: 6, fontSize: 13 }} value={edit.responsible}
                            onChange={(e) => setSplitEdits((m) => ({ ...m, [s.id]: { ...edit, responsible: e.target.value } }))}>
                            <option value="agency">Agency owes it</option>
                            <option value="client">Host owes it</option>
                            <option value="shared">Shared</option>
                          </select>
                          <input style={{ padding: 6, fontSize: 13 }} type="date" value={edit.completed_at}
                            onChange={(e) => setSplitEdits((m) => ({ ...m, [s.id]: { ...edit, completed_at: e.target.value } }))} />
                          <input style={{ padding: 6, fontSize: 13 }} value={edit.completed_by_name} placeholder="Done by (name)"
                            onChange={(e) => setSplitEdits((m) => ({ ...m, [s.id]: { ...edit, completed_by_name: e.target.value } }))} />
                          <button className="btn-ghost" style={{ padding: "4px 10px" }}
                            onClick={async () => { if (await post({ action: "save_split", id: s.id, ...edit })) { setMsg("Training record saved."); load(); } }}>
                            Save
                          </button>
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              <div style={{ fontSize: 13, fontWeight: 600, marginTop: 14 }}>
                Injury / incident log ({data.incidents.length})
              </div>
              {data.incidents.map((i) => (
                <div key={i.id} style={{ fontSize: 13, padding: "4px 0" }}>
                  • {i.incident_date} — {(INCIDENT_TYPES.find(([k]) => k === i.incident_type) || [])[1] || i.incident_type}
                  {i.osha_recordable ? " · OSHA recordable" : ""} · {i.status}
                  {i.description ? ` — ${i.description}` : ""}
                  {i.reported_to_client_at ? ` · client told ${i.reported_to_client_at}` : " · client not yet told"}
                </div>
              ))}
              <form
                style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, maxWidth: 520, marginTop: 8 }}
                onSubmit={async (e) => {
                  e.preventDefault();
                  const j = await post({ action: "add_incident", jobRequestId: request.id, ...incident });
                  if (j) { setMsg("Incident logged."); setIncident(EMPTY_INCIDENT); load(); }
                }}
              >
                <label style={label}>Date
                  <input style={input} type="date" required value={incident.incident_date}
                    onChange={(e) => setIncident((f) => ({ ...f, incident_date: e.target.value }))} />
                </label>
                <label style={label}>Type
                  <select style={input} value={incident.incident_type}
                    onChange={(e) => setIncident((f) => ({ ...f, incident_type: e.target.value }))}>
                    {INCIDENT_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label style={{ ...label, gridColumn: "1 / -1" }}>What happened
                  <input style={input} value={incident.description}
                    onChange={(e) => setIncident((f) => ({ ...f, description: e.target.value }))} />
                </label>
                <label style={label}>Client told on
                  <input style={input} type="date" value={incident.reported_to_client_at}
                    onChange={(e) => setIncident((f) => ({ ...f, reported_to_client_at: e.target.value }))} />
                </label>
                <label style={{ fontSize: 13, display: "flex", gap: 8, alignItems: "center", marginTop: 18 }}>
                  <input type="checkbox" checked={incident.osha_recordable}
                    onChange={(e) => setIncident((f) => ({ ...f, osha_recordable: e.target.checked }))} />
                  OSHA recordable
                </label>
                <label style={{ ...label, gridColumn: "1 / -1" }}>Action taken
                  <input style={input} value={incident.action_taken}
                    onChange={(e) => setIncident((f) => ({ ...f, action_taken: e.target.value }))} />
                </label>
                <div style={{ gridColumn: "1 / -1" }}>
                  <button className="btn-primary" style={{ padding: "8px 16px" }} type="submit">Log incident</button>
                </div>
              </form>
            </>
          )}
        </div>
      )}
    </div>
  );
}
