"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { supabase } from "../../../../../lib/supabase";
import { useCompany } from "../../../../../lib/company-context";
import { chicagoToday, formatTime12h } from "../../../../../lib/dates";
import { summarizeSeries, formatMinutes, daysBetween, countWorkedShifts } from "../../../../../lib/repeat-series.mjs";

// Parse "YYYY-MM-DD" as local noon so timezone shifts can't move the day.
function parseDay(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function friendlyDate(iso) {
  const d = parseDay(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export default function RepeatsPage() {
  const { company, member, loading } = useCompany();
  const [shifts, setShifts] = useState([]);
  const [nameById, setNameById] = useState({});
  const [expanded, setExpanded] = useState(null); // series_id with visible date list
  const [confirmSeriesId, setConfirmSeriesId] = useState(null);
  // Depth (D-WT-13): how many shifts each series already has in the
  // past (kept as history), and the "end this series sooner" picker.
  const [pastCountBySeries, setPastCountBySeries] = useState({});
  // W7 (2026-11-29): per-series count of shifts at/after the window
  // end (an exact head-only count — the rows themselves are never
  // loaded), and each series' TRUE last date (one descending
  // limit-1 read), which the end-series controls rely on. A series
  // missing from the count map is UNVERIFIED: the page omits its
  // beyond-window figure rather than printing zero.
  const [beyondCountBySeries, setBeyondCountBySeries] = useState({});
  const [lastDateBySeries, setLastDateBySeries] = useState({});
  // Worked-shift guard (owner ruling 2026-11-02): how many shifts in
  // each series already have recorded work. A series above zero cannot
  // be deleted — see deleteSeries.
  const [workedCountBySeries, setWorkedCountBySeries] = useState({});
  const [endPick, setEndPick] = useState(null); // { seriesId, date }
  const [confirmEndSeriesId, setConfirmEndSeriesId] = useState(null);
  // Rolling window (Wendy, 2026-11-21): the page loads repeats that
  // occur in the next two months, never years of future shifts at
  // once. "Show the next two months" extends the window. A failed
  // load says so on the page — it never silently shows zero.
  const [windowEnd, setWindowEnd] = useState(null); // ISO date, exclusive
  const [loadError, setLoadError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const isManager = member && (member.role === "owner" || member.role === "admin");

  // Read-only worked check for one series (owner ruling 2026-11-02):
  // fetch the series' shift ids — any date, because recorded work is
  // usually on today's or an earlier shift and Delete series is judged
  // on the whole series — then count how many of those shifts carry a
  // time record. Returns the count, or null when the check itself
  // failed; callers must treat null as "not verified", never as zero.
  // This only READS the time records. Nothing about how time is
  // recorded changes, and nothing here writes to them.
  async function fetchWorkedCount(sb, seriesId) {
    const { data: rows, error: rowsError } = await sb
      .from("shifts")
      .select("id")
      .eq("company_id", company.id)
      .eq("series_id", seriesId);
    if (rowsError) return null;
    const ids = (rows || []).map((r) => r.id);
    if (ids.length === 0) return 0;
    const workedIds = new Set();
    for (let i = 0; i < ids.length; i += 100) {
      const { data: entries, error: entriesError } = await sb
        .from("time_entries")
        .select("shift_id")
        .eq("company_id", company.id)
        .in("shift_id", ids.slice(i, i + 100));
      if (entriesError) return null;
      for (const e of entries || []) if (e.shift_id) workedIds.add(e.shift_id);
    }
    return countWorkedShifts(ids, workedIds);
  }

  // Add months to an ISO date (parseDay pins local noon, so DST and
  // timezone shifts cannot move the result).
  function addMonthsISO(iso, n) {
    const d = parseDay(iso);
    d.setMonth(d.getMonth() + n);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDaysISO(iso, n) {
    const d = parseDay(iso);
    d.setDate(d.getDate() + n);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  // Fetch a shifts query in 1,000-row chunks so a large result can
  // never fail or truncate silently. Returns { rows } or { error }.
  async function fetchRows(buildQuery) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await buildQuery().range(from, from + 999);
      if (error) return { rows: null, error };
      const batch = data || [];
      rows.push(...batch);
      if (batch.length < 1000) break;
    }
    return { rows, error: null };
  }

  // Rolling-window load (Wendy, 2026-11-21; W7 correction
  // 2026-11-29). Loads the shifts that occur in [today, upto) —
  // the next two months unless the window has been extended. An
  // earlier version then "completed" every series in the window
  // with ALL of its future rows (no upper bound), which pulled
  // years of shifts (~1,779 rows) and defeated the window. Now a
  // series contributes only its in-window rows; its true last
  // date comes from one descending limit-1 read per series, and
  // how many shifts sit beyond the window from an exact head-only
  // count — so the cards stay truthful (true last date, exact
  // upcoming total, in-window time labelled as shown) while the
  // page never pulls years of shifts at once. Any failure sets
  // loadError and keeps what was already on screen.
  async function load(upto, base) {
    // Before the first successful window, a retry is loading, not empty.
    if (!windowEnd) setLoadError(null);
    try {
      await loadWindow(upto, base);
    } catch {
      setLoadError("The load failed. Please try again.");
    }
  }

  async function loadWindow(upto, base) {
    const sb = supabase();
    const today = chicagoToday(company?.timezone);
    const end = upto || addMonthsISO(today, 2);
    const win = await fetchRows(() =>
      sb
        .from("shifts")
        .select("*, locations(name)")
        .eq("company_id", company.id)
        .gte("shift_date", today)
        .lt("shift_date", end)
        .order("shift_date", { ascending: true })
        .order("start_time", { ascending: true })
    );
    if (win.error) {
      setLoadError(win.error.message || "The load failed.");
      return;
    }
    const byId = new Map((base || []).map((s) => [s.id, s]));
    for (const r of win.rows) byId.set(r.id, r);
    const windowSeriesIds = [
      ...new Set(win.rows.map((s) => s.series_id).filter(Boolean)),
    ];
    // Every series in the window contributes its in-window rows.
    // The bound is the point of W7: no series is ever read past
    // the window end. Rows dedupe by id, so extending the window
    // and re-reading the overlap can never double a shift.
    for (const sid of windowSeriesIds) {
      const part = await fetchRows(() =>
        sb
          .from("shifts")
          .select("*, locations(name)")
          .eq("company_id", company.id)
          .eq("series_id", sid)
          .gte("shift_date", today)
          .lt("shift_date", end)
          .order("shift_date", { ascending: true })
          .order("start_time", { ascending: true })
      );
      if (part.error) {
        setLoadError(part.error.message || "The load failed.");
        return;
      }
      for (const r of part.rows) byId.set(r.id, r);
    }
    const shiftRows = [...byId.values()].sort((a, b) =>
      a.shift_date === b.shift_date
        ? String(a.start_time || "").localeCompare(String(b.start_time || ""))
        : a.shift_date < b.shift_date
          ? -1
          : 1
    );
    const memberIds = [...new Set(shiftRows.map((s) => s.member_id).filter(Boolean))];
    let names = {};
    if (memberIds.length > 0) {
      const { data: dir } = await sb.from("team_directory").select("id, display_name").in("id", memberIds);
      for (const r of dir || []) names[r.id] = r.display_name;
    }
    // W7: each series' TRUE last date (the end-series controls set
    // their max and their no-op check from it, so a failed read
    // fails the whole load loudly — nothing renders on a guessed
    // last date) and the exact count of its shifts at/after the
    // window end. A failed COUNT only omits that series' figure:
    // unverified, never zero.
    const allSeriesIds = [...new Set(shiftRows.map((s) => s.series_id).filter(Boolean))];
    const lastDates = {};
    for (const sid of allSeriesIds) {
      const { data: lastRows, error: lastErr } = await sb
        .from("shifts")
        .select("shift_date")
        .eq("company_id", company.id)
        .eq("series_id", sid)
        .gte("shift_date", today)
        .order("shift_date", { ascending: false })
        .limit(1);
      if (lastErr || !lastRows || lastRows.length === 0) {
        setLoadError(lastErr?.message || "The load failed.");
        return;
      }
      lastDates[sid] = lastRows[0].shift_date;
    }
    const beyond = {};
    await Promise.all(
      allSeriesIds.map(async (sid) => {
        const { count, error } = await sb
          .from("shifts")
          .select("id", { count: "exact", head: true })
          .eq("company_id", company.id)
          .eq("series_id", sid)
          .gte("shift_date", end);
        if (!error && typeof count === "number") beyond[sid] = count;
      })
    );
    setShifts(shiftRows);
    setNameById(names);
    setWindowEnd(end);
    setLastDateBySeries(lastDates);
    setBeyondCountBySeries(beyond);
    setLoadError(null);
    // Additive (D-WT-13): exact past counts per series, so the page can
    // say how much of a series is already history. Head-only counts —
    // no past rows are loaded — and any failure simply leaves the
    // counts off; the upcoming list above is exactly as before.
    const seriesIds = [...new Set(shiftRows.map((s) => s.series_id).filter(Boolean))];
    if (seriesIds.length > 0) {
      const counts = {};
      await Promise.all(
        seriesIds.map(async (sid) => {
          const { count, error } = await sb
            .from("shifts")
            .select("id", { count: "exact", head: true })
            .eq("company_id", company.id)
            .eq("series_id", sid)
            .lt("shift_date", today);
          if (!error && typeof count === "number") counts[sid] = count;
        })
      );
      setPastCountBySeries(counts);
    } else {
      setPastCountBySeries({});
    }
    // Worked counts for the delete guard (see fetchWorkedCount). A
    // series whose check fails is simply left out — its Delete button
    // still appears, and deleteSeries re-checks fresh before removing
    // anything, failing closed if the check cannot be made there.
    if (seriesIds.length > 0) {
      const worked = {};
      await Promise.all(
        seriesIds.map(async (sid) => {
          const n = await fetchWorkedCount(sb, sid);
          if (typeof n === "number" && n > 0) worked[sid] = n;
        })
      );
      setWorkedCountBySeries(worked);
    } else {
      setWorkedCountBySeries({});
    }
  }

  async function loadMore() {
    if (!windowEnd) return;
    setLoadingMore(true);
    await load(addMonthsISO(windowEnd, 2), shifts);
    setLoadingMore(false);
  }

  useEffect(() => {
    if (!loading && company) load(null, []);
  }, [loading, company]);

  async function deleteSeries(seriesId) {
    // Removes the FUTURE shifts of a repeat series; past shifts stay as history.
    if (confirmSeriesId !== seriesId) {
      setConfirmSeriesId(seriesId);
      return;
    }
    setConfirmSeriesId(null);
    // Worked-shift guard (owner ruling 2026-11-02), checked fresh at
    // delete time: if work has been recorded on any shift in this
    // series, the series is NOT deleted — deleting a worked shift
    // would detach its time record. The check fails closed: when it
    // cannot be made, nothing is deleted either.
    const sb = supabase();
    const worked = await fetchWorkedCount(sb, seriesId);
    if (worked === null) {
      alert("Could not check whether this series has recorded work on it, so nothing was deleted. Please try again.");
      return;
    }
    if (worked > 0) {
      setWorkedCountBySeries((prev) => ({ ...prev, [seriesId]: worked }));
      return;
    }
    const { error } = await sb
      .from("shifts")
      .delete()
      .eq("series_id", seriesId)
      .gte("shift_date", chicagoToday(company?.timezone));
    if (error) alert("Could not delete series: " + error.message);
    else load(windowEnd, []);
  }

  async function endSeriesEarly(g) {
    // Ends a series on a chosen last date: removes only the shifts
    // AFTER that date. A strict subset of Delete series above (which
    // removes everything from today) — shifts on or before the chosen
    // date stay, today's shifts stay, and past shifts never change.
    if (!endPick || endPick.seriesId !== g.seriesId) return;
    const lastDate = endPick.date;
    if (!lastDate || lastDate >= g.lastDate) return;
    if (confirmEndSeriesId !== g.seriesId) {
      setConfirmEndSeriesId(g.seriesId);
      return;
    }
    setConfirmEndSeriesId(null);
    const { error } = await supabase()
      .from("shifts")
      .delete()
      .eq("series_id", g.seriesId)
      .gt("shift_date", lastDate)
      .gte("shift_date", chicagoToday(company?.timezone));
    if (error) alert("Could not end series: " + error.message);
    else {
      setEndPick(null);
      load(windowEnd, []);
    }
  }

  if (loading || !company) {
    return <div style={{ padding: 24 }}><p>Loading…</p></div>;
  }

  // windowEnd is published only with a successful window load. Company
  // context can already be ready on first navigation, before any rows arrive.
  if (!windowEnd && !loadError) {
    return <div style={{ padding: 24 }}><p role="status">Loading…</p></div>;
  }

  // Group upcoming shifts by series; one-offs (no series_id) stay separate.
  const seriesMap = new Map();
  const oneOffs = [];
  for (const s of shifts) {
    if (s.series_id) {
      if (!seriesMap.has(s.series_id)) seriesMap.set(s.series_id, []);
      seriesMap.get(s.series_id).push(s);
    } else {
      oneOffs.push(s);
    }
  }
  const seriesList = [...seriesMap.entries()].map(([seriesId, rows]) => {
    const first = rows[0];
    return {
      seriesId,
      rows,
      label: first.recurrence_label || "Repeating",
      startTime: first.start_time,
      endTime: first.end_time,
      location: first.locations?.name || "—",
      assignee: first.member_id ? (nameById[first.member_id] || "—") : "Unassigned",
      department: first.department || null,
      notes: first.notes,
      firstDate: rows[0].shift_date,
      // The TRUE last date of the series (W7): the end-series
      // controls rely on it, so it comes from the dedicated read
      // in load(), never from the last row that happens to be
      // inside the window. The fallback is defensive only.
      lastDate: lastDateBySeries[seriesId] || rows[rows.length - 1].shift_date,
      // Shifts of this series at/after the window end: an exact
      // count, or null when the count could not be verified.
      beyondCount: Object.prototype.hasOwnProperty.call(beyondCountBySeries, seriesId)
        ? beyondCountBySeries[seriesId]
        : null,
      totalUpcoming: Object.prototype.hasOwnProperty.call(beyondCountBySeries, seriesId)
        ? rows.length + beyondCountBySeries[seriesId]
        : null,
      // Derived from the stored rows (D-WT-13): WorkTeams keeps no
      // series record, so the pattern, cadence, changed single dates
      // and scheduled time are read off the shifts themselves.
      summary: summarizeSeries(rows),
      pastCount: pastCountBySeries[seriesId] || 0,
      workedCount: workedCountBySeries[seriesId] || 0,
    };
  });
  const todayISO = chicagoToday(company?.timezone);
  const repeatsTotals = seriesList.reduce(
    (acc, g) => ({
      shifts: acc.shifts + g.summary.count,
      minutes: acc.minutes + g.summary.totalMinutes,
      unknownDuration: acc.unknownDuration + g.summary.unknownDuration,
      unassigned: acc.unassigned + g.summary.unassigned,
      endingSoon:
        acc.endingSoon +
        (daysBetween(todayISO, g.lastDate) !== null && daysBetween(todayISO, g.lastDate) <= 30 ? 1 : 0),
    }),
    { shifts: 0, minutes: 0, unknownDuration: 0, unassigned: 0, endingSoon: 0 }
  );
  // W7: the exact total of upcoming repeated shifts (shown rows +
  // verified beyond-window counts). Null when any series' beyond
  // count is unverified — the glance then reports only what is
  // shown, and says so.
  const totalsExact = seriesList.every((g) => g.totalUpcoming !== null);
  const totalUpcomingAll = seriesList.reduce((a, g) => a + (g.totalUpcoming ?? g.rows.length), 0);

  return (
    <div style={{ padding: 16, maxWidth: 720, margin: "0 auto" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 4 }}>
        <Link href={`/app/${company.id}/schedule`} style={{ ...linkBtn }}>← Schedule</Link>
        <h1 style={{ fontSize: "1.4rem", margin: 0 }}>🔁 Repeats</h1>
      </div>
      <p style={{ color: "var(--muted)", fontSize: "0.9rem", marginTop: 0 }}>
        Everything on repeat, plus one-time shifts — in one place.
      </p>

      {loadError && (
        <div style={{ ...card, borderColor: "#fca5a5", background: "#fef2f2", marginTop: 12 }}>
          <div style={{ fontWeight: 800, color: "#b91c1c" }}>Could not load the repeats list</div>
          <div style={{ fontSize: "0.9rem", marginTop: 4 }}>
            The load failed ({loadError}), so this page may be missing repeats or out of date. Nothing was changed.
          </div>
          <button type="button" onClick={() => load(windowEnd, [])} style={{ ...ghostBtn, marginTop: 8 }}>
            Try again
          </button>
        </div>
      )}

      {seriesList.length > 0 && (
        <div style={card}>
          <div style={{ fontWeight: 800 }}>Repeats at a glance</div>
          <div style={{ fontSize: "0.9rem", marginTop: 4 }}>
            {totalsExact
              ? <>{seriesList.length} repeating series · {totalUpcomingAll} upcoming repeated shift{totalUpcomingAll === 1 ? "" : "s"} · {formatMinutes(repeatsTotals.minutes)} of scheduled time in the dates shown (through {windowEnd ? friendlyDate(addDaysISO(windowEnd, -1)) : ""})</>
              : <>{seriesList.length} repeating series · {repeatsTotals.shifts} upcoming repeated shift{repeatsTotals.shifts === 1 ? "" : "s"} shown (through {windowEnd ? friendlyDate(addDaysISO(windowEnd, -1)) : ""}) · {formatMinutes(repeatsTotals.minutes)} of scheduled time in the dates shown</>}
            {repeatsTotals.unknownDuration > 0 ? ` (${repeatsTotals.unknownDuration} shift${repeatsTotals.unknownDuration === 1 ? " has" : "s have"} no end time and ${repeatsTotals.unknownDuration === 1 ? "isn't" : "aren't"} in that total)` : ""}
          </div>
          <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 2 }}>
            {repeatsTotals.endingSoon} series end{repeatsTotals.endingSoon === 1 ? "s" : ""} in the next 30 days
            {repeatsTotals.unassigned > 0 ? ` · ${repeatsTotals.unassigned} upcoming repeat${repeatsTotals.unassigned === 1 ? " is" : "s are"} not assigned to anyone yet` : ""}
          </div>
        </div>
      )}

      {isManager && (
        <p style={{ fontSize: "0.85rem", color: "var(--muted)", margin: "12px 0 0" }}>
          New repeats are started on the Schedule page — add a shift there and choose how it repeats.{" "}
          <Link href={`/app/${company.id}/schedule`}>Open Schedule</Link>
        </p>
      )}

      <h2 style={{ fontSize: "1.1rem", margin: "20px 0 8px" }}>On repeat{loadError ? "" : ` (${seriesList.length})`}</h2>
      {seriesList.length === 0 ? (
        loadError ? null : <p style={{ color: "var(--muted)" }}>Nothing repeating right now.</p>
      ) : (
        <div style={{ display: "grid", gap: 12 }}>
          {seriesList.map((g) => (
            <div key={g.seriesId} style={card}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                <div>
                  <div style={{ fontWeight: 800 }}>{g.label}</div>
                  <div style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
                    {g.startTime ? formatTime12h(g.startTime) : ""}{g.endTime ? ` – ${formatTime12h(g.endTime)}` : ""}
                    {" · "}{g.location}{" · "}{g.assignee}{g.department ? ` · ${g.department}` : ""}
                  </div>
                  <div style={{ fontSize: "0.85rem", marginTop: 4 }}>
                    {g.beyondCount === 0
                      ? <>{g.rows.length} upcoming shift{g.rows.length === 1 ? "" : "s"} · {friendlyDate(g.firstDate)} → {friendlyDate(g.lastDate)}</>
                      : g.beyondCount !== null
                        ? <>{g.totalUpcoming} upcoming shift{g.totalUpcoming === 1 ? "" : "s"} · {friendlyDate(g.firstDate)} → {friendlyDate(g.lastDate)} · showing {g.rows.length} through {windowEnd ? friendlyDate(addDaysISO(windowEnd, -1)) : ""}</>
                        : <>{g.rows.length} upcoming shift{g.rows.length === 1 ? "" : "s"} shown through {windowEnd ? friendlyDate(addDaysISO(windowEnd, -1)) : ""} · {friendlyDate(g.firstDate)} → {friendlyDate(g.lastDate)}</>}
                  </div>
                </div>
              </div>
              {g.notes && <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 4 }}>{g.notes}</div>}
              <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 6, display: "grid", gap: 2 }}>
                <span>
                  Next: {friendlyDate(g.summary.firstDate)}
                  {g.summary.nextDates[1] ? ` · then ${friendlyDate(g.summary.nextDates[1])}` : ""}
                  {g.summary.nextDates[2] ? ` · then ${friendlyDate(g.summary.nextDates[2])}` : ""}
                </span>
                {g.summary.count > 1 && g.summary.minGap !== null && (
                  <span>
                    {g.summary.minGap === g.summary.maxGap
                      ? `Dates fall every ${g.summary.minGap} day${g.summary.minGap === 1 ? "" : "s"}`
                      : `Dates fall ${g.summary.minGap}–${g.summary.maxGap} days apart`}
                  </span>
                )}
                {g.summary.usualMinutes !== null && (
                  <span>
                    About {formatMinutes(g.summary.usualMinutes)} per shift · {formatMinutes(g.summary.totalMinutes)} scheduled across {g.beyondCount === 0 ? "the series" : "the dates shown"}
                    {g.summary.unknownDuration > 0 ? ` (${g.summary.unknownDuration} shift${g.summary.unknownDuration === 1 ? " has" : "s have"} no end time and ${g.summary.unknownDuration === 1 ? "isn't" : "aren't"} counted)` : ""}
                  </span>
                )}
                <span>
                  {daysBetween(todayISO, g.lastDate) === 0
                    ? "The last repeat is today"
                    : daysBetween(todayISO, g.lastDate) === 1
                      ? "The last repeat is tomorrow"
                      : `The last repeat is in ${daysBetween(todayISO, g.lastDate)} days`}
                  {g.pastCount > 0 ? ` · ${g.pastCount} earlier shift${g.pastCount === 1 ? "" : "s"} in this series ${g.pastCount === 1 ? "is" : "are"} kept in history` : ""}
                </span>
                {g.summary.distinctMembers > 1 && <span>{g.summary.distinctMembers} different people work dates in this series — the name above is the first date's.</span>}
                {g.summary.distinctLocations > 1 && <span>{g.summary.distinctLocations} different places appear in this series — the place above is the first date's.</span>}
                {g.summary.changedCount > 0 && (
                  <span>
                    {g.summary.changedCount} of these dates differ{g.summary.changedCount === 1 ? "s" : ""} from the series' usual pattern (a single date was changed) — open "Show all dates" to see which.
                  </span>
                )}
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setExpanded(expanded === g.seriesId ? null : g.seriesId)}
                  style={ghostBtn}
                >
                  {expanded === g.seriesId ? "Hide dates" : "Show all dates"}
                </button>
                {isManager && g.workedCount === 0 && (
                  <button
                    type="button"
                    onClick={() => deleteSeries(g.seriesId)}
                    style={confirmSeriesId === g.seriesId ? confirmBtn : dangerBtn}
                  >
                    {confirmSeriesId === g.seriesId ? "Tap again: delete all future repeats" : "Delete series"}
                  </button>
                )}
                {isManager && g.rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmEndSeriesId(null);
                      setEndPick(endPick && endPick.seriesId === g.seriesId ? null : { seriesId: g.seriesId, date: g.lastDate });
                    }}
                    style={ghostBtn}
                  >
                    {endPick && endPick.seriesId === g.seriesId ? "Hide end-date picker" : "End series sooner"}
                  </button>
                )}
              </div>
              {isManager && g.workedCount > 0 && (
                <div style={{ fontSize: "0.85rem", color: "#b91c1c", marginTop: 8 }}>
                  This series can&rsquo;t be deleted: work has been recorded on {g.workedCount} of its shifts, and deleting a worked shift would detach its time record.
                  {g.rows.length > 1 ? " To stop it going forward, use \u201CEnd series sooner\u201D." : ""}
                </div>
              )}
              {isManager && endPick && endPick.seriesId === g.seriesId && (
                <div style={{ marginTop: 8, display: "grid", gap: 6 }}>
                  <label style={{ fontSize: "0.85rem", fontWeight: 700 }}>
                    Last date for this series{" "}
                    <input
                      type="date"
                      value={endPick.date}
                      min={todayISO}
                      max={g.lastDate}
                      onChange={(e) => {
                        setConfirmEndSeriesId(null);
                        setEndPick({ seriesId: g.seriesId, date: e.target.value });
                      }}
                      style={{ marginLeft: 6, padding: "6px 8px", borderRadius: 8, border: "1px solid var(--line)" }}
                    />
                  </label>
                  <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
                    Shifts after that date are removed. Shifts on or before it stay, today's shifts stay, and earlier shifts stay as history.
                  </div>
                  {endPick.date && endPick.date >= g.lastDate ? (
                    <div style={{ fontSize: "0.85rem" }}>That is already the last date — nothing would change.</div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => endSeriesEarly(g)}
                      style={confirmEndSeriesId === g.seriesId ? confirmBtn : dangerBtn}
                    >
                      {confirmEndSeriesId === g.seriesId
                        ? `Tap again: end after ${friendlyDate(endPick.date)}`
                        : `End series after ${endPick.date ? friendlyDate(endPick.date) : "…"}`}
                    </button>
                  )}
                </div>
              )}
              {expanded === g.seriesId && (
                <ul style={{ margin: "8px 0 0", paddingLeft: 20, fontSize: "0.9rem" }}>
                  {g.rows.map((s) => (
                    <li key={s.id}>
                      {friendlyDate(s.shift_date)}
                      {s.start_time && s.start_time !== g.startTime ? ` · ${formatTime12h(s.start_time)}` : ""}
                      {s.member_id && nameById[s.member_id] !== g.assignee ? ` · ${nameById[s.member_id]}` : ""}
                      {g.summary.changedById[s.id] ? ` · changed from the usual pattern: ${g.summary.changedById[s.id].join(", ")}` : ""}
                    </li>
                  ))}
                </ul>
              )}
              {expanded === g.seriesId && g.beyondCount > 0 && (
                <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 6 }}>
                  …and {g.beyondCount} more after {windowEnd ? friendlyDate(addDaysISO(windowEnd, -1)) : ""} — use “Show the next two months” below to see further ahead.
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <h2 style={{ fontSize: "1.1rem", margin: "24px 0 8px" }}>One-time shifts{loadError ? "" : ` (${oneOffs.length})`}</h2>
      {oneOffs.length === 0 ? (
        loadError ? null : <p style={{ color: "var(--muted)" }}>No one-time shifts scheduled.</p>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {oneOffs.map((s) => (
            <div key={s.id} style={card}>
              <div style={{ fontWeight: 700 }}>{friendlyDate(s.shift_date)}</div>
              <div style={{ fontSize: "0.9rem", color: "var(--muted)" }}>
                {s.start_time ? formatTime12h(s.start_time) : ""}{s.end_time ? ` – ${formatTime12h(s.end_time)}` : ""}
                {" · "}{s.locations?.name || "—"}
                {" · "}{s.member_id ? (nameById[s.member_id] || "—") : "Unassigned"}
                {s.department ? ` · ${s.department}` : ""}
              </div>
              {s.notes && <div style={{ fontSize: "0.85rem", color: "var(--muted)", marginTop: 2 }}>{s.notes}</div>}
            </div>
          ))}
        </div>
      )}

      {!loadError && windowEnd && (
        <div style={{ marginTop: 24, display: "grid", gap: 8, justifyItems: "start" }}>
          <div style={{ fontSize: "0.85rem", color: "var(--muted)" }}>
            Showing repeats and one-time shifts that occur through {friendlyDate(addDaysISO(windowEnd, -1))}. A series that runs past that date still shows its true last date and how many more are scheduled — its dates are listed through the date above.
          </div>
          <button type="button" onClick={loadMore} disabled={loadingMore} style={ghostBtn}>
            {loadingMore ? "Loading…" : "Show the next two months"}
          </button>
        </div>
      )}
    </div>
  );
}

const card = {
  border: "1px solid var(--line)",
  borderRadius: 16,
  padding: 12,
  background: "#fff",
};

const linkBtn = {
  border: "1px solid var(--line)",
  borderRadius: 999,
  padding: "6px 14px",
  textDecoration: "none",
  color: "inherit",
  fontWeight: 700,
  fontSize: "0.9rem",
  background: "#fff",
};

const ghostBtn = {
  border: "1px solid var(--line)",
  borderRadius: 999,
  padding: "8px 14px",
  background: "#fff",
  color: "inherit",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "0.85rem",
};

const dangerBtn = {
  border: "1px solid #fca5a5",
  borderRadius: 999,
  padding: "8px 14px",
  background: "#fff",
  color: "#b91c1c",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "0.85rem",
};

const confirmBtn = {
  ...dangerBtn,
  background: "#b91c1c",
  color: "#fff",
  border: "1px solid #b91c1c",
};
