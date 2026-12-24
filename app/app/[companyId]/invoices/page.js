"use client";

import FieldPractice from "../../../../components/FieldPractice";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { getUser } from "../../../../lib/session";
import { chicagoToday } from "../../../../lib/dates";
import SendToBooksButton from "../../../../components/SendToBooksButton";
import { readSupplyRows as readVerifiedRows } from "../../../../lib/supply-register-read.mjs";
import { readInvoiceLocations } from "../../../../lib/invoice-location-read.mjs";
import { invoiceCents, formatInvoiceCents, sumInvoiceCents, invoiceBalanceCents, invoiceRegisterVerified, validInvoiceDate } from "../../../../lib/invoice-read-evidence.mjs";

const STATUS_LABELS = {
  draft: "Draft",
  issued: "Issued",
  paid: "Paid",
  void: "Void",
};

function money(n) {
  return moneyCents(invoiceCents(n));
}
function moneyCents(cents) {
  return `$${formatInvoiceCents(cents)}`;
}

// All derived amounts in this register are integer cents.
function balanceOf(inv) {
  return invoiceBalanceCents(inv);
}

// Whole days a due date is past the given today (both "YYYY-MM-DD").
// Noon-UTC parsing keeps the count free of timezone/DST drift.
function daysPastDue(dueDate, today) {
  if (!validInvoiceDate(dueDate) || !validInvoiceDate(today)) throw new Error("Unverified invoice date");
  const due = Date.parse(`${dueDate}T12:00:00Z`);
  const now = Date.parse(`${today}T12:00:00Z`);
  if (!Number.isFinite(due) || !Number.isFinite(now)) throw new Error("Unverified invoice date");
  return Math.max(0, Math.round((now - due) / 86400000));
}

