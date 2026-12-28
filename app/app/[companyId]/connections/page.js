"use client";

import WorkTeamsUpdateScope from "../../../../components/WorkTeamsUpdateScope";

import Link from "next/link";
import { useCompany } from "../../../../lib/company-context";

// Connections honesty rules (kept from the original page):
// * A provider is only shown as connected when it really is connected.
// * Gusto is "coming soon": Gusto production access needs their partner
//   approval first, so there is deliberately NO connect button.
// * Every other card stays exactly as honest as before: not connected,
//   and the button just opens the provider's own site.
// * The ADP / Paychex cards are EXTERNAL LINKS, not connections
//   (verified: no API route, no token or credential storage, and no
//   sync job exists for any of them). Their copy must never use
//   send/sync language for WorkTeams, must not suggest a credential
//   sign-in exists here, and must say plainly that no data moves
//   either way.
const PAYROLL_PROVIDERS = [
  { name: "ADP", url: "https://www.adp.com", blurb: "Payroll service you run in your own ADP account, outside WorkTeams." },
  { name: "Paychex", url: "https://www.paychex.com", blurb: "Payroll service you run in your own Paychex account, outside WorkTeams." },
];

// Other accounting programs (Wendy, walkthrough 2026-11-19, #28):
// listed honestly as NOT connected, with a link out to each
// program's own site — the same pattern as the payroll cards above.
const ACCOUNTING_PROGRAMS = [
  { name: "FreshBooks", url: "https://www.freshbooks.com", blurb: "Bookkeeping and invoicing you run in your own FreshBooks account, outside WorkTeams." },
  { name: "Xero", url: "https://www.xero.com", blurb: "Bookkeeping you run in your own Xero account, outside WorkTeams." },
  { name: "Sage", url: "https://www.sage.com", blurb: "Bookkeeping you run in your own Sage account, outside WorkTeams." },
  { name: "Wave", url: "https://www.waveapps.com", blurb: "Bookkeeping and invoicing you run in your own Wave account, outside WorkTeams." },
  { name: "Zoho Books", url: "https://www.zoho.com/books/", blurb: "Bookkeeping you run in your own Zoho Books account, outside WorkTeams." },
];

