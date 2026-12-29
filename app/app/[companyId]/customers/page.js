"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { canUseWithRole } from "../../../../lib/tiers";
import { roleRank } from "../../../../lib/roles";
import { registerUpdateBlocker } from "../../../../components/BuildChecker";
import { chicagoToday } from "../../../../lib/dates";

// Customers (CRM) v1 — Wendy's decision, 2026-12-29: no standalone CRM
// program; every operating app carries a Customers book, and every
// company inside the app gets its OWN book, walled off from the other
// companies. This page is that book's front door for one company:
// the company's customers, their contact details, how many of the
// company's sites belong to them, and the follow-ups still open.
// Add/edit is manager work (the RLS says the same); deleting a
// customer is owner/manager-of-record work and never deletes a site —
// the site link goes with the customer, the site stays.

const emptyForm = {
  name: "",
  contact_name: "",
  phone: "",
  email: "",
  address: "",
  notes: "",
};

export default function CustomersPage() {
  const { company, member } = useCompany();
  return (
    <CompanyCustomers
      key={JSON.stringify([company?.id, member?.id, member?.role, company?.effectiveTier || company?.tier])}
    />
  );
}

function CompanyCustomers() {
  const { company, member, loading } = useCompany();
  const request = useRef(0);
  const [readState, setReadState] = useState("loading");
  const [customers, setCustomers] = useState([]);
  const [siteCounts, setSiteCounts] = useState({});
  const [openFollowups, setOpenFollowups] = useState({});
  const [countsError, setCountsError] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  // While the form holds unsaved work, the build checker must not
  // reload this tab over it (safe-update checkpoint). Declared after
  // ALL the state it reads — an effect may never sit above its deps.
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = Boolean(editing || form.name.trim());
  }, [form, editing]);
  useEffect(() => registerUpdateBlocker(() => dirtyRef.current), []);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [formMsg, setFormMsg] = useState("");

  const rank = roleRank(member?.role) || 0;
  const allowed = rank >= 1 && canUseWithRole(company?.effectiveTier || company?.tier, "customers", member?.role);
  const canWrite = rank >= 2;
  const canDelete = member?.role === "owner" || member?.role === "admin";
  const today = chicagoToday(company?.timezone);

  async function load() {
    const current = ++request.current;
    setReadState("loading");
    try {
      const sb = supabase();
      const { data: rows, error } = await sb
        .from("customers")
        .select("id, name, contact_name, phone, email, address, notes, created_at")
        .eq("company_id", company.id)
        .order("name");
      if (error) throw error;
      if (current !== request.current) return;
      setCustomers(rows || []);
      // Site counts and open follow-ups ride along. The counts are
      // COMPLETE — each read pages, in a stable order, until the
      // server runs out of rows, so a large book can never be
      // silently cut and shown as a smaller count. If a read fails,
      // or the safety ceiling is reached with rows still coming
      // (which would mean the count cannot be proven complete), the
      // page SAYS the counts did not load instead of printing
      // numbers that only look exact.
      const fetchAll = async (makeQuery, orderCols) => {
        const PAGE = 1000;
        const CEILING = 50000;
        const all = [];
        for (let from = 0; ; from += PAGE) {
          let q = makeQuery();
          for (const col of orderCols) q = q.order(col);
          const { data, error } = await q.range(from, from + PAGE - 1);
          if (error) return { data: null, error };
          all.push(...(data || []));
          if (!data || data.length < PAGE) return { data: all, error: null };
          if (all.length >= CEILING) return { data: null, error: new Error("count incomplete") };
        }
      };
      const [links, followups] = await Promise.all([
        fetchAll(() => sb.from("customer_locations").select("customer_id").eq("company_id", company.id), ["customer_id", "location_id"]),
        fetchAll(
          () =>
            sb.from("customer_followups")
              .select("customer_id, due_date")
              .eq("company_id", company.id)
              .is("done_at", null),
          ["id"]
        ),
      ]);
      if (current !== request.current) return;
      setCountsError(Boolean(links.error || followups.error));
      const counts = {};
      for (const link of links.data || []) counts[link.customer_id] = (counts[link.customer_id] || 0) + 1;
      setSiteCounts(counts);
      const open = {};
      for (const f of followups.data || []) {
        const entry = open[f.customer_id] || { count: 0, overdue: 0 };
        entry.count += 1;
        if (f.due_date < today) entry.overdue += 1;
        open[f.customer_id] = entry;
      }
      setOpenFollowups(open);
      setReadState("ready");
    } catch (e) {
      if (current !== request.current) return;
      setReadState("error");
    }
  }

  useEffect(() => {
    if (!loading && company && allowed) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company?.id, allowed]);

  async function save() {
    if (!form.name.trim()) {
      setFormMsg("The customer needs a name.");
      return;
    }
    setSaving(true);
    setFormMsg("");
    try {
      const sb = supabase();
      const payload = {
        name: form.name.trim(),
        contact_name: form.contact_name.trim() || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        address: form.address.trim() || null,
        notes: form.notes.trim() || null,
        updated_at: new Date().toISOString(),
      };
      if (editing) {
        // The form clears only when the saved row is read back from
        // the write itself — an answer with no row in it is not a save.
        const { data: saved, error } = await sb
          .from("customers")
          .update(payload)
          .eq("id", editing)
          .eq("company_id", company.id)
          .select("id")
          .single();
        if (error || !saved || saved.id !== editing) throw error || new Error("save not confirmed");
      } else {
        const { data: { user } } = await sb.auth.getUser();
        const { data: saved, error } = await sb
          .from("customers")
          .insert({ ...payload, company_id: company.id, created_by: user?.id || null })
          .select("id")
          .single();
        if (error || !saved || !saved.id) throw error || new Error("save not confirmed");
      }
      setForm(emptyForm);
      setEditing(null);
      await load();
    } catch (e) {
      setFormMsg("That did not save. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(id) {
    try {
      const { data: gone, error } = await supabase()
        .from("customers")
        .delete()
        .eq("id", id)
        .eq("company_id", company.id)
        .select("id");
      if (error || !gone || gone.length === 0) throw error || new Error("delete not confirmed");
      setConfirmDelete(null);
      await load();
    } catch (e) {
      setFormMsg("That did not delete. Check your connection and try again.");
    }
  }

  if (loading) return <p>Loading…</p>;
  if (!allowed) {
    return (
      <div>
        <h1>Customers</h1>
        <p>Customers are for supervisors and managers. Your role on this company does not include the customer book.</p>
      </div>
    );
  }

  const q = query.trim().toLowerCase();
  const shown = q
    ? customers.filter((c) =>
        [c.name, c.contact_name, c.phone, c.email, c.address]
          .filter(Boolean)
          .some((v) => v.toLowerCase().includes(q)))
    : customers;

  return (
    <div>
      <h1>Customers</h1>
      <p>Every customer of this company, in one book — contact details, their sites, and what is still owed to them.</p>

      {canWrite && (
        <div className="card">
          <h2>{editing ? "Edit customer" : "Add a customer"}</h2>
          <label>
            Customer / business name
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            Contact person
            <input value={form.contact_name} onChange={(e) => setForm({ ...form, contact_name: e.target.value })} />
          </label>
          <label>
            Phone
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </label>
          <label>
            Email
            <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </label>
          <label>
            Address
            <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
          </label>
          <label>
            Notes
            <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={3} />
          </label>
          {formMsg && <p role="alert">{formMsg}</p>}
          <button type="button" onClick={save} disabled={saving}>
            {saving ? "Saving…" : editing ? "Save changes" : "Add customer"}
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setForm(emptyForm);
                setFormMsg("");
              }}
            >
              Cancel edit
            </button>
          )}
        </div>
      )}

      <label>
        Search customers
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, contact, phone, email…" />
      </label>

      {readState === "loading" && <p>Loading customers…</p>}
      {readState === "error" && (
        <div>
          <p role="alert">The customer book did not load. Nothing was changed.</p>
          <button type="button" onClick={load}>Try again</button>
        </div>
      )}
      {readState === "ready" && countsError && (
        <p role="alert">
          The site and follow-up counts did not load, so they are not shown — a count that failed is never shown as zero.{" "}
          <button type="button" onClick={load}>Try again</button>
        </p>
      )}
      {readState === "ready" && shown.length === 0 && (
        <p>{q ? "No customer matches that search." : "No customers yet. " + (canWrite ? "Add the first one above." : "A manager adds them here.")}</p>
      )}
      {readState === "ready" &&
        shown.map((c) => {
          const open = openFollowups[c.id];
          return (
            <div className="card" key={c.id}>
              <h2>
                <Link href={`/app/${company.id}/customers/${c.id}`}>{c.name}</Link>
              </h2>
              {c.contact_name && <p>Contact: {c.contact_name}</p>}
              {c.phone && <p>Phone: {c.phone}</p>}
              {c.email && <p>Email: {c.email}</p>}
              {c.address && <p>{c.address}</p>}
              <p>
                {countsError ? (
                  "Site and follow-up counts unavailable right now."
                ) : (
                  <>
                    {siteCounts[c.id] || 0} site{(siteCounts[c.id] || 0) === 1 ? "" : "s"}
                    {open
                      ? ` · ${open.count} follow-up${open.count === 1 ? "" : "s"} open${open.overdue ? ` (${open.overdue} overdue)` : ""}`
                      : " · no follow-ups open"}
                  </>
                )}
              </p>
              <p>
                <Link href={`/app/${company.id}/customers/${c.id}`}>Open customer</Link>
              </p>
              {canWrite && (
                <button
                  type="button"
                  onClick={() => {
                    setEditing(c.id);
                    setForm({
                      name: c.name || "",
                      contact_name: c.contact_name || "",
                      phone: c.phone || "",
                      email: c.email || "",
                      address: c.address || "",
                      notes: c.notes || "",
                    });
                    setFormMsg("");
                  }}
                >
                  Edit
                </button>
              )}
              {canDelete &&
                (confirmDelete === c.id ? (
                  <>
                    <button type="button" onClick={() => remove(c.id)}>Yes, delete {c.name}</button>
                    <button type="button" onClick={() => setConfirmDelete(null)}>Keep</button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmDelete(c.id)}>Delete</button>
                ))}
            </div>
          );
        })}
    </div>
  );
}
