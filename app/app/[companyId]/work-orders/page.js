"use client";

import styles from "./WorkOrdersWorkspace.module.css";
import FieldPractice from "../../../../components/FieldPractice";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { useClockedIn, requireClockedIn } from "../../../../lib/use-clocked-in";
import { canUseWithRole } from "../../../../lib/tiers";
import { chicagoToday } from "../../../../lib/dates";
import {
  isWorkOrderOverdue,
  isWorkOrderDueToday,
  workOrderDaysOverdue,
  countWorkOrdersByStatus,
  countOverdueWorkOrders,
  searchWorkOrders,
  sortWorkOrders,
} from "../../../../lib/work-order-list.mjs";

const emptyForm = {
  title: "",
  description: "",
  location_id: "",
  priority: "normal",
  assigned_to: "",
  due_date: "",
  agreed_price: "",
};

const STATUS_LABELS = {
  open: "Open",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

const PRIORITY_LABELS = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export default function WorkOrdersPage() {
  const { company, member } = useCompany();
  return <CompanyWorkOrders key={JSON.stringify([company?.id, member?.id, member?.role, company?.effectiveTier || company?.tier])} />;
}

function CompanyWorkOrders() {
  const { company, member, loading } = useCompany();
  const request = useRef(0);
  const [readState, setReadState] = useState("loading");
  const { clockedIn } = useClockedIn();
  const [orders, setOrders] = useState([]);
  const [locations, setLocations] = useState([]);
  const [members, setMembers] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [filter, setFilter] = useState("open");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("newest");

  const isManager = member && (member.role === "owner" || member.role === "admin");
  const allowed = canUseWithRole(company?.effectiveTier || company?.tier, "workorders", member?.role);

  async function load() {
    const current = ++request.current;
    setReadState("loading");
    try {
      const sb = supabase();
      let q = sb
        .from("work_orders")
        .select("id, title, description, priority, status, due_date, assigned_to, created_at, source, agreed_price, locations(name)")
        .eq("company_id", company.id)
        .order("created_at", { ascending: false });
      // Employees only see their own assigned work orders.
      if (!isManager) q = q.eq("assigned_to", member.id);
      const { data, error } = await q;
      if (error || !Array.isArray(data)) throw new Error("Work orders unavailable");
      const rows = data;
      const ids = [...new Set(rows.map((r) => r.assigned_to).filter(Boolean))];
      let names = {};
      if (ids.length > 0) {
        const result = await sb.from("team_directory").select("id, display_name").in("id", ids);
        if (result.error || !Array.isArray(result.data)) throw new Error("Assignees unavailable");
        for (const m of result.data) names[m.id] = m.display_name;
      }
      let nextLocations = [], nextMembers = [];
      if (isManager) {
        const [locs, ms] = await Promise.all([
          sb.from("locations").select("id, name").eq("company_id", company.id).order("name"),
          sb.from("team_directory").select("id, display_name").eq("company_id", company.id).order("display_name"),
        ]);
        if (locs.error || ms.error || !Array.isArray(locs.data) || !Array.isArray(ms.data)) {
          throw new Error("Work order supporting records unavailable");
        }
        nextLocations = locs.data;
        nextMembers = ms.data;
      }
      if (current !== request.current) return;
      setOrders(rows.map((r) => ({ ...r, assignee_name: r.assigned_to ? names[r.assigned_to] || "Assigned team member" : "Unassigned" })));
      setLocations(nextLocations);
      setMembers(nextMembers);
      setReadState("ready");
    } catch {
      if (current === request.current) setReadState("failed");
    }
  }

  useEffect(() => {
    if (!loading && company && allowed) load();
    return () => { request.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company?.id, member?.id, allowed]);

  async function save(e) {
    e.preventDefault();
    if (!requireClockedIn(clockedIn, "create a work order")) return;
    if (!form.title.trim()) {
      alert("Give the work order a title.");
      return;
    }
    setSaving(true);
    const { data: created, error } = await supabase().from("work_orders").insert({
      company_id: company.id,
      title: form.title.trim(),
      description: form.description.trim() || null,
      location_id: form.location_id || null,
      priority: form.priority,
      assigned_to: form.assigned_to || null,
      due_date: form.due_date || null,
      agreed_price: form.agreed_price ? parseFloat(form.agreed_price) : null,
      status: "open",
    }).select("id").single();
    setSaving(false);
    if (error) { alert("Could not save work order: " + error.message); return; }
    // Notify the assignee (best effort).
    if (created?.id && form.assigned_to) {
      try {
        const { data: { session } } = await supabase().auth.getSession();
        await fetch("/api/work-orders/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}) },
          body: JSON.stringify({ work_order_id: created.id, event: "assigned" }),
        });
      } catch {}
    }
    setForm(emptyForm);
    load();
  }

  if (loading || !company) return <p>Loading…</p>;
  if (!allowed) {
    return (
      <div>
        <p className="eyebrow">WORK ORDERS</p>
        <h2 style={{ fontSize: "1.8rem" }}>🔒 Work orders</h2>
        <section className="panel" style={{ padding: 22, marginTop: 18 }}>
          <p>Work orders are a <strong>Pro</strong> feature.</p>
          <Link href={`/app/${company.id}/plans`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
            See plans →
          </Link>
        </section>
      </div>
    );
  }

  if (readState === "loading") return <p role="status">Loading work orders…</p>;
  if (readState === "failed") return <div role="alert">Work orders or supporting records could not load. <button type="button" onClick={load}>Retry</button></div>;

  // Depth (D-WT-29): triage derived on the client from the rows the
  // load above already returned — no query, insert, or save changes.
  // "today" is the company's own day (the invoices pages' pattern), so
  // an overdue flag turns over at the company's midnight, not UTC's.
  const today = chicagoToday(company?.timezone);
  const counts = countWorkOrdersByStatus(orders);
  const overdueCount = countOverdueWorkOrders(orders, today);
  const byFilter =
    filter === "all"
      ? orders
      : filter === "overdue"
        ? orders.filter((o) => isWorkOrderOverdue(o, today))
        : orders.filter((o) => o.status === filter);
  const shown = sortWorkOrders(
    searchWorkOrders(byFilter, query, { status: STATUS_LABELS, priority: PRIORITY_LABELS }),
    sort
  );
  const emptyText =
    orders.length === 0
      ? "No work orders here."
      : query.trim()
        ? `No work orders match "${query.trim()}".`
        : filter === "overdue"
          ? "No overdue work orders."
          : filter === "all"
            ? "No work orders here."
            : `No ${STATUS_LABELS[filter].toLowerCase()} work orders.`;

  return (
    <div>
      <p className="eyebrow">WORK ORDERS</p>
      <h2 style={{ fontSize: "1.8rem" }}>Work orders</h2>
      <FieldPractice initial="orders" />
      {!isManager && (
        <p style={{ color: "var(--muted)" }}>Showing work orders assigned to you.</p>
      )}

      {isManager && (
        <nav aria-label="Work order shortcuts" className={styles.shortcuts}>
          <a href="#order-queue">Go to work queue</a>
          <a href="#new-order">Create a work order</a>
        </nav>
      )}
      <div className={`${styles.workspace} ${isManager ? styles.withForm : ""}`}>
        <section className={styles.panel} id="order-queue" aria-labelledby="order-queue-title">
          <p className={styles.kicker}>JOB TRACKING</p>
          <h3 id="order-queue-title">{isManager ? "Work queue" : "Your work queue"}</h3>
          <div className={styles.filters}>
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search title, description, location, or assignee"
              aria-label="Search work orders"
              className={styles.search}
            />
            <label style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
              Sort{" "}
              <select
                value={sort}
                onChange={(e) => setSort(e.target.value)}
                aria-label="Sort work orders"
                className={styles.sort}
              >
                <option value="newest">Newest first</option>
                <option value="due_date">Due date (soonest first)</option>
                <option value="priority">Priority (highest first)</option>
              </select>
            </label>
          </div>

          {orders.length > 0 && (
            <p role="status" className={styles.results}>
              Showing {shown.length} of {orders.length} work orders.
              {overdueCount > 0 && (
                <strong className={styles.overdue}> {overdueCount} overdue.</strong>
              )}
            </p>
          )}

          <div className={styles.statusFilters} role="group" aria-label="Filter by order status">
            {["open", "in_progress", "completed", "cancelled", "all", "overdue"].map((s) => (
              <button
                key={s}
                onClick={() => setFilter(s)}
                type="button"
                aria-pressed={filter === s}
              >
                {s === "all" ? "All" : s === "overdue" ? "Overdue" : STATUS_LABELS[s]} (
                {s === "overdue" ? overdueCount : counts[s]})
              </button>
            ))}
          </div>

          <div style={{ display: "grid", gap: 10 }}>
            {shown.length === 0 && <p className={styles.results}>{emptyText}</p>}
            {shown.map((o) => (
              <Link
                key={o.id}
                href={`/app/${company.id}/work-orders/${o.id}`}
                className={styles.card}
              >
                <span className={styles.kicker}>
                  {STATUS_LABELS[o.status]} • {PRIORITY_LABELS[o.priority]}
                  {o.priority === "urgent" ? " 🔥" : ""}
                  {o.source === "portal" ? " • 📩 CLIENT REQUEST" : ""}
                </span>
                <p style={{ margin: "6px 0 0", fontWeight: 700 }}>{o.title}</p>
                {o.agreed_price != null && (
                  <p className={styles.due}>
                    ${Number(o.agreed_price).toFixed(2)}
                  </p>
                )}
                <p className={styles.results}>
                  {o.locations?.name ? `${o.locations.name} • ` : ""}
                  {o.assignee_name}
                  {o.due_date ? ` • due ${o.due_date}` : ""}
                </p>
                {isWorkOrderOverdue(o, today) && (
                  <p className={styles.overdue}>
                    Overdue — {workOrderDaysOverdue(o, today)}{" "}
                    {workOrderDaysOverdue(o, today) === 1 ? "day" : "days"} past due
                  </p>
                )}
                {isWorkOrderDueToday(o, today) && (
                  <p className={styles.due}>
                    Due today
                  </p>
                )}
                <span className={styles.open}>Open →</span>
              </Link>
            ))}
          </div>
        </section>
        {isManager && (
          <section className={styles.panel} id="new-order" aria-labelledby="new-order-title">
            <p className={styles.kicker}>DISPATCH</p>
            <h3 id="new-order-title">New work order</h3>
            <form onSubmit={save} className={styles.form}>
              <input
                aria-label="Work order title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="Title (e.g. Deep clean lobby)"
                required
                style={input}
              />
              <textarea
                aria-label="Work order description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="What needs to be done…"
                rows={3}
                style={{ ...input, resize: "vertical" }}
              />
              <div className={styles.formFields}>
                <select
                  aria-label="Location"
                  value={form.location_id}
                  onChange={(e) => setForm({ ...form, location_id: e.target.value })}
                  style={{ ...input, flex: 1 }}
                >
                  <option value="">No location</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
                <select
                  aria-label="Priority"
                  value={form.priority}
                  onChange={(e) => setForm({ ...form, priority: e.target.value })}
                  style={{ ...input, flex: 1 }}
                >
                  {Object.keys(PRIORITY_LABELS).map((p) => (
                    <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>
                  ))}
                </select>
              </div>
              <div className={styles.formFields}>
                <select
                  aria-label="Assignee"
                  value={form.assigned_to}
                  onChange={(e) => setForm({ ...form, assigned_to: e.target.value })}
                  style={{ ...input, flex: 1 }}
                >
                  <option value="">Unassigned</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>{m.display_name}</option>
                  ))}
                </select>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Due date
                  <input
                    type="date"
                    value={form.due_date}
                    onChange={(e) => setForm({ ...form, due_date: e.target.value })}
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
                <label style={{ flex: 1, fontSize: "0.9rem", color: "var(--muted)" }}>
                  Price $ (if billable)
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.agreed_price}
                    onChange={(e) => setForm({ ...form, agreed_price: e.target.value })}
                    placeholder="0.00"
                    style={{ ...input, marginTop: 6 }}
                  />
                </label>
              </div>
              <button type="submit" disabled={saving} style={button}>
                {saving ? "Saving…" : "Create work order"}
              </button>
            </form>
          </section>
        )}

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