export default function ConnectionsPage() {
  const { company, member, loading } = useCompany();

  if (loading || !company) return <p>Loading…</p>;

  return (
    <div>
      <WorkTeamsUpdateScope userId={member?.user_id} companyId={company.id} memberId={member?.id} surface="connections" />
      <p className="eyebrow">CONNECTIONS</p>
      <h2 style={{ fontSize: "1.8rem" }}>Accounting, Office & payroll links</h2>
      <p style={{ color: "var(--muted)" }}>
        WorkTeams doesn't run payroll. The payroll providers below are not connected to
        WorkTeams -- their cards are external links, and their buttons open each
        provider's own site so you can set up your own account there and hand off hour
        reports by hand.
      </p>

      <h3 style={{ marginTop: 26 }}>Payroll providers — external links, not connections</h3>
      <p style={{ color: "var(--muted)" }}>
        None of the providers in this section is connected to WorkTeams, and nothing syncs
        to or from any of them. To hand off hours today, export the CSV from your Payroll
        report and upload it on the provider's own site yourself.{" "}
        <Link href={`/app/${company.id}/payroll`}>Open the Payroll report →</Link>
      </p>
      <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
        <div className="portal-card" style={{ minHeight: 0, padding: 22 }}>
          <span className="card-kicker">Gusto</span>
          <p style={{ ...statusBadge }}>🔜 Coming soon -- partner approval pending</p>
          <p style={{ marginTop: 8 }}>Hand off your hour reports for payroll runs.</p>
          <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            Gusto connections need Gusto's partner approval before they can switch on, so
            there's no connect button yet. Your Gusto payroll keeps working exactly as it
            does today -- this will simply link up when approval lands.
          </p>
        </div>
        {PAYROLL_PROVIDERS.map((p) => (
          <div className="portal-card" key={p.name} style={{ minHeight: 0, padding: 22 }}>
            <span className="card-kicker">{p.name}</span>
            <p style={{ ...statusBadge }}>⚪ Not connected — external link</p>
            <p style={{ marginTop: 8 }}>{p.blurb}</p>
            <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
              There is no connection between WorkTeams and {p.name}: no sign-in is saved
              here, no credentials are entered here, and no hours or other data sync
              either way. The button below just opens {p.name}'s own website.
            </p>
            <a
              href={p.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "inline-block",
                marginTop: 10,
                padding: "10px 20px",
                borderRadius: 999,
                border: "1px solid var(--line)",
                background: "#fff",
                fontWeight: 800,
                color: "var(--ink)",
                textDecoration: "none",
              }}
            >
              Go to {p.name}'s site ↗
            </a>
          </div>
        ))}
      </div>

      <h3 style={{ marginTop: 30 }}>Accounting</h3>
      <p style={{ color: "var(--muted)" }}>
        Your books live in an accounting program. Ridgefront Accounting — made by the same team as WorkTeams —
        is a real choice below; and the other well-known programs are listed under it,
        honestly marked as not connected.
      </p>
      <section className="panel" style={{ padding: 24 }}>
        <p className="eyebrow">RIDGEFRONT ACCOUNTING</p>
        <p style={{ ...statusBadge }}>Companion app — enrollment coming soon</p>
        <p>
          Keep estimates, customer invoices, payment tracking and job costs in WorkTeams.
          Use Ridgefront Accounting for formal bookkeeping, income and expenses,
          reconciliation, financial reports and year-end records. WorkTeams has a payment
          handoff for companies with a verified Accounting connection. Open Accounting
          to manage your books; a link alone does not connect your company or move records.
        </p>
        <p>
          Add Accounting as a separate companion subscription, monthly or yearly
          where offered. New enrollment is coming soon; existing authorized accounts
          can still sign in.
        </p>
        <a href="https://ridgefrontaccounting.com" target="_blank" rel="noopener noreferrer" style={primaryLink}>
          Open Ridgefront Accounting ↗
        </a>
      </section>

      <h3 style={{ marginTop: 30 }}>Other accounting programs — not connected</h3>
      <p style={{ color: "var(--muted)" }}>
        None of the programs in this section is connected to WorkTeams, and nothing
        syncs to or from any of them yet. Their buttons open each program's own site.
      </p>
      <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
        {ACCOUNTING_PROGRAMS.map((p) => (
          <div className="portal-card" key={p.name} style={{ minHeight: 0, padding: 22 }}>
            <span className="card-kicker">{p.name}</span>
            <p style={{ ...statusBadge }}>⚪ Not connected — external link</p>
            <p style={{ marginTop: 8 }}>{p.blurb}</p>
            <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
              There is no connection between WorkTeams and {p.name}: no sign-in is saved
              here, no credentials are entered here, and no data syncs either way. The
              button below just opens {p.name}'s own website.
            </p>
            <a
              href={p.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                display: "inline-block",
                marginTop: 10,
                padding: "10px 20px",
                borderRadius: 999,
                border: "1px solid var(--line)",
                background: "#fff",
                fontWeight: 800,
                color: "var(--ink)",
                textDecoration: "none",
              }}
            >
              Go to {p.name}'s site ↗
            </a>
          </div>
        ))}
      </div>

      <h3 style={{ marginTop: 30 }}>Also from Ridgefront</h3>
      <div className="portal-grid" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))" }}>
        <div className="portal-card" style={{ minHeight: 0, padding: 22 }}>
          <span className="card-kicker">Ridgefront Office</span>
          <p style={{ ...statusBadge }}>Companion app — enrollment coming soon</p>
          <p style={{ marginTop: 8 }}>
            A separate place for documents, spreadsheets, presentations and office
            work. Keep your WorkTeams operational records here.
          </p>
          <p style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            Add Office as a separate companion subscription, monthly or yearly where
            offered, for documents, spreadsheets, and office work. Existing authorized
            accounts can sign in. New enrollment is coming soon. Opening Office does
            not connect your company or transfer records.
          </p>
          <a href="https://ridgefrontoffice.com" target="_blank" rel="noopener noreferrer" style={primaryLink}>
            Open Ridgefront Office ↗
          </a>
        </div>
      </div>
    </div>
  );
}

const statusBadge = {
  display: "inline-block",
  marginTop: 10,
  fontSize: "0.85rem",
  fontWeight: 800,
  background: "#f1f3f4",
  color: "var(--muted)",
  borderRadius: 999,
  padding: "4px 12px",
};

const primaryLink = {
  display: "inline-block",
  padding: "12px 22px",
  borderRadius: 999,
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  textDecoration: "none",
};
