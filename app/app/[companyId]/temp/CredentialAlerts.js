"use client";

import { credentialAlerts } from "../../../../lib/temp-tests";

// Pool-level credential watch (C2): every passed test or certificate
// carrying an expiry that has lapsed, or lands within 30 days, listed
// in one place — before it blocks a placement at offer time. Renders
// nothing when nothing is expiring.
export function CredentialAlerts({ apps, recordsFor }) {
  const today = new Date().toISOString().slice(0, 10);
  const rows = [];
  for (const app of apps || []) {
    if (!app.member_id) continue;
    for (const alert of credentialAlerts(recordsFor(app.member_id), today)) {
      rows.push({ who: app.full_name || "Temp", ...alert });
    }
  }
  if (!rows.length) return null;
  return (
    <div className="card" style={{ padding: 12, marginTop: 12, borderLeft: "4px solid #d97706" }}>
      <strong style={{ fontSize: 13 }}>Credentials expiring</strong>
      {rows.map((r, i) => (
        <div key={i} style={{ fontSize: 13, padding: "2px 0" }}>
          • {r.who} — {r.label}:{" "}
          {r.daysLeft < 0
            ? `expired ${r.expiresAt} — no longer placeable on it`
            : `expires ${r.expiresAt} (${r.daysLeft} day${r.daysLeft === 1 ? "" : "s"})`}
        </div>
      ))}
      <p style={{ fontSize: 12, color: "var(--muted)", margin: "4px 0 0" }}>
        Record the renewal in the worker's Skills Tests panel. An expired pass stops
        satisfying the placement gate until it is renewed.
      </p>
    </div>
  );
}
