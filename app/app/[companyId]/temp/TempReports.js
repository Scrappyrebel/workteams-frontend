"use client";

import { useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { RETENTION_RULES } from "../../../../lib/temp-clocks";

async function getToken() {
  const { data: session } = await supabase().auth.getSession();
  return session?.session?.access_token || "";
}

function money(n) {
  return n == null ? "—" : `$${Number(n).toFixed(2)}`;
}

// Module reports + compliance clocks (Group D): fill rate, no-show
// rate, margin per order from confirmed hours, final-pay flags, the
// retention rules, and the plain payroll note.
export function TempReports({ companyId }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState("");

  async function load() {
    const token = await getToken();
    const r = await fetch(`/api/temp/reports?companyId=${companyId}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const j = await r.json();
    if (j.error) { setMsg(j.error); return; }
    setData(j);
  }

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !data) load();
  }

  return (
    <section className="panel" style={{ padding: 24, marginTop: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>Reports & compliance clocks</h2>
        <button className="btn-ghost" style={{ padding: "6px 14px" }} onClick={toggle}>
          {open ? "Hide" : "Show reports"}
        </button>
      </div>
      {open && (
        <div style={{ marginTop: 12 }}>
          {msg && <p style={{ fontSize: 13, color: "var(--muted)" }}>{msg}</p>}
          {!data && <p style={{ fontSize: 13, color: "var(--muted)" }}>Loading…</p>}
          {data && (
            <>
              <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 14 }}>
                <div>
                  <strong>Fill rate:</strong>{" "}
                  {data.fill.rate == null ? "no orders yet" : `${data.fill.rate}%`}
                  <span style={{ color: "var(--muted)" }}> ({data.fill.filled} of {data.fill.requests} orders got a temp)</span>
                </div>
                <div>
                  <strong>No-show rate:</strong>{" "}
                  {data.noShow.rate == null ? "no finished assignments yet" : `${data.noShow.rate}%`}
                  <span style={{ color: "var(--muted)" }}> ({data.noShow.noShows} of {data.noShow.decided})</span>
                </div>
                <div>
                  <strong>Margin on confirmed hours:</strong> {money(data.marginTotals.margin)}
                  <span style={{ color: "var(--muted)" }}> (billed {money(data.marginTotals.bill)} − pay {money(data.marginTotals.cost)})</span>
                </div>
              </div>

              <div style={{ marginTop: 16 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Operations snapshot</div>
                <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 13, marginTop: 4 }}>
                  <div><strong>Orders:</strong> {data.operations.orders.active} active · {data.operations.orders.completed} completed · {data.operations.orders.cancelled} cancelled</div>
                  <div><strong>Unfilled active orders:</strong> {data.operations.orders.unfilledActive}</div>
                  <div><strong>Active worker coverage:</strong> {data.operations.staffing.workersCommitted} committed of {data.operations.staffing.workersRequested} requested</div>
                  <div><strong>Worker gap:</strong> {data.operations.staffing.workerGap}</div>
                </div>
              </div>

              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>Temp-to-hire and direct-hire results</div>
                <div style={{ display: "flex", gap: 24, flexWrap: "wrap", fontSize: 13, marginTop: 4 }}>
                  <div><strong>Conversion pipeline:</strong> {data.operations.hiring.cooling} cooling · {data.operations.hiring.eligible} eligible · {data.operations.hiring.converted} converted</div>
                  <div><strong>Completed direct-hire fees:</strong> {money(data.operations.hiring.directHireFeesCents / 100)}</div>
                  <div><strong>Recorded conversion fees:</strong> {money(data.operations.hiring.conversionFeesCents / 100)}</div>
                  <div><strong>Total recorded hire fees:</strong> {money(data.operations.hiring.totalHireFeesCents / 100)}</div>
                </div>
                <p style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>Fee totals are operational records, not proof of collection or recognized accounting revenue.</p>
              </div>

              {data.margins.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Margin per order (confirmed hours only)</div>
                  {data.margins.map((m) => (
                    <div key={m.requestId} style={{ fontSize: 13, padding: "2px 0" }}>
                      • {m.customer} — {m.hours} hr · billed {money(m.bill)} · pay {money(m.cost)} ·{" "}
                      <strong>margin {money(m.margin)}</strong>
                      {m.note ? <span style={{ color: "var(--muted)" }}> — {m.note}</span> : null}
                    </div>
                  ))}
                </div>
              )}

              {data.finalPayFlags.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Final pay — needs attention</div>
                  {data.finalPayFlags.map((f, i) => (
                    <div key={i} style={{ fontSize: 13, padding: "2px 0", color: f.status === "overdue" || f.status === "due_today" ? "#b91c1c" : undefined }}>
                      • {f.name}: {f.status === "overdue" ? `OVERDUE (due ${f.dueDate})` : f.status === "due_today" ? `due today (${f.dueDate})` : f.status}
                      {f.note ? <span style={{ color: "var(--muted)" }}> — {f.note}</span> : null}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>How long records are kept</div>
                {RETENTION_RULES.map((r) => (
                  <div key={r.label} style={{ fontSize: 13, padding: "2px 0" }}>
                    • {r.label}: {r.period} — {r.basis}
                  </div>
                ))}
                <p style={{ fontSize: 12, color: "var(--muted)" }}>
                  Per-worker I-9 keep-until dates show on the worker's onboarding panel.
                </p>
              </div>

              <p style={{ fontSize: 13, marginTop: 12, padding: 10, background: "var(--panel-2, #f6f7fb)", borderRadius: 8 }}>
                <strong>About payroll:</strong> Temp Pay tracks what each temp is owed and records the
                payments you make. It does not calculate tax withholding, produce W-2s, or file payroll
                taxes — the agency still needs a payroll service (or its own payroll process) for that.
                This page never pretends otherwise.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  );
}
