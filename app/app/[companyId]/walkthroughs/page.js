"use client";

import Sheet from "../../../../lib/PlanningWorksheet";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import FieldPractice from "../../../../components/FieldPractice";
import { useCompany } from "../../../../lib/company-context";
import { canUseWithRole } from "../../../../lib/tiers";
import {
  INTAKE_FIELDS,
  PHONE_QUESTIONS,
  isMissingSchemaError,
  pruneAnswers,
} from "../../../../lib/walkthrough-questions";
import {
  countWalkthroughStages,
  filterWalkthroughsByStage,
  searchWalkthroughs,
  walkthroughClientName,
  walkthroughContactName,
  walkthroughPhoneAnswerCount,
  walkthroughStage,
} from "../../../../lib/walkthrough-list.mjs";

const emptyForm = { name: "", location_id: "", bid_id: "", notes: "" };
const emptyAppt = { scheduled_at: "", meet_contact: "", entry_notes: "" };

const LEGACY_SELECT = "id, name, notes, created_at, location_id, bid_id, locations(name)";
const FULL_SELECT =
  "id, name, notes, created_at, location_id, bid_id, scheduled_at, meet_contact, entry_notes, intake, answers, locations(name)";

// One labelled input per question definition (text / textarea / select).
function QuestionFields({ defs, values, onChange }) {
  return defs.map((d) => (
    <label key={d.key} style={{ display: "block", fontSize: "0.9rem", fontWeight: 600 }}>
      {d.label}
      {d.type === "textarea" ? (
        <textarea
          value={values[d.key] || ""}
          onChange={(e) => onChange(d.key, e.target.value)}
          rows={2}
          style={{ ...input, borderRadius: 14, marginTop: 6, fontWeight: 400 }}
        />
      ) : d.type === "select" ? (
        <select
          value={values[d.key] || ""}
          onChange={(e) => onChange(d.key, e.target.value)}
          style={{ ...input, marginTop: 6, fontWeight: 400 }}
        >
          <option value="">—</option>
          {d.options.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      ) : (
        <input
          type={d.type === "text" ? "text" : d.type}
          inputMode={d.inputMode || undefined}
          value={values[d.key] || ""}
          onChange={(e) => onChange(d.key, e.target.value)}
          style={{ ...input, marginTop: 6, fontWeight: 400 }}
        />
      )}
    </label>
  ));
}

export default function WalkthroughsPage() {
  const { company, member, loading } = useCompany();
  const [walkthroughs, setWalkthroughs] = useState([]);
  const [locations, setLocations] = useState([]);
  const [draftBids, setDraftBids] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [newLocOpen, setNewLocOpen] = useState(false);
  const [newLoc, setNewLoc] = useState({ name: "", address: "" });
  const [newLocBusy, setNewLocBusy] = useState(false);
  const [newLocError, setNewLocError] = useState("");
  const [saving, setSaving] = useState(false);
  // Question-set state. qReady is null until the first load probes for the
  // migration-067 columns; false means the migration has not been run yet
  // and the question sections stay hidden (nothing breaks).
  const [qReady, setQReady] = useState(null);
  const [showIntake, setShowIntake] = useState(false);
  const [intake, setIntake] = useState({});
  const [appt, setAppt] = useState(emptyAppt);
  const [search, setSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("all");

  const isManager = member && (member.role === "owner" || member.role === "admin");
  const allowed = canUseWithRole(company?.effectiveTier || company?.tier, "walkthroughs", member?.role);

  async function load() {
    const sb = supabase();
    let { data, error } = await sb
      .from("walkthroughs")
      .select(FULL_SELECT)
      .eq("company_id", company.id)
      .order("created_at", { ascending: false });
    if (error && isMissingSchemaError(error)) {
      setQReady(false);
      ({ data } = await sb
        .from("walkthroughs")
        .select(LEGACY_SELECT)
        .eq("company_id", company.id)
        .order("created_at", { ascending: false }));
    } else if (!error) {
      setQReady(true);
    }
    const rows = data || [];
    // Area counts + total sqft per walkthrough in one batch.
    let stats = {};
    if (rows.length > 0) {
      const { data: areas } = await sb
        .from("walkthrough_areas")
        .select("walkthrough_id, square_footage")
        .in("walkthrough_id", rows.map((r) => r.id));
      for (const a of areas || []) {
        const s = stats[a.walkthrough_id] || { count: 0, sqft: 0 };
        s.count += 1;
        s.sqft += Number(a.square_footage || 0);
        stats[a.walkthrough_id] = s;
      }
    }
    setWalkthroughs(rows.map((r) => ({ ...r, ...stats[r.id], count: stats[r.id]?.count || 0, sqft: stats[r.id]?.sqft || 0 })));
    const { data: locs } = await sb.from("locations").select("id, name").eq("company_id", company.id).order("name");
    setLocations(locs || []);
    const { data: bids } = await sb
      .from("bids")
      .select("id, title, client_name")
      .eq("company_id", company.id)
      .eq("status", "draft")
      .order("created_at", { ascending: false });
    setDraftBids(bids || []);
  }

  useEffect(() => {
    if (!loading && company && allowed && isManager) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company, allowed]);

  function questionPayload() {
    return {
      scheduled_at: appt.scheduled_at ? new Date(appt.scheduled_at).toISOString() : null,
      meet_contact: appt.meet_contact.trim() || null,
      entry_notes: appt.entry_notes.trim() || null,
      intake: pruneAnswers(intake),
    };
  }

  // Walkthrough fix (Wendy, walkthrough 2026-11-19, #12): a brand-new
  // prospect's location could not be created here — the picker only
  // listed locations that already exist, so no walkthrough could
  // start and no bid could attach. This adds the location to the
  // company (the same insert the Locations page makes) and links
  // this walkthrough to it.
  async function createLocation() {
    const name = newLoc.name.trim();
    if (!name) return;
    setNewLocBusy(true);
    setNewLocError("");
    const { data, error } = await supabase()
      .from("locations")
      .insert({ company_id: company.id, name, address: newLoc.address.trim() || null, geofence_radius_m: 100 })
      .select("id, name")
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
    if (!form.name.trim()) {
      alert("Give the walkthrough a name.");
      return;
    }
    setSaving(true);
    const base = {
      company_id: company.id,
      name: form.name.trim(),
      location_id: form.location_id || null,
      bid_id: form.bid_id || null,
      notes: form.notes.trim() || null,
    };
    let { error } = await supabase()
      .from("walkthroughs")
      .insert(qReady === false ? base : { ...base, ...questionPayload() });
    if (error && qReady !== false && isMissingSchemaError(error)) {
      // Migration 067 not run yet — save the walkthrough the old way.
      setQReady(false);
      ({ error } = await supabase().from("walkthroughs").insert(base));
    }
    setSaving(false);
    if (error) alert("Could not save walkthrough: " + error.message);
    else {
      setForm(emptyForm);
      setIntake({});
      setAppt(emptyAppt);
      setShowIntake(false);
      load();
    }
  }

  async function remove(id) {
    if (!confirm("Delete this walkthrough and all its areas?")) return;
    const { error } = await supabase().from("walkthroughs").delete().eq("id", id);
    if (error) alert("Could not delete: " + error.message);
    else load();
  }

  if (loading || !company) return <p>Loading…</p>;
  if (!allowed || !isManager) {
    return (
      <div>
        <p className="eyebrow">WALKTHROUGHS</p>
        <h2 style={{ fontSize: "1.8rem" }}>🔒 Walkthroughs</h2>
        <section className="panel" style={{ padding: 22, marginTop: 18 }}>
          <p>Room-by-room walkthroughs are a <strong>Pro</strong> feature for owners and managers.</p>
          <Link href={`/app/${company.id}/plans`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
            See plans →
          </Link>
        </section>
      </div>
    );
  }

  const now = Date.now();
  const stageCounts = countWalkthroughStages(walkthroughs, now);
  const shown = filterWalkthroughsByStage(searchWalkthroughs(walkthroughs, search, now), stageFilter, now);

  return (
    <div>
      <FieldPractice initial="survey" />
      <p className="eyebrow">WALKTHROUGHS</p>
      <h2 style={{ fontSize: "1.8rem", margin: "4px 0 16px" }}>Walkthroughs</h2>
      <Sheet key={company.id} kind="survey" />

      <section className="panel" style={{ padding: 18, marginBottom: 20 }}>
        <h3 style={{ margin: "0 0 12px", fontSize: "1.1rem" }}>New walkthrough</h3>
        <form onSubmit={save} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Walkthrough name (e.g. Downtown office walkthrough)"
            maxLength={120}
            style={input}
          />
          <select value={form.location_id} onChange={(e) => setForm({ ...form, location_id: e.target.value })} style={input}>
            <option value="">No linked location</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>{l.name}</option>
            ))}
          </select>
          {!newLocOpen ? (
            <button type="button" onClick={() => setNewLocOpen(true)}
              style={{ alignSelf: "flex-start", background: "none", border: "none", color: "var(--brand-deep)", fontWeight: 700, cursor: "pointer", padding: 0, fontSize: "0.92rem" }}>
              ➕ New prospect not listed? Add their location here
            </button>
          ) : (
            <div style={{ border: "1px dashed var(--line)", borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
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
                This creates the location in your company — the same as adding it on the Locations page — and links this walkthrough to it.
              </p>
            </div>
          )}
          <select value={form.bid_id} onChange={(e) => setForm({ ...form, bid_id: e.target.value })} style={input}>
            <option value="">No linked bid (optional)</option>
            {draftBids.map((b) => (
              <option key={b.id} value={b.id}>{b.title} — {b.client_name}</option>
            ))}
          </select>
          <textarea
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Notes (optional)"
            rows={2}
            style={{ ...input, borderRadius: 14 }}
          />

          {qReady === false ? (
            <p style={{ fontSize: "0.85rem", color: "var(--muted)", margin: 0 }}>
              The phone-question set turns on with the latest WorkTeams update.
            </p>
          ) : (
            <div style={{ border: "1px solid var(--line)", borderRadius: 14, padding: 14 }}>
              <button
                type="button"
                onClick={() => setShowIntake((s) => !s)}
                style={{ background: "none", border: "none", padding: 0, fontWeight: 800, fontSize: "1rem", cursor: "pointer", color: "var(--brand-deep)" }}
              >
                {showIntake ? "▾" : "▸"} Part 1 — Phone questions (ask before agreeing to a walkthrough)
              </button>
              {showIntake && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
                  <QuestionFields
                    defs={INTAKE_FIELDS}
                    values={intake}
                    onChange={(k, v) => setIntake((prev) => ({ ...prev, [k]: v }))}
                  />
                  <QuestionFields
                    defs={PHONE_QUESTIONS}
                    values={intake}
                    onChange={(k, v) => setIntake((prev) => ({ ...prev, [k]: v }))}
                  />
                  <div style={{ fontWeight: 800, marginTop: 4 }}>SCHEDULE THE WALKTHROUGH</div>
                  <label style={{ display: "block", fontSize: "0.9rem", fontWeight: 600 }}>
                    Day / time
                    <input
                      type="datetime-local"
                      value={appt.scheduled_at}
                      onChange={(e) => setAppt({ ...appt, scheduled_at: e.target.value })}
                      style={{ ...input, marginTop: 6, fontWeight: 400 }}
                    />
                  </label>
                  <label style={{ display: "block", fontSize: "0.9rem", fontWeight: 600 }}>
                    Who will meet us
                    <input
                      value={appt.meet_contact}
                      onChange={(e) => setAppt({ ...appt, meet_contact: e.target.value })}
                      style={{ ...input, marginTop: 6, fontWeight: 400 }}
                    />
                  </label>
                  <label style={{ display: "block", fontSize: "0.9rem", fontWeight: 600 }}>
                    Where to park and come in
                    <input
                      value={appt.entry_notes}
                      onChange={(e) => setAppt({ ...appt, entry_notes: e.target.value })}
                      style={{ ...input, marginTop: 6, fontWeight: 400 }}
                    />
                  </label>
                </div>
              )}
            </div>
          )}

          <button type="submit" disabled={saving} style={primaryBtn}>
            {saving ? "Saving…" : "Start walkthrough"}
          </button>
        </form>
      </section>

      {walkthroughs.length > 0 && (
        <section className="panel" style={{ padding: 18, marginBottom: 20 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: "1.1rem" }}>Walkthroughs at a glance</h3>
          <p style={{ fontSize: "0.9rem", margin: "0 0 8px" }}>
            {stageCounts.all} walkthrough{stageCounts.all === 1 ? "" : "s"} · {stageCounts.scheduled} scheduled ·{" "}
            {stageCounts.walked} walked, no bid yet · {stageCounts.bid_linked} bid linked ·{" "}
            {stageCounts.phone_intake} phone intake started · {stageCounts.new} new
          </p>
          {stageCounts.followUp > 0 && (
            <p style={{ fontSize: "0.9rem", margin: "0 0 8px", color: "#c0392b", fontWeight: 700 }}>
              {stageCounts.followUp} appointment{stageCounts.followUp === 1 ? " has" : "s have"} passed with no areas recorded yet — follow up.
            </p>
          )}
          <p style={{ fontSize: "0.85rem", color: "var(--muted)", margin: 0 }}>
            Stage is worked out from what is already recorded on each walkthrough — phone answers, the
            appointment, the areas, and a linked bid. It is not a separate status you set.
          </p>
        </section>
      )}

      {walkthroughs.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, client, contact, or location"
            style={{ ...input, flex: 1, minWidth: 200 }}
          />
          <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} style={{ ...input, width: "auto" }} aria-label="Filter by stage">
            <option value="all">All stages</option>
            <option value="scheduled">Scheduled</option>
            <option value="appointment_passed">Appointment passed — no areas yet</option>
            <option value="walked">Walked — no bid linked yet</option>
            <option value="bid_linked">Bid linked</option>
            <option value="phone_intake">Phone intake started</option>
            <option value="new">New</option>
          </select>
        </div>
      )}
      {walkthroughs.length > 0 && (
        <p style={{ fontSize: "0.9rem", color: "var(--muted)", margin: "0 0 12px" }}>
          Showing {shown.length} of {walkthroughs.length} walkthroughs.
        </p>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {walkthroughs.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No walkthroughs yet — start one above, then add rooms as you walk the building.</p>
        )}
        {walkthroughs.length > 0 && shown.length === 0 && (
          <p style={{ color: "var(--muted)" }}>No walkthroughs match your search or stage filter.</p>
        )}
        {shown.map((w) => (
          <div key={w.id} className="panel" style={{ padding: 0, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "stretch", gap: 0 }}>
              <Link href={`/app/${company.id}/walkthroughs/${w.id}`} style={{ flex: 1, padding: 16, textDecoration: "none", color: "inherit", display: "block" }}>
                <div style={{ fontWeight: 800, fontSize: "1.05rem", color: "var(--brand-deep)" }}>
                  {w.name}
                </div>
                {(walkthroughClientName(w) || walkthroughContactName(w)) && (
                  <div style={{ fontSize: "0.9rem", marginTop: 4 }}>
                    {walkthroughClientName(w) ? <>Client: <strong>{walkthroughClientName(w)}</strong></> : null}
                    {walkthroughClientName(w) && walkthroughContactName(w) ? " · " : ""}
                    {walkthroughContactName(w) ? <>Contact: {walkthroughContactName(w)}</> : null}
                  </div>
                )}
                <div style={{ fontSize: "0.85rem", marginTop: 4 }}>
                  Stage: <strong>{walkthroughStage(w, now).label}</strong>
                </div>
                <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                  Worked out from the record: {walkthroughStage(w, now).basis}
                </div>
                {walkthroughPhoneAnswerCount(w) > 0 && (
                  <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                    {walkthroughPhoneAnswerCount(w)} phone answer{walkthroughPhoneAnswerCount(w) === 1 ? "" : "s"} recorded
                  </div>
                )}
                <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 4 }}>
                  {w.locations?.name || "No location"} · {w.count} area{w.count === 1 ? "" : "s"} · {Math.round(w.sqft).toLocaleString()} sq ft
                </div>
                {w.scheduled_at && (
                  <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                    📅 {new Date(w.scheduled_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                    {w.meet_contact ? ` · Meet ${w.meet_contact}` : ""}
                  </div>
                )}
                <div style={{ fontSize: "0.8rem", color: "var(--muted)" }}>
                  {new Date(w.created_at).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })}
                </div>
              </Link>
              <button onClick={() => remove(w.id)} style={{ ...dangerGhost, alignSelf: "center", marginRight: 12 }} aria-label="Delete walkthrough">✕</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

const input = {
  padding: "12px 16px",
  borderRadius: 999,
  border: "1px solid var(--line)",
  fontSize: "1rem",
  width: "100%",
};

const primaryBtn = {
  padding: "12px 24px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  fontSize: "1rem",
  cursor: "pointer",
};

const dangerGhost = {
  border: "1px solid #f3c1c1",
  background: "#fff",
  color: "#c0392b",
  borderRadius: 999,
  width: 36,
  height: 36,
  cursor: "pointer",
  flexShrink: 0,
};
