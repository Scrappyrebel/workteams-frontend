"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { useClockedIn } from "../../../../lib/use-clocked-in";
import { canUseWithRole } from "../../../../lib/tiers";
import { resolveEntryPayRate, MEMBER_PAY_RATE_COLUMNS } from "../../../../lib/pay-rate";
import { chicagoToday, chicagoDaysAgo } from "../../../../lib/dates";
import { readProfitabilityRows, readProfitabilityEntries, numericIfPresent } from "../../../../lib/profitability-complete-read.mjs";
import { verifiedProfitabilityEntry } from "../../../../lib/profitability-entry-validation.mjs";

const RANGES = [
  { key: "30", label: "Last 30 days", days: 30 },
  { key: "90", label: "Last 90 days", days: 90 },
  { key: "all", label: "All time", days: null },
];

const emptyEntry = (tz) => ({ location_id: "", amount: "", description: "", entry_date: chicagoToday(tz) });

function csvCell(v) {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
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
  const { company, member } = useCompany();
  return <CompanyProfitability key={JSON.stringify([company?.id, member?.id, member?.role, company?.effectiveTier || company?.tier])}/>;
}
function CompanyProfitability() {
  const { company, member, loading } = useCompany();
  const { clockedIn, checking } = useClockedIn(true);
  const [locations, setLocations] = useState([]);
  const [rows, setRows] = useState([]);
  const [range, setRange] = useState("90");
  const [computing, setComputing] = useState(false);
  const [readState, setReadState] = useState({key:null,status:"loading"});
  const version=useRef(0);
  const [revForm, setRevForm] = useState(() => emptyEntry());
  const [expForm, setExpForm] = useState(() => emptyEntry());
  const [saving, setSaving] = useState(false);
  const entryWrite=useRef(false);
  // Manual entry lists (migration 066 adds actor/void columns; until it
  // runs, auditReady stays false and the page keeps its pre-066 behavior:
  // entries still list and edit, void controls stay hidden).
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
  const [invError, setInvError] = useState(false);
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

  const readKey=JSON.stringify([company?.id,member?.id,range,company?.timezone,allowed,isManager,member?.role==="owner"||clockedIn]);
  const activeReadKey=useRef(readKey);
  activeReadKey.current=readKey;
  async function compute() {
    if(activeReadKey.current!==readKey||loading||checking||!company?.id||!allowed||!isManager||(member.role!=="owner"&&!clockedIn))return;
    const seq=++version.current;
    setComputing(true);
    setReadState({key:readKey,status:"loading"});
    try {
    const sb = supabase();
    const sel = RANGES.find((r) => r.key === range);
    const since = sel.days ? chicagoDaysAgo(sel.days, company?.timezone) : null;

    const own=row=>row.company_id===company.id;
    const locList=await readProfitabilityRows(()=>sb.from("locations").select("id, name, company_id",{count:"exact"}).eq("company_id",company.id).order("name").order("id"),own);
    const locIds=new Set(locList.map(l=>l.id));
    const linked=row=>!row.location_id||locIds.has(row.location_id);

    // Accepted bid totals per location (pricing-mode aware).
    const bids=await readProfitabilityRows(()=>sb.from("bids")
      .select("id, company_id, status, location_id, pricing_mode, hours, hourly_rate, square_footage, rate_per_sqft",{count:"exact"})
      .eq("company_id", company.id).eq("status", "accepted").order("id"),row=>own(row)&&linked(row)&&row.status==="accepted"&&[row.hours,row.hourly_rate,row.square_footage,row.rate_per_sqft].every(numericIfPresent));
    const bidLoc = {};
    const lineIds = [];
    let bidTotals = {};
    // Money with no location is never dropped: it collects in an explicit
    // "No location" bucket (with counts) that is rendered as its own row
    // and included in the page totals.
    let unallocBidRevenue = 0;
    let unallocBidCount = 0;
    const unallocLineBidIds = new Set();
    for (const b of bids || []) {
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
      const amt =
        mode === "hourly"
          ? Number(b.hours || 0) * Number(b.hourly_rate || 0)
          : Number(b.square_footage || 0) * Number(b.rate_per_sqft || 0);
      if (!lid) {
        unallocBidRevenue += amt;
        unallocBidCount += 1;
        continue;
      }
      bidTotals[lid] = (bidTotals[lid] || 0) + amt;
    }
    if (lineIds.length > 0) {
      const items=[];
      for(let i=0;i<lineIds.length;i+=50){
        const batch=lineIds.slice(i,i+50),allowedBids=new Set(batch);
        const part=await readProfitabilityRows(()=>sb.from("bid_items").select("id, bid_id, quantity, unit_price",{count:"exact"}).in("bid_id",batch).order("id"),row=>allowedBids.has(row.bid_id)&&row.quantity!=null&&row.unit_price!=null&&numericIfPresent(row.quantity)&&numericIfPresent(row.unit_price));
        items.push(...part);
      }
      for (const it of items || []) {
        const lid = bidLoc[it.bid_id];
        const amt = Number(it.quantity) * Number(it.unit_price);
        if (!lid) {
          if (unallocLineBidIds.has(it.bid_id)) unallocBidRevenue += amt;
          continue;
        }
        bidTotals[lid] = (bidTotals[lid] || 0) + amt;
      }
    }

    // Manual revenue + expense entries. Full rows are kept for the entry
    // lists below the add forms; voided rows (migration 066) are listed
    // as voided and excluded from every total.
    const [revRead,expRead]=await Promise.all([
      readProfitabilityEntries(sb,"revenue_entries",company.id,since),
      readProfitabilityEntries(sb,"expense_entries",company.id,since)
    ]);
    if(revRead.auditReady!==expRead.auditReady||!revRead.rows.every(linked)||!expRead.rows.every(linked))throw Error("Unverified entry audit or location");
    const auditOk=revRead.auditReady;
    const revList=revRead.rows.map(r=>({...r,kind:"rev"}));
    const expList=expRead.rows.map(r=>({...r,kind:"exp"}));

    let revTotals = {};
    let unallocRev = 0;
    let unallocRevCount = 0;
    for (const r of revList) {
      if (r.voided_at) continue;
      if (!r.location_id) {
        unallocRev += Number(r.amount);
        unallocRevCount += 1;
        continue;
      }
      revTotals[r.location_id] = (revTotals[r.location_id] || 0) + Number(r.amount);
    }

    let expTotals = {};
    let unallocExp = 0;
    let unallocExpCount = 0;
    for (const e of expList) {
      if (e.voided_at) continue;
      if (!e.location_id) {
        unallocExp += Number(e.amount);
        unallocExpCount += 1;
        continue;
      }
      expTotals[e.location_id] = (expTotals[e.location_id] || 0) + Number(e.amount);
    }

    // Labor cost: closed time entries × each entry's effective pay rate.
    // The rate MUST come from the shared chain in lib/pay-rate — the same
    // resolution the Payroll report uses (clock-in snapshot → per-hat dual
    // rate → legacy hourly_rate). This page previously read only the legacy
    // hourly_rate column, which the dual-rate Team editor no longer
    // maintains, so labor priced at $0/stale and profit was overstated.
    const entries=await readProfitabilityRows(()=>{
      let timeQ=sb.from("time_entries")
        .select("id, company_id, location_id, clock_in, clock_out, member_id, clock_in_role, pay_rate_applied",{count:"exact"})
        .eq("company_id",company.id).not("clock_out","is",null).order("id");
      if(since)timeQ=timeQ.gte("clock_in",since+"T00:00:00");
      return timeQ;
    },row=>own(row)&&linked(row)&&!!row.clock_out&&Number.isFinite(Date.parse(row.clock_in))&&Number.isFinite(Date.parse(row.clock_out))&&numericIfPresent(row.pay_rate_applied));
    // Existing owner/admin-only pay rate read; same resolution and scope.
    const pay=await readProfitabilityRows(()=>sb.from("member_pay").select(MEMBER_PAY_RATE_COLUMNS+", company_id",{count:"exact"}).eq("company_id",company.id).order("member_id"),row=>own(row)&&[row.cleaner_hourly_rate,row.manager_hourly_rate,row.hourly_rate].every(numericIfPresent),"member_id");
    const payByMember = {};
    for (const p of pay || []) payByMember[p.member_id] = p;
    let laborTotals = {};
    let unallocLabor = 0;
    let unallocLaborCount = 0;
    for (const e of entries || []) {
      const hours = (new Date(e.clock_out) - new Date(e.clock_in)) / 3600000;
      if (hours <= 0) continue;
      const cost = hours * resolveEntryPayRate(e, payByMember[e.member_id]);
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
    const invs=await readProfitabilityRows(()=>{
      let invQ=sb.from("invoices")
        .select("id, company_id, invoice_number, location_id, client_name, issue_date, status, total, amount_paid",{count:"exact"})
        .eq("company_id",company.id).in("status", ["issued", "paid"]).order("issue_date",{ascending:false}).order("id");
      if(since)invQ=invQ.gte("issue_date", since);
      return invQ;
    },row=>own(row)&&linked(row)&&["issued","paid"].includes(row.status)&&row.total!=null&&row.amount_paid!=null&&numericIfPresent(row.total)&&numericIfPresent(row.amount_paid));
    {
      const byLoc = {};
      let unInv = null;
      for (const inv of invs || []) {
        const bucket = inv.location_id
          ? (byLoc[inv.location_id] = byLoc[inv.location_id] || { invoiced: 0, paid: 0, count: 0 })
          : (unInv = unInv || { invoiced: 0, paid: 0, count: 0 });
        bucket.invoiced += Number(inv.total) || 0;
        bucket.paid += Number(inv.amount_paid) || 0;
        bucket.count += 1;
      }
      const irows = locList
        .filter((l) => byLoc[l.id])
        .map((l) => ({ id: l.id, name: l.name, ...byLoc[l.id] }));
      if (unInv) irows.push({ id: "__unallocated", name: "No location", ...unInv });
      if(seq!==version.current||activeReadKey.current!==readKey)return;
      setLocations(locList);setAuditReady(auditOk);setRevEntries(revList);setExpEntries(expList);
      setInvRows(irows);setInvList(invs);setInvError(false);setRows(out);
      setReadState({key:readKey,status:"ready"});
    }
    } catch {
      if(seq===version.current&&activeReadKey.current===readKey)setReadState({key:readKey,status:"failed"});
    } finally {
      if(seq===version.current&&activeReadKey.current===readKey)setComputing(false);
    }
  }

  useEffect(() => {
    activeReadKey.current=readKey;
    if (!loading && !checking && company && allowed && isManager && (member.role === "owner" || clockedIn)) compute();
    return () => { version.current++; activeReadKey.current=null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, checking, company?.id, member?.id, allowed, isManager, clockedIn, range, company?.timezone]);

  async function saveEntry(kind, form, reset) {
    if(entryWrite.current||busy||readState.key!==readKey||readState.status!=="ready"||!["rev","exp"].includes(kind))return;
    let fields;
    try { fields=verifiedProfitabilityEntry(form,locations,{requireLocation:true}); }
    catch(err){ alert(err.message); return; }
    entryWrite.current=true;
    setSaving(true);
    try{
      const table=kind==="rev"?"revenue_entries":"expense_entries";
      const row={company_id:company.id,...fields};
      // created_by exists only after migration 066; stamp it when present.
      if(auditReady)row.created_by=member.user_id;
      const {data,error}=await supabase().from(table).insert(row).select("id,company_id").maybeSingle();
      if(error||!data?.id||data.company_id!==company.id)throw Error(error?.message||"Saved entry could not be verified.");
      reset(()=>emptyEntry(company?.timezone));
      compute();
    }catch(err){
      alert("Could not confirm the entry was saved. Check the existing entries before retrying: "+(err?.message||"Read unavailable"));
    }finally{
      entryWrite.current=false;
      setSaving(false);
    }
  }

  async function saveEdit() {
    if(!editing||entryWrite.current||busy||saving||readState.key!==readKey||readState.status!=="ready"||!["rev","exp"].includes(editing.kind))return;
    const list=editing.kind==="rev"?revEntries:expEntries;
    if(!list.some(row=>row.id===editing.id&&!row.voided_at)){alert("This entry is not available for correction.");return;}
    let patch;
    try { patch=verifiedProfitabilityEntry(editing,locations); }
    catch(err){alert(err.message);return;}
    entryWrite.current=true;
    setBusy(true);
    try{
      const table=editing.kind==="rev"?"revenue_entries":"expense_entries";
      if(auditReady){
        patch.updated_at=new Date().toISOString();
        patch.updated_by=member.user_id;
      }
      const {data,error}=await supabase().from(table).update(patch)
        .eq("id",editing.id).eq("company_id",company.id).select("id,company_id").maybeSingle();
      if(error||data?.id!==editing.id||data.company_id!==company.id)throw Error(error?.message||"Correction could not be verified.");
      setEditing(null);
      compute();
    }catch(err){
      alert("Could not confirm the correction. Check the existing entry before retrying: "+(err?.message||"Read unavailable"));
    }finally{
      entryWrite.current=false;
      setBusy(false);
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
    if(readState.key!==readKey||readState.status!=="ready"||computing)return;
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
        Informational only — WorkTeams never runs payroll.
      </p>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "14px 0" }}>
        {RANGES.map((r) => (
          <button
            key={r.key}
            disabled={busy || saving}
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

      {readState.key!==readKey || computing || readState.status==="loading" ? (
        <p role="status">Crunching numbers…</p>
      ) : readState.status==="failed" ? (
        <p role="alert">Profitability records could not be verified completely. No totals or entry changes are available until the records load. <button onClick={compute}>Retry</button></p>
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
            {invError ? (
              <p style={{ color: "var(--muted)" }}>Invoice figures couldn't be loaded right now.</p>
            ) : invRows.length === 0 ? (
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
                <button onClick={confirmVoid} disabled={busy || saving} style={button}>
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