// CSV cell quoting that also neutralises spreadsheet formula injection:
// a leading =, +, @ or - is prefixed so a client name typed on an
// invoice can never become a formula when the file is opened.
function csvCell(value) {
  const raw = String(value ?? "");
  const safe = /^[\s]*[=+@\-]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

// Only an explicit missing invoices relation is a setup-state error.
// A network error, permissions denial or incomplete read is not a missing migration.
function missingInvoiceRegister(error) {
  return !!error && ["42P01", "PGRST205"].includes(error.code) &&
    /\binvoices\b/i.test(error.message || "");
}

export default function InvoicesPage() {
  const { company, member, loading } = useCompany();
  const key = JSON.stringify([company?.id, member?.user_id, member?.role, loading]);
  return <InvoicesContent key={key} />;
}
function InvoicesContent() {
  const { company, member, loading } = useCompany();
  const router = useRouter();
  const [invoices, setInvoices] = useState([]);
  const [locations, setLocations] = useState([]);
  const [readState, setReadState] = useState("loading");
  const [locationsUnavailable, setLocationsUnavailable] = useState(false);
  const readVersion = useRef(0);
  const activeCompany = useRef(null);
  const [verifiedCompanyId, setVerifiedCompanyId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [form, setForm] = useState({
    location_id: "",
    client_name: "",
    client_contact: "",
    issue_date: "",
    due_date: "",
    tax_rate: "",
    notes: "",
  });

  const isManager = member && (member.role === "owner" || member.role === "admin");

  useEffect(() => {
    if (company?.timezone) {
      setForm((f) => ({ ...f, issue_date: f.issue_date || chicagoToday(company.timezone) }));
    }
  }, [company?.timezone]);

  async function load() {
    if (!isManager || !company?.id || activeCompany.current !== company.id) return;
    const requestedCompanyId = company.id;
    const current = ++readVersion.current;
    setReadState("loading");
    setVerifiedCompanyId(null);
    setLocationsUnavailable(false);
    const sb = supabase();
    const [invoiceResult, locationResult] = await Promise.all([
      readVerifiedRows(() => sb.from("invoices")
        .select("id, company_id, invoice_number, location_id, client_name, issue_date, due_date, status, total, amount_paid", { count: "exact" })
        .eq("company_id", company.id)
        .order("created_at", { ascending: false }).order("id")),
      readInvoiceLocations(sb, company.id),
    ]);
    if (current !== readVersion.current || activeCompany.current !== requestedCompanyId) return;
    setVerifiedCompanyId(requestedCompanyId);
    if (invoiceResult.error || !invoiceRegisterVerified(invoiceResult.data) || invoiceResult.data.some(r => r.company_id !== requestedCompanyId)) {
      setInvoices([]);
      setLocations([]);
      setReadState(missingInvoiceRegister(invoiceResult.error) ? "unavailable" : "failed");
      return;
    }
    setInvoices(invoiceResult.data);
    const sitesAvailable = !locationResult.error && Array.isArray(locationResult.data);
    setLocations(sitesAvailable ? locationResult.data : []);
    setLocationsUnavailable(!sitesAvailable);
    // Manual entry remains available. Never leave a previously selected site
    // id hidden in the form if the refreshed location list cannot verify it.
    const siteIds = new Set(sitesAvailable ? locationResult.data.map(r => r.id) : []);
    setForm(f => f.location_id && !siteIds.has(f.location_id) ? { ...f, location_id: "" } : f);
    setReadState("ready");
  }

  useEffect(() => {
    setForm({ location_id: "", client_name: "", client_contact: "", issue_date: company?.timezone ? chicagoToday(company.timezone) : "", due_date: "", tax_rate: "", notes: "" });
    setQuery("");
    setStatusFilter("all");
    setError("");
  }, [company?.id]);

  useEffect(() => {
    activeCompany.current = company?.id ?? null;
    if (!loading && company && member && isManager) load();
    return () => { activeCompany.current = null; readVersion.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company, member]);

  function pickLocation(locationId) {
    const loc = locations.find((l) => l.id === locationId);
    setForm((f) => ({
      ...f,
      location_id: locationId,
      client_name: loc ? loc.client_name || loc.name || "" : f.client_name,
      client_contact: loc ? loc.client_phone || "" : f.client_contact,
    }));
  }

  async function createInvoice(e) {
    e.preventDefault();
    setError("");
    if (readState !== "ready" || verifiedCompanyId !== company.id) return;
    if (!isManager || (form.location_id && !locations.some(l => l.id === form.location_id))) {
      setError("Choose a verified client location or type the client details manually.");
      return;
    }
    if (!form.client_name.trim()) {
      setError("Give the invoice a client name (pick a location or type one).");
      return;
    }
    const tax = form.tax_rate === "" ? 0 : Number(form.tax_rate);
    if (Number.isNaN(tax) || tax < 0 || tax > 100) {
      setError("Tax rate must be between 0 and 100 (percent).");
      return;
    }
    setSaving(true);
    const user = await getUser();
    const sb = supabase();
    const { data, error: insError } = await sb
      .from("invoices")
      .insert({
        company_id: company.id,
        location_id: form.location_id || null,
        client_name: form.client_name.trim(),
        client_contact: form.client_contact.trim(),
        issue_date: form.issue_date || chicagoToday(company?.timezone),
        due_date: form.due_date || null,
        tax_rate: tax,
        notes: form.notes.trim(),
        created_by: user?.id || null,
      })
      .select("id")
      .single();
    setSaving(false);
    if (insError) {
      setError("Could not create the invoice. " + (insError.message || ""));
      return;
    }
    router.push(`/app/${company.id}/invoices/${data.id}`);
  }

  if (loading || !company) return <p>Loading…</p>;

  if (!isManager) {
    return (
      <div>
        <p className="eyebrow">INVOICES</p>
        <h2 style={{ fontSize: "1.8rem" }}>Invoices</h2>
        <section className="panel" style={{ padding: 20, margin: "16px 0" }}>
          <p style={{ color: "var(--muted)", margin: 0 }}>
            Invoices are a financial record — owners and managers only.
          </p>
        </section>
      </div>
    );
  }

  if (verifiedCompanyId && verifiedCompanyId !== company.id) return <p role="status">Checking invoice records…</p>;

  const open = invoices.filter((i) => i.status === "issued");
  const outstanding = sumInvoiceCents(open, balanceOf);
  const overdue = open.filter((i) => balanceOf(i) > 0 && i.due_date && i.due_date < chicagoToday(company?.timezone)).length;

  const today = chicagoToday(company?.timezone);
  const q = query.trim().toLowerCase();
  const visible = invoices.filter((inv) => {
    if (statusFilter === "overdue") {
      if (!(inv.status === "issued" && inv.due_date && inv.due_date < today && balanceOf(inv) > 0)) return false;
    } else if (statusFilter === "partial") {
      if (!(inv.status === "issued" && invoiceCents(inv.amount_paid) > 0 && balanceOf(inv) > 0)) return false;
    } else if (statusFilter !== "all" && inv.status !== statusFilter) {
      return false;
    }
    if (!q) return true;
    return (
      String(inv.invoice_number ?? "").includes(q) ||
      (inv.client_name || "").toLowerCase().includes(q) ||
      (STATUS_LABELS[inv.status] || inv.status || "").toLowerCase().includes(q)
    );
  });

  // Summary over the invoices currently shown (the filtered set), from
  // the same stored fields the cards display.
  const shownTotal = sumInvoiceCents(visible, i => invoiceCents(i.total));
  const shownPaid = sumInvoiceCents(visible, i => invoiceCents(i.amount_paid));
  const shownOutstanding = sumInvoiceCents(visible.filter(i => i.status === "issued"), balanceOf);
  const countByStatus = (st) => visible.filter((i) => i.status === st).length;

  // Aging of every open (issued) balance, whether or not the list
  // filter currently shows it. Buckets follow the standard AR aging
  // shape — current, then 30-day steps past the due date — and their
  // balances add up to the Outstanding figure above.
  const agingBuckets = [
    { key: "current", label: "Current (not yet due)", count: 0, balance: 0 },
    { key: "d1-30", label: "1–30 days overdue", count: 0, balance: 0 },
    { key: "d31-60", label: "31–60 days overdue", count: 0, balance: 0 },
    { key: "d61-90", label: "61–90 days overdue", count: 0, balance: 0 },
    { key: "d90+", label: "90+ days overdue", count: 0, balance: 0 },
  ];
  let noDueDateCount = 0;
  let noDueDateBalance = 0;
  for (const inv of open) {
    const bal = balanceOf(inv);
    if (bal <= 0) continue;
    if (!inv.due_date) {
      noDueDateCount += 1;
      noDueDateBalance += bal;
      agingBuckets[0].count += 1;
      agingBuckets[0].balance += bal;
      continue;
    }
    const days = daysPastDue(inv.due_date, today);
    if (days <= 0) {
      agingBuckets[0].count += 1;
      agingBuckets[0].balance += bal;
    } else if (days <= 30) {
      agingBuckets[1].count += 1;
      agingBuckets[1].balance += bal;
    } else if (days <= 60) {
      agingBuckets[2].count += 1;
      agingBuckets[2].balance += bal;
    } else if (days <= 90) {
      agingBuckets[3].count += 1;
      agingBuckets[3].balance += bal;
    } else {
      agingBuckets[4].count += 1;
      agingBuckets[4].balance += bal;
    }
  }

  function exportCsv() {
    const header = ["Invoice number", "Client", "Status", "Issue date", "Due date", "Recorded invoice amount (all statuses)", "Recorded payments (all statuses)", "Outstanding (issued only)"];
    const rows = visible.map((inv) => [
      inv.invoice_number ?? "",
      inv.client_name || "",
      STATUS_LABELS[inv.status] || inv.status || "",
      inv.issue_date || "",
      inv.due_date || "",
      formatInvoiceCents(invoiceCents(inv.total)),
      formatInvoiceCents(invoiceCents(inv.amount_paid)),
      formatInvoiceCents(inv.status === "issued" ? balanceOf(inv) : 0),
    ]);
    rows.push(["", "", "", "", "Recorded totals (all shown statuses); outstanding is issued only", formatInvoiceCents(shownTotal), formatInvoiceCents(shownPaid), formatInvoiceCents(shownOutstanding)]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "workteams-invoices.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <p className="eyebrow">INVOICES</p>
      <h2 style={{ fontSize: "1.8rem" }}>Customer invoices</h2>
      <p style={{ color: "var(--muted)" }}>
        Bill a client, record what they pay, and keep the balance straight. Drafts can be
        corrected; once an invoice is issued, fix mistakes by voiding it (with a reason) and
        issuing a new one — issued invoices are never edited or deleted.
      </p>

      <SendToBooksButton companyId={company.id} />
      <FieldPractice initial="invoice" />

      {readState !== "ready" ? (
        <section className="panel" style={{ padding: 20, margin: "16px 0" }}>
          {readState === "loading" ? <p role="status">Checking invoice records…</p> : <>
            <p role="alert">{readState === "unavailable"
              ? "Invoicing turns on with the latest WorkTeams update. Totals and new invoice controls are unavailable until it is installed."
              : "Invoice records could not be verified. Totals and new invoice controls are unavailable until the records load correctly."}</p>
            <button type="button" onClick={load}>Retry invoice records</button>
          </>}
        </section>
      ) : (
        <>
          <section className="panel" style={{ padding: 20, margin: "16px 0" }}>
            <h3 style={{ marginTop: 0 }}>New invoice</h3>
            {locationsUnavailable && <p role="status">Client locations could not be verified. Enter the client details manually, or retry the location list before choosing a site. <button type="button" onClick={load}>Retry</button></p>}
            <form onSubmit={createInvoice} style={{ display: "grid", gap: 10 }}>
              <label style={labelStyle}>
                Client location (optional)
                <select
                  value={form.location_id}
                  onChange={(e) => pickLocation(e.target.value)}
                  style={input}
                >
                  <option value="">— Type a client below —</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                      {l.client_name ? ` (${l.client_name})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <label style={{ ...labelStyle, flex: "2 1 220px" }}>
                  Client name
                  <input
                    value={form.client_name}
                    onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                    style={input}
                    placeholder="Who is being billed"
                  />
                </label>
                <label style={{ ...labelStyle, flex: "1 1 160px" }}>
                  Client contact (phone or email)
                  <input
                    value={form.client_contact}
                    onChange={(e) => setForm({ ...form, client_contact: e.target.value })}
                    style={input}
                  />
                </label>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <label style={{ ...labelStyle, flex: "1 1 140px" }}>
                  Issue date
                  <input
                    type="date"
                    value={form.issue_date}
                    onChange={(e) => setForm({ ...form, issue_date: e.target.value })}
                    style={input}
                  />
                </label>
                <label style={{ ...labelStyle, flex: "1 1 140px" }}>
                  Due date
                  <input
                    type="date"
                    value={form.due_date}
                    onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                    style={input}
                  />
                </label>
                <label style={{ ...labelStyle, flex: "1 1 120px" }}>
                  Tax rate %
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.001"
                    value={form.tax_rate}
                    onChange={(e) => setForm({ ...form, tax_rate: e.target.value })}
                    style={input}
                    placeholder="0"
                  />
                </label>
              </div>
              <label style={labelStyle}>
                Notes
                <input
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  style={input}
                  placeholder="Shown on the invoice record"
                />
              </label>
              {error && <p style={{ color: "#9b2d15", fontWeight: 700, margin: 0 }}>{error}</p>}
              <div>
                <button type="submit" disabled={saving} style={button}>
                  {saving ? "Creating…" : "Create draft invoice"}
                </button>
              </div>
            </form>
          </section>

          {invoices.length > 0 && (
            <p style={{ fontWeight: 800 }}>
              Outstanding: {moneyCents(outstanding)}
              {overdue > 0 && (
                <span style={{ color: "#9b2d15" }}> • {overdue} overdue</span>
              )}
            </p>
          )}

          {invoices.length > 0 && (
            <>
              <section className="panel" style={{ padding: 20, margin: "16px 0" }}>
                <h3 style={{ marginTop: 0 }}>Find an invoice</h3>
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <label style={{ ...labelStyle, flex: "2 1 220px" }}>
                    Search invoices
                    <input
                      type="search"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      style={input}
                      placeholder="Client name or invoice number"
                    />
                  </label>
                  <label style={{ ...labelStyle, flex: "1 1 180px" }}>
                    Status
                    <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={input}>
                      <option value="all">All statuses</option>
                      <option value="draft">Draft</option>
                      <option value="issued">Issued</option>
                      <option value="paid">Paid</option>
                      <option value="void">Void</option>
                      <option value="overdue">Overdue</option>
                      <option value="partial">Partially paid</option>
                    </select>
                  </label>
                </div>
                <p style={{ color: "var(--muted)", marginBottom: 0 }}>
                  Showing {visible.length} of {invoices.length} invoices.
                </p>
              </section>

              <section className="panel" style={{ padding: 20, margin: "16px 0" }}>
                <h3 style={{ marginTop: 0 }}>Invoice summary</h3>
                <p style={{ margin: "4px 0" }}>
                  Draft: {countByStatus("draft")} • Issued: {countByStatus("issued")} • Paid: {countByStatus("paid")} • Void: {countByStatus("void")}
                </p>
                <p style={{ margin: "4px 0" }}>
                  Recorded invoice amounts (all shown statuses, including drafts and voids): {moneyCents(shownTotal)} • Recorded payments (all shown statuses, not net receipts): {moneyCents(shownPaid)} • Still outstanding on issued invoices shown: {moneyCents(shownOutstanding)}
                </p>
                <div>
                  <button type="button" onClick={exportCsv} disabled={visible.length === 0} style={button}>
                    Download CSV of the invoices shown
                  </button>
                </div>
              </section>

              <section className="panel" style={{ padding: 20, margin: "16px 0" }}>
                <h3 style={{ marginTop: 0 }}>Aging of open balances</h3>
                <p style={{ color: "var(--muted)", marginTop: 0 }}>
                  Every issued invoice with a balance, grouped by how long it has been past its due date.
                </p>
                {agingBuckets.map((b) => (
                  <p key={b.key} style={{ margin: "4px 0" }}>
                    {b.label}: {b.count} invoice{b.count === 1 ? "" : "s"} • {moneyCents(b.balance)}
                  </p>
                ))}
                {noDueDateCount > 0 && (
                  <p style={{ margin: "4px 0" }}>
                    Of the current balance, {noDueDateCount} invoice{noDueDateCount === 1 ? " has" : "s have"} no due date ({moneyCents(noDueDateBalance)}).
                  </p>
                )}
              </section>
            </>
          )}

          <div style={{ display: "grid", gap: 8 }}>
            {invoices.length === 0 && (
              <p style={{ color: "var(--muted)" }}>No invoices yet. Create the first draft above.</p>
            )}
            {invoices.length > 0 && visible.length === 0 && (
              <p style={{ color: "var(--muted)" }}>No invoices match your search or status. Clear the search or pick a different status to see the rest.</p>
            )}
            {visible.map((inv) => {
              const balance = balanceOf(inv);
              const isOverdue =
                inv.status === "issued" && balance > 0 && inv.due_date && inv.due_date < chicagoToday(company?.timezone);
              const daysLate = isOverdue ? daysPastDue(inv.due_date, today) : 0;
              return (
                <Link
                  key={inv.id}
                  href={`/app/${company.id}/invoices/${inv.id}`}
                  className="portal-card"
                  style={{ minHeight: 0, padding: "14px 18px", textDecoration: "none", color: "inherit", display: "block" }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <strong style={{ flex: 1 }}>
                      #{inv.invoice_number} — {inv.client_name || "Unnamed client"}
                    </strong>
                    <span style={badge(inv.status)}>{STATUS_LABELS[inv.status] || inv.status}</span>
                    <span style={{ fontWeight: 800, fontSize: "1.1rem" }}>{money(inv.total)}</span>
                  </div>
                  <div style={{ fontSize: "0.88rem", color: "var(--muted)", marginTop: 4 }}>
                    Issued {inv.issue_date || "—"}
                    {inv.due_date && <> • Due {inv.due_date}</>}
                    {inv.status === "issued" && (
                      <> • Balance {moneyCents(balance)}{isOverdue && <span style={{ color: "#9b2d15", fontWeight: 700 }}> • Overdue ({daysLate} day{daysLate === 1 ? "" : "s"})</span>}</>
                    )}
                    {inv.status === "paid" && <> • Paid in full</>}
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function badge(status) {
  const colors = {
    draft: { background: "#e8ecf9", color: "#243b96" },
    issued: { background: "#fdf3d7", color: "#7a5b00" },
    paid: { background: "#e2f4e5", color: "#1c6b32" },
    void: { background: "#f6e3de", color: "#9b2d15" },
  };
  return {
    ...(colors[status] || colors.draft),
    borderRadius: 999,
    padding: "3px 10px",
    fontSize: "0.8rem",
    fontWeight: 800,
  };
}

const labelStyle = { fontSize: "0.9rem", fontWeight: 700, display: "block" };

const input = {
  display: "block",
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  borderRadius: 12,
  border: "1px solid var(--line)",
  fontSize: "1rem",
  marginTop: 6,
};

const button = {
  padding: "11px 22px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer",
};
