"use client";

import FieldPractice from "../../../../components/FieldPractice";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { canUseWithRole } from "../../../../lib/tiers";
import RateLookup from "../../../../components/RateLookup";
import RateGuidance from "../../../../components/RateGuidance";
import { chicagoToday } from "../../../../lib/dates";
import { readInspectionRelatedRows as readCompleteRows } from "../../../../lib/inspection-related-read.mjs";
import { validatedBidPricing, bidPricingPreview, validatedRateAreaRates } from "../../../../lib/bid-input-validation.mjs";
import {draftBidFields,confirmedBidWrite} from "../../../../lib/bid-write-receipt.mjs";
import {
  bidAgeDays,
  bidHasNoLineItems,
  bidItemStats,
  bidValidity,
  bidValidityDaysLeft,
  searchBids,
  sentBidsAwaitingDecision,
  sortBids,
  summarizeBidPipeline,
} from "../../../../lib/bid-list.mjs";

const emptyForm = {
  client_name: "",
  client_email: "",
  title: "",
  description: "",
  location_id: "",
  valid_until: "",
  pricing_mode: "line_items",
  hours: "",
  hourly_rate: "",
  square_footage: "",
  rate_per_sqft: "",
  frequency: "",
  job_type: "commercial",
};

const PRICING_MODES = ["line_items", "hourly", "sqft"];
const MODE_LABELS = { line_items: "Line items", hourly: "Hourly", sqft: "Sq footage" };
const JOB_TYPES = ["commercial", "residential", "construction", "moveout"];
const JOB_LABELS = {
  commercial: "Commercial",
  residential: "Home / condo",
  construction: "Construction cleanup",
  moveout: "Move-in / move-out",
};

function modeTotal(b) {
  const mode = b.pricing_mode || "line_items";
  if (mode === "hourly") return Number(b.hours || 0) * Number(b.hourly_rate || 0);
  if (mode === "sqft") return Number(b.square_footage || 0) * Number(b.rate_per_sqft || 0);
  return 0;
}

const STATUS_LABELS = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
};

// Billing period is always explicit (per-visit vs per-month rule).
const VISITS_PER_MONTH = { weekly: 4.33, "2x-week": 8.67, "3x-week": 13, "5x-week": 21.67, biweekly: 2.17, monthly: 1 };
function cardPriceLabel(b) {
  const total = `$${Number(b.total || 0).toFixed(2)}`;
  if (!b.frequency || b.frequency === "one-time") return `${total} total (one-time)`;
  const vpm = VISITS_PER_MONTH[b.frequency];
  if (!vpm) return `${total} per visit`;
  return `${total} per visit · ~$${(Number(b.total || 0) * vpm).toFixed(2)}/mo`;
}

