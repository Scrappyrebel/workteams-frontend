"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { useClockedIn } from "../../../../lib/use-clocked-in";
import { canUseWithRole } from "../../../../lib/tiers";
import { resolveEntryPayRate, MEMBER_PAY_RATE_COLUMNS } from "../../../../lib/pay-rate";
import { chicagoToday, chicagoDaysAgo } from "../../../../lib/dates";
import { readSupplyRows as readVerifiedRows } from "../../../../lib/supply-register-read.mjs";

const RANGES = [
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
  { key: "all", label: "All time", days: null },
];

const emptyEntry = (tz) => ({ location_id: "", amount: "", description: "", entry_date: chicagoToday(tz) });

function verifiedNumber(v) {
  if (typeof v !== "number" && (typeof v !== "string" || !/^-?\d+(?:\.\d+)?$/.test(v))) {
    throw new Error("Unverified numeric field");
  }
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER / 100) throw new Error("Unverified numeric field");
  return n;
}

function csvCell(v) {
  const raw = String(v ?? "");
  const s = typeof v === "number" || /^-?\d+(?:\.\d+)?$/.test(raw)
    ? raw : /^[\s\u0000-\u001f]*[=+\-@]|^[\t\r\n]/.test(raw) ? "'" + raw : raw;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

function downloadCsv(filename, lines) {
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ProfitabilityPage() {
  const { company, member, loading } = useCompany();
  const { clockedIn, checking } = useClockedIn(true);
  const [locations, setLocations] = useState([]);
  const [rows, setRows] = useState([]);
  const [range, setRange] = useState("90");
  const [computing, setComputing] = useState(false);
  const [reportScope, setReportScope] = useState(null);
  const [reportError, setReportError] = useState(null);
  const readVersion = useRef(0);
  const activeScope = useRef(null);
  const [revForm, setRevForm] = useState(() => emptyEntry());
  const [expForm, setExpForm] = useState(() => emptyEntry());
  const [saving, setSaving] = useState(false);
  // Manual entry lists. Verified void metadata is required before totals
  // or editable rows can be shown; a failed read cannot revive voided money.
  const [revEntries, setRevEntries] = useState([]);
  const [expEntries, setExpEntries] = useState([]);
  const [auditReady, setAuditReady] = useState(false);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  // Invoiced revenue (migration 061 invoices). Issued invoices are a
  // SEPARATE figure from the Revenue total on this page: an invoice can
  // bill work already counted in an accepted bid, so the two are shown
  // side by side and never added together.
  const [invRows, setInvRows] = useState([]);
  const [invList, setInvList] = useState([]);
  // Void confirm panel (replaces the old browser-prompt void flow): holds
  // the entry being voided plus the typed reason and any error. Nothing
  // is written until the panel's Void button is pressed.
  const [voiding, setVoiding] = useState(null);
  // Company-local date default once the company's timezone is known.
  useEffect(() => {
    if (company?.timezone) {
      const d = chicagoToday(company.timezone);
      setRevForm((f) => ({ ...f, entry_date: f.entry_date || d }));
      setExpForm((f) => ({ ...f, entry_date: f.entry_date || d }));
    }
  }, [company?.timezone]);

  const isManager = member && (member.role === "owner" || member.role === "admin");
  const allowed = canUseWithRole(company?.effectiveTier || company?.tier, "profitability", member?.role);

  // Scope includes the viewer and range, not just company: stale reports must
  // not render after a switch, role/access change, or delayed earlier request.
  const reportAllowed = !loading && !checking && !!company && allowed && isManager &&
    (member.role === "owner" || clockedIn);
  const scopeKey = reportAllowed && member.user_id
    ? JSON.stringify([company.id, member.user_id, member.role, company.timezone, range]) : null;
  if (activeScope.current?.key !== scopeKey) activeScope.current = scopeKey ? { key: scopeKey } : null;
  const scope = activeScope.current;

  async function compute() {
    if (!scope || activeScope.current !== scope) return;
    const version = ++readVersion.current;
    const current = () => version === readVersion.current && activeScope.current === scope;
    setComputing(true);
    setReportError(null);
    setReportScope(null);
    async function required(query, companyScoped = true) {
      const result = await readVerifiedRows(query);
      if (result.error || !Array.isArray(result.data) ||
          (companyScoped && result.data.some(r => r.company_id !== company.id))) {
        throw new Error("Profitability read unavailable");
      }
      return result.data;
    }
    try {
      const sb = supabase();
      const sel = RANGES.find((r) => r.key === range);
      const since = sel.days ? chicagoDaysAgo(sel.days, company?.timezone) : null;
      const locList = await required(() => sb.from("locations")
        .select("id, name, company_id", { count: "exact" }).eq("company_id", company.id).order("name").order("id"));
      const knownLocations = new Set(locList.map(l => l.id));
      const checkLocation = row => {
        if (row.location_id != null && !knownLocations.has(row.location_id)) throw new Error("Unverified location");
      };

      // Accepted bid totals per location (pricing-mode aware).
      const bids = await required(() => sb.from("bids")
        .select("id, company_id, location_id, pricing_mode, hours, hourly_rate, square_footage, rate_per_sqft", { count: "exact" })
        .eq("company_id", company.id)
        .eq("status", "accepted").order("id"));
      const bidLoc = Object.create(null);
      const lineIds = [];
      let bidTotals = Object.create(null);
      // Money with no location is never dropped: it collects in an explicit
      // "No location" bucket (with counts) that is rendered as its own row
      // and included in the page totals.
      let unallocBidRevenue = 0;
      let unallocBidCount = 0;
      const unallocLineBidIds = new Set();
      for (const b of bids) {
        checkLocation(b);
        bidLoc[b.id] = b.location_id;
        const mode = b.pricing_mode || "line_items";
        if (mode === "line_items") {
          lineIds.push(b.id);
          if (!b.location_id) {
            unallocLineBidIds.add(b.id);
            unallocBidCount += 1;
          }
          continue;
        }
        const lid = b.location_id;
        if (!["hourly", "sqft"].includes(mode)) throw new Error("Unverified bid pricing");
        const amt = verifiedNumber(mode === "hourly"
            ? verifiedNumber(b.hours) * verifiedNumber(b.hourly_rate)
            : verifiedNumber(b.square_footage) * verifiedNumber(b.rate_per_sqft));
        if (!lid) {
          unallocBidRevenue += amt;
          unallocBidCount += 1;
          continue;
        }
        bidTotals[lid] = (bidTotals[lid] || 0) + amt;
      }
      const itemIds = new Set();
      for (let offset = 0; offset < lineIds.length; offset += 50) {
        const batch = lineIds.slice(offset, offset + 50);
        const requested = new Set(batch);
        const items = await required(() => sb.from("bid_items")
          .select("id, bid_id, quantity, unit_price", { count: "exact" })
          .in("bid_id", batch).order("id"), false);
        for (const it of items) {
          if (!requested.has(it.bid_id) || itemIds.has(it.id)) throw new Error("Unverified bid item");
          itemIds.add(it.id);
          const lid = bidLoc[it.bid_id];
          const amt = verifiedNumber(verifiedNumber(it.quantity) * verifiedNumber(it.unit_price));
          if (!lid) {
            if (unallocLineBidIds.has(it.bid_id)) unallocBidRevenue += amt;
            continue;
          }
          bidTotals[lid] = (bidTotals[lid] || 0) + amt;
        }
      }

      // Read financial entries with their void metadata in the same complete
      // query. Failed audit reads must never turn voided rows back into money.
      function entryQuery(table) {
        let q = sb.from(table)
          .select("id, company_id, location_id, amount, description, entry_date, created_at, voided_at, voided_by, void_reason", { count: "exact" })
          .eq("company_id", company.id).order("entry_date", { ascending: false }).order("id");
        if (since) q = q.gte("entry_date", since);
        return q;
      }
      const revs = await required(() => entryQuery("revenue_entries"));
      const exps = await required(() => entryQuery("expense_entries"));
      const withAudit = (list, kind) => list.map(e => {
        if (!Object.hasOwn(e, "voided_at") || !Object.hasOwn(e, "void_reason")) throw new Error("Unverified audit fields");
        checkLocation(e);
        return { ...e, kind };
      });
      const revList = withAudit(revs, "rev");
      const expList = withAudit(exps, "exp");

      let revTotals = Object.create(null);
      let unallocRev = 0;
      let unallocRevCount = 0;
      for (const r of revList) {
        if (r.voided_at) continue;
        if (!r.location_id) {
          unallocRev += verifiedNumber(r.amount);
          unallocRevCount += 1;
          continue;
        }
        revTotals[r.location_id] = (revTotals[r.location_id] || 0) + verifiedNumber(r.amount);
      }

      let expTotals = Object.create(null);
      let unallocExp = 0;
      let unallocExpCount = 0;
      for (const e of expList) {
        if (e.voided_at) continue;
        if (!e.location_id) {
          unallocExp += verifiedNumber(e.amount);
          unallocExpCount += 1;
          continue;
        }
        expTotals[e.location_id] = (expTotals[e.location_id] || 0) + verifiedNumber(e.amount);
      }

      // Labor cost: closed time entries × each entry's effective pay rate.
      // The rate MUST come from the shared chain in lib/pay-rate — the same
      // resolution the Payroll report uses (clock-in snapshot → per-hat dual
      // rate → legacy hourly_rate). This page previously read only the legacy
      // hourly_rate column, which the dual-rate Team editor no longer
      // maintains, so labor priced at $0/stale and profit was overstated.
      const entries = await required(() => {
        let timeQ = sb.from("time_entries")
          .select("id, company_id, location_id, clock_in, clock_out, member_id, clock_in_role, pay_rate_applied", { count: "exact" })
          .eq("company_id", company.id).not("clock_out", "is", null).order("id");
        if (since) timeQ = timeQ.gte("clock_in", since + "T00:00:00");
        return timeQ;
      });
      // Same read-only pay source and shared rate resolver; no payroll logic
      // or time records are changed. Alias the unique member key for pagination.
      const pay = await required(() => sb.from("member_pay")
        .select(`id:member_id, company_id, ${MEMBER_PAY_RATE_COLUMNS}`, { count: "exact" })
        .eq("company_id", company.id).order("member_id"));
      const payByMember = Object.create(null);
      for (const p of pay) {
        if (!p.member_id || p.id !== p.member_id || payByMember[p.member_id]) throw new Error("Unverified rate row");
        payByMember[p.member_id] = p;
      }
      let laborTotals = Object.create(null);
      let unallocLabor = 0;
      let unallocLaborCount = 0;
      for (const e of entries) {
        checkLocation(e);
        const hours = (new Date(e.clock_out) - new Date(e.clock_in)) / 3600000;
        if (!e.clock_in || !e.clock_out || !Number.isFinite(hours) || hours < 0) throw new Error("Unverified labor interval");
        if (hours === 0) continue;
        const payRow = payByMember[e.member_id];
        const rawRate = e.pay_rate_applied ??
          payRow?.[e.clock_in_role === "manager" ? "manager_hourly_rate" : "cleaner_hourly_rate"] ??
          payRow?.hourly_rate;
        // An explicitly recorded zero is valid. No recorded rate is unknown
        // in this report (the shared payroll calculation itself is untouched).
        if (verifiedNumber(rawRate) < 0) throw new Error("Unverified rate");
        const cost = verifiedNumber(hours * resolveEntryPayRate(e, payRow));
        if (!e.location_id) {
          // Manager-stamped shifts carry no location. Their labor is real
          // cost: count it in the No location bucket, never drop it.
          unallocLabor += cost;
          unallocLaborCount += 1;
          continue;
        }
        laborTotals[e.location_id] = (laborTotals[e.location_id] || 0) + cost;
      }

      const out = locList.map((l) => {
        const revenue = (bidTotals[l.id] || 0) + (revTotals[l.id] || 0);
        const labor = laborTotals[l.id] || 0;
        const expenses = expTotals[l.id] || 0;
        const cost = labor + expenses;
        const profit = revenue - cost;
        return { id: l.id, name: l.name, revenue, labor, expenses, cost, profit };
      });
      if (unallocBidCount > 0 || unallocRevCount > 0 || unallocExpCount > 0 || unallocLaborCount > 0) {
        const revenue = unallocBidRevenue + unallocRev;
        const cost = unallocLabor + unallocExp;
        out.push({
          id: "__unallocated",
          name: "No location",
          revenue,
          labor: unallocLabor,
          expenses: unallocExp,
          cost,
          profit: revenue - cost,
          unallocated: {
            bids: unallocBidCount,
            revEntries: unallocRevCount,
            expEntries: unallocExpCount,
            shifts: unallocLaborCount,
          },
        });
      }
      // Issued invoices in this range (migration 061; "issued" in the
      // sense of migration 077: status issued or paid -- drafts are not
      // billed yet and voided invoices are excluded entirely). The cohort
      // is by issue_date, the same basis Money by Location uses. Paid is
      // the ledger-derived amount_paid on those same invoices, so
      // Still owed = Invoiced - Paid holds per location and in total.
      const invs = await required(() => {
        let invQ = sb.from("invoices")
          .select("id, company_id, invoice_number, location_id, client_name, issue_date, status, total, amount_paid", { count: "exact" })
          .eq("company_id", company.id)
          .in("status", ["issued", "paid"])
          .order("issue_date", { ascending: false }).order("id");
        if (since) invQ = invQ.gte("issue_date", since);
        return invQ;
      });
      const byLoc = Object.create(null);
      let unInv = null;
      for (const inv of invs) {
        checkLocation(inv);
        const bucket = inv.location_id
          ? (byLoc[inv.location_id] = byLoc[inv.location_id] || { invoiced: 0, paid: 0, count: 0 })
          : (unInv = unInv || { invoiced: 0, paid: 0, count: 0 });
        bucket.invoiced += verifiedNumber(inv.total);
        bucket.paid += verifiedNumber(inv.amount_paid);
        bucket.count += 1;
      }
      const irows = locList
        .filter((l) => byLoc[l.id])
        .map((l) => ({ id: l.id, name: l.name, ...byLoc[l.id] }));
      if (unInv) irows.push({ id: "__unallocated", name: "No location", ...unInv });
      for (const key of ["revenue", "labor", "expenses", "cost", "profit"]) {
        verifiedNumber(out.reduce((n,r) => n + verifiedNumber(r[key]), 0));
      }
      for (const key of ["invoiced", "paid"]) {
        verifiedNumber(irows.reduce((n,r) => n + verifiedNumber(r[key]), 0));
      }
      // Publish the whole report atomically only after all evidence is complete.
      if (!current()) return;
      setLocations(locList);
      setRevEntries(revList);
      setExpEntries(expList);
      setAuditReady(true);
      setInvList(invs);
      setInvRows(irows);
      setRows(out);
      setReportScope(scope);
    } catch {
      if (!current()) return;
      setReportError(scope);
      setReportScope(null);
      setAuditReady(false);
    } finally {
      if (current()) setComputing(false);
    }
  }

  useEffect(() => {
    if (scope) compute();
    return () => { readVersion.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  // Never carry a draft correction or void target to another viewer/company.
  useEffect(() => {
    setEditing(null);
    setVoiding(null);
    setRevForm(emptyEntry(company?.timezone));
    setExpForm(emptyEntry(company?.timezone));
  }, [company?.id, member?.user_id]);
  const reportReady = scope !== null && reportScope === scope && !computing;

  async function saveEntry(kind, form, reset) {
    if (!form.location_id || !form.amount) {
      alert("Pick a location and enter an amount.");
      return;
    }
    setSaving(true);
    const table = kind === "rev" ? "revenue_entries" : "expense_entries";
    const row = {
      company_id: company.id,
      location_id: form.location_id,
      amount: parseFloat(form.amount) || 0,
      description: form.description.trim() || null,
      entry_date: form.entry_date,
    };
    // created_by exists only after migration 066; stamp it when present.
    if (auditReady) row.created_by = member.user_id;
    const { error } = await supabase().from(table).insert(row);
    setSaving(false);
    if (error) alert("Could not save: " + error.message);
    else {
      reset(() => emptyEntry(company?.timezone));
      compute();
    }
  }

  async function saveEdit() {
    if (!editing) return;
    const amount = parseFloat(editing.amount);
    if (!editing.entry_date || Number.isNaN(amount) || amount < 0) {
      alert("Enter an amount of 0 or more and a date.");
      return;
    }
    setBusy(true);
    const table = editing.kind === "rev" ? "revenue_entries" : "expense_entries";
    const patch = {
      location_id: editing.location_id || null,
      amount,
      description: editing.description.trim() || null,
      entry_date: editing.entry_date,
    };
    if (auditReady) {
      patch.updated_at = new Date().toISOString();
      patch.updated_by = member.user_id;
    }
    const { error } = await supabase().from(table).update(patch)
      .eq("id", editing.id)
      .eq("company_id", company.id);
    setBusy(false);
    if (error) alert("Could not save the correction: " + error.message);
    else {
      setEditing(null);
      compute();
    }
  }

  function startVoid(entry) {
    setVoiding({
      kind: entry.kind,
      id: entry.id,
      location_id: entry.location_id || "",
      amount: entry.amount,
      description: entry.description || "",
      entry_date: entry.entry_date,
      reason: "",
      error: "",
    });
  }

  // Writes the void ONLY when the confirm panel's Void button is
  // pressed (confirmVoid below); opening the panel and cancelling it
  // write nothing. The update itself is exactly the one this page has
  // always written: same fields, same voided_at-null guard, same
  // 10-500 character reason rule (migration 066 enforces the same rule
  // in the database). Returns an error message for the panel, or null.
  async function voidEntry(entry) {
    const trimmed = String(entry.reason || "").trim();
    if (trimmed.length < 10 || trimmed.length > 500) {
      return "Enter a reason of 10 to 500 characters.";
    }
    setBusy(true);
    const table = entry.kind === "rev" ? "revenue_entries" : "expense_entries";
    const now = new Date().toISOString();
    const { error } = await supabase().from(table).update({
      voided_at: now,
      voided_by: member.user_id,
      void_reason: trimmed,
      updated_at: now,
      updated_by: member.user_id,
    }).eq("id", entry.id).eq("company_id", company.id).is("voided_at", null);
    setBusy(false);
    if (error) return "Could not void: " + error.message;
    setVoiding(null);
    compute();
    return null;
  }

  async function confirmVoid() {
    if (!voiding) return;
    const err = await voidEntry(voiding);
    if (err) setVoiding((v) => (v ? { ...v, error: err } : v));
  }

  if (loading || checking || !company) return <p>Loading…</p>;
  const needsClockIn = isManager && member.role !== 'owner' && !clockedIn;
  if (needsClockIn) {
    return (
      <div>
        <p className="eyebrow">PROFITABILITY</p>
        <h2 style={{ fontSize: '1.8rem' }}>🔒 Profitability</h2>
        <section className="panel" style={{ padding: 22, marginTop: 18 }}>
          <p>Clock in on the Time Clock tab to view profitability.</p>
        </section>
      </div>
    );
  }
  if (!allowed || !isManager) {
    return (
      <div>
        <p className="eyebrow">PROFITABILITY</p>
        <h2 style={{ fontSize: "1.8rem" }}>🔒 Profitability</h2>
        <section className="panel" style={{ padding: 22, marginTop: 18 }}>
          <p>Job profitability is a <strong>Pro</strong> feature for owners and admins.</p>
          <Link href={`/app/${company.id}/plans`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
            See plans →
          </Link>
        </section>
      </div>
    );
  }

  const totals = rows.reduce(
    (s, r) => ({ revenue: s.revenue + r.revenue, cost: s.cost + r.cost, profit: s.profit + r.profit }),
    { revenue: 0, cost: 0, profit: 0 }
  );

  const rangeLabel = (RANGES.find((r) => r.key === range) || {}).label || "";
  const invTotals = invRows.reduce(
    (s, r) => ({ invoiced: s.invoiced + r.invoiced, paid: s.paid + r.paid, count: s.count + r.count }),
    { invoiced: 0, paid: 0, count: 0 }
  );

  function exportCsv() {
    if (!reportReady || activeScope.current !== scope) return;
    const basis =
      "Revenue = accepted bids (all time -- bids record no acceptance date) + manual revenue entries in the range. Cost = labor (closed shifts in the range x each shift's pay rate) + manual expense entries in the range. The invoiced section below = issued invoices with an issue date in the range, shown separately and never added to Revenue (an invoice can bill work already counted in an accepted bid).";
    const lines = [
      ["Profitability"].map(csvCell).join(","),
      ["Company", company.name || ""].map(csvCell).join(","),
      ["Range", rangeLabel].map(csvCell).join(","),
      ["Basis", basis].map(csvCell).join(","),
      "",
      ["Location", "Revenue", "Labor", "Expenses", "Profit", "Margin %"].map(csvCell).join(","),
      ...rows.map((r) =>
        [
          r.name,
          r.revenue.toFixed(2),
          r.labor.toFixed(2),
          r.expenses.toFixed(2),
          r.profit.toFixed(2),
          r.revenue > 0 ? ((r.profit / r.revenue) * 100).toFixed(1) : "",
        ].map(csvCell).join(",")
      ),
      [
        "All locations",
        totals.revenue.toFixed(2),
        rows.reduce((s, r) => s + r.labor, 0).toFixed(2),
        rows.reduce((s, r) => s + r.expenses, 0).toFixed(2),
        totals.profit.toFixed(2),
        totals.revenue > 0 ? ((totals.profit / totals.revenue) * 100).toFixed(1) : "",
      ].map(csvCell).join(","),
      "",
      ["Invoiced revenue -- issued invoices in this range (separate from the figures above; do not add together)"].map(csvCell).join(","),
      ["Location", "Issued invoices", "Invoiced", "Paid on these invoices", "Still owed"].map(csvCell).join(","),
      ...invRows.map((r) =>
        [r.name, r.count, r.invoiced.toFixed(2), r.paid.toFixed(2), (r.invoiced - r.paid).toFixed(2)].map(csvCell).join(",")
      ),
      [
        "All locations",
        invTotals.count,
        invTotals.invoiced.toFixed(2),
        invTotals.paid.toFixed(2),
        (invTotals.invoiced - invTotals.paid).toFixed(2),
      ].map(csvCell).join(","),
    ];
    downloadCsv(`profitability_${range}.csv`, lines);
  }

  return (
    <div>
      <p className="eyebrow">PROFITABILITY</p>
      <h2 style={{ fontSize: "1.8rem" }}>Job profitability</h2>
      <p style={{ color: "var(--muted)", fontSize: "0.9rem" }}>
        Revenue from accepted bids + manual entries. Cost = clocked hours × each shift's
        pay rate (the same rate the payroll report uses) + manual expenses. Anything with
        no location is grouped under "No location" below and still counts in the totals.
        Informational only. Accepted bids are not collected cash, and WorkTeams never runs payroll.
      </p>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "14px 0" }}>
        {RANGES.map((r) => (
          <button
            key={r.key}
            onClick={() => setRange(r.key)}
            style={{
              ...chip,
              background: range === r.key ? "var(--brand)" : "#fff",
              color: range === r.key ? "#fff" : "var(--ink)",
            }}
          >
            {r.label}
          </button>
        ))}
      </div>

      <p style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 2 }}>
        The date range applies to manual entries, labor, and invoiced revenue.
        Accepted bids record no acceptance date, so bid revenue counts all-time
        in every range.
      </p>

      {!reportReady ? (
        reportError === scope ? (
          <section role="alert" className="panel" style={{ padding: 18 }}>
            <p>Profitability could not be verified. A required record, correction, or rate is missing or unreadable. No totals or CSV are shown.</p>
            <button type="button" onClick={compute} style={smallButton}>Retry report</button>
          </section>
        ) : <p>Crunching numbers…</p>
      ) : (
        <>
          <section className="panel" style={{ padding: 22, marginBottom: 18 }}>
            <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
              <Stat label="Revenue" value={totals.revenue} />
              <Stat label="Cost" value={totals.cost} />
              <Stat label="Profit" value={totals.profit} highlight />
            </div>
          </section>

          <div style={{ marginBottom: 18 }}>
            <button type="button" onClick={exportCsv} disabled={rows.length === 0} style={smallButton}>
              Download CSV for your bookkeeper
            </button>
          </div>

          <div style={{ display: "grid", gap: 10 }}>
            {rows.length === 0 && <p style={{ color: "var(--muted)" }}>No locations yet.</p>}
            {rows.map((r) => {
              const margin = r.revenue > 0 ? (r.profit / r.revenue) * 100 : 0;
              const good = r.profit >= 0;
              return (
                <div key={r.id} className="portal-card" style={{ minHeight: 0, padding: "16px 20px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <strong style={{ flex: 1 }}>{r.name}</strong>
                    <span style={{ fontWeight: 800, color: good ? "var(--success-ink)" : "#b3261e" }}>
                      {good ? "+" : ""}${r.profit.toFixed(2)}
                    </span>
                  </div>
                  <div style={{ fontSize: "0.88rem", color: "var(--muted)", marginTop: 6 }}>
                    Revenue ${r.revenue.toFixed(2)} • Labor ${r.labor.toFixed(2)} • Expenses ${r.expenses.toFixed(2)}
                    {r.revenue > 0 && ` • Margin ${margin.toFixed(0)}%`}
                  </div>
                  {r.unallocated && (
                    <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 4 }}>
                      Counts {unallocatedParts(r.unallocated)} with no location assigned — included in
                      the totals above, never dropped.
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <section className="panel" style={{ padding: 22, marginTop: 18 }}>
            <h3 style={{ marginTop: 0 }}>Invoiced revenue — issued invoices in this range</h3>
            <p style={{ color: "var(--muted)", fontSize: "0.9rem" }}>
              Invoices your company has issued (drafts are not billed yet, and
              voided invoices are not counted). Paid is everything paid on those
              same invoices so far. An invoice can bill work already counted in
              an accepted bid above, so these figures are shown separately and
              are never added to the Revenue total.
            </p>
            {invRows.length === 0 ? (
              <p style={{ color: "var(--muted)" }}>No issued invoices in this range.</p>
            ) : (
              <>
                <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
                  <Stat label="Invoiced" value={invTotals.invoiced} />
                  <Stat label="Paid on these invoices" value={invTotals.paid} />
                  <Stat label="Still owed" value={invTotals.invoiced - invTotals.paid} />
                </div>
                <div style={{ display: "grid", gap: 6, marginTop: 14 }}>
                  {invRows.map((r) => (
                    <div key={r.id} style={{ fontSize: "0.88rem", color: "var(--muted)" }}>
                      <strong style={{ color: "var(--ink)" }}>{r.name}</strong>{" "}
                      Invoiced ${r.invoiced.toFixed(2)} • Paid ${r.paid.toFixed(2)} • Still owed $
                      {(r.invoiced - r.paid).toFixed(2)} • {counted(r.count, "invoice", "invoices")}
                    </div>
                  ))}
                </div>
                <div style={{ display: "grid", gap: 6, marginTop: 14 }}>
                  {invList.map((inv) => (
                    <div key={inv.id} style={{ fontSize: "0.88rem", borderTop: "1px solid var(--line)", paddingTop: 6 }}>
                      <Link
                        href={`/app/${company.id}/invoices/${inv.id}`}
                        style={{ color: "var(--brand-deep)", fontWeight: 700 }}
                      >
                        Invoice #{inv.invoice_number}
                      </Link>{" "}
                      {inv.client_name ? `${inv.client_name} • ` : ""}
                      {inv.issue_date} • {inv.status} • Total ${Number(inv.total).toFixed(2)} • Paid $
                      {Number(inv.amount_paid).toFixed(2)} • Still owed $
                      {(Number(inv.total) - Number(inv.amount_paid)).toFixed(2)}
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          <div style={{ display: "grid", gap: 18, marginTop: 26 }}>
            <EntryForm
              title="Add revenue"
              form={revForm}
              setForm={setRevForm}
              locations={locations}
              saving={saving}
              onSave={() => saveEntry("rev", revForm, setRevForm)}
            />
            <EntryForm
              title="Add expense"
              form={expForm}
              setForm={setExpForm}
              locations={locations}
              saving={saving}
              onSave={() => saveEntry("exp", expForm, setExpForm)}
            />
          </div>
          <EntriesList
            title="Revenue entries in this range"
            entries={revEntries}
            locations={locations}
            auditReady={auditReady}
            editing={editing}
            setEditing={setEditing}
            busy={busy}
            onSaveEdit={saveEdit}
            onVoid={startVoid}
          />
          <EntriesList
            title="Expense entries in this range"
            entries={expEntries}
            locations={locations}
            auditReady={auditReady}
            editing={editing}
            setEditing={setEditing}
            busy={busy}
            onSaveEdit={saveEdit}
            onVoid={startVoid}
          />
          {voiding && (
            <section className="panel" style={{ padding: 22, marginTop: 18 }}>
              <h3 style={{ marginTop: 0 }}>
                Void this {voiding.kind === "rev" ? "revenue" : "expense"} entry?
              </h3>
              <p style={{ fontSize: "0.9rem" }}>
                <strong>${Number(voiding.amount).toFixed(2)}</strong> {voiding.entry_date} •{" "}
                {(locations.find((l) => l.id === voiding.location_id) || {}).name || "No location"}
                {voiding.description ? ` — ${voiding.description}` : ""}
              </p>
              <p style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
                It stays on record with your reason and stops counting in the totals.
              </p>
              <label style={{ display: "grid", gap: 6, fontSize: "0.9rem", color: "var(--muted)", maxWidth: 520 }}>
                Reason (10-500 characters)
                <textarea
                  value={voiding.reason}
                  onChange={(e) => setVoiding({ ...voiding, reason: e.target.value, error: "" })}
                  rows={3}
                  style={input}
                />
              </label>
              {voiding.error && (
                <p style={{ color: "#b3261e", fontSize: "0.9rem" }}>{voiding.error}</p>
              )}
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button onClick={confirmVoid} disabled={busy} style={button}>
                  {busy ? "Voiding…" : "Void this entry"}
                </button>
                <button onClick={() => setVoiding(null)} disabled={busy} style={smallButton}>
                  Cancel
                </button>
              </div>
            </section>
          )}
          <p style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 16 }}>
            Tip: set each team member's hourly rate on the{" "}
            <Link href={`/app/${company.id}/team`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
              Team page
            </Link>{" "}
            so labor cost is counted.
          </p>
        </>
      )}
    </div>
  );
}

function counted(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

function unallocatedParts(u) {
  const parts = [];
  if (u.bids) parts.push(counted(u.bids, "accepted bid", "accepted bids"));
  if (u.revEntries) parts.push(counted(u.revEntries, "revenue entry", "revenue entries"));
  if (u.expEntries) parts.push(counted(u.expEntries, "expense entry", "expense entries"));
  if (u.shifts) parts.push(counted(u.shifts, "shift", "shifts"));
  return parts.join(", ");
}

function Stat({ label, value, highlight }) {
  return (
    <div>
      <div style={{ fontSize: "0.8rem", color: "var(--muted)", fontWeight: 700 }}>{label.toUpperCase()}</div>
      <div style={{ fontSize: "1.5rem", fontWeight: 800, color: highlight ? (value >= 0 ? "var(--success-ink)" : "#b3261e") : "var(--ink)" }}>
        {value < 0 ? "−" : ""}${Math.abs(value).toFixed(2)}
      </div>
    </div>
  );
}

function EntriesList({ title, entries, locations, auditReady, editing, setEditing, busy, onSaveEdit, onVoid }) {
  if (!entries || entries.length === 0) return null;
  const locName = (id) => (locations.find((l) => l.id === id) || {}).name || "No location";
  return (
    <section className="panel" style={{ padding: 22, marginTop: 18 }}>
      <h3 style={{ marginTop: 0 }}>{title}</h3>
      <div style={{ display: "grid", gap: 10 }}>
        {entries.map((e) => {
          if (editing && editing.id === e.id && editing.kind === e.kind) {
            return (
              <div key={e.kind + e.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, display: "grid", gap: 8, maxWidth: 520 }}>
                <select
                  value={editing.location_id}
                  onChange={(ev) => setEditing({ ...editing, location_id: ev.target.value })}
                  style={input}
                >
                  <option value="">No location</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
                <div style={{ display: "flex", gap: 8 }}>
                  <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                    Amount ($)
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={editing.amount}
                      onChange={(ev) => setEditing({ ...editing, amount: ev.target.value })}
                      style={{ ...input, marginTop: 6 }}
                    />
                  </label>
                  <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                    Date
                    <input
                      type="date"
                      value={editing.entry_date}
                      onChange={(ev) => setEditing({ ...editing, entry_date: ev.target.value })}
                      style={{ ...input, marginTop: 6 }}
                    />
                  </label>
                </div>
                <input
                  value={editing.description}
                  onChange={(ev) => setEditing({ ...editing, description: ev.target.value })}
                  placeholder="Description (optional)"
                  style={input}
                />
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={onSaveEdit} disabled={busy} style={button}>
                    {busy ? "Saving…" : "Save correction"}
                  </button>
                  <button onClick={() => setEditing(null)} disabled={busy} style={smallButton}>
                    Cancel
                  </button>
                </div>
              </div>
            );
          }
          const voided = !!e.voided_at;
          return (
            <div key={e.kind + e.id} style={{ borderTop: "1px solid var(--line)", paddingTop: 10, opacity: voided ? 0.65 : 1 }}>
              <div style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
                <strong style={{ textDecoration: voided ? "line-through" : "none" }}>
                  ${Number(e.amount).toFixed(2)}
                </strong>
                <span>{e.entry_date}</span>
                <span style={{ color: "var(--muted)" }}>{locName(e.location_id)}</span>
                {e.description && <span style={{ color: "var(--muted)" }}>{e.description}</span>}
                <span style={{ flex: 1 }} />
                {!voided && (
                  <>
                    <button
                      onClick={() => setEditing({
                        kind: e.kind,
                        id: e.id,
                        location_id: e.location_id || "",
                        amount: String(e.amount),
                        description: e.description || "",
                        entry_date: e.entry_date,
                      })}
                      disabled={busy}
                      style={smallButton}
                    >
                      Edit
                    </button>
                    {auditReady && (
                      <button onClick={() => onVoid(e)} disabled={busy} style={smallButton}>
                        Void
                      </button>
                    )}
                  </>
                )}
              </div>
              {voided && (
                <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 4 }}>
                  Voided {String(e.voided_at).slice(0, 10)}
                  {e.void_reason ? ` — ${e.void_reason}` : ""} · not counted in totals
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function EntryForm({ title, form, setForm, locations, saving, onSave }) {
  return (
    <section className="panel" style={{ padding: 22 }}>
      <h3 style={{ marginTop: 0 }}>{title}</h3>
      <div style={{ display: "grid", gap: 10, maxWidth: 520 }}>
        <select
          value={form.location_id}
          onChange={(e) => setForm({ ...form, location_id: e.target.value })}
          style={input}
        >
          <option value="">Choose a location…</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
        </select>
        <div style={{ display: "flex", gap: 8 }}>
          <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
            Amount ($)
            <input
              type="number"
              min="0"
              step="any"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              style={{ ...input, marginTop: 6 }}
            />
          </label>
          <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
            Date
            <input
              type="date"
              value={form.entry_date}
              onChange={(e) => setForm({ ...form, entry_date: e.target.value })}
              style={{ ...input, marginTop: 6 }}
            />
          </label>
        </div>
        <input
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
          placeholder="Description (optional)"
          style={input}
        />
        <button onClick={onSave} disabled={saving} style={button}>
          {saving ? "Saving…" : title}
        </button>
      </div>
    </section>
  );
}

const input = {
  padding: "11px 13px",
  borderRadius: 12,
  border: "1px solid var(--line)",
  fontSize: "1rem",
  width: "100%",
};

const button = {
  padding: "12px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer",
};

const chip = {
  border: "1px solid var(--line)",
  borderRadius: 999,
  padding: "7px 16px",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "0.85rem",
};

const smallButton = {
  border: "1px solid var(--line)",
  borderRadius: 999,
  padding: "5px 14px",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "0.85rem",
  background: "#fff",
};
