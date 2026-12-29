"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../../lib/supabase";
import { useCompany } from "../../../../../lib/company-context";
import { canUseWithRole } from "../../../../../lib/tiers";
import { roleRank } from "../../../../../lib/roles";
import { chicagoToday } from "../../../../../lib/dates";

// One customer's page in the company customer book (CRM v1, Wendy,
// 2026-12-29): contact details, the sites linked to this customer,
// their recent work orders and invoices READ from the records the app
// already keeps (nothing copied, nothing re-typed), the dated notes
// timeline, and follow-ups with due dates. Money figures follow the
// invoicing basis and are manager material — a supervisor sees the
// work, never the figures, and the page does not even query invoices
// for them. Protected areas are not read here: no time entries, no
// Communication Book, no shift videos.

function money(n) {
  const v = Number(n) || 0;
  return `$${v.toFixed(2)}`;
}

const WO_STATUS = {
  open: "Open",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

export default function CustomerPage() {
  const { company, member } = useCompany();
  const params = useParams();
  return (
    <CompanyCustomer
      key={JSON.stringify([params.id, company?.id, member?.id, member?.role, company?.effectiveTier || company?.tier])}
      customerId={params.id}
    />
  );
}

function CompanyCustomer({ customerId }) {
  const { company, member, loading } = useCompany();
  const request = useRef(0);
  const [readState, setReadState] = useState("loading");
  const [customer, setCustomer] = useState(null);
  const [sites, setSites] = useState([]);
  const [allSites, setAllSites] = useState([]);
  const [orders, setOrders] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [notes, setNotes] = useState([]);
  const [notesError, setNotesError] = useState(false);
  const [followups, setFollowups] = useState([]);
  const [followupsError, setFollowupsError] = useState(false);
  const [ordersError, setOrdersError] = useState(false);
  const [invoicesError, setInvoicesError] = useState(false);
  const [linkPick, setLinkPick] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [fuTitle, setFuTitle] = useState("");
  const [fuDue, setFuDue] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const rank = roleRank(member?.role) || 0;
  const allowed = rank >= 1 && canUseWithRole(company?.effectiveTier || company?.tier, "customers", member?.role);
  const canWrite = rank >= 2;
  const today = chicagoToday(company?.timezone);

  async function load() {
    const current = ++request.current;
    setReadState("loading");
    try {
      const sb = supabase();
      const { data: row, error } = await sb
        .from("customers")
        .select("id, name, contact_name, phone, email, address, notes, created_at")
        .eq("company_id", company.id)
        .eq("id", customerId)
        .maybeSingle();
      if (error) throw error;
      if (current !== request.current) return;
      if (!row) {
        setCustomer(null);
        setReadState("ready");
        return;
      }
      setCustomer(row);
      // The link rows are the attribution basis for everything below:
      // if they fail to load, the page says so and stops rather than
      // showing a customer with no history that only LOOKS empty.
      const [links, notesRes, fuRes, sitesRes] = await Promise.all([
        sb.from("customer_locations").select("location_id, created_at").eq("company_id", company.id).eq("customer_id", customerId),
        sb.from("customer_notes")
          .select("id, body, author_name, created_at")
          .eq("company_id", company.id)
          .eq("customer_id", customerId)
          .order("created_at", { ascending: false }),
        sb.from("customer_followups")
          .select("id, title, due_date, done_at, created_at")
          .eq("company_id", company.id)
          .eq("customer_id", customerId)
          .order("due_date"),
        sb.from("locations").select("id, name, address").eq("company_id", company.id).order("name"),
      ]);
      if (current !== request.current) return;
      if (links.error || sitesRes.error) throw links.error || sitesRes.error;
      const linkedSince = new Map((links.data || []).map((l) => [l.location_id, l.created_at]));
      const locationIds = [...linkedSince.keys()];
      const siteRows = (sitesRes.data || []).filter((s) => linkedSince.has(s.id));
      setSites(siteRows);
      setAllSites(sitesRes.data || []);
      setNotes(notesRes.data || []);
      setNotesError(Boolean(notesRes.error));
      setFollowups(fuRes.data || []);
      setFollowupsError(Boolean(fuRes.error));
      if (locationIds.length > 0) {
        // History is attributed from the day each site was LINKED to
        // this customer. Work and invoices from before the link stay
        // with the site's own history — so unlinking a site from one
        // customer and linking it to another can never pull the first
        // customer's old bills onto the second customer's page.
        const orderReads = locationIds.map((locId) =>
          sb.from("work_orders")
            .select("id, title, status, due_date, created_at")
            .eq("company_id", company.id)
            .eq("location_id", locId)
            .gte("created_at", linkedSince.get(locId))
            .order("created_at", { ascending: false })
            .limit(8)
        );
        const invoiceReads = canWrite
          ? locationIds.map((locId) =>
              sb.from("invoices")
                .select("id, invoice_number, status, total, amount_paid, issue_date")
                .eq("company_id", company.id)
                .eq("location_id", locId)
                .gte("issue_date", String(linkedSince.get(locId)).slice(0, 10))
                .order("issue_date", { ascending: false })
                .limit(8)
            )
          : [];
        const results = await Promise.all([...orderReads, ...invoiceReads]);
        if (current !== request.current) return;
        const orderResults = results.slice(0, orderReads.length);
        const invoiceResults = results.slice(orderReads.length);
        setOrdersError(orderResults.some((r) => r.error));
        setOrders(
          orderResults
            .flatMap((r) => r.data || [])
            .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
            .slice(0, 8)
        );
        setInvoicesError(invoiceResults.some((r) => r.error));
        setInvoices(
          invoiceResults
            .flatMap((r) => r.data || [])
            .sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date)))
            .slice(0, 8)
        );
      } else {
        setOrders([]);
        setInvoices([]);
        setOrdersError(false);
        setInvoicesError(false);
      }
      setReadState("ready");
    } catch (e) {
      if (current !== request.current) return;
      setReadState("error");
    }
  }

  useEffect(() => {
    if (!loading && company && allowed) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company?.id, allowed, customerId]);

  async function linkSite() {
    if (!linkPick) return;
    setBusy(true);
    setMsg("");
    try {
      const { data: saved, error } = await supabase()
        .from("customer_locations")
        .insert({ company_id: company.id, customer_id: customerId, location_id: linkPick })
        .select("location_id")
        .single();
      if (error || !saved || saved.location_id !== linkPick) throw error || new Error("link not confirmed");
      setLinkPick("");
      await load();
    } catch (e) {
      setMsg("That site did not link. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function unlinkSite(locationId) {
    setBusy(true);
    setMsg("");
    try {
      const { data: gone, error } = await supabase()
        .from("customer_locations")
        .delete()
        .eq("company_id", company.id)
        .eq("customer_id", customerId)
        .eq("location_id", locationId)
        .select("location_id");
      if (error || !gone || gone.length === 0) throw error || new Error("unlink not confirmed");
      await load();
    } catch (e) {
      setMsg("That site did not unlink. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function addNote() {
    if (!noteBody.trim()) return;
    setBusy(true);
    setMsg("");
    try {
      const sb = supabase();
      const { data: { user } } = await sb.auth.getUser();
      const { data: saved, error } = await sb.from("customer_notes").insert({
        company_id: company.id,
        customer_id: customerId,
        author_user_id: user?.id || null,
        author_name: member?.display_name || null,
        body: noteBody.trim(),
      }).select("id").single();
      if (error || !saved || !saved.id) throw error || new Error("note not confirmed");
      setNoteBody("");
      await load();
    } catch (e) {
      setMsg("That note did not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function addFollowup() {
    if (!fuTitle.trim() || !fuDue) {
      setMsg("A follow-up needs what to do and a due date.");
      return;
    }
    setBusy(true);
    setMsg("");
    try {
      const sb = supabase();
      const { data: { user } } = await sb.auth.getUser();
      const { data: saved, error } = await sb.from("customer_followups").insert({
        company_id: company.id,
        customer_id: customerId,
        title: fuTitle.trim(),
        due_date: fuDue,
        created_by: user?.id || null,
      }).select("id").single();
      if (error || !saved || !saved.id) throw error || new Error("follow-up not confirmed");
      setFuTitle("");
      setFuDue("");
      await load();
    } catch (e) {
      setMsg("That follow-up did not save. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function markDone(id) {
    setBusy(true);
    try {
      const { data: done, error } = await supabase()
        .from("customer_followups")
        .update({ done_at: new Date().toISOString() })
        .eq("id", id)
        .eq("company_id", company.id)
        .select("id");
      if (error || !done || done.length === 0) throw error || new Error("done not confirmed");
      await load();
    } catch (e) {
      setMsg("That did not mark done. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <p>Loading…</p>;
  if (!allowed) {
    return (
      <div>
        <h1>Customer</h1>
        <p>Customers are for supervisors and managers. Your role on this company does not include the customer book.</p>
      </div>
    );
  }
  if (readState === "loading") return <p>Loading customer…</p>;
  if (readState === "error") {
    return (
      <div>
        <h1>Customer</h1>
        <p role="alert">This customer did not load. Nothing was changed.</p>
        <button type="button" onClick={load}>Try again</button>
      </div>
    );
  }
  if (!customer) {
    return (
      <div>
        <h1>Customer</h1>
        <p>That customer is not in this company's book.</p>
        <p><Link href={`/app/${company.id}/customers`}>Back to Customers</Link></p>
      </div>
    );
  }

  const linkedIds = new Set(sites.map((s) => s.id));
  const linkable = allSites.filter((s) => !linkedIds.has(s.id));
  const openFollowups = followups.filter((f) => !f.done_at);
  const doneFollowups = followups.filter((f) => f.done_at);

  return (
    <div>
      <p><Link href={`/app/${company.id}/customers`}>← Customers</Link></p>
      <h1>{customer.name}</h1>
      {customer.contact_name && <p>Contact: {customer.contact_name}</p>}
      {customer.phone && <p>Phone: {customer.phone}</p>}
      {customer.email && <p>Email: {customer.email}</p>}
      {customer.address && <p>{customer.address}</p>}
      {customer.notes && <p>{customer.notes}</p>}
      {msg && <p role="alert">{msg}</p>}

      <h2>Their sites</h2>
      {sites.length === 0 && <p>No sites linked yet. A customer's work shows up here once their sites are linked.</p>}
      {sites.map((s) => (
        <div className="card" key={s.id}>
          <p>
            <strong>{s.name}</strong>
            {s.address ? ` — ${s.address}` : ""}
          </p>
          {canWrite && (
            <button type="button" disabled={busy} onClick={() => unlinkSite(s.id)}>Unlink</button>
          )}
        </div>
      ))}
      {canWrite && linkable.length > 0 && (
        <div className="card">
          <label>
            Link a site to this customer
            <select value={linkPick} onChange={(e) => setLinkPick(e.target.value)}>
              <option value="">Choose a site…</option>
              {linkable.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </label>
          <button type="button" disabled={busy || !linkPick} onClick={linkSite}>Link site</button>
        </div>
      )}

      <h2>Recent work</h2>
      <p>Work and invoices count from the day each site was linked to this customer. Anything earlier stays with the site's own history, so moving a site between customers never moves old bills with it.</p>
      {ordersError && <p role="alert">Recent work did not load. <button type="button" onClick={load}>Try again</button></p>}
      {!ordersError && orders.length === 0 && <p>No work orders on their sites since they were linked.</p>}
      {orders.map((o) => (
        <div className="card" key={o.id}>
          <p>
            <strong>{o.title}</strong> — {WO_STATUS[o.status] || o.status}
            {o.due_date ? ` · due ${o.due_date}` : ""}
          </p>
        </div>
      ))}

      {canWrite && (
        <>
          <h2>Recent invoices</h2>
          {invoicesError && <p role="alert">Recent invoices did not load. <button type="button" onClick={load}>Try again</button></p>}
          {!invoicesError && invoices.length === 0 && <p>No invoices on their sites since they were linked.</p>}
          {invoices.map((inv) => (
            <div className="card" key={inv.id}>
              <p>
                <strong>#{inv.invoice_number}</strong> — {inv.status} · total {money(inv.total)} · paid {money(inv.amount_paid)} · balance {money((Number(inv.total) || 0) - (Number(inv.amount_paid) || 0))}
              </p>
            </div>
          ))}
        </>
      )}

      <h2>Follow-ups</h2>
      {followupsError && <p role="alert">Follow-ups did not load. <button type="button" onClick={load}>Try again</button></p>}
      {!followupsError && openFollowups.length === 0 && <p>Nothing open. </p>}
      {openFollowups.map((f) => (
        <div className="card" key={f.id}>
          <p>
            <strong>{f.title}</strong> — due {f.due_date}
            {f.due_date < today ? " · OVERDUE" : ""}
          </p>
          <button type="button" disabled={busy} onClick={() => markDone(f.id)}>Mark done</button>
        </div>
      ))}
      {doneFollowups.length > 0 && (
        <p>{doneFollowups.length} follow-up{doneFollowups.length === 1 ? "" : "s"} done.</p>
      )}
      <div className="card">
        <label>
          New follow-up
          <input value={fuTitle} onChange={(e) => setFuTitle(e.target.value)} placeholder="Call about the spring deep clean" />
        </label>
        <label>
          Due date
          <input type="date" value={fuDue} onChange={(e) => setFuDue(e.target.value)} />
        </label>
        <button type="button" disabled={busy} onClick={addFollowup}>Add follow-up</button>
      </div>

      <h2>Notes</h2>
      {notesError && <p role="alert">Notes did not load. <button type="button" onClick={load}>Try again</button></p>}
      {!notesError && notes.length === 0 && <p>No notes yet.</p>}
      {notes.map((n) => (
        <div className="card" key={n.id}>
          <p>{n.body}</p>
          <p>{n.author_name ? `${n.author_name} · ` : ""}{new Date(n.created_at).toLocaleDateString()}</p>
        </div>
      ))}
      <div className="card">
        <label>
          Add a note
          <textarea value={noteBody} onChange={(e) => setNoteBody(e.target.value)} rows={3} />
        </label>
        <button type="button" disabled={busy || !noteBody.trim()} onClick={addNote}>Add note</button>
      </div>
    </div>
  );
}
