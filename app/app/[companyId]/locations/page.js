"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { canUseWithRole } from "../../../../lib/tiers";
import { isManagerRole, isSupervisorRole } from "../../../../lib/roles";
import { chicagoToday, chicagoDaysAgo } from "../../../../lib/dates";
import { validateLocationGeofence } from "../../../../lib/location-geofence-validation.mjs";
import { readSupplyRows as readVerifiedRows, missingSupplyReadColumn } from "../../../../lib/supply-register-read.mjs";

const emptyForm = { name: "", address: "", client_name: "", client_phone: "", notes: "", lat: "", lng: "", geofence_radius_m: 100, require_geofence: true, require_walkthrough_video: true, require_book_photo: true, employee_clock_mode: "mobile_app", rate_area_id: "" };

function moneyCents(value) {
  if (typeof value !== "string" && typeof value !== "number") throw new Error("Unverified invoice amount");
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!m) throw new Error("Unverified invoice amount");
  const cents = Number(m[1]) * 100 + Number((m[2] || "").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) throw new Error("Unverified invoice amount");
  return cents;
}

async function geocodeAddress(address) {
  const url = "https://nominatim.openstreetmap.org/search?format=json&limit=1&q=" + encodeURIComponent(address);
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error("Geocoding request failed");
  const results = await res.json();
  if (!results || results.length === 0) return null;
  return { lat: parseFloat(results[0].lat), lng: parseFloat(results[0].lon) };
}

export default function LocationsPage() {
  const { company, member, loading } = useCompany();
  // Unmount the previous viewer's local page state, including any old
  // form/verification display, without changing verification or save logic.
  const key = JSON.stringify([company?.id, member?.user_id, member?.role,
    company?.effectiveTier || company?.tier, company?.timezone, loading]);
  return <LocationsContent key={key} />;
}

