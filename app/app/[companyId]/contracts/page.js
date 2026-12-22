"use client";

import FieldPractice from "../../../../components/FieldPractice";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { canUseWithRole } from "../../../../lib/tiers";
import { buildContractText } from "../../../../lib/contracts";
import { getUser } from "../../../../lib/session";

function makeToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

const emptyForm = {
  bid_id: "", client_name: "", client_email: "", location_id: "",
  scope: "", start_date: "", end_date: "", visits_per_week: "",
  price_per_visit: "", extra_clean_price: "", heavy_clean_price: "",
  yearly_increase_pct: "3",
};

export default function ContractsPage() {
  const { company, member, loading } = useCompany();
  return <CompanyContracts key={[company?.id,member?.role,company?.effectiveTier||company?.tier].join("/")}/>;
}
function CompanyContracts(){
  const { company, member, loading } = useCompany();
  const latest=useRef(0);
  const [read,setRead]=useState("loading");
  const [query,search]=useState("");
  const [status,filter]=useState("");
  const [contracts, setContracts] = useState([]);
  const [locations, setLocations] = useState([]);
  const [bids, setBids] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [bidImportBusy, setBidImportBusy] = useState(false);
  const [bidImportError, setBidImportError] = useState("");
  const bidImportVersion = useRef(0);
  const [amendFor, setAmendFor] = useState(null);
  const [amendForm, setAmendForm] = useState({ title: "", description: "", price_per_visit: "", visits_per_week: "", end_date: "" });
  const [amendBusy, setAmendBusy] = useState(false);
  const [cancelFor, setCancelFor] = useState(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelBusy, setCancelBusy] = useState(false);

  const isManager = member && (member.role === "owner" || member.role === "admin");
  const allowed = canUseWithRole(company?.effectiveTier || company?.tier, "contracts", member?.role);

  async function load() {
    const seq=++latest.current;
    setRead("loading");
    try{
      const sb=supabase();
      const [cs,locs,bd]=await Promise.all([
        sb.from("contracts").select("*, locations(name)").eq("company_id",company.id).order("created_at",{ascending:false}),
        sb.from("locations").select("id, name").eq("company_id",company.id).order("name"),
        sb.from("bids").select("id, title, client_name, location_id, description, pricing_mode, hours, hourly_rate, square_footage, rate_per_sqft, frequency").eq("company_id",company.id).eq("status","accepted").order("created_at",{ascending:false})
      ]);
      if(seq!==latest.current)return;
      if([cs,locs,bd].some(r=>r.error||!Array.isArray(r.data)))throw Error("Incomplete contract records");
      setContracts(cs.data);setLocations(locs.data);setBids(bd.data);setRead("ready");
    }catch{
      if(seq===latest.current)setRead("failed");
    }
  }

  useEffect(() => {
    if (!loading && company && isManager && allowed) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company, member]);

  function formToContract() {
    const loc = locations.find((l) => l.id === form.location_id);
    const scope = form.scope.split("\n").map((s) => s.trim()).filter(Boolean);
    return {
      companyName: company.name,
      clientName: form.client_name.trim(),
      locationName: loc ? loc.name : "",
      scopeOfWork: scope,
      startDate: form.start_date,
      endDate: form.end_date || null,
      visitsPerWeek: form.visits_per_week ? parseInt(form.visits_per_week, 10) : null,
      pricePerVisit: form.price_per_visit ? parseFloat(form.price_per_visit) : null,
      yearlyIncreasePct: form.yearly_increase_pct ? parseFloat(form.yearly_increase_pct) : 3,
      extraCleanPrice: form.extra_clean_price ? parseFloat(form.extra_clean_price) : null,
      heavyCleanPrice: form.heavy_clean_price ? parseFloat(form.heavy_clean_price) : null,
    };
  }

  async function importAcceptedBid(bidId) {
    const request = ++bidImportVersion.current;
    setBidImportError("");
    if (!bidId) {
      setForm(previous => ({ ...previous, bid_id: "" }));
      setBidImportBusy(false);
      return;
    }
    const bid = bids.find(x => x.id === bidId);
    if (!bid) {
      setBidImportError("Accepted bid could not be verified. Choose another bid or use a manual contract.");
      return;
    }
    // The stored visits_per_week column is an integer. Do not silently
    // truncate an accepted biweekly/monthly schedule to zero.
    if (["biweekly", "monthly"].includes(bid.frequency)) {
      setBidImportError("This bid uses a biweekly or monthly schedule that the current weekly-visits contract field cannot represent. Do not create a contract with an incorrect frequency.");
      return;
    }
    setBidImportBusy(true);
    try {
      let perVisit;
      const mode = bid.pricing_mode || "line_items";
      const numeric = value => value !== "" && value != null && Number.isFinite(Number(value)) && Number(value) >= 0;
      if (mode === "hourly" || mode === "sqft") {
        const pair = mode === "hourly" ? [bid.hours, bid.hourly_rate] : [bid.square_footage, bid.rate_per_sqft];
        if (!pair.every(numeric)) throw Error("The accepted bid has an unverified rate or quantity.");
        perVisit = Number(pair[0]) * Number(pair[1]);
      } else if (mode === "line_items") {
        const { data: items, error, count } = await supabase().from("bid_items")
          .select("quantity, unit_price", { count: "exact" }).eq("bid_id", bidId);
        if (error || !Array.isArray(items) || items.length === 0 || count !== items.length || !items.every(i => numeric(i.quantity) && numeric(i.unit_price))) {
          throw Error("The accepted bid's line-item prices could not be verified.");
        }
        perVisit = items.reduce((sum, item) => sum + Number(item.quantity) * Number(item.unit_price), 0);
      } else throw Error("The accepted bid's pricing mode could not be verified.");
      if (!Number.isFinite(perVisit) || perVisit < 0) throw Error("The accepted bid's total could not be verified.");
      if (request !== bidImportVersion.current) return;
      const visitsPerWeek = { weekly: 1, "2x-week": 2, "3x-week": 3, "5x-week": 5 }[bid.frequency] || "";
      setForm(previous => ({
        ...previous, bid_id: bidId, client_name: bid.client_name || "", location_id: bid.location_id || "",
        scope: bid.description || "", price_per_visit: String(Math.round(perVisit * 100) / 100),
        visits_per_week: visitsPerWeek === "" ? "" : String(visitsPerWeek),
      }));
      setPreview(null);
    } catch (error) {
      if (request === bidImportVersion.current) setBidImportError(error.message + " No bid details were imported.");
    } finally {
      if (request === bidImportVersion.current) setBidImportBusy(false);
    }
  }

  async function saveContract(e) {
    e.preventDefault();
    if (bidImportBusy || bidImportError) return;
    if (!form.client_name.trim() || !form.start_date) {
      alert("Client name and start date are required.");
      return;
    }
    setBusy(true);
    try {
      const c = formToContract();
      const terms = buildContractText(c);
      const scope = c.scopeOfWork.map((t) => ({ task: t }));
      const { data, error } = await supabase().from("contracts").insert({
        company_id: company.id,
        location_id: form.location_id || null,
        bid_id: form.bid_id || null,
        client_name: c.clientName,
        client_email: form.client_email.trim() || null,
        scope_of_work: scope,
        start_date: c.startDate,
        end_date: c.endDate,
        visits_per_week: c.visitsPerWeek,
        price_per_visit: c.pricePerVisit,
        yearly_increase_pct: c.yearlyIncreasePct,
        extra_clean_price: c.extraCleanPrice,
        heavy_clean_price: c.heavyCleanPrice,
        terms_text: terms,
        status: "draft",
        sign_token: makeToken(),
      }).select().single();
      if (error) throw error;
      setForm(emptyForm);
      setShowForm(false);
      setPreview(null);
      await load();
      alert("Contract created. Copy the signing link from the list and send it to the client.");
    } catch (err) {
      alert("Could not save contract: " + err.message);
    }
    setBusy(false);
  }

  function signingLink(token) {
    return `${window.location.origin}/contract/${token}`;
  }

  async function copyLink(token) {
    try {
      await navigator.clipboard.writeText(signingLink(token));
      alert("Signing link copied — text or email it to the client.");
    } catch {
      prompt("Copy the signing link:", signingLink(token));
    }
  }

  async function markSent(id) {
    const { error } = await supabase().from("contracts").update({ status: "sent" }).eq("id", id);
    if (!error) load();
  }

  async function deleteContract(id) {
    if (!window.confirm("Delete this contract?")) return;
    const { error } = await supabase().from("contracts").delete().eq("id", id);
    if (error) alert("Could not delete: " + error.message);
    else load();
  }

  // A contract that has left draft is a record, not a draft: it is never
  // deleted. Cancelling keeps the contract, its terms, and (when signed)
  // the client's signature on file, marked cancelled with the reason,
  // date, and manager recorded — the same pattern as invoice voids.
  async function cancelContract(e) {
    e.preventDefault();
    if (!cancelFor) return;
    const reason = cancelReason.trim();
    if (reason.length < 10 || reason.length > 500) {
      alert("Give a reason of 10–500 characters — it stays on the contract record.");
      return;
    }
    setCancelBusy(true);
    try {
      const user = await getUser();
      if (!user?.id) throw new Error("Sign in as an owner or admin first.");
      const { error } = await supabase().from("contracts").update({
        status: "cancelled",
        cancelled_at: new Date().toISOString(),
        cancelled_by: user.id,
        cancel_reason: reason,
      }).eq("id", cancelFor.id);
      if (error) throw error;
      setCancelFor(null);
      setCancelReason("");
      await load();
    } catch (err) {
      alert("Could not cancel contract: " + err.message);
    } finally {
      setCancelBusy(false);
    }
  }

  async function createAmendment(e) {
    e.preventDefault();
    if (!amendFor) return;
    setAmendBusy(true);
    try {
      const changes = {};
      if (amendForm.price_per_visit) changes.price_per_visit = Number(amendForm.price_per_visit);
      if (amendForm.visits_per_week) changes.visits_per_week = Number(amendForm.visits_per_week);
      if (amendForm.end_date) changes.end_date = amendForm.end_date;
      const { data: { session } } = await supabase().auth.getSession();
      if (!session?.access_token) throw new Error("Sign in as an owner or admin first.");
      const res = await fetch("/api/amendments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({
          contract_id: amendFor.id,
          company_id: company.id,
          title: amendForm.title,
          description: amendForm.description,
          changes,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Failed");
      alert("Amendment sent! The client will see it in their portal.");
      setAmendFor(null);
      setAmendForm({ title: "", description: "", price_per_visit: "", visits_per_week: "", end_date: "" });
    } catch (err) {
      alert("Could not create amendment: " + err.message);
    } finally {
      setAmendBusy(false);
    }
  }

  if (loading || !company) return <p>Loading…</p>;
  if (!isManager) return <p>Only owners and admins can manage contracts.</p>;
  if (!allowed) return <p>Contracts are a Pro feature. <a href={`/app/${company.id}/plans`}>See plans →</a></p>;

  if(read==="loading")return <p role="status">Loading contracts, locations and accepted bids…</p>;
  if(read==="failed")return <p role="alert">The contract list or its supporting records could not load. <button onClick={load}>Retry</button></p>;
  const terms=query.trim().toLowerCase().split(/\s+/);
  const shown=contracts.filter(c=>(!status||c.status===status)&&terms.every(t=>[c.client_name,c.client_email,c.locations?.name,c.start_date,c.end_date,c.status].join(" ").toLowerCase().includes(t)));
  const statusColor = (s) =>
    s === "signed" ? "#1e8e4d" : s === "sent" || s === "viewed" ? "#b7791f" : "var(--muted)";

  return (
    <div>
      <p className="eyebrow">CONTRACTS</p>
      <h2 style={{ fontSize: "1.8rem" }}>Client contracts</h2>
      <FieldPractice initial="contract" />
      <p style={{ color: "var(--muted)" }}>
        Generate a contract from a bid or from scratch. The client signs online — yearly increase,
        holiday, and severe-weather clauses are included automatically.
      </p>

      <button onClick={() => { setShowForm(!showForm); setPreview(null); }} style={button}>
        {showForm ? "Cancel" : "+ New contract"}
      </button>

      {showForm && (
        <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
          <form onSubmit={saveContract} style={{ display: "grid", gap: 10, maxWidth: 560 }}>
            {bids.length > 0 && (
              <select value={form.bid_id} onChange={(e) => importAcceptedBid(e.target.value)} disabled={bidImportBusy} style={input}>
                <option value="">From accepted bid… (optional)</option>
                {bids.map((b) => <option key={b.id} value={b.id}>{b.title} — {b.client_name}</option>)}
              </select>
            )}
            {bidImportError && <div role="alert"><p>{bidImportError}</p><button type="button" onClick={() => importAcceptedBid("")}>Clear the bid selection and enter a manual contract</button></div>}
            {bidImportBusy && <p role="status">Checking accepted bid details…</p>}
            <div style={{ display: "flex", gap: 8 }}>
              <input required placeholder="Client name" value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} style={{ ...input, flex: 1 }} />
              <input placeholder="Client email" type="email" value={form.client_email} onChange={(e) => setForm({ ...form, client_email: e.target.value })} style={{ ...input, flex: 1 }} />
            </div>
            <select value={form.location_id} onChange={(e) => setForm({ ...form, location_id: e.target.value })} style={input}>
              <option value="">Service location…</option>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            <textarea placeholder={"Scope of work — one task per line\nExample:\nClean all restrooms\nVacuum offices\nEmpty trash"} value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })} rows={5} style={input} />
            <div style={{ display: "flex", gap: 8 }}>
              <label style={lbl}>Start <input type="date" required value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} style={input} /></label>
              <label style={lbl}>End <input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} style={input} /></label>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <label style={lbl}>Visits/week <input type="number" min="1" max="7" value={form.visits_per_week} onChange={(e) => setForm({ ...form, visits_per_week: e.target.value })} style={input} /></label>
              <label style={lbl}>Price/visit ($) <input type="number" min="0" step="0.01" value={form.price_per_visit} onChange={(e) => setForm({ ...form, price_per_visit: e.target.value })} style={input} /></label>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <label style={lbl}>Extra clean ($) <input type="number" min="0" step="0.01" value={form.extra_clean_price} onChange={(e) => setForm({ ...form, extra_clean_price: e.target.value })} style={input} /></label>
              <label style={lbl}>Heavy clean ($) <input type="number" min="0" step="0.01" value={form.heavy_clean_price} onChange={(e) => setForm({ ...form, heavy_clean_price: e.target.value })} style={input} /></label>
              <label style={lbl}>Yearly increase % <input type="number" min="0" step="0.1" value={form.yearly_increase_pct} onChange={(e) => setForm({ ...form, yearly_increase_pct: e.target.value })} style={input} /></label>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" disabled={bidImportBusy || Boolean(bidImportError)} onClick={() => setPreview(buildContractText(formToContract()))} style={secondaryButton}>Preview terms</button>
              <button type="submit" disabled={busy || bidImportBusy || Boolean(bidImportError)} style={button}>{busy ? "Saving…" : "Create contract"}</button>
            </div>
          </form>
          {preview && (
            <pre style={{ whiteSpace: "pre-wrap", background: "#f7f7f8", borderRadius: 12, padding: 16, marginTop: 14, fontSize: "0.85rem" }}>{preview}</pre>
          )}
        </section>
      )}

      <div style={{ display: "grid", gap: 10, marginTop: 18 }}>
        {contracts.length === 0 && <p style={{ color: "var(--muted)" }}>No contracts yet.</p>}
        <label>Find by client, location, status or date<input type="search" value={query} onChange={e=>search(e.target.value)}/></label>
        <label>Contract status<select value={status} onChange={e=>filter(e.target.value)}><option value="">All statuses</option>{[...new Set(contracts.map(c=>c.status).filter(Boolean))].sort().map(x=><option key={x}>{x}</option>)}</select></label>
        <p role="status">{shown.length} of {contracts.length} loaded contracts</p>
        {shown.map((c) => (
          <div key={c.id} className="portal-card" style={{ minHeight: 0, padding: "16px 20px", ...(c.status === "cancelled" ? { opacity: 0.75 } : {}) }}>
            <span className="card-kicker">
              <strong style={{ color: statusColor(c.status) }}>{c.status.toUpperCase()}</strong>
              {" • "}{c.client_name}{c.locations?.name ? ` • ${c.locations.name}` : ""}
              {" • "}{c.start_date}{c.end_date ? ` → ${c.end_date}` : ""}
            </span>
            {c.status === "signed" && (
              <div style={{ margin: "6px 0 0" }}>
                <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Signed by {c.signed_name} on {new Date(c.signed_at).toLocaleDateString()}
                </p>
                {c.signature_image && (
                  <img
                    src={c.signature_image}
                    alt="Client signature"
                    style={{ marginTop: 6, maxWidth: 280, border: "1px solid var(--line)", borderRadius: 8, background: "#fff" }}
                  />
                )}
              </div>
            )}
            {c.status === "cancelled" && (
              <p style={{ margin: "6px 0 0", fontSize: "0.9rem", color: "var(--muted)" }}>
                Cancelled{c.cancelled_at ? ` on ${new Date(c.cancelled_at).toLocaleDateString()}` : ""}
                {c.cancel_reason ? ` — ${c.cancel_reason}` : ""}
                {" "}This contract stays on file as a record and can&apos;t be deleted.
              </p>
            )}
            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              {c.sign_token && !["signed", "cancelled", "expired"].includes(c.status) && (
                <>
                  <button onClick={() => copyLink(c.sign_token)} style={smallButton}>Copy signing link</button>
                  {c.status === "draft" && <button onClick={() => markSent(c.id)} style={smallButton}>Mark as sent</button>}
                </>
              )}
              {(c.status === "sent" || c.status === "signed") && (
                <button onClick={() => setAmendFor(c)} style={smallButton}>Propose amendment</button>
              )}
              {["sent", "viewed", "signed"].includes(c.status) && (
                <button onClick={() => { setCancelFor(c); setCancelReason(""); }} style={smallDanger}>Cancel contract</button>
              )}
              {c.status === "draft" && (
                <button onClick={() => deleteContract(c.id)} style={smallDanger}>Delete</button>
              )}
            </div>
            {c.terms_text && (
              <details style={{ marginTop: 12, border: "2px solid var(--brand)", borderRadius: 12, padding: "10px 14px", background: "var(--brand-soft)" }}>
                <summary style={{ cursor: "pointer", fontWeight: 800, fontSize: "1rem", color: "var(--brand-deep)" }}>
                  📄 Cleaning Service Agreement terms — tap to read the full terms before signing
                </summary>
                <div style={{ whiteSpace: "pre-line", fontSize: "0.85rem", lineHeight: 1.6, marginTop: 8, padding: 14, background: "var(--bg-soft)", borderRadius: 8 }}>
                  {c.terms_text}
                </div>
              </details>
            )}
          </div>
        ))}
      </div>

      {amendFor && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}>
          <form onSubmit={createAmendment} style={{ background: "#fff", borderRadius: 16, padding: 24, maxWidth: 520, width: "100%", display: "grid", gap: 12, maxHeight: "90vh", overflowY: "auto" }}>
            <h3 style={{ margin: 0 }}>Propose amendment</h3>
            <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>
              For {amendFor.client_name}. The client will see this in their portal and can sign it there.
            </p>
            <label style={lbl}>Title
              <input required value={amendForm.title} onChange={(e) => setAmendForm({ ...amendForm, title: e.target.value })} placeholder="e.g. Price adjustment — Jan 2026" style={input} />
            </label>
            <label style={lbl}>What changes (client will read this)
              <textarea required value={amendForm.description} onChange={(e) => setAmendForm({ ...amendForm, description: e.target.value })} rows={4} placeholder="Describe the change in plain language…" style={input} />
            </label>
            <div style={{ display: "flex", gap: 8 }}>
              <label style={lbl}>New price/visit ($)
                <input type="number" step="0.01" value={amendForm.price_per_visit} onChange={(e) => setAmendForm({ ...amendForm, price_per_visit: e.target.value })} placeholder="Optional" style={input} />
              </label>
              <label style={lbl}>Visits/week
                <input type="number" value={amendForm.visits_per_week} onChange={(e) => setAmendForm({ ...amendForm, visits_per_week: e.target.value })} placeholder="Optional" style={input} />
              </label>
            </div>
            <label style={lbl}>New end date
              <input type="date" value={amendForm.end_date} onChange={(e) => setAmendForm({ ...amendForm, end_date: e.target.value })} style={input} />
            </label>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setAmendFor(null)} style={secondaryButton}>Cancel</button>
              <button type="submit" disabled={amendBusy} style={button}>{amendBusy ? "Sending…" : "Send amendment"}</button>
            </div>
          </form>
        </div>
      )}

      {cancelFor && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 50, padding: 16 }}>
          <form onSubmit={cancelContract} style={{ background: "#fff", borderRadius: 16, padding: 24, maxWidth: 520, width: "100%", display: "grid", gap: 12, maxHeight: "90vh", overflowY: "auto" }}>
            <h3 style={{ margin: 0 }}>Cancel this contract?</h3>
            <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>
              For {cancelFor.client_name}.{" "}
              {cancelFor.status === "signed"
                ? "This contract is signed, and signed contracts are legal records — they aren't deleted. Cancelling keeps the contract, its terms, and the client's signature on file, marked cancelled, with your reason recorded."
                : "This contract has been sent to the client, so it isn't deleted. Cancelling keeps it on file, marked cancelled with your reason recorded, and the client can no longer sign it."}
            </p>
            <label style={lbl}>Why is this contract being cancelled? (10–500 characters)
              <textarea required value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} rows={3} placeholder="e.g. Client closed this location; replaced by a new contract…" style={input} />
            </label>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" onClick={() => setCancelFor(null)} style={secondaryButton}>Keep contract</button>
              <button type="submit" disabled={cancelBusy} style={dangerButton}>{cancelBusy ? "Cancelling…" : "Cancel contract"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

const input = { padding: "11px 13px", borderRadius: 12, border: "1px solid var(--line)", fontSize: "1rem", width: "100%" };
const lbl = { flex: 1, fontSize: "0.85rem", color: "var(--muted)", display: "grid", gap: 4 };
const button = { padding: "12px 22px", borderRadius: 999, border: "none", background: "var(--brand)", color: "#fff", fontWeight: 800, cursor: "pointer" };
const dangerButton = { padding: "12px 22px", borderRadius: 999, border: "none", background: "#b3261e", color: "#fff", fontWeight: 800, cursor: "pointer" };
const secondaryButton = { padding: "12px 22px", borderRadius: 999, border: "1px solid var(--line)", background: "#fff", fontWeight: 700, cursor: "pointer" };
const smallButton = { border: "1px solid var(--line)", background: "#fff", borderRadius: 999, padding: "7px 14px", fontWeight: 700, cursor: "pointer", fontSize: "0.85rem" };
const smallDanger = { border: "1px solid #f0c9c4", background: "#fff", color: "#b3261e", borderRadius: 999, padding: "7px 14px", fontWeight: 700, cursor: "pointer", fontSize: "0.85rem" };
