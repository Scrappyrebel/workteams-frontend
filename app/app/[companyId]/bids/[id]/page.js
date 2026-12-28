"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "../../../../../lib/supabase";
import { useCompany } from "../../../../../lib/company-context";
import { canUseWithRole } from "../../../../../lib/tiers";
import RateLookup from "../../../../../components/RateLookup";
import RateGuidance from "../../../../../components/RateGuidance";
import { readSupplyRows } from "../../../../../lib/supply-register-read.mjs";
import { validatedBidPricing, validatedBidItem } from "../../../../../lib/bid-input-validation.mjs";
import {bidClassification,confirmedBidWrite} from "../../../../../lib/bid-write-receipt.mjs";

const STATUS_LABELS = {
  draft: "Draft",
  sent: "Sent",
  accepted: "Accepted",
  declined: "Declined",
};

const NEXT_STATUS = {
  draft: ["sent"],
  sent: ["accepted", "declined", "draft"],
  accepted: [],
  declined: ["draft"],
};

const MODE_LABELS = {
  line_items: "Line items",
  hourly: "Hourly",
  sqft: "Square footage",
};
const JOB_TYPES = ["commercial", "residential", "construction", "moveout"];
const JOB_LABELS = {
  commercial: "Commercial",
  residential: "Home / condo",
  construction: "Construction cleanup",
  moveout: "Move-in / move-out",
};
const FREQ_LABELS = {
  "one-time": "One-time",
  weekly: "Weekly",
  "2x-week": "2×/week",
  "3x-week": "3×/week",
  "5x-week": "Weekdays",
  biweekly: "Every 2 weeks",
  monthly: "Monthly",
};