function LocationsContent() {
  const { company, member, loading } = useCompany();
  const [locations, setLocations] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState(null);
  const [rateAreas, setRateAreas] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [loadedScope, setLoadedScope] = useState(null);
  const [errorScope, setErrorScope] = useState(null);
  const activeScope = useRef(null);
  const readVersion = useRef(0);
  const activityVersion = useRef(0);
  const [confirmDelete, setConfirmDelete] = useState(null);
  const [verifyStart, setVerifyStart] = useState(() => chicagoDaysAgo(7));
  const [verifyEnd, setVerifyEnd] = useState(() => chicagoToday());
  // Recompute the default window once the company's timezone is known.
  useEffect(() => {
    if (company?.timezone) {
      setVerifyStart(chicagoDaysAgo(7, company.timezone));
      setVerifyEnd(chicagoToday(company.timezone));
    }
  }, [company?.timezone]);
  const [verifyData, setVerifyData] = useState(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [activityOpen, setActivityOpen] = useState(null);
  const [activityByLoc, setActivityByLoc] = useState({});

  async function runVerification() {
    setVerifyBusy(true);
    try {
      const { data: { session } } = await supabase().auth.getSession();
      const res = await fetch(
        `/api/locations/geofence-check?company_id=${company.id}&start=${verifyStart}&end=${verifyEnd}`,
        { headers: { Authorization: `Bearer ${session?.access_token}` } }
      );
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "Failed");
      setVerifyData(j);
    } catch (e) {
      alert("Verification failed: " + e.message);
    }
    setVerifyBusy(false);
  }

  const canManage = isManagerRole(member?.role);
  const canView = isSupervisorRole(member?.role);
  const geoAllowed = canUseWithRole(company?.effectiveTier || company?.tier, "geofencing", member?.role);
  const ratesAllowed = canUseWithRole(company?.effectiveTier || company?.tier, "bidding", member?.role);
  const [geoBusy, setGeoBusy] = useState(false);

  // A report/list snapshot belongs to exactly one viewer, company and role.
  // Scope identity changes even if the user leaves and later returns.
  const scopeKey = !loading && company && canView && member?.user_id
    ? JSON.stringify([company.id, member.user_id, member.role, ratesAllowed, company.timezone]) : null;
  if (activeScope.current?.key !== scopeKey) activeScope.current = scopeKey ? { key: scopeKey } : null;
  const scope = activeScope.current;

  async function scopedRows(query, locationId = null, stillCurrent = () => activeScope.current === scope) {
    const result = await readVerifiedRows(() => {
      if (!stillCurrent()) throw new Error("Location read no longer current");
      return query();
    });
    if (result.error || !Array.isArray(result.data) || result.data.some(r =>
        r.company_id !== company.id || (locationId !== null && r.location_id !== locationId))) {
      throw new Error("Location records could not be verified");
    }
    return result.data;
  }

  async function load() {
    if (!scope || activeScope.current !== scope) return;
    const version = ++readVersion.current;
    const current = () => activeScope.current === scope && readVersion.current === version;
    setLoaded(false); setLoadedScope(null); setLoadError(""); setErrorScope(null);
    activityVersion.current++;
    setActivityOpen(null); setActivityByLoc({});
    try {
      const sb = supabase();
      const data = await scopedRows(() => sb.from("locations")
        .select("id, company_id, name, address, client_name, lat, lng, geofence_radius_m, require_geofence, require_walkthrough_video, require_book_photo, employee_clock_mode, rate_area_id", { count: "exact" }).eq("company_id", company.id).order("name").order("id"), null, current);
      if (!current()) return;
      const privByLoc = Object.create(null);
      const locIds = new Set(data.map(l => l.id));
      // Managers alone may request or render private client contact/access
      // details. A failed read cannot masquerade as blank editable notes.
      if (canManage) {
        const priv = await scopedRows(() => sb.from("location_private")
          .select("id:location_id, location_id, company_id, client_phone, notes", { count: "exact" })
          .eq("company_id", company.id).order("location_id"), null, current);
        for (const p of priv) {
          if (p.id !== p.location_id || !locIds.has(p.location_id)) throw new Error("Unverified private site row");
          privByLoc[p.location_id] = p;
        }
      }
      if (!current()) return;
      const ra = ratesAllowed && canManage ? await scopedRows(() => sb.from("rate_areas")
        .select("id, name, company_id", { count: "exact" })
        .eq("company_id", company.id).order("name").order("id"), null, current) : [];
      if (!current()) return;
      setLocations(data.map(l => ({
        ...l,
        client_phone: canManage ? privByLoc[l.id]?.client_phone || "" : "",
        notes: canManage ? privByLoc[l.id]?.notes || "" : "",
      })));
      setRateAreas(ra);
      setLoadedScope(scope);
      setLoaded(true);
    } catch {
      if (!current()) return;
      setLocations([]); setRateAreas([]);
      setLoadedScope(null); setErrorScope(scope);
      setLoadError("Location records couldn't be verified. Retry before viewing or editing.");
      setLoaded(true);
    }
  }

  useEffect(() => {
    // An old location edit cannot carry private values into a new viewer's form.
    setForm(emptyForm); setEditing(null); setConfirmDelete(null); setSearch("");
    if (scope) load();
    return () => { readVersion.current++; activityVersion.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  async function save(e) {
    e.preventDefault();
    if (busy) return; // no double-tap dupes
    setBusy(true);
    const sb = supabase();
    const lat = form.lat === "" ? null : Number(form.lat);
    const lng = form.lng === "" ? null : Number(form.lng);
    const geofenceError = validateLocationGeofence(form.address, form.lat, form.lng);
    if (geofenceError) {
      setBusy(false);
      alert(geofenceError);
      return;
    }
    const payload = {
      company_id: company.id,
      name: form.name.trim(),
      address: form.address.trim() || null,
      client_name: form.client_name.trim() || null,
      lat: Number.isFinite(lat) ? lat : null,
      lng: Number.isFinite(lng) ? lng : null,
      geofence_radius_m: parseInt(form.geofence_radius_m, 10) || 100,
      require_geofence: form.require_geofence !== false,
      require_walkthrough_video: form.require_walkthrough_video !== false,
      require_book_photo: form.require_book_photo !== false,
      employee_clock_mode: form.employee_clock_mode === "desktop_web" ? "desktop_web" : "mobile_app",
      rate_area_id: form.rate_area_id || null,
    };
    // Gate codes, alarm notes, client phone numbers stay out of the main
    // locations table — only managers can read location_private.
    const privatePayload = {
      client_phone: form.client_phone.trim() || null,
      notes: form.notes.trim() || null,
    };
    let error;
    let locId = editing;
    if (editing) {
      ({ error } = await sb.from("locations").update(payload).eq("id", editing));
      if (error && /require_geofence|employee_clock_mode/.test(error.message || "")) {
        const { require_geofence: _drop, employee_clock_mode: _clockMode, ...rest } = payload;
        ({ error } = await sb.from("locations").update(rest).eq("id", editing));
      }
    } else {
      const { data, error: insErr } = await sb.from("locations").insert(payload).select("id").single();
      error = insErr;
      if (data) locId = data.id;
      if (error && /require_geofence|employee_clock_mode/.test(error.message || "")) {
        const { require_geofence: _drop, employee_clock_mode: _clockMode, ...rest } = payload;
        const retry = await sb.from("locations").insert(rest).select("id").single();
        error = retry.error;
        if (retry.data) locId = retry.data.id;
      }
    }
    if (!error && locId) {
      const { error: privErr } = await sb.from("location_private").upsert(
        { location_id: locId, company_id: company.id, ...privatePayload },
        { onConflict: "location_id" }
      );
      error = privErr;
    }
    if (error) alert("Could not save: " + error.message);
    else {
      setForm(emptyForm);
      setEditing(null);
      load();
    }
    setBusy(false);
  }

  // --- Site activity: read-only, scoped and refreshable -----------------
  async function loadActivity(locId) {
    if (!scope || activeScope.current !== scope || loadedScope !== scope ||
        !locations.some(l => l.id === locId)) return;
    const version = ++activityVersion.current;
    const current = () => activeScope.current === scope && activityVersion.current === version;
    setActivityByLoc({});
    const out = { issues: [] };
    try {
      const sb = supabase();
      const today = chicagoToday(company?.timezone);
      const sample = (res, label) => {
        if (res.error || !Array.isArray(res.data) || !Number.isSafeInteger(res.count) ||
            res.count < 0 || res.data.length !== Math.min(3, res.count) ||
            new Set(res.data.map(r => r.id)).size !== res.data.length ||
            res.data.some(r => !r.id || r.company_id !== company.id || r.location_id !== locId)) {
          out.issues.push(label);
          return null;
        }
        return res.data;
      };
      // Only three displayed records are needed; exact count comes from the
      // same scoped query, not the size of a silently capped result.
      const shiftCols = "id, company_id, location_id, member_id, shift_date, start_time, end_time";
      let shiftsRes = await sb.from("shifts").select(shiftCols + ", department, position_name", { count: "exact" })
        .eq("company_id", company.id).eq("location_id", locId)
        .gte("shift_date", today).order("shift_date").order("start_time").order("id").limit(3);
      if (!current()) return;
      if (missingSupplyReadColumn(shiftsRes.error, ["department", "position_name"])) {
        shiftsRes = await sb.from("shifts").select(shiftCols, { count: "exact" })
          .eq("company_id", company.id).eq("location_id", locId)
          .gte("shift_date", today).order("shift_date").order("start_time").order("id").limit(3);
      }
      if (!current()) return;
      const shifts = sample(shiftsRes, "Scheduled shift records");
      if (shifts) {
        const memberIds = [...new Set(shifts.map(s => s.member_id).filter(Boolean))];
        const requested = new Set(memberIds);
        const nameById = Object.create(null);
        if (memberIds.length) {
          try {
            const dir = await scopedRows(() => sb.from("team_directory")
              .select("id, company_id, display_name", { count: "exact" })
              .eq("company_id", company.id).in("id", memberIds).order("id"), null, current);
            if (dir.some(d => !requested.has(d.id))) throw new Error("Unverified directory row");
            for (const d of dir) nameById[d.id] = d.display_name;
            if (dir.length !== memberIds.length) out.issues.push("Some team member names");
          } catch { out.issues.push("Team member names"); }
        }
        out.shiftCount = shiftsRes.count;
        out.shifts = shifts.map(s => ({ ...s, who: s.member_id
          ? (nameById[s.member_id] || "Team member (name unverified)") : "Unassigned — open shift" }));
      }
      if (!current()) return;
      const woRes = await sb.from("work_orders")
        .select("id, company_id, location_id, title, status, priority, due_date", { count: "exact" })
        .eq("company_id", company.id).eq("location_id", locId)
        .in("status", ["open", "in_progress"]).order("due_date", { ascending: true, nullsFirst: false }).order("id").limit(3);
      const wos = sample(woRes, "Open work orders");
      if (wos) { out.workOrders = wos; out.workOrderCount = woRes.count; }
      if (!current()) return;
      const inspRes = await sb.from("inspections")
        .select("id, company_id, location_id, inspection_date, score", { count: "exact" })
        .eq("company_id", company.id).eq("location_id", locId)
        .order("inspection_date", { ascending: false }).order("created_at", { ascending: false }).order("id").limit(3);
      const insps = sample(inspRes, "Inspections");
      if (insps) { out.inspections = insps; out.inspectionCount = inspRes.count; }
      if (!current()) return;
      if (canManage) {
        // Financial details are fetched only for a current manager scope,
        // and only published after fully verified exact-count pagination.
        try {
          const bids = await scopedRows(() => sb.from("bids")
            .select("id, company_id, location_id, status", { count: "exact" })
            .eq("company_id", company.id).eq("location_id", locId).order("id"), locId, current);
          const counts = { accepted: 0, sent: 0, draft: 0, declined: 0 };
          for (const b of bids) {
            if (!Object.hasOwn(counts, b.status)) throw new Error("Unverified bid status");
            counts[b.status]++;
          }
          out.bidCounts = counts;
        } catch { out.issues.push("Bids"); }
        if (!current()) return;
        try {
          const invs = await scopedRows(() => sb.from("invoices")
            .select("id, company_id, location_id, invoice_number, status, total, amount_paid, issue_date", { count: "exact" })
            .eq("company_id", company.id).eq("location_id", locId)
            .in("status", ["issued", "paid"]).order("issue_date", { ascending: false }).order("id"), locId, current);
          let invoiced = 0, owed = 0;
          for (const i of invs) {
            if (!["issued", "paid"].includes(i.status)) throw new Error("Unverified invoice status");
            const total = moneyCents(i.total), paid = moneyCents(i.amount_paid);
            invoiced += total; owed += Math.max(0, total - paid);
            if (!Number.isSafeInteger(invoiced) || !Number.isSafeInteger(owed)) throw new Error("Unverified invoice total");
          }
          out.invoices = { count: invs.length, invoiced: invoiced / 100, owed: owed / 100, latest: invs[0] || null };
        } catch { out.issues.push("Invoices"); }
      }
    } catch { out.issues.push("Site activity"); }
    if (current()) setActivityByLoc({ [locId]: out });
  }

  function toggleActivity(locId) {
    if (activityOpen === locId) {
      activityVersion.current++;
      setActivityOpen(null); setActivityByLoc({});
      return;
    }
    setActivityOpen(locId);
    loadActivity(locId);
  }
  // --- End site activity ------------------------------------------------

  function startEdit(l) {
    setEditing(l.id);
    setForm({
      name: l.name || "",
      address: l.address || "",
      client_name: l.client_name || "",
      client_phone: l.client_phone || "",
      notes: l.notes || "",
      lat: l.lat ?? "",
      lng: l.lng ?? "",
      geofence_radius_m: l.geofence_radius_m ?? 100,
      require_geofence: l.require_geofence !== false,
      require_walkthrough_video: l.require_walkthrough_video !== false,
      require_book_photo: l.require_book_photo !== false,
      employee_clock_mode: l.employee_clock_mode === "desktop_web" ? "desktop_web" : "mobile_app",
      rate_area_id: l.rate_area_id || "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function findCoordinates() {
    const addr = form.address.trim();
    if (!addr) {
      alert("Enter the address first, then tap Find coordinates.");
      return;
    }
    setGeoBusy(true);
    try {
      const coords = await geocodeAddress(addr);
      if (!coords) alert("Could not find that address — you can enter coordinates manually.");
      else setForm({ ...form, lat: String(coords.lat), lng: String(coords.lng) });
    } catch (err) {
      alert("Could not look up the address right now — you can enter coordinates manually.");
    }
    setGeoBusy(false);
  }

  // Two-tap delete: native confirm() doesn't fire on some mobile browsers.
  async function remove(id) {
    if (confirmDelete !== id) {
      setConfirmDelete(id);
      return;
    }
    setConfirmDelete(null);
    const { error } = await supabase().from("locations").delete().eq("id", id);
    if (error) alert("Could not delete: " + error.message);
    else load();
  }

  const searchText = search.trim().toLowerCase();
  const visibleLocations = searchText
    ? locations.filter((l) => [l.name, l.address, l.client_name].some((v) => (v || "").toLowerCase().includes(searchText)))
    : locations;

  if (loading || !company) return <p>Loading…</p>;
  if (!canView) return <p>Your role can't view locations. Ask your manager.</p>;
  if (!scope || loadedScope !== scope) return (
    <section className="panel" style={{ padding: 18 }}>
      {errorScope === scope && loadError
        ? <><p role="alert">{loadError}</p><button type="button" onClick={load} style={ghostButton}>Retry locations</button></>
        : <p>Loading locations…</p>}
    </section>
  );

  return (
    <div>
      <p className="eyebrow">LOCATIONS</p>
      <h2 style={{ fontSize: "1.8rem" }}>{canManage ? (editing ? "Edit location" : "Add a location") : "Locations"}</h2>

      {canManage && (
      <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
        <form onSubmit={save} style={{ display: "grid", gap: 10, maxWidth: 520 }}>
          <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Location name *" required style={input} />
          <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address" style={input} />
          <div style={{ display: "flex", gap: 8 }}>
            <input value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} placeholder="Client name" style={{ ...input, flex: 1 }} />
            <input value={form.client_phone} onChange={(e) => setForm({ ...form, client_phone: e.target.value })} placeholder="Client phone" style={{ ...input, flex: 1 }} />
          </div>
          <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Notes (gate code, access details…)" style={input} />
          <label style={{ fontSize: "0.9rem", fontWeight: 700 }}>
            Employee clock-in method
            <select value={form.employee_clock_mode} onChange={(e) => setForm({ ...form, employee_clock_mode: e.target.value })} style={{ ...input, marginTop: 6 }}>
              <option value="mobile_app">Phone app — configured video and book proof required</option>
              <option value="desktop_web">Company computer — clock in/out only, no video or book photo</option>
            </select>
            <span style={{ display: "block", color: "var(--muted)", fontSize: "0.82rem", marginTop: 6 }}>
              If you require walkthrough video or a Communication Book photo, keep this location on Phone app. Desktop employee punches never require those uploads.
            </span>
          </label>
          {ratesAllowed && (
            <label style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
              Rate area (for bid pricing reference)
              <select
                value={form.rate_area_id}
                onChange={(e) => setForm({ ...form, rate_area_id: e.target.value })}
                style={{ ...input, marginTop: 6 }}
              >
                <option value="">No rate area</option>
                {rateAreas.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>
          )}
          {geoAllowed ? (
            <div style={{ border: "1px solid var(--line)", borderRadius: 12, padding: 12 }}>
              <p style={{ fontSize: "0.9rem", fontWeight: 800, margin: "0 0 8px" }}>📍 Geofence</p>
              <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <input value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} placeholder="Latitude" inputMode="decimal" style={{ ...input, flex: 1 }} />
                <input value={form.lng} onChange={(e) => setForm({ ...form, lng: e.target.value })} placeholder="Longitude" inputMode="decimal" style={{ ...input, flex: 1 }} />
              </div>
              <button type="button" onClick={findCoordinates} disabled={geoBusy} style={{ ...ghostButton, width: "100%", marginBottom: 8 }}>
                {geoBusy ? "Looking up…" : "Find coordinates from address"}
              </button>
              <label style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
                Geofence radius (meters)
                <input type="number" min="10" value={form.geofence_radius_m} onChange={(e) => setForm({ ...form, geofence_radius_m: e.target.value })} style={{ ...input, marginTop: 6 }} />
              </label>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: "0.9rem", marginTop: 10, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={form.require_geofence !== false}
                  onChange={(ev) => setForm({ ...form, require_geofence: ev.target.checked })}
                  style={{ marginTop: 3 }}
                />
                <span>
                  <strong>Require the geofence to clock in</strong>
                  <br />
                  <span style={{ color: "var(--muted)", fontSize: "0.82rem" }}>
                    Untick this for a place with no signal — people there can clock in without the location check.
                  </span>
                </span>
              </label>
              <label style={{display:"block",marginTop:12}}><input type="checkbox" checked={form.require_walkthrough_video !== false} onChange={event=>setForm({...form,require_walkthrough_video:event.target.checked})} /> Require walkthrough video at this site when the company requirement is on</label>
              {company.industry_key === "janitorial_cleaning" && <label style={{display:"block",marginTop:12}}><input type="checkbox" checked={form.require_book_photo !== false} onChange={event=>setForm({...form,require_book_photo:event.target.checked})} /> Require Communication Book at this site when the company requirement is on</label>}
              <p style={{ fontSize: "0.82rem", color: "var(--muted)", margin: "8px 0 0" }}>
                Clock-ins outside this boundary are blocked. For Missouri sites, longitude must be negative (west). Confirm the pin at the building.
              </p>
              <p style={{ fontSize: "0.75rem", color: "var(--muted)", margin: "4px 0 0" }}>
                Address lookup by OpenStreetMap contributors.
              </p>
            </div>
          ) : (
            <p style={{ fontSize: "0.88rem", color: "var(--muted)" }}>
              🔒 Geofenced clock-in is a <strong>Plus</strong> feature.{" "}
              <a href={`/app/${company.id}/plans`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>See plans →</a>
            </p>
          )}
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" disabled={busy} style={{ ...button, flex: 1, opacity: busy ? 0.6 : 1 }}>{busy ? "Saving…" : (editing ? "Save changes" : "Add location")}</button>
            {editing && (
              <button type="button" onClick={() => { setEditing(null); setForm(emptyForm); }} style={ghostButton}>
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>
      )}

      {loadError && <p style={{ color: "#b3261e", fontWeight: 700 }}>{loadError}</p>}
      {!loaded && !loadError && <p style={{ color: "var(--muted)" }}>Loading locations…</p>}

      {canManage && geoAllowed && (
        <section className="panel" style={{ padding: 22, margin: "18px 0" }}>
          <h3 style={{ marginTop: 0 }}>📍 Geofence verification</h3>
          <p style={{ fontSize: "0.9rem", color: "var(--muted)", margin: "0 0 12px" }}>
            Check that clock-ins happened inside each location's geofence.
          </p>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginBottom: 12 }}>
            <input type="date" value={verifyStart} onChange={(e) => setVerifyStart(e.target.value)} style={input} />
            <span style={{ color: "var(--muted)" }}>to</span>
            <input type="date" value={verifyEnd} onChange={(e) => setVerifyEnd(e.target.value)} style={input} />
            <button onClick={runVerification} disabled={verifyBusy} style={brandButton}>
              {verifyBusy ? "Checking…" : "Verify clock-ins"}
            </button>
          </div>
          {verifyData && (
            <div>
              <p style={{ fontWeight: 700 }}>{verifyData.count} clock-in{verifyData.count === 1 ? "" : "s"} found</p>
              {verifyData.entries.map((e, i) => (
                <div key={i} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 12, marginBottom: 8, fontSize: "0.9rem" }}>
                  <p style={{ margin: "0 0 4px", fontWeight: 700 }}>
                    {e.in_geofence === true ? "✅ " : e.in_geofence === false ? "❌ " : "⚪ "}
                    {e.member} @ {e.location}
                  </p>
                  <p style={{ margin: 0, color: "var(--muted)" }}>
                    {new Date(e.clock_in).toLocaleString()}
                    {!e.has_gps && " • no GPS captured"}
                    {!e.location_has_gps && " • location has no geofence set"}
                    {e.in_distance_m != null && ` • ${e.in_distance_m}m from center (fence: ${e.geofence_radius_m}m)`}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {loaded && locations.length > 0 && (
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search locations by name, address, or client…"
          style={{ ...input, marginBottom: 12 }}
        />
      )}

      <div style={{ display: "grid", gap: 10 }}>
        {loaded && locations.length === 0 && <p style={{ color: "var(--muted)" }}>{canManage ? "No locations yet — add your first job site above." : "No locations yet."}</p>}
        {loaded && locations.length > 0 && visibleLocations.length === 0 && <p style={{ color: "var(--muted)" }}>No locations match your search.</p>}
        {visibleLocations.map((l) => {
          const hasFence = l.lat != null && l.lng != null;
          const raName = canManage ? rateAreas.find((r) => r.id === l.rate_area_id)?.name : null;
          return (
          <div key={l.id} className="portal-card" style={{ minHeight: 0, padding: "16px 20px" }}>
            <span className="card-kicker">{l.require_geofence === false ? "Geofence off — no location check to clock in" : hasFence ? `📍 ${l.geofence_radius_m}m geofence` : "No geofence"}</span>
            <h3 style={{ margin: "6px 0" }}>{l.name}</h3>
            {l.address && <p style={{ color: "var(--muted)", margin: 0 }}>{l.address}</p>}
            {raName && <p style={{ margin: "4px 0 0", fontSize: "0.9rem" }}>💲 Rate area: {raName}</p>}
            {l.client_name && <p style={{ margin: "4px 0 0" }}>Client: {l.client_name}{canManage && l.client_phone ? ` • ${l.client_phone}` : ""}</p>}
            {canManage && l.notes && <p style={{ fontSize: "0.9rem", color: "var(--muted)" }}>{l.notes}</p>}
            <div style={{ marginTop: 8 }}>
              <button onClick={() => toggleActivity(l.id)} style={ghostButton}>
                {activityOpen === l.id ? "Hide site activity" : "Site activity"}
              </button>
            </div>
            {activityOpen === l.id && (
              <div style={{ marginTop: 10, borderTop: "1px solid var(--line)", paddingTop: 10, display: "grid", gap: 12 }}>
                {!activityByLoc[l.id] && <p style={{ margin: 0, color: "var(--muted)", fontSize: "0.9rem" }}>Loading site activity…</p>}
                {activityByLoc[l.id] && (
                  <div>
                    {activityByLoc[l.id].issues.length > 0 && <p role="status">Unverified: {activityByLoc[l.id].issues.join(", ")}. These sections are not shown as zero.</p>}
                    <button type="button" onClick={() => loadActivity(l.id)} style={ghostButton}>Refresh site activity</button>
                  </div>
                )}
                {activityByLoc[l.id]?.shifts && (
                  <div>
                    <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: "0.92rem" }}>
                      Scheduled shift records from today: {activityByLoc[l.id].shiftCount}
                    </p>
                    {activityByLoc[l.id].shifts.length === 0 && <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>No shift records dated today or later at this site.</p>}
                    {activityByLoc[l.id].shifts.slice(0, 3).map((s) => (
                      <p key={s.id} style={{ margin: "2px 0", fontSize: "0.9rem" }}>
                        {new Date(`${s.shift_date}T12:00:00`).toLocaleDateString()} • {String(s.start_time || "").slice(0, 5)}–{String(s.end_time || "").slice(0, 5)} • {s.who}
                        {(s.position_name || s.department) ? ` • Working as: ${s.position_name || s.department}` : ""}
                      </p>
                    ))}
                    <a href={`/app/${company.id}/schedule`} style={{ fontSize: "0.9rem", color: "var(--brand-deep)", fontWeight: 700 }}>Open the schedule →</a>
                  </div>
                )}
                {activityByLoc[l.id]?.workOrders && (
                  <div>
                    <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: "0.92rem" }}>
                      Work orders still open: {activityByLoc[l.id].workOrderCount}
                    </p>
                    {activityByLoc[l.id].workOrders.slice(0, 3).map((o) => (
                      <p key={o.id} style={{ margin: "2px 0", fontSize: "0.9rem" }}>
                        <a href={`/app/${company.id}/work-orders/${o.id}`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>{o.title}</a>
                        {" "}• {o.status === "in_progress" ? "In progress" : "Open"} • {o.priority} priority
                        {o.due_date ? ` • Due ${new Date(`${o.due_date}T12:00:00`).toLocaleDateString()}` : ""}
                      </p>
                    ))}
                  </div>
                )}
                {activityByLoc[l.id]?.inspections && (
                  <div>
                    <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: "0.92rem" }}>
                      Inspections: {activityByLoc[l.id].inspectionCount}
                    </p>
                    {activityByLoc[l.id].inspections.length === 0 && <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>No inspections recorded at this site yet.</p>}
                    {activityByLoc[l.id].inspections[0] && (
                      <p style={{ margin: "2px 0", fontSize: "0.9rem" }}>
                        Most recent:{" "}
                        <a href={`/app/${company.id}/inspections/${activityByLoc[l.id].inspections[0].id}`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>
                          {new Date(`${activityByLoc[l.id].inspections[0].inspection_date}T12:00:00`).toLocaleDateString()}
                        </a>
                        {activityByLoc[l.id].inspections[0].score != null ? ` • Score ${activityByLoc[l.id].inspections[0].score} / 5` : ""}
                      </p>
                    )}
                  </div>
                )}
                {canManage && activityByLoc[l.id]?.bidCounts && (
                  <div>
                    <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: "0.92rem" }}>Bids for this site</p>
                    <p style={{ margin: "2px 0", fontSize: "0.9rem" }}>
                      Accepted: {activityByLoc[l.id].bidCounts.accepted} • Sent: {activityByLoc[l.id].bidCounts.sent} • Draft: {activityByLoc[l.id].bidCounts.draft} • Declined: {activityByLoc[l.id].bidCounts.declined}
                    </p>
                  </div>
                )}
                {canManage && activityByLoc[l.id]?.invoices && (
                  <div>
                    <p style={{ margin: "0 0 4px", fontWeight: 700, fontSize: "0.92rem" }}>Invoices for this site</p>
                    {activityByLoc[l.id].invoices.count === 0 && <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--muted)" }}>No invoices issued to this site yet.</p>}
                    {activityByLoc[l.id].invoices.count > 0 && (
                      <p style={{ margin: "2px 0", fontSize: "0.9rem" }}>
                        {activityByLoc[l.id].invoices.count} issued • Invoiced ${activityByLoc[l.id].invoices.invoiced.toFixed(2)} • Still owed ${activityByLoc[l.id].invoices.owed.toFixed(2)}
                        {activityByLoc[l.id].invoices.latest && (
                          <> • Latest: <a href={`/app/${company.id}/invoices/${activityByLoc[l.id].invoices.latest.id}`} style={{ color: "var(--brand-deep)", fontWeight: 700 }}>#{activityByLoc[l.id].invoices.latest.invoice_number}</a></>
                        )}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
            {canManage && (
            <div style={{ display: "flex", gap: 6, marginTop: 8 }}>
              <button onClick={() => startEdit(l)} style={ghostButton}>Edit</button>
              <button
                onClick={() => remove(l.id)}
                style={confirmDelete === l.id ? dangerButton : ghostButton}
              >
                {confirmDelete === l.id ? "Tap again to confirm delete" : "Delete"}
              </button>
            </div>
            )}
          </div>
          );
        })}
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

const brandButton = {
  padding: "12px 20px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  cursor: "pointer",
};

const ghostButton = {
  border: "1px solid var(--line)",
  background: "#fff",
  borderRadius: 999,
  padding: "7px 16px",
  fontWeight: 700,
  cursor: "pointer",
};

const dangerButton = {
  border: "1px solid #f0c9c4",
  background: "#fff",
  color: "#b3261e",
  borderRadius: 999,
  padding: "7px 16px",
  fontWeight: 700,
  cursor: "pointer",
};