export default function BidsPage() {
  const {company,member}=useCompany();
  return <CompanyBids key={[company?.id,member?.id,member?.role].join("/")}/>;
}
function CompanyBids(){
  const version=useRef(0);
  const [listState,setListState]=useState("loading");
  const { company, member, loading } = useCompany();
  const [bids, setBids] = useState([]);
  const [locations, setLocations] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [newLocOpen, setNewLocOpen] = useState(false);
  const [newLoc, setNewLoc] = useState({ name: "", address: "" });
  const [newLocBusy, setNewLocBusy] = useState(false);
  const [newLocError, setNewLocError] = useState("");
  const [saving, setSaving] = useState(false);
  const draftPending=useRef(false),ratePending=useRef(false);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");
  const [rateAreas, setRateAreas] = useState([]);
  const [raForm, setRaForm] = useState({ name: "", rate_per_sqft: "", rate_per_hour: "", notes: "" });
  const rateNow=useRef(raForm);rateNow.current=raForm;
  const [editingRa, setEditingRa] = useState(null);
  const [raSaving, setRaSaving] = useState(false);

  const isManager = member && (member.role === "owner" || member.role === "admin");
  const allowed = canUseWithRole(company?.effectiveTier || company?.tier, "bidding", member?.role);

  async function load(){
    const current=++version.current;
    setListState("loading");
    try {
      await readBids(current);
      if(current===version.current)setListState("ready");
    } catch {
      if(current===version.current)setListState("failed");
    }
  }
  async function readBids(current) {
    const sb = supabase();
    const rows = await readCompleteRows(() => sb
      .from("bids")
      .select("id, client_name, title, status, valid_until, created_at, pricing_mode, hours, hourly_rate, square_footage, rate_per_sqft, frequency, job_type, locations(name)", { count: "exact" })
      .eq("company_id", company.id)
      .order("created_at", { ascending: false }).order("id"));
    // Preserve the existing price computation, but only use complete,
    // verified history and line-item pages. A missing page is not $0.
    const lineIds = rows.filter((r) => (r.pricing_mode || "line_items") === "line_items").map((r) => r.id);
    let totals = {};
    let itemCounts = {};
    if (lineIds.length > 0) {
      const items = [];
      for (let start = 0; start < lineIds.length; start += 50) {
        const batch = lineIds.slice(start, start + 50);
        const records = await readCompleteRows(() => sb.from("bid_items")
          .select("id, bid_id, quantity, unit_price", { count: "exact" })
          .in("bid_id", batch).order("id"), row => batch.includes(row.bid_id));
        items.push(...records);
      }
      const stats = bidItemStats(items || []);
      for (const it of items || []) {
        totals[it.bid_id] = (totals[it.bid_id] || 0) + Number(it.quantity) * Number(it.unit_price);
      }
      for (const id of Object.keys(stats)) itemCounts[id] = stats[id].count;
    }
    const [locs, ra] = await Promise.all([
      readCompleteRows(() => sb.from("locations").select("id, name, address, rate_area_id", { count: "exact" }).eq("company_id", company.id).order("name").order("id")),
      readCompleteRows(() => sb.from("rate_areas").select("*", { count: "exact" }).eq("company_id", company.id).order("name").order("id")),
    ]);
    if (current !== version.current) return;
    setBids(rows.map((r) => ({ ...r, total: (r.pricing_mode || "line_items") === "line_items" ? (totals[r.id] || 0) : modeTotal(r), item_count: (r.pricing_mode || "line_items") === "line_items" ? (itemCounts[r.id] || 0) : null })));
    setLocations(locs);
    setRateAreas(ra);
  }

  useEffect(() => {
    if (!loading && company && allowed && isManager) load();
    return ()=>{version.current++;};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company?.id, member?.id, allowed, isManager]);

  // Bid fix (Wendy, walkthrough 2026-11-19, #14): the same wall as
  // Walkthroughs — the location picker only listed locations that
  // already exist, so a brand-new client's location could not be
  // created here. This adds the location to the company (the same
  // insert the Locations page makes, carrying the client name typed
  // above) and links this bid to it. The new location has no rate
  // area, so no rate prefill applies — the same as picking a
  // location with no area in onLocationChange.
  async function createLocation() {
    const name = newLoc.name.trim();
    if (!name) return;
    setNewLocBusy(true);
    setNewLocError("");
    const { data, error } = await supabase()
      .from("locations")
      .insert({ company_id: company.id, name, address: newLoc.address.trim() || null, client_name: form.client_name.trim() || null, geofence_radius_m: 100 })
      .select("id, name, address, rate_area_id")
      .single();
    setNewLocBusy(false);
    if (error || !data) {
      setNewLocError("Could not add the location: " + (error?.message || "please try again"));
      return;
    }
    setLocations((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
    setForm((f) => ({ ...f, location_id: data.id }));
    setNewLoc({ name: "", address: "" });
    setNewLocOpen(false);
  }

  async function save(e) {
    e.preventDefault();
    if(draftPending.current||!isManager||!allowed||listState!=="ready"||!company?.id)return;
    const snapshot=form,pm=snapshot.pricing_mode;
    let fields,values;
    try { values = validatedBidPricing({ ...form, mode: pm });fields=draftBidFields(snapshot,locations); }
    catch (error) { alert(error.message); return; }
    const payload={
      company_id: company.id,
      ...fields,
      status: "draft",
      pricing_mode: pm,
      hours: values.hours,
      hourly_rate: values.hourly_rate,
      square_footage: values.square_footage,
      rate_per_sqft: values.rate_per_sqft,
    };
    const generation=version.current;let reload=false;
    draftPending.current=true;setSaving(true);
    try{
      const {data:saved,error}=await supabase().from("bids").insert(payload)
        .select("id,company_id,client_name,client_email,title,description,location_id,valid_until,status,pricing_mode,hours,hourly_rate,square_footage,rate_per_sqft,frequency,job_type").single();
      if(generation!==version.current)return;
      if(error||!confirmedBidWrite(saved,payload)){alert("Bid save could not be confirmed. Check the saved bids before retrying.");return;}
      setForm(current=>current===snapshot?emptyForm:current);reload=true;
    }catch{
      if(generation===version.current)alert("Bid save could not be confirmed. Check the saved bids before retrying.");
    }finally{
      draftPending.current=false;
      setSaving(false);if(generation===version.current&&reload)load();
    }
  }

  // Rate area for the currently selected location (if any).
  const selectedRateArea = (() => {
    const loc = locations.find((l) => l.id === form.location_id);
    if (!loc?.rate_area_id) return null;
    return rateAreas.find((r) => r.id === loc.rate_area_id) || null;
  })();

  // Area suggestion for the live rate lookup: rate area name, else location address.
  const selectedLocation = locations.find((l) => l.id === form.location_id);
  const lookupArea =
    selectedRateArea?.name || selectedLocation?.address || "";

  // Fill empty rate inputs from the area's going rate (never overwrites typing).
  function prefillFromRateArea(next, ra) {
    if (!ra) return next;
    if (next.pricing_mode === "hourly" && !next.hourly_rate && ra.rate_per_hour != null) {
      next = { ...next, hourly_rate: String(ra.rate_per_hour) };
    }
    if (next.pricing_mode === "sqft" && !next.rate_per_sqft && ra.rate_per_sqft != null) {
      next = { ...next, rate_per_sqft: String(ra.rate_per_sqft) };
    }
    return next;
  }

  function onLocationChange(locId) {
    const loc = locations.find((l) => l.id === locId);
    const ra = loc?.rate_area_id ? rateAreas.find((r) => r.id === loc.rate_area_id) : null;
    setForm(prefillFromRateArea({ ...form, location_id: locId }, ra));
  }

  function onModeChange(mode) {
    setForm(prefillFromRateArea({ ...form, pricing_mode: mode }, selectedRateArea));
  }

  async function saveRateArea(e) {
    e.preventDefault();
    if(ratePending.current||!isManager||!allowed||listState!=="ready"||!company?.id)return;
    if (!raForm.name.trim()) {
      alert("Give the rate area a name (e.g. Riverside Heights).");
      return;
    }
    if(editingRa&&!rateAreas.some(r=>r.id===editingRa)){alert("Reload the rate areas before editing.");return;}
    let rates;
    try {
      rates = validatedRateAreaRates(raForm);
    } catch (error) {
      alert(error.message);
      return;
    }
    const snapshot=raForm,editing=editingRa,generation=version.current;
    let reload=false;ratePending.current=true;setRaSaving(true);
    const payload = {
      company_id: company.id,
      name: raForm.name.trim(),
      rate_per_sqft: rates.rate_per_sqft,
      rate_per_hour: rates.rate_per_hour,
      notes: raForm.notes.trim() || null,
    };
    try {
      const sb = supabase();
      let result;
      if (editingRa) {
        result = await sb.from("rate_areas").update(payload).eq("id", editingRa).eq("company_id",company.id)
          .select("id,company_id,name,rate_per_sqft,rate_per_hour,notes").single();
      } else {
        result = await sb.from("rate_areas").insert(payload)
          .select("id,company_id,name,rate_per_sqft,rate_per_hour,notes").single();
      }
      if(generation!==version.current)return;
      if (!result || result.error !== null || !confirmedBidWrite(result.data,payload,editing)) {
        alert("Could not confirm rate area save. Check your rate areas before retrying.");
        return;
      }
      if(rateNow.current===snapshot){
        setRaForm(current=>current===snapshot?{name:"",rate_per_sqft:"",rate_per_hour:"",notes:""}:current);
        setEditingRa(current=>current===editing?null:current);
      }else alert("Rate area saved. Your newer edits remain in the form.");
      reload=true;
    } catch (error) {
      if(generation===version.current)alert("Could not confirm rate area save. Check your rate areas before retrying.");
    } finally {
      ratePending.current=false;
      setRaSaving(false);if(generation===version.current&&reload)load();
    }
  }

  function startEditRa(r) {
    if(ratePending.current)return;
    setEditingRa(r.id);
    setRaForm({
      name: r.name || "",
      rate_per_sqft: r.rate_per_sqft != null ? String(r.rate_per_sqft) : "",
      rate_per_hour: r.rate_per_hour != null ? String(r.rate_per_hour) : "",
      notes: r.notes || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function removeRateArea(id) {
    if (!confirm("Delete this rate area? Locations using it will keep working, just without a reference rate.")) return;
    const { error } = await supabase().from("rate_areas").delete().eq("id", id);
    if (error) alert("Could not delete: " + error.message);
    else load();
  }

  if (loading || !company) return <p>Loading…</p>;
  if (!allowed || !isManager) {
    return (
      <div>
        <p className="eyebrow">BIDS</p>
        <h2 style={{ fontSize: "1.8rem" }}>🔒 Bids & proposals</h2>
        <section className="panel" style={{ padding: 22, marginTop: 18 }}>
          <p>Bids & proposals are a <strong>Pro</strong> feature.</p>
          <Link href={`/app/${company.id}/plans`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
            See plans →
          </Link>
        </section>
      </div>
    );
  }

  if(listState==="loading")return <p role="status">Loading bids and checking totals…</p>;
  if(listState==="failed")return <p role="alert">The bid list, prices or supporting records could not load completely. <button onClick={load}>Retry</button></p>;
  const shown = filter === "all" ? bids : bids.filter((b) => b.status === filter);
  const previewTotal = bidPricingPreview({ ...form, mode: form.pricing_mode });

  // List depth (D-WT-25): everything below derives from the rows
  // load() already fetched — no new queries, no writes. The summary
  // and follow-up panels describe the whole loaded pipeline; search
  // and sort only reorder/filter what is already on the page.
  const today = chicagoToday(company?.timezone);
  const visible = sortBids(searchBids(shown, query, STATUS_LABELS), sort);
  const pipeline = summarizeBidPipeline(bids);
  const awaiting = sentBidsAwaitingDecision(bids);
  const validityPassed = bids.filter(
    (b) => (b.status === "draft" || b.status === "sent") && bidValidity(b, today) === "passed"
  );
  const emptyDrafts = bids.filter((b) => b.status === "draft" && bidHasNoLineItems(b));
  const money = (n) => `$${Number(n || 0).toFixed(2)}`;
  const valueLine = (label, v) => {
    const parts = [];
    if (v.perVisit > 0) parts.push(`${money(v.perVisit)} per visit · ~${money(v.monthlyEstimate)}/mo`);
    if (v.oneTime > 0) parts.push(`${money(v.oneTime)} one-time`);
    return (
      <p style={{ margin: "4px 0 0", fontSize: "0.95rem" }}>
        <strong>{label}:</strong> {parts.length > 0 ? parts.join(" · ") : money(0)}
      </p>
    );
  };

  return (
    <div style={{ overflowX: "clip", maxWidth: "100%" }}>
      <p className="eyebrow">BIDS</p>
      <h2 style={{ fontSize: "1.8rem" }}>Bids & proposals</h2>
      <FieldPractice initial="bid" />

      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>New bid</h3>
        <form onSubmit={save} style={{ display: "grid", gap: 10, maxWidth: 520 }}>
          <input
            value={form.client_name}
            onChange={(e) => setForm({ ...form, client_name: e.target.value })}
            placeholder="Client name"
            required
            style={input}
          />
          <input
            value={form.client_email}
            onChange={(e) => setForm({ ...form, client_email: e.target.value })}
            placeholder="Client email (for sending the bid)"
            type="email"
            style={input}
          />
          <input
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
            placeholder="Bid title (e.g. Weekly office cleaning)"
            required
            style={input}
          />
          <textarea
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Description of the work…"
            rows={3}
            style={{ ...input, resize: "vertical" }}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <select
              value={form.location_id}
              onChange={(e) => onLocationChange(e.target.value)}
              style={{ ...input, flex: 1, minWidth: 0 }}
            >
              <option value="">No linked location</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>{l.name}</option>
              ))}
            </select>
            <label style={{ flex: 1, minWidth: 0, fontSize: "0.9rem", color: "var(--muted)" }}>
              Valid until
              <input
                type="date"
                value={form.valid_until}
                onChange={(e) => setForm({ ...form, valid_until: e.target.value })}
                style={{ ...input, marginTop: 6 }}
              />
            </label>
          </div>
          {!newLocOpen ? (
            <button type="button" onClick={() => setNewLocOpen(true)}
              style={{ alignSelf: "flex-start", background: "none", border: "none", color: "var(--brand-deep)", fontWeight: 700, cursor: "pointer", padding: 0, fontSize: "0.92rem", textAlign: "left" }}>
              ➕ New client not listed? Add their location here
            </button>
          ) : (
            <div style={{ border: "1px dashed var(--line)", borderRadius: 14, padding: 12, display: "grid", gap: 8 }}>
              <strong style={{ fontSize: "0.92rem" }}>Add a new location</strong>
              <input value={newLoc.name} onChange={(e) => setNewLoc({ ...newLoc, name: e.target.value })}
                placeholder="Location name (e.g. Smith Dental Office)" maxLength={120} style={input} />
              <input value={newLoc.address} onChange={(e) => setNewLoc({ ...newLoc, address: e.target.value })}
                placeholder="Address (optional)" maxLength={200} style={input} />
              {newLocError && <p role="alert" style={{ color: "var(--danger)", margin: 0, fontSize: "0.88rem" }}>{newLocError}</p>}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" disabled={newLocBusy || !newLoc.name.trim()} onClick={() => void createLocation()}
                  style={{ padding: "10px 16px", borderRadius: 999, border: "none", background: "var(--brand)", color: "#fff", fontWeight: 700, cursor: "pointer" }}>
                  {newLocBusy ? "Adding…" : "Add & use this location"}
                </button>
                <button type="button" onClick={() => setNewLocOpen(false)}
                  style={{ padding: "10px 16px", borderRadius: 999, border: "1px solid var(--line)", background: "#fff", fontWeight: 700, cursor: "pointer" }}>
                  Cancel
                </button>
              </div>
              <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--muted)" }}>
                This creates the location in your company — the same as adding it on the Locations page — and links this bid to it.
              </p>
            </div>
          )}
          {selectedRateArea && (
            <p style={{ margin: 0, fontSize: "0.9rem", background: "#f4f6fb", border: "1px solid var(--line)", borderRadius: 10, padding: "8px 12px" }}>
              💲 Going rate in <strong>{selectedRateArea.name}</strong>:{" "}
              {selectedRateArea.rate_per_sqft != null ? `$${Number(selectedRateArea.rate_per_sqft).toFixed(2)}/sq ft` : "—"}
              {" · "}
              {selectedRateArea.rate_per_hour != null ? `$${Number(selectedRateArea.rate_per_hour).toFixed(2)}/hr` : "—"}
              <span style={{ color: "var(--muted)" }}> — reference only</span>
            </p>
          )}
          <RateLookup companyId={company.id} defaultArea={lookupArea} frequency={form.frequency} jobType={form.job_type} />
          <div>
            <div style={{ fontSize: "0.9rem", color: "var(--muted)", marginBottom: 6 }}>Job type</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {JOB_TYPES.map((j) => (
                <button
                  type="button"
                  key={j}
                  onClick={() => setForm({ ...form, job_type: j })}
                  style={{
                    ...chip,
                    background: form.job_type === j ? "var(--brand)" : "#fff",
                    color: form.job_type === j ? "#fff" : "var(--ink)",
                  }}
                >
                  {JOB_LABELS[j]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "0.9rem", color: "var(--muted)", marginBottom: 6 }}>How often?</div>
            <select
              value={form.frequency}
              onChange={(e) => setForm({ ...form, frequency: e.target.value })}
              style={input}
            >
              <option value="">Select frequency…</option>
              <option value="one-time">One-time clean</option>
              <option value="weekly">Weekly (1×/week)</option>
              <option value="2x-week">Twice a week</option>
              <option value="3x-week">3× a week</option>
              <option value="5x-week">Weekdays (5×/week)</option>
              <option value="biweekly">Every 2 weeks</option>
              <option value="monthly">Monthly</option>
            </select>
          </div>
          <div>
            <div style={{ fontSize: "0.9rem", color: "var(--muted)", marginBottom: 6 }}>Pricing</div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {PRICING_MODES.map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => onModeChange(m)}
                  style={{
                    ...chip,
                    background: form.pricing_mode === m ? "var(--brand)" : "#fff",
                    color: form.pricing_mode === m ? "#fff" : "var(--ink)",
                  }}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
          {form.pricing_mode === "line_items" && (
            <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>
              Line items and their prices are added on the bid's own page, right after this draft is created — until the first item is added, the bid's total is $0.00.
            </p>
          )}
          {form.pricing_mode === "hourly" && (
            <div>
              <div style={{ display: "flex", gap: 8 }}>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Estimated hours
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.hours}
                    onChange={(e) => setForm({ ...form, hours: e.target.value })}
                    placeholder="e.g. 20"
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Rate per hour ($)
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.hourly_rate}
                    onChange={(e) => setForm({ ...form, hourly_rate: e.target.value })}
                    placeholder="e.g. 45"
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
              </div>
              <RateGuidance companyId={company.id} kind="hour" />
              <p style={{ fontWeight: 800, margin: "8px 0 0" }}>
                {previewTotal === null ? "Enter valid measurements and rate to see pricing." : `Estimated per visit: ${previewTotal.toFixed(2)}`}
                {previewTotal !== null && form.frequency && form.frequency !== "one-time" && (
                  <span style={{ fontWeight: 400, color: "var(--muted)" }}>
                    {" "}· ~${(previewTotal * ({ weekly: 4.33, "2x-week": 8.67, "3x-week": 13, "5x-week": 21.67, biweekly: 2.17, monthly: 1 }[form.frequency] || 4.33)).toFixed(2)}/mo
                  </span>
                )}
              </p>
            </div>
          )}
          {form.pricing_mode === "sqft" && (
            <div>
              <div style={{ display: "flex", gap: 8 }}>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Square footage
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.square_footage}
                    onChange={(e) => setForm({ ...form, square_footage: e.target.value })}
                    placeholder="e.g. 5000"
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Rate per sq ft ($)
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.rate_per_sqft}
                    onChange={(e) => setForm({ ...form, rate_per_sqft: e.target.value })}
                    placeholder="e.g. 0.10"
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
              </div>
              <RateGuidance companyId={company.id} kind="sqft" />
              <p style={{ fontWeight: 800, margin: "8px 0 0" }}>
                {previewTotal === null ? "Enter valid measurements and rate to see pricing." : `Estimated per visit: ${previewTotal.toFixed(2)}`}
                {previewTotal !== null && form.frequency && form.frequency !== "one-time" && (
                  <span style={{ fontWeight: 400, color: "var(--muted)" }}>
                    {" "}· ~${(previewTotal * ({ weekly: 4.33, "2x-week": 8.67, "3x-week": 13, "5x-week": 21.67, biweekly: 2.17, monthly: 1 }[form.frequency] || 4.33)).toFixed(2)}/mo
                  </span>
                )}
              </p>
            </div>
          )}
          <button type="submit" disabled={saving} style={button}>
            {saving ? "Saving…" : "Create draft bid"}
          </button>
        </form>
      </section>

      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>💲 Rate areas</h3>
        <p style={{ color: "var(--muted)", fontSize: "0.9rem", marginTop: 0 }}>
          Going rates by area, for reference when bidding. Assign areas to locations on the Locations page.
        </p>
        {rateAreas.length === 0 && <p style={{ color: "var(--muted)" }}>No rate areas yet.</p>}
        <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
          {rateAreas.map((r) => (
            <div key={r.id} className="portal-card" style={{ minHeight: 0, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong>{r.name}</strong>
                <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                  {r.rate_per_sqft != null ? `$${Number(r.rate_per_sqft).toFixed(2)}/sq ft` : "—"}
                  {" · "}
                  {r.rate_per_hour != null ? `$${Number(r.rate_per_hour).toFixed(2)}/hr` : "—"}
                  {r.notes ? ` • ${r.notes}` : ""}
                </div>
              </div>
              <button onClick={() => startEditRa(r)} style={ghostButton}>Edit</button>
              <button onClick={() => removeRateArea(r.id)} style={dangerButton}>✕</button>
            </div>
          ))}
        </div>
        <form onSubmit={saveRateArea} style={{ display: "grid", gap: 10, maxWidth: 520 }}>
          <h4 style={{ margin: "4px 0 0" }}>{editingRa ? "Edit rate area" : "New rate area"}</h4>
          <input
            value={raForm.name}
            onChange={(e) => setRaForm({ ...raForm, name: e.target.value })}
            placeholder="Area name (e.g. Riverside Heights)"
            style={input}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              $ per sq ft
              <input
                type="number"
                min="0"
                step="any"
                value={raForm.rate_per_sqft}
                onChange={(e) => setRaForm({ ...raForm, rate_per_sqft: e.target.value })}
                placeholder="e.g. 0.12"
                style={{ ...input, marginTop: 6 }}
              />
            </label>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              $ per hour
              <input
                type="number"
                min="0"
                step="any"
                value={raForm.rate_per_hour}
                onChange={(e) => setRaForm({ ...raForm, rate_per_hour: e.target.value })}
                placeholder="e.g. 45"
                style={{ ...input, marginTop: 6 }}
              />
            </label>
          </div>
          <input
            value={raForm.notes}
            onChange={(e) => setRaForm({ ...raForm, notes: e.target.value })}
            placeholder="Notes (optional)"
            style={input}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" disabled={raSaving} style={{ ...button, flex: 1 }}>
              {raSaving ? "Saving…" : editingRa ? "Save changes" : "Add rate area"}
            </button>
            {editingRa && (
              <button
                type="button"
                onClick={() => { setEditingRa(null); setRaForm({ name: "", rate_per_sqft: "", rate_per_hour: "", notes: "" }); }}
                style={ghostButton}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
        {["all", "draft", "sent", "accepted", "declined"].map((s) => (
          <button
            key={s}
            onClick={() => setFilter(s)}
            style={{
              ...chip,
              background: filter === s ? "var(--brand)" : "#fff",
              color: filter === s ? "#fff" : "var(--ink)",
            }}
          >
            {s === "all" ? "All" : STATUS_LABELS[s]}
          </button>
        ))}
      </div>

      {bids.length > 0 && (
        <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
          <h3 style={{ marginTop: 0 }}>Bids at a glance</h3>
          <p style={{ margin: 0, fontSize: "0.95rem" }}>
            {pipeline.counts.all} {pipeline.counts.all === 1 ? "bid" : "bids"} · {pipeline.counts.draft} draft · {pipeline.counts.sent} sent · {pipeline.counts.accepted} accepted · {pipeline.counts.declined} declined
          </p>
          {valueLine("Open pipeline (draft + sent)", pipeline.open)}
          {valueLine("Accepted", pipeline.accepted)}
          <p style={{ margin: "8px 0 0", fontSize: "0.85rem", color: "var(--muted)" }}>
            Totals are each bid's own derived total — line-item bids sum their items; hourly and square-footage bids use their saved rates — grouped by price basis, so per-visit and one-time amounts are never added together without saying so.
          </p>
        </section>
      )}

      {(awaiting.length > 0 || validityPassed.length > 0 || emptyDrafts.length > 0) && (
        <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
          <h3 style={{ marginTop: 0 }}>Needs follow-up</h3>
          {awaiting.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <p style={{ margin: "0 0 6px", fontWeight: 700, fontSize: "0.95rem" }}>
                Sent — awaiting the client's decision ({awaiting.length})
              </p>
              {awaiting.map((b) => (
                <p key={b.id} style={{ margin: "2px 0", fontSize: "0.9rem" }}>
                  <Link href={`/app/${company.id}/bids/${b.id}`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
                    {b.title}
                  </Link>
                  {" — "}
                  {b.client_name} · created {String(b.created_at || "").slice(0, 10)}
                  {bidAgeDays(b, today) != null
                    ? ` (${bidAgeDays(b, today)} day${bidAgeDays(b, today) === 1 ? "" : "s"} ago)`
                    : ""}
                </p>
              ))}
              <p style={{ margin: "6px 0 0", fontSize: "0.85rem", color: "var(--muted)" }}>
                Bids don't record the day they were sent, so age is counted from the day each bid was created.
              </p>
            </div>
          )}
          {validityPassed.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <p style={{ margin: "0 0 6px", fontWeight: 700, fontSize: "0.95rem" }}>
                Valid-until date has passed ({validityPassed.length})
              </p>
              {validityPassed.map((b) => (
                <p key={b.id} style={{ margin: "2px 0", fontSize: "0.9rem" }}>
                  <Link href={`/app/${company.id}/bids/${b.id}`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
                    {b.title}
                  </Link>
                  {" — "}
                  {b.client_name} · valid until {b.valid_until}
                </p>
              ))}
            </div>
          )}
          {emptyDrafts.length > 0 && (
            <p style={{ margin: 0, fontSize: "0.9rem" }}>
              {emptyDrafts.length} draft {emptyDrafts.length === 1 ? "bid has" : "bids have"} no line items yet —{" "}
              {emptyDrafts.length === 1 ? "its total is" : "their totals are"} $0.00 until the first item is added.
            </p>
          )}
        </section>
      )}

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search title, client, or location"
          style={{ ...input, flex: "1 1 220px", width: "auto" }}
        />
        <select value={sort} onChange={(e) => setSort(e.target.value)} style={{ ...input, flex: "0 1 240px", width: "auto" }}>
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="amount_desc">Amount (highest first)</option>
          <option value="amount_asc">Amount (lowest first)</option>
          <option value="valid_until">Valid until (soonest first)</option>
        </select>
      </div>

      {bids.length > 0 && (
        <p style={{ color: "var(--muted)", fontSize: "0.9rem", margin: "0 0 10px" }}>
          Showing {visible.length} of {bids.length} bids.
        </p>
      )}

      <div style={{ display: "grid", gap: 10 }}>
        {bids.length === 0 && <p style={{ color: "var(--muted)" }}>No bids yet.</p>}
        {bids.length > 0 && shown.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No {STATUS_LABELS[filter]} bids.</p>
        )}
        {shown.length > 0 && visible.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No bids match your search.</p>
        )}
        {visible.map((b) => (
          <Link
            key={b.id}
            href={`/app/${company.id}/bids/${b.id}`}
            className="portal-card"
            style={{ minHeight: 0, padding: "16px 20px", textDecoration: "none", color: "inherit" }}
          >
            <span className="card-kicker">
              {STATUS_LABELS[b.status]} • {cardPriceLabel(b)}
            </span>
            <p style={{ margin: "6px 0 0", fontWeight: 700 }}>{b.title}</p>
            <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: "0.9rem" }}>
              {b.client_name}
              {b.locations?.name ? ` • ${b.locations.name}` : ""}
              {b.valid_until ? ` • valid until ${b.valid_until}` : ""}
            </p>
            {bidHasNoLineItems(b) && (
              <p style={{ margin: "4px 0 0", fontSize: "0.9rem", color: "var(--muted)" }}>
                {b.status === "draft"
                  ? "No line items yet — add them on the bid page. The total stays $0.00 until the first item is added."
                  : "No line items — this bid's total is $0.00."}
              </p>
            )}
            {(b.status === "draft" || b.status === "sent") && bidValidity(b, today) === "passed" && (
              <p style={{ margin: "4px 0 0", fontSize: "0.9rem", color: "#b3261e", fontWeight: 700 }}>
                Valid-until date has passed — a client opening the approval link sees this proposal as expired.
              </p>
            )}
            {(b.status === "draft" || b.status === "sent") && bidValidity(b, today) === "today" && (
              <p style={{ margin: "4px 0 0", fontSize: "0.9rem", fontWeight: 700 }}>
                Valid until today.
              </p>
            )}
            {(b.status === "draft" || b.status === "sent") && bidValidity(b, today) === "soon" && (
              <p style={{ margin: "4px 0 0", fontSize: "0.9rem", fontWeight: 700 }}>
                Valid for {bidValidityDaysLeft(b, today)} more day{bidValidityDaysLeft(b, today) === 1 ? "" : "s"}.
              </p>
            )}
            {b.status === "sent" && (
              <p style={{ margin: "4px 0 0", fontSize: "0.9rem", color: "var(--muted)" }}>
                Awaiting the client's decision — created {String(b.created_at || "").slice(0, 10)}
                {bidAgeDays(b, today) != null
                  ? ` (${bidAgeDays(b, today)} day${bidAgeDays(b, today) === 1 ? "" : "s"} ago)`
                  : ""}
                .
              </p>
            )}
            <span className="card-link">Open →</span>
          </Link>
        ))}
      </div>
    </div>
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

const ghostButton = {
  border: "1px solid var(--line)",
  background: "#fff",
  borderRadius: 999,
  padding: "7px 16px",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "0.85rem",
};

const dangerButton = {
  border: "1px solid #f0c9c4",
  background: "#fff",
  color: "#b3261e",
  borderRadius: 999,
  padding: "7px 16px",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "0.85rem",
};