export default function BidDetailPage() {
  const params = useParams();
  const router = useRouter();
  const bidId = params.id;
  const { company, member, loading } = useCompany();
  const [bid, setBid] = useState(null);
  const [items, setItems] = useState([]);
  const [form, setForm] = useState({ description: "", quantity: "1", unit_price: "" });
  const [pricing, setPricing] = useState({ mode: "line_items", hours: "", hourly_rate: "", square_footage: "", rate_per_sqft: "", frequency: "", job_type: "commercial", client_email: "", title: "", client_name: "", description: "", valid_until: "" });
  const [walkthroughs, setWalkthroughs] = useState([]);
  const [rateAreaName, setRateAreaName] = useState("");
  const [saving, setSaving] = useState(false);
  const draftPending=useRef(false),pricingNow=useRef(pricing);
  pricingNow.current=pricing;
  const loadVersion = useRef(0);
  const readKey = JSON.stringify([company?.id, bidId]);
  const [readState, setReadState] = useState({ key: "", status: "loading" });

  const isManager = member && (member.role === "owner" || member.role === "admin");
  const allowed = canUseWithRole(company?.effectiveTier || company?.tier, "bidding", member?.role);

  async function load() {
    if (!company || !allowed || !isManager) return false;
    const request = ++loadVersion.current;
    const current = () => loadVersion.current === request;
    setReadState({ key: readKey, status: "loading" });
    try {
      const sb = supabase();
      const result = await sb
        .from("bids")
        .select("*, locations(name, address, rate_area_id)")
        .eq("id", bidId)
        .eq("company_id", company.id)
        .single();
      if (!current()) return false;
      if (result.error || !result.data) throw new Error("Bid unavailable");
      const data = result.data;
      const [its, wts] = await Promise.all([
        readSupplyRows(() => sb.from("bid_items").select("*", { count: "exact" })
          .eq("bid_id", bidId).order("created_at").order("id")),
        readSupplyRows(() => sb.from("walkthroughs").select("id, name", { count: "exact" })
          .eq("bid_id", bidId).eq("company_id", company.id)
          .order("created_at", { ascending: false }).order("id")),
      ]);
      if (!current()) return false;
      if (its.error || !Array.isArray(its.data) || wts.error || !Array.isArray(wts.data))
        throw new Error("Bid details unavailable");

      let areaName = "";
      if (data.locations?.rate_area_id) {
        const area = await sb
          .from("rate_areas")
          .select("name")
          .eq("id", data.locations.rate_area_id)
          .maybeSingle();
        if (!current()) return false;
        if (area.error) throw new Error("Rate area unavailable");
        areaName = area.data?.name || "";
      }
      if (!current()) return false;
      // Publish the complete result together, never an empty-looking
      // line-item list after a partial or failed request.
      setBid(data);
      setPricing({
        mode: data.pricing_mode || "line_items",
        hours: data.hours != null ? String(data.hours) : "",
        hourly_rate: data.hourly_rate != null ? String(data.hourly_rate) : "",
        square_footage: data.square_footage != null ? String(data.square_footage) : "",
        rate_per_sqft: data.rate_per_sqft != null ? String(data.rate_per_sqft) : "",
        frequency: data.frequency || "",
        job_type: data.job_type || "commercial",
        client_email: data.client_email || "",
        title: data.title || "",
        client_name: data.client_name || "",
        description: data.description || "",
        valid_until: data.valid_until || "",
      });
      setItems(its.data);
      setWalkthroughs(wts.data);
      setRateAreaName(areaName);
      setReadState({ key: readKey, status: "ready" });
      return true;
    } catch {
      if (!current()) return false;
      setBid(null);
      setItems([]);
      setWalkthroughs([]);
      setRateAreaName("");
      setReadState({ key: readKey, status: "failed" });
      return false;
    }
  }

  useEffect(() => {
    if (!loading && company && allowed && isManager) load();
    return () => { loadVersion.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, readKey, allowed, isManager]);

  const lineTotal = items.reduce((s, it) => s + Number(it.quantity) * Number(it.unit_price), 0);
  const mode = bid?.pricing_mode || "line_items";
  const total =
    mode === "hourly"
      ? Number(bid.hours || 0) * Number(bid.hourly_rate || 0)
      : mode === "sqft"
      ? Number(bid.square_footage || 0) * Number(bid.rate_per_sqft || 0)
      : lineTotal;
  const isDraft = bid?.status === "draft";

  const freqText = bid?.frequency ? ` · ${FREQ_LABELS[bid.frequency] || bid.frequency}` : "";
  const jobText = bid?.job_type && bid.job_type !== "commercial" ? ` · ${JOB_LABELS[bid.job_type] || bid.job_type}` : "";
  const pricingSummary =
    mode === "hourly"
      ? `Hourly — ${bid.hours ?? "—"} hrs × $${Number(bid.hourly_rate || 0).toFixed(2)}/hr${freqText}${jobText}`
      : mode === "sqft"
      ? `Square footage — ${bid.square_footage ?? "—"} sq ft × $${Number(bid.rate_per_sqft || 0).toFixed(2)}/sq ft${freqText}${jobText}`
      : `Priced by line items${freqText}${jobText}`;

  async function saveDetails() {
    if (!pricing.title.trim() || !pricing.client_name.trim()) { alert("Title and client name are required."); return; }
    setSaving(true);
    const { error } = await supabase().from("bids").update({
      title: pricing.title.trim(),
      client_name: pricing.client_name.trim(),
      client_email: pricing.client_email.trim() || null,
      description: pricing.description.trim() || null,
      valid_until: pricing.valid_until || null,
    }).eq("id", bidId);
    setSaving(false);
    if (error) alert("Could not save: " + error.message);
    else load();
  }

  async function savePricing() {
    if (!isDraft) return;
    if(draftPending.current||!isManager||!allowed||readState.key!==readKey||readState.status!=="ready"||bid?.id!==bidId||bid?.company_id!==company?.id)return;
    const snapshot=pricing;let values,classification;
    try { values = validatedBidPricing(pricing);classification=bidClassification(snapshot); }
    catch (error) { alert(error.message); return; }
    const patch={...values,...classification};
    const generation=loadVersion.current;let reload=false;
    draftPending.current=true;setSaving(true);
    try{
      const {data:saved,error}=await supabase().from("bids").update(patch).eq("id",bidId).eq("company_id",company.id).eq("status","draft")
        .select("id,company_id,status,pricing_mode,hours,hourly_rate,square_footage,rate_per_sqft,frequency,job_type,client_email").single();
      if(generation!==loadVersion.current)return;
      if(error||!confirmedBidWrite(saved,{...patch,company_id:company.id,status:"draft"},bidId)){
        alert("Pricing save could not be confirmed. Check this draft before retrying.");return;
      }
      if(pricingNow.current!==snapshot){
        setBid(prev=>prev?.id===bidId?{...prev,...patch}:prev);
        alert("Pricing saved. Your newer unsaved edits are still in the editor.");
      }else reload=true;
    }catch{
      if(generation===loadVersion.current)alert("Pricing save could not be confirmed. Check this draft before retrying.");
    }finally{
      draftPending.current=false;
      setSaving(false);if(generation===loadVersion.current&&reload)load();
    }
  }

  async function addItem(e) {
    e.preventDefault();
    if (!isDraft) return; // Sent/accepted/declined bids are locked — see the Line items section.
    if(draftPending.current||!isManager||!allowed||readState.key!==readKey||readState.status!=="ready"||bid?.id!==bidId||bid?.company_id!==company?.id)return;
    const snapshot=form,priceSnapshot=pricing;let values;
    try { values = validatedBidItem(form); }
    catch (error) { alert(error.message); return; }
    const generation=loadVersion.current;let reload=false;
    draftPending.current=true;setSaving(true);
    try{
      // Recheck the draft before inserting any line. The existing database
      // policy remains authoritative; a concurrent finalization needs its own
      // transactional invariant beyond this client-side preflight.
      const parent=await supabase().from("bids").select("id,company_id,status").eq("id",bidId).eq("company_id",company.id).maybeSingle();
      if(generation!==loadVersion.current)return;
      if(parent.error||parent.data?.id!==bidId||parent.data?.company_id!==company.id||parent.data?.status!=="draft"){
        alert("This bid is not a verified draft. Reload before adding a line.");return;
      }
      const payload={bid_id:bidId,...values};
      const {data:saved,error}=await supabase().from("bid_items").insert(payload)
        .select("id,bid_id,description,quantity,unit_price").single();
      if(generation!==loadVersion.current)return;
      if(error||!confirmedBidWrite(saved,payload)){alert("Line save could not be confirmed. Check saved lines before retrying.");return;}
      setForm(current=>current===snapshot?{description:"",quantity:"1",unit_price:""}:current);
      // Do not clear newer pricing inputs when refreshing the list.
      if(pricingNow.current!==priceSnapshot){alert("Line saved. Refresh after saving or discarding your newer pricing edits.");}
      else reload=true;
    }catch{
      if(generation===loadVersion.current)alert("Line save could not be confirmed. Check saved lines before retrying.");
    }finally{
      draftPending.current=false;
      setSaving(false);if(generation===loadVersion.current&&reload)load();
    }
  }

  async function removeItem(id) {
    if (!isDraft) return; // Locked once the bid leaves draft.
    if (!confirm("Remove this line item?")) return;
    const { error } = await supabase().from("bid_items").delete().eq("id", id);
    if (error) alert("Could not remove: " + error.message);
    else load();
  }

  async function setStatus(status) {
    const { error } = await supabase().from("bids").update({ status }).eq("id", bidId);
    if (error) alert("Could not update status: " + error.message);
    else load();
  }

  function makeToken() {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  async function sendToClient() {
    const email = (pricing.client_email || bid.client_email || "").trim();
    if (!email || !email.includes("@")) {
      alert("Add the client's email above (in the Pricing section) first, then send.");
      return;
    }
    if (!confirm(`Email the approval link to ${email}?`)) return;
    setSaving(true);
    try {
      const { data: { session } } = await supabase().auth.getSession();
      const res = await fetch("/api/bids/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ bidId, to: email }),
      });
      const out = await res.json();
      if (!res.ok) { alert(out.error || "Could not send."); return; }
      await load();
      if (out.emailed) {
        alert(`Sent to ${email}. When they accept, a contract is created automatically.`);
      } else {
        try { await navigator.clipboard.writeText(out.link); } catch {}
        alert(`Email isn't configured yet — the approval link was copied instead. Text or email it to the client manually.${out.emailDebug ? ` (debug: ${out.emailDebug})` : ""}`);
      }
    } finally {
      setSaving(false);
    }
  }

  async function copyApprovalLink() {
    // Reload first so we never overwrite a token the email already sent.
    if (!(await load())) return;
    const { data: fresh } = await supabase().from("bids").select("approve_token").eq("id", bidId).maybeSingle();
    let token = fresh?.approve_token;
    if (!token) {
      token = makeToken();
      const { error } = await supabase().from("bids").update({ approve_token: token, status: "sent" }).eq("id", bidId);
      if (error) { alert("Could not create link: " + error.message); return; }
      await load();
    }
    const link = `${window.location.origin}/bid/${token}`;
    try {
      await navigator.clipboard.writeText(link);
      alert("Approval link copied — text or email it to the client. When they accept, a contract is created automatically.");
    } catch {
      prompt("Copy the approval link:", link);
    }
  }

  async function deleteBid() {
    if (!confirm("Delete this bid and all its line items?")) return;
    const { error } = await supabase().from("bids").delete().eq("id", bidId);
    if (error) alert("Could not delete: " + error.message);
    else router.replace(`/app/${company.id}/bids`);
  }

  // The change path for a bid that has left draft: the sent/accepted bid
  // itself never changes — a fresh draft copy carries the same client,
  // pricing and line items, and edits happen there instead.
  async function createRevisedCopy() {
    if (!confirm("Create a revised copy of this bid? The copy starts as a new draft with the same pricing and line items — this bid stays exactly as it is.")) return;
    setSaving(true);
    const sb = supabase();
    const baseTitle = (bid.title || "Bid").replace(/ \(revised copy\)$/, "");
    const { data: nb, error } = await sb.from("bids").insert({
      company_id: company.id,
      client_name: bid.client_name,
      client_email: bid.client_email || null,
      title: `${baseTitle} (revised copy)`,
      description: bid.description || null,
      location_id: bid.location_id || null,
      valid_until: bid.valid_until || null,
      status: "draft",
      pricing_mode: bid.pricing_mode || "line_items",
      hours: bid.pricing_mode === "hourly" ? bid.hours ?? null : null,
      hourly_rate: bid.pricing_mode === "hourly" ? bid.hourly_rate ?? null : null,
      square_footage: bid.pricing_mode === "sqft" ? bid.square_footage ?? null : null,
      rate_per_sqft: bid.pricing_mode === "sqft" ? bid.rate_per_sqft ?? null : null,
      frequency: bid.frequency || null,
      job_type: bid.job_type || "commercial",
    }).select("id").single();
    if (error) {
      setSaving(false);
      alert("Could not create the revised copy: " + error.message);
      return;
    }
    if (items.length > 0) {
      const rows = items.map((it) => ({
        bid_id: nb.id,
        description: it.description,
        quantity: it.quantity,
        unit_price: it.unit_price,
      }));
      const { error: iErr } = await sb.from("bid_items").insert(rows);
      if (iErr) {
        setSaving(false);
        alert("The revised copy was created, but its line items could not be copied: " + iErr.message);
        router.push(`/app/${company.id}/bids/${nb.id}`);
        return;
      }
    }
    setSaving(false);
    router.push(`/app/${company.id}/bids/${nb.id}`);
  }

  async function startWalkthrough() {
    const { data, error } = await supabase()
      .from("walkthroughs")
      .insert({
        company_id: company.id,
        location_id: bid.location_id || null,
        bid_id: bidId,
        name: `Walkthrough — ${bid.title}`,
      })
      .select("id")
      .single();
    if (error) alert("Could not start walkthrough: " + error.message);
    else router.push(`/app/${company.id}/walkthroughs/${data.id}`);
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
  if (readState.key !== readKey || readState.status === "loading") return <p>Loading…</p>;
  if (readState.status === "failed") return (
    <section className="panel" role="alert" style={{ padding: 22 }}>
      <h2>Could not verify this bid</h2>
      <p>The bid details, line items or linked records could not be loaded completely. No totals or proposal actions are available until the read succeeds.</p>
      <button type="button" onClick={load} style={button}>Retry</button>
      {" "}<Link href={`/app/${company.id}/bids`}>Back to all bids</Link>
    </section>
  );
  if (!bid) return <p>Loading…</p>;

  return (
    <div>
      <Link href={`/app/${company.id}/bids`} style={{ color: "var(--brand-deep)", fontWeight: 700, fontSize: "0.9rem" }}>
        ← All bids
      </Link>
      <p className="eyebrow" style={{ marginTop: 12 }}>BID • {STATUS_LABELS[bid.status].toUpperCase()}</p>
      <h2 style={{ fontSize: "1.8rem", margin: "4px 0" }}>{bid.title}</h2>
      <p style={{ color: "var(--muted)" }}>
        {bid.client_name}
        {bid.client_email ? ` • ${bid.client_email}` : ""}
        {bid.locations?.name ? ` • ${bid.locations.name}` : ""}
        {bid.valid_until ? ` • valid until ${bid.valid_until}` : ""}
      </p>
      {bid.description && (
        <div className="panel" style={{ padding: 18, marginTop: 8 }}>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>Scope of work</div>
          <div style={{ whiteSpace: "pre-line", lineHeight: 1.6 }}>{bid.description}</div>
        </div>
      )}

      {(bid.status === "draft" || bid.status === "sent" || bid.status === "declined") && (
        <details style={{ margin: "12px 0" }}>
          <summary style={{ cursor: "pointer", fontWeight: 700, color: "var(--brand-deep)" }}>Edit bid details</summary>
          <div style={{ display: "grid", gap: 8, maxWidth: 520, marginTop: 10 }}>
            <input value={pricing.title} onChange={(e) => setPricing({ ...pricing, title: e.target.value })} placeholder="Bid title" style={input} />
            <input value={pricing.client_name} onChange={(e) => setPricing({ ...pricing, client_name: e.target.value })} placeholder="Client name" style={input} />
            <input type="email" value={pricing.client_email} onChange={(e) => setPricing({ ...pricing, client_email: e.target.value })} placeholder="Client email (for sending the bid)" style={input} />
            <textarea value={pricing.description} onChange={(e) => setPricing({ ...pricing, description: e.target.value })} placeholder="Description" rows={3} style={input} />
            <label style={{ fontSize: "0.9rem", color: "var(--muted)" }}>Valid until
              <input type="date" value={pricing.valid_until} onChange={(e) => setPricing({ ...pricing, valid_until: e.target.value })} style={{ ...input, marginTop: 4 }} />
            </label>
            <button onClick={saveDetails} disabled={saving} style={{ ...button, marginTop: 4 }}>
              {saving ? "Saving…" : "Save details"}
            </button>
          </div>
        </details>
      )}

      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>Pricing</h3>
        {isDraft ? (
          <>
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: "0.9rem", color: "var(--muted)", marginBottom: 6 }}>Job type</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {JOB_TYPES.map((j) => (
                  <button
                    type="button"
                    key={j}
                    onClick={() => setPricing({ ...pricing, job_type: j })}
                    style={{
                      ...chip,
                      background: (pricing.job_type || "commercial") === j ? "var(--brand)" : "#fff",
                      color: (pricing.job_type || "commercial") === j ? "#fff" : "var(--ink)",
                    }}
                  >
                    {JOB_LABELS[j]}
                  </button>
                ))}
              </div>
            </div>
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: "0.9rem", color: "var(--muted)", marginBottom: 6 }}>How often will you visit?</div>
              <select
                value={pricing.frequency}
                onChange={(e) => setPricing({ ...pricing, frequency: e.target.value })}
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
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
              {Object.keys(MODE_LABELS).map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => setPricing({ ...pricing, mode: m })}
                  style={{
                    ...chip,
                    background: pricing.mode === m ? "var(--brand)" : "#fff",
                    color: pricing.mode === m ? "#fff" : "var(--ink)",
                  }}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
            {pricing.mode === "hourly" && (
              <>
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Estimated hours
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pricing.hours}
                    onChange={(e) => setPricing({ ...pricing, hours: e.target.value })}
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Rate per hour ($)
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pricing.hourly_rate}
                    onChange={(e) => setPricing({ ...pricing, hourly_rate: e.target.value })}
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
              </div>
              <RateGuidance companyId={company.id} kind="hour" />
              </>
            )}
            {pricing.mode === "sqft" && (
              <>
              <div style={{ display: "flex", gap: 8, marginBottom: 10 }}>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Square footage
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pricing.square_footage}
                    onChange={(e) => setPricing({ ...pricing, square_footage: e.target.value })}
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Rate per sq ft ($)
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={pricing.rate_per_sqft}
                    onChange={(e) => setPricing({ ...pricing, rate_per_sqft: e.target.value })}
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
              </div>
              <RateGuidance companyId={company.id} kind="sqft" />
              </>
            )}
            <div style={{ marginBottom: 10 }}>
              <div style={{ fontSize: "0.9rem", color: "var(--muted)", marginBottom: 6 }}>Client email (for sending the bid)</div>
              <input
                type="email"
                value={pricing.client_email}
                onChange={(e) => setPricing({ ...pricing, client_email: e.target.value })}
                placeholder="client@example.com"
                style={input}
              />
            </div>
            <button onClick={savePricing} disabled={saving} style={{ ...button, marginBottom: 10 }}>
              {saving ? "Saving…" : "Save pricing"}
            </button>
          </>
        ) : (
          <>
            <p style={{ color: "var(--muted)", marginTop: 0 }}>{pricingSummary}</p>
            {mode !== "line_items" && (bid.status === "sent" || bid.status === "accepted") && (
              <>
                <p style={{ color: "var(--muted)" }}>
                  Pricing is locked because this bid has been {bid.status === "accepted" ? "accepted at these prices" : "sent to the client"}.
                  To change it, create a revised copy — the copy starts as a new draft, and this bid stays exactly as it is.
                </p>
                <button onClick={createRevisedCopy} disabled={saving} style={{ ...button, marginBottom: 10 }}>
                  {saving ? "Creating…" : "Create revised copy"}
                </button>
              </>
            )}
          </>
        )}
        <p style={{ fontWeight: 800, fontSize: "1.2rem", marginBottom: 0 }}>
          {bid?.frequency === "one-time" ? (
            <>Total (one-time): ${total.toFixed(2)}</>
          ) : (
            <>Total: ${total.toFixed(2)} per visit
              {bid?.frequency && (
                <span style={{ fontWeight: 400, fontSize: "0.95rem", color: "var(--muted)" }}>
                  {" "}· ~${(total * ({ weekly: 4.33, "2x-week": 8.67, "3x-week": 13, "5x-week": 21.67, biweekly: 2.17, monthly: 1 }[bid.frequency] || 4.33)).toFixed(2)}/mo
                </span>
              )}
            </>
          )}
        </p>
        <RateLookup
          companyId={company.id}
          defaultArea={rateAreaName || bid.locations?.address || ""}
          frequency={pricing.frequency}
          jobType={pricing.job_type}
        />
      </section>

      {mode === "line_items" && (
      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>Line items</h3>
        {items.length === 0 && <p style={{ color: "var(--muted)" }}>{isDraft ? "No line items yet — add the first below." : "No line items."}</p>}
        <div style={{ display: "grid", gap: 8, marginBottom: 14 }}>
          {items.map((it) => (
            <div key={it.id} className="portal-card" style={{ minHeight: 0, padding: "12px 16px", display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ flex: 1 }}>
                <strong>{it.description}</strong>
                <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                  {it.quantity} × ${Number(it.unit_price).toFixed(2)}
                </div>
              </div>
              <strong>${(Number(it.quantity) * Number(it.unit_price)).toFixed(2)}</strong>
              {isDraft && <button onClick={() => removeItem(it.id)} style={dangerButton}>✕</button>}
            </div>
          ))}
        </div>
        {isDraft ? (
        <form onSubmit={addItem} style={{ display: "grid", gap: 10, maxWidth: 520, marginTop: 12 }}>
          <input
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Line item (e.g. Weekly cleaning — 4 visits)"
            style={input}
          />
          <div style={{ display: "flex", gap: 8 }}>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              Qty
              <input
                type="number"
                min="0"
                step="any"
                value={form.quantity}
                onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                style={{ ...input, marginTop: 6 }}
              />
            </label>
            <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
              Unit price ($)
              <input
                type="number"
                min="0"
                step="any"
                value={form.unit_price}
                onChange={(e) => setForm({ ...form, unit_price: e.target.value })}
                style={{ ...input, marginTop: 6 }}
              />
            </label>
          </div>
          <button type="submit" disabled={saving} style={button}>
            {saving ? "Adding…" : "Add line item"}
          </button>
        </form>
        ) : (
          <div style={{ marginTop: 12 }}>
            <p style={{ color: "var(--muted)", marginTop: 0 }}>
              {bid.status === "accepted" ? (
                <>These line items are locked — the client accepted this bid at exactly these prices. To offer different pricing, create a revised copy: it starts as a new draft with the same items, and this bid stays as accepted.</>
              ) : bid.status === "sent" ? (
                <>These line items are locked — the client sees exactly these prices on the bid you sent. To change pricing, create a revised copy: it starts as a new draft with the same items, and this bid stays as sent.</>
              ) : (
                <>These line items are locked because this bid was declined. Mark it as a draft below to edit it again, or start a fresh bid.</>
              )}
            </p>
            {(bid.status === "sent" || bid.status === "accepted") && (
              <button onClick={createRevisedCopy} disabled={saving} style={button}>
                {saving ? "Creating…" : "Create revised copy"}
              </button>
            )}
          </div>
        )}
      </section>
      )}

      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>Walkthrough</h3>
        {walkthroughs.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {walkthroughs.map((w) => (
              <Link
                key={w.id}
                href={`/app/${company.id}/walkthroughs/${w.id}`}
                style={{ color: "var(--brand-deep)", fontWeight: 700 }}
              >
                {w.name} →
              </Link>
            ))}
            <button onClick={startWalkthrough} style={{ ...button, marginTop: 8, alignSelf: "flex-start" }}>
              Start another walkthrough
            </button>
          </div>
        ) : (
          <div>
            <p style={{ color: "var(--muted)", margin: "0 0 12px" }}>
              Walk the building room by room — measure each area and check off cleaning tasks. The total square footage feeds this bid.
            </p>
            <button onClick={startWalkthrough} style={button}>
              Start walkthrough
            </button>
          </div>
        )}
      </section>

      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <h3 style={{ marginTop: 0 }}>Status</h3>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {(NEXT_STATUS[bid.status] || []).map((s) => (
            <button key={s} onClick={() => setStatus(s)} style={button}>
              Mark {STATUS_LABELS[s].toLowerCase()}
            </button>
          ))}
          {NEXT_STATUS[bid.status]?.length === 0 && (
            <p style={{ color: "var(--muted)" }}>This bid is {STATUS_LABELS[bid.status].toLowerCase()} — no further actions.</p>
          )}
        </div>
        {(bid.status === "draft" || bid.status === "sent" || bid.status === "declined") && (
          <>
            <button onClick={sendToClient} disabled={saving} style={{ ...button, marginTop: 12 }}>
              {saving ? "Sending…" : "Send to client by email"}
            </button>
            <button onClick={copyApprovalLink} style={{ ...button, marginTop: 12, background: "#fff", color: "var(--ink)", border: "1px solid var(--line)" }}>
              {bid.approve_token ? "Copy approval link" : "Copy approval link instead"}
            </button>
            {bid.approve_token && (
              <div style={{ marginTop: 8 }}>
                <a
                  href={`/bid/${bid.approve_token}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: "0.9rem", fontWeight: 700, color: "var(--brand-deep)" }}
                >
                  Open client view →
                </a>
              </div>
            )}
          </>
        )}
        <button onClick={deleteBid} style={{ ...dangerButton, marginTop: 16 }}>
          Delete bid
        </button>
      </section>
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
  padding: "12px 22px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer",
};

const dangerButton = {
  border: "1px solid #f0c9c4",
  background: "#fff",
  color: "#b3261e",
  borderRadius: 999,
  padding: "7px 14px",
  fontWeight: 700,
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
