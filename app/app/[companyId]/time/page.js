"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { canUseWithRole } from "../../../../lib/tiers";
import { isManagerRole, isSupervisorRole } from "../../../../lib/roles";
import EmergencyButton from "../../../../components/EmergencyButton";
import EndShiftProof from "../../../../components/EndShiftProof";
import { assignmentDay, previousAssignmentDay, chooseAssignedShift, shiftBounds } from "../../../../lib/attendance-shifts.mjs";
import { dateInTz, formatTime12h } from "../../../../lib/dates";
import { proofRequired, proofFeatureEnabled } from "../../../../lib/proof-policy";
import { boundedPunchWait, submitConfirmedPunch, UnconfirmedPunchError } from "../../../../lib/direct-punch.mjs";
import { inspectLegacyPunches, drainLegacyPunches } from "../../../../lib/legacy-punch-drain.mjs";
import { vaultCountFor } from "../../../../lib/media-vault.mjs";
import { registerUpdateBlocker } from "../../../../lib/update-checkpoint.mjs";
import { lateReasonForClockOut } from "../../../../lib/late-clock-reason.mjs";
import { DESKTOP_WEB_CHANNEL, MOBILE_APP_CHANNEL } from "../../../../lib/punch-channel.mjs";

function getPosition() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 10000 }
    );
  });
}

// Distance in meters between two GPS points.
function haversineMeters(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

function chicagoDate(value) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(value);
  const p = (part) => parts.find((x) => x.type === part)?.value;
  return `${p("year")}-${p("month")}-${p("day")}`;
}

// "Working as" label for the who's-working roster (migration 079,
// display only): the department/position stored on the shift itself.
// position_name wins when a shift ever carries one; WorkTeams shifts
// store the choice in department. Null on older shifts — no label.
function workingAsLabel(shift) {
  const value = shift?.position_name || shift?.department;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// Pick the shift an unlinked clock-in belongs to, for the roster label
// only. Prefer a shift whose scheduled window contains the clock-in;
// otherwise the earliest shift that day. Same-location shifts win ties.
// If the shifts that could match disagree on the label, return null —
// never guess a wrong label.
function chooseRosterShift(entry, candidates, timeZone) {
  if (!entry || !candidates?.length) return null;
  const at = new Date(entry.clock_in).getTime();
  if (!Number.isFinite(at)) return null;
  const rank = (s) => (entry.location_id && s.location_id !== entry.location_id ? 1 : 0);
  const byRankThenStart = (a, b) =>
    rank(a) - rank(b) || String(a.start_time || "").localeCompare(String(b.start_time || ""));
  const decide = (pool) => {
    if (!pool.length) return null;
    const sorted = [...pool].sort(byRankThenStart);
    const best = sorted[0];
    const rivals = sorted.filter(
      (s) => rank(s) === rank(best) && String(s.start_time || "") === String(best.start_time || "")
    );
    const labels = [...new Set(rivals.map(workingAsLabel).filter(Boolean))];
    if (labels.length > 1) return null;
    if (labels.length === 1) return rivals.find((s) => workingAsLabel(s)) || best;
    return best;
  };
  const containing = candidates.filter((s) => {
    if (!s.shift_date || !s.start_time || !s.end_time) return false;
    const { start, end } = shiftBounds(s, timeZone);
    return at >= start.getTime() && at <= end.getTime();
  });
  if (containing.length) {
    let pool = containing;
    if (entry.location_id) {
      const atLocation = pool.filter((s) => s.location_id === entry.location_id);
      if (atLocation.length) pool = atLocation;
    }
    // Overlapping shifts that disagree on the label are ambiguous —
    // show nothing rather than guess.
    const labels = [...new Set(pool.map(workingAsLabel).filter(Boolean))];
    if (labels.length > 1) return null;
    return decide(pool);
  }
  return decide(candidates);
}

export default function TimeClockPage() {
  const { company, member, loading } = useCompany();
  const [desktopClock] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("clock") === "desktop");
  const requestedPunchChannel = desktopClock ? DESKTOP_WEB_CHANNEL : MOBILE_APP_CHANNEL;

  const [serverOpen, setOpen] = useState(null);
  const [vaultCount, setVaultCount] = useState(0);
  const [entries, setEntries] = useState([]);
  const [locations, setLocations] = useState([]);
  const [myShifts, setMyShifts] = useState([]);
  const [shiftLoading, setShiftLoading] = useState(true);
  const [shiftError, setShiftError] = useState("");
  const [shiftNotice, setShiftNotice] = useState("");
  const [locationId, setLocationId] = useState("");
  const [shiftId, setShiftId] = useState("");
  const [assignmentDate, setAssignmentDate] = useState(""); // empty = current company workday
  const assignmentReadRef = useRef(0);
  const [lateReasonDraft, setLateReasonDraft] = useState({ entryId: null, value: "" });
  const [filter, setFilter] = useState("everyone");
  const [openEntryDays, setOpenEntryDays] = useState(() => new Set());
  const [onClock, setOnClock] = useState([]);
  // Roster "Working as" labels by time entry id (079, display only).
  const [workingAsByEntry, setWorkingAsByEntry] = useState({});
  const [teamOffClock, setTeamOffClock] = useState([]);
  const [busy, setBusy] = useState(false);
  // Hats the member can clock in as (e.g. Cleaner vs Manager). Shown only
  // when they have more than one pay rate set.
  const [hats, setHats] = useState([]);
  const [clockInHat, setClockInHat] = useState("");
  const proofRef = useRef(null);
  const entryProofRefs = useRef(new Map());
  const confirmedClosedProofRef = useRef(new Set());
  const completedProofRef = useRef(new Set());
  const clockedOutEntryIdRef = useRef(null);
  // Direct clocking uses a bounded POST, with one automatic retry for a
  // small server-time difference, settled ONLY by read-back confirmation
  // (lib/direct-punch.mjs). A tap that cannot be confirmed stays on
  // screen in failedTap — visibly failed, with its time and a Try again
  // button — and is never silently queued offline.
  const [failedTap, setFailedTap] = useState(null);
  const [waitingForServerClock, setWaitingForServerClock] = useState(false);
  const punchAttemptRef = useRef(null);
  useEffect(() => () => punchAttemptRef.current?.abort(), [company?.id, member?.id]);
  // Legacy offline-outbox leftovers on THIS phone (deliver-on-upgrade
  // drain, lib/legacy-punch-drain.mjs). The restored app never adds to
  // these stores and never deletes them; it only delivers what the old
  // app left behind, removing each punch after read-back confirmation.
  const [legacyPending, setLegacyPending] = useState([]);
  const [legacyDelivered, setLegacyDelivered] = useState(0);
  const legacyDrainRef = useRef(null);
  // No-connection notice only: clocking itself needs the server again.
  const [offlineMode, setOfflineMode] = useState(false);
  const [lastShiftLength, setLastShiftLength] = useState(null);
  const [proofEntries, setProofEntries] = useState([]);
  // An older closed job may still have a video uploading when the next
  // assigned job starts. Never unmount or re-key its proof component
  // solely because another actual clock-in is now open.
  function setProofEntry(entry, clearEntryId) {
    if (!entry && clearEntryId) completedProofRef.current.add(clearEntryId);
    setProofEntries(previous => entry
      ? [...previous.filter(e => e.id !== entry.id), entry]
      : previous.filter(e => e.id !== clearEntryId));
  }
  const [proofNotice, setProofNotice] = useState("");
  // Employee proof overrides by time entry id (shift_proof_overrides,
  // migration 052) — shown on each entry card so an override is never
  // mistaken for real proof.
  const [overridesByEntry, setOverridesByEntry] = useState({});
  const [timestampReviews, setTimestampReviews] = useState([]);
  const [timestampReviewReady, setTimestampReviewReady] = useState(false);
  // Audited manual entry (manager adds a wholly missed shift with the
  // actual clock-in AND clock-out). Available only when its migration
  // has run — detected exactly the way the timestamp review is: the
  // audit table answers, or the UI stays hidden.
  const [entryAdditions, setEntryAdditions] = useState([]);
  const [manualEntryReady, setManualEntryReady] = useState(false);
  const [allMembers, setAllMembers] = useState([]);
  const [manualForm, setManualForm] = useState({ memberId: "", locationId: "", clockIn: "", clockOut: "", reason: "" });
  const [manualNotice, setManualNotice] = useState("");

  // The open shift is the SERVER's row, nothing else: no local
  // projection overlays it (restoration, 2026-12-11).
  const open = serverOpen;
  // Saved-offline proof (media vault): keep the waiting count current
  // so the banner below is never stale. This effect MUST stay below the
  // state declarations above: its dependency list reads `open`, and
  // reading it before the declaration crashes the page on load
  // (ReferenceError, HTTP 500 — hit production 2026-11-22).
  useEffect(() => {
    if (!company?.id || !member?.id) return;
    let cancelled = false;
    const recount = () => {
      vaultCountFor({ companyId: company.id, memberId: member.id })
        .then((n) => { if (!cancelled) setVaultCount(n); })
        .catch(() => {});
    };
    recount();
    window.addEventListener("online", recount);
    return () => { cancelled = true; window.removeEventListener("online", recount); };
  }, [company?.id, member?.id, open?.id]);
  const evidenceById = new Map();
  for (const candidate of [...proofEntries, ...entries.filter(e => e.clock_out && e.upload_pending), open]) {
    if (candidate && candidate.company_id === company?.id && candidate.member_id === member?.id &&
        (!completedProofRef.current.has(candidate.id) || candidate.id === open?.id)) {
      evidenceById.set(candidate.id, candidate);
    }
  }
  const evidenceEntries = [...evidenceById.values()];
  const lateReasonValue = lateReasonDraft.entryId === open?.id ? lateReasonDraft.value : "";
  // Actual clock/receipt state, including synchronous attempt refs,
  // unconfirmed finishing taps and per-entry proof capture. The checker
  // must never assume a missing DOM alert means the punch is settled.
  useLayoutEffect(() => registerUpdateBlocker("time-page", () => Boolean(
    loading || !company?.id || !member?.id || open || failedTap || waitingForServerClock ||
    busy || shiftLoading || punchAttemptRef.current || legacyDrainRef.current ||
    legacyPending.length || lateReasonValue.trim() ||
    Object.values(manualForm).some(value => typeof value === "string" && value.trim()) ||
    [...entryProofRefs.current.values()].some(proof => proof?.hasPendingUploads() || proof?.hasUnsavedRecording?.())
  )), [loading, company?.id, member?.id, open, failedTap, waitingForServerClock, busy,
    shiftLoading, legacyPending, lateReasonValue, manualForm]);


  const [elapsedNow,setElapsedNow] = useState(null);
  useEffect(() => {
    if (!open) return;
    const tick = () => setElapsedNow(Date.now());tick();
    const timer=window.setInterval(tick,1000);return () => window.clearInterval(timer);
  },[open?.id]);
  const isManager = isManagerRole(member?.role);
  // Supervisors and up see the team's entries and who's on the clock.
  const canViewTeam = isSupervisorRole(member?.role);
  const geoEnforced = canUseWithRole(company?.effectiveTier || company?.tier, "geofencing", member?.role);

  // Employees can only ever see their own entries.
  useEffect(() => {
    if (!loading && member && !canViewTeam) setFilter("mine");
  }, [loading, member, canViewTeam]);

  async function load() {
    const assignmentRead = ++assignmentReadRef.current;
    setShiftLoading(true);
    const sb = supabase();
    // Which hats can this member clock in as? (titles only, never pay rates)
    let got = [];
    try {
      const { data: { session } } = await sb.auth.getSession();
      const hr = await fetch(`/api/time/hats?companyId=${company.id}`, {
        headers: { Authorization: `Bearer ${session?.access_token || ""}` },
      });
      const hj = await hr.json().catch(() => ({}));
      got = Array.isArray(hj.hats) ? hj.hats : [];
      setHats(got);
      if (got.length > 0 && !got.some((h) => h.key === clockInHat)) {
        setClockInHat(got[0].key);
      }
    } catch (e) {
      /* hats unavailable — clock in normally */
    }
    const { data: openRows, error: openError } = await sb
      .from("time_entries")
      .select("*, locations(name)")
      .eq("company_id", company.id)
      .eq("member_id", member.id)
      .is("clock_out", null)
      .order("clock_in", { ascending: false })
      .limit(1);
    if (assignmentRead !== assignmentReadRef.current) return;
    if (openRows && !openError) {
      setOpen(openRows[0] ? openRows[0] : null);
    } else if (openError) {
      // The open shift comes from the server only. A failed read shows
      // no shift rather than a remembered one — a stale "clocked in"
      // is how phantom timers happen.
      setOpen(null);
    }

    let q = sb
      .from("time_entries")
      .select("*, locations(name), company_members(display_name)")
      .eq("company_id", company.id)
      .order("clock_in", { ascending: false })
      .limit(30);
    if (!canViewTeam || filter === "mine") q = q.eq("member_id", member.id);
    const { data } = await q;
    if (assignmentRead !== assignmentReadRef.current) return;
    setEntries(data || []);
    setTimestampReviews([]);
    setTimestampReviewReady(false);
    setEntryAdditions([]);
    setManualEntryReady(false);
    if (isManager) {
      try {
        const { data: reviews, error: reviewError } = await sb.from("time_punch_reviews")
          .select("id,entry_id,actor_member_id,reviewed_at,reason,original_device_timestamp,approved_clock_out,punch_id")
          .eq("company_id", company.id).order("reviewed_at", { ascending: false }).limit(100);
        if (!reviewError) { setTimestampReviews(reviews || []); setTimestampReviewReady(true); }
      } catch { /* Recovery becomes available only after its audit migration. */ }
      try {
        const { data: additions, error: additionsError } = await sb.from("time_entry_additions")
          .select("id,entry_id,actor_member_id,target_member_id,added_at,reason,clock_in,clock_out")
          .eq("company_id", company.id).order("added_at", { ascending: false }).limit(100);
        if (!additionsError) { setEntryAdditions(additions || []); setManualEntryReady(true); }
      } catch { /* Manual entry becomes available only after its audit migration. */ }
    }

    // A rejected original must remain visible until exact server read-back
    // confirms THAT punch. A different open entry must never erase its time.

    // Overrides for the entries on screen. Tolerant: before migration 052
    // runs, the table is absent — keep the plain entry list, no crash.
    try {
      const entryIds = (data || []).map((e) => e.id);
      if (entryIds.length) {
        const { data: ovs, error: ovError } = await sb
          .from("shift_proof_overrides")
          .select("id, time_entry_id, proof_kind, reason, created_at")
          .in("time_entry_id", entryIds)
          .order("created_at", { ascending: true });
        if (!ovError) {
          const map = {};
          for (const o of ovs || []) {
            (map[o.time_entry_id] = map[o.time_entry_id] || []).push(o);
          }
          setOverridesByEntry(map);
        }
      } else {
        setOverridesByEntry({});
      }
    } catch { /* overrides unavailable — entries still render */ }

    let locsRes = await sb.from("locations").select("id, name, lat, lng, geofence_radius_m, require_geofence, require_walkthrough_video, require_book_photo, employee_clock_mode").eq("company_id", company.id).order("name");
    if (locsRes.error) locsRes = await sb.from("locations").select("id, name, lat, lng, geofence_radius_m").eq("company_id", company.id).order("name");
    const { data: locs } = locsRes;
    setLocations(locs || []);

    // Show ONLY this signed-in member's assigned locations. The clock-in API
    // repeats this check server-side, so a stale phone or edited request
    // cannot use Kristin's schedule for another person.
    if (assignmentRead !== assignmentReadRef.current) return;
    setShiftLoading(true);
    const now = new Date();
    const tz = company.timezone || "America/Chicago";
    const today = assignmentDay(now, tz);
    const yesterday = previousAssignmentDay(today);
    const workday = assignmentDate || today;
    const { data: assigned, error: scheduleError } = await sb.from("shifts")
      .select("id,location_id,shift_date,start_time,end_time")
      .eq("company_id", company.id)
      .eq("member_id", member.id)
      .in("shift_date", workday === today ? [yesterday, today] : [workday]);
    if (assignmentRead !== assignmentReadRef.current) return;
    const usedShiftIds = new Set();
    let usedError = null;
    const ids = (assigned || []).map(s => s.id);
    for (let i = 0; !scheduleError && i < ids.length; i += 50) {
      const result = await sb.from("time_entries").select("shift_id")
        .eq("company_id", company.id).eq("member_id", member.id)
        .in("shift_id", ids.slice(i, i + 50)).limit(1000);
      if (result.error || (result.data || []).length >= 1000) {
        usedError = result.error || new Error("Worked assignment query truncated");
        break;
      }
      for (const row of result.data || []) usedShiftIds.add(row.shift_id);
    }
    if (assignmentRead !== assignmentReadRef.current) return;
    if (scheduleError || usedError || ids.length >= 1000) {
      setShiftError("Could not check your assigned shifts and worked entries. Tap Refresh my shifts.");
      setShiftNotice("");
      setMyShifts([]);
      setLocationId("");
      setShiftId("");
    } else {
      const relevant = (assigned || []).filter((shift) =>
        shift.shift_date === workday ||
        (workday === today && shift.shift_date === yesterday && shift.start_time >= shift.end_time)
      );
      const valid = relevant.filter((shift) =>
        !!chooseAssignedShift([shift], now, usedShiftIds, tz, shift.id)
      );
      setShiftError("");
      setShiftNotice(relevant.length > 0 && valid.length === 0
        ? "Those assignments already have a punch. Choose an unworked assigned shift or contact management."
        : "");
      setMyShifts(valid);
      // Auto-select only a single current-day job. Previous workdays
      // and overnight leftovers are always an explicit employee choice.
      const channelValid = valid.filter(sh => (locs || []).some(l =>
        l.id === sh.location_id && (l.employee_clock_mode || MOBILE_APP_CHANNEL) === requestedPunchChannel));
      const keep = channelValid.find(sh => sh.id === shiftId);
      const selected = keep || (channelValid.length === 1 && channelValid[0].shift_date === today
        ? channelValid[0] : null);
      setShiftId(selected?.id || "");
      setLocationId(selected?.location_id || "");
    }
    setShiftLoading(false);

    // Supervisors and up see who's on the clock right now.
    if (canViewTeam) {
      const { data: openTeam } = await sb
        .from("time_entries")
        .select("*, locations(name), company_members(display_name)")
        .eq("company_id", company.id)
        .is("clock_out", null)
        .order("clock_in", { ascending: false });
      setOnClock(openTeam || []);
      // "Working as" labels for the roster (079, display only — this
      // never writes anything). A normal clock-in is linked to its
      // shift (time_entries.shift_id, set by the clock-in route), so
      // the label comes straight from that shift. Entries with no link
      // (manager overrides, older rows) fall back to the member's
      // shifts on the clock-in day. Any failure leaves the roster
      // exactly as before, with no labels.
      try {
        const team = openTeam || [];
        const tz = company.timezone || "America/Chicago";
        const shiftCols = "id, member_id, location_id, shift_date, start_time, end_time, department, position_name";
        const baseCols = "id, member_id, location_id, shift_date, start_time, end_time";
        const fetchShifts = async (build) => {
          let res = await build(shiftCols);
          if (res.error && /department|position_name/i.test(res.error.message || "")) {
            res = await build(baseCols);
          }
          return res;
        };
        const linkedById = {};
        const linkedIds = [...new Set(team.map((e) => e.shift_id).filter(Boolean))];
        if (linkedIds.length) {
          const { data: linked } = await fetchShifts((cols) => sb
            .from("shifts")
            .select(cols)
            .eq("company_id", company.id)
            .in("id", linkedIds));
          for (const s of linked || []) linkedById[s.id] = s;
        }
        const unlinked = team.filter((e) => !e.shift_id);
        let dayShifts = [];
        if (unlinked.length) {
          const memberIds = [...new Set(unlinked.map((e) => e.member_id))];
          const dates = [...new Set(unlinked.map((e) => dateInTz(new Date(e.clock_in), tz)))];
          const { data: ds } = await fetchShifts((cols) => sb
            .from("shifts")
            .select(cols)
            .eq("company_id", company.id)
            .in("member_id", memberIds)
            .in("shift_date", dates)
            .order("start_time", { ascending: true }));
          dayShifts = ds || [];
        }
        const labels = {};
        for (const e of team) {
          let shift = e.shift_id ? linkedById[e.shift_id] || null : null;
          if (!e.shift_id) {
            const day = dateInTz(new Date(e.clock_in), tz);
            shift = chooseRosterShift(
              e,
              dayShifts.filter((s) => s.member_id === e.member_id && s.shift_date === day),
              tz
            );
          }
          const label = workingAsLabel(shift);
          if (label) labels[e.id] = label;
        }
        setWorkingAsByEntry(labels);
      } catch { /* labels are decoration — the roster still renders */ }
      // Team members NOT on the clock (for manager clock-in).
      if (isManager) {
        const onClockIds = new Set((openTeam || []).map((e) => e.member_id));
        const { data: allMembers } = await sb
          .from("company_members")
          .select("id, display_name")
          .eq("company_id", company.id)
          .order("display_name");
        setAllMembers(allMembers || []);
        setTeamOffClock((allMembers || []).filter((m) => !onClockIds.has(m.id) && m.id !== member.id));
      } else {
        setAllMembers([]);
        setTeamOffClock([]);
      }
    } else {
      setOnClock([]);
      setWorkingAsByEntry({});
      setTeamOffClock([]);
    }
  }

  useEffect(() => {
    if (!loading && company && member) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company, member, filter, assignmentDate]);

  // Connection notice only. Coming back online reloads from the
  // server right away and gives the legacy drain another chance.
  useEffect(() => {
    const goOffline = () => setOfflineMode(true);
    const goOnline = () => {
      setOfflineMode(false);
      if (company && member && !punchAttemptRef.current) { void load(); void runLegacyDrain(); }
    };
    if (typeof navigator !== "undefined" && navigator.onLine === false) setOfflineMode(true);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company, member, assignmentDate]);

  // Warn before leaving while proof uploads are still in flight.
  // Once uploads finish, hasPendingUploads() is false and no warning shows.
  useEffect(() => {
    const handler = (e) => {
      if (failedTap || (open?.late_reason_required && lateReasonValue.trim()) || [...entryProofRefs.current.values()].some(ref => ref?.hasPendingUploads() || ref?.hasUnsavedRecording?.())) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [failedTap, open?.id, open?.late_reason_required, lateReasonValue]);

  async function api(path, body) {
    const { data: { session } } = await supabase().auth.getSession();
    // Bounded fetch: a request that never answers must surface as an error,
    // never as a permanently disabled button (the Nov 8 trap — one hung
    // request left `busy` set and the tap evaporated without a trace).
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let res;
    try {
      res = await fetch(path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session?.access_token || ""}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (e) {
      clearTimeout(timer);
      if (e?.name === "AbortError") {
        const err = new Error("The connection timed out.");
        err.code = "timeout";
        throw err;
      }
      throw e;
    }
    clearTimeout(timer);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.error || "Request failed");
      err.status = res.status;
      err.code = json.code || err.code;
      err.timestampReview = json.timestampReview ? { ...json.timestampReview, code: json.code } : null;
      throw err;
    }
    return json;
  }

  // ---- Direct confirmed submission (restored baseline path) ---------------
  // New taps carry their original punch ID and time. The confirmed
  // submission helper can resend that same tap once after clock skew.
  // The legacy drain still calls these low-level send/confirm functions
  // directly, with its existing behavior.

  async function sendPunchDirect(punch) {
    if (punch.type === "out") {
      const res1 = await api("/api/time/clock-out", {
        companyId: punch.companyId,
        entryId: punch.entryId,
        lat: punch.lat,
        lng: punch.lng,
        ...(punch.lateReason !== undefined ? { lateReason: punch.lateReason } : {}),
        ...(punch.id ? { punchId: punch.id, tappedAt: punch.tappedAt, offlineAtTap: punch.offlineAtTap === true } : {}),
      });
      return res1?.entry || null;
    }
    const res = await api("/api/time/clock-in", {
      companyId: punch.companyId,
      locationId: punch.locationId,
      ...(punch.shiftId ? { shiftId: punch.shiftId } : {}),
      lat: punch.lat,
      lng: punch.lng,
      clockInRole: punch.clockInRole,
      punchChannel: punch.punchChannel,
      ...(punch.id ? { punchId: punch.id, tappedAt: punch.tappedAt } : {}),
    });
    return res?.entry || null;
  }

  // Read-back: the server's own stored row is the only confirmation.
  async function confirmPunchDirect(punch, _postedEntry, { requireRead = false, detectConflict = false } = {}) {
    const sb = supabase();
    const cols = "id,company_id,member_id,clock_in,clock_out,location_id,shift_id,punch_revision,late_reason_required,late_reason,scheduled_start_snapshot,punch_channel,clock_in_role,locations(name)";
    const id = punch.type === "out" ? punch.entryId : punch.id;
    if (!id || !punch.tappedAt) return null;
    const { data, error } = await sb.from("time_entries").select(cols)
      .eq("id", id).eq("company_id", punch.companyId).eq("member_id", punch.memberId).maybeSingle();
    if (requireRead && error) throw error;
    const saved = punch.type === "out" ? data?.clock_out : data?.clock_in;
    const matchesLocation = !punch.locationId || data?.location_id === punch.locationId;
    const matchesTime = saved != null && Date.parse(saved) === Date.parse(punch.tappedAt);
    const matchesAssignment = punch.type !== "in" || !punch.shiftId || data?.shift_id === punch.shiftId;
    const matchesReason = punch.type !== "out" || !data?.late_reason_required ||
      punch.lateReason === undefined || data.late_reason === punch.lateReason;
    const matchesDetails = matchesLocation && matchesAssignment && matchesReason;
    if (!error && data && (requireRead || detectConflict) &&
      (!matchesDetails || (saved != null && !matchesTime))) {
      const conflict = new Error("The server has a record that does not match this punch. No automatic resend was made. Ask management to review the original time.");
      conflict.code = "punch_conflict";
      throw conflict;
    }
    return !error && data && matchesTime && matchesDetails ? data : null;
  }

  // ---- Legacy drain (deliver-on-upgrade) -----------------------------------
  // The old offline app may have left undelivered punches in this
  // phone's outbox stores. Deliver them — original punch IDs and tap
  // times intact — through the same routes, removing each only after
  // read-back confirmation. The tap path above never touches these
  // stores; nothing here deletes a store or an unconfirmed record.
  async function runLegacyDrain(reasonOverride = null) {
    const scopedPunch = (punch) => reasonOverride && punch.type === "out" &&
      punch.entryId === reasonOverride.entryId && punch.companyId === company?.id && punch.memberId === member?.id
      ? { ...punch, lateReason: reasonOverride.reason } : punch;
    if (!company?.id || !member?.id || legacyDrainRef.current) return;
    legacyDrainRef.current = true;
    try {
      const { delivered, pending } = await drainLegacyPunches({
        send: async (punch) => {
          try {
            return await sendPunchDirect(scopedPunch(punch));
          } catch (e) {
            if (e?.status === 400 || e?.status === 403 || e?.status === 404) e.permanent = true;
            if (e?.status === 409) e.blockedIfUnconfirmed = true;
            throw e;
          }
        },
        confirm: (punch) => confirmPunchDirect(scopedPunch(punch), null),
        canDeliver: (r) => r.companyId === company.id && r.memberId === member.id,
      });
      setLegacyPending(pending);
      if (delivered > 0) {
        setLegacyDelivered((n) => n + delivered);
        await load();
      }
    } catch {
      // A drain failure leaves every record in place; surface the count.
      try { setLegacyPending(await inspectLegacyPunches()); } catch { /* stores unreadable */ }
    } finally {
      legacyDrainRef.current = false;
    }
  }

  useEffect(() => {
    if (loading || !company || !member) return;
    void runLegacyDrain();
    const onVisible = () => {
      if (document.visibilityState === "visible" && !punchAttemptRef.current) { void runLegacyDrain(); void load(); }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company, member, assignmentDate]);

  // Busy self-heal: no single action on this page may disable the buttons
  // for longer than the slowest bounded step (GPS ≤10s, request ≤15s).
  useEffect(() => {
    if (!busy || punchAttemptRef.current) return;
    const t = setTimeout(() => setBusy(false), 25000);
    return () => clearTimeout(t);
  }, [busy]);

  async function clockIn(original = null) {
    if (punchAttemptRef.current) return;
    const retryTap = original || (failedTap?.type === "in" ? failedTap : null);
    if (!retryTap && (shiftLoading || shiftError || !locationId || !shiftId ||
        !myShifts.some(s => s.location_id === locationId && s.id === shiftId))) {
      alert("Choose your own unworked assigned shift. Tap Refresh my shifts or contact management.");
      return;
    }
    // Retry the same saved identity (including the original assignment)
    // even if a fresh read now hides it because the first request landed.
    const tap = retryTap || { id: crypto.randomUUID(), at: new Date().toISOString(), locationId, shiftId };
    const tapLocationId = tap.locationId;
    const attempt = new AbortController();
    assignmentReadRef.current++;
    punchAttemptRef.current = attempt;
    setBusy(true);
    setFailedTap(null);
    try {
      // GPS first (client pre-check; the server re-checks authoritatively).
      // Keep the same tap and GPS observation if the time-only retry runs.
      const loc = locations.find((l) => l.id === tapLocationId);
      const fence = geoEnforced && loc && loc.lat != null && loc.lng != null && loc.require_geofence !== false
        ? { lat: parseFloat(loc.lat), lng: parseFloat(loc.lng), radius: parseInt(loc.geofence_radius_m, 10) || 300, name: loc.name }
        : null;
      const pos = await getPosition();
      if (fence) {
        if (!pos) throw new Error(`Could not get your location. You must be at ${fence.name} to clock in — allow location access and try again.`);
        const dist = haversineMeters(pos.lat, pos.lng, fence.lat, fence.lng);
        if (dist > fence.radius) {
          throw new Error(`You must be at ${fence.name} to clock in. You're about ${Math.round(dist)}m away (limit: ${fence.radius}m).`);
        }
      }
      const punch = {
        type: "in", id: tap.id, tappedAt: tap.at, companyId: company.id, memberId: member.id, locationId: tapLocationId, shiftId: tap.shiftId,
        clockInRole: hats.length > 1 ? clockInHat : null, punchChannel: requestedPunchChannel,
        lat: pos?.lat ?? null, lng: pos?.lng ?? null,
      };
      const entry = await submitConfirmedPunch({
        send: () => sendPunchDirect(punch),
        confirm: (posted, options) => confirmPunchDirect(punch, posted, options),
        onServerTimeWait: () => setWaitingForServerClock(true),
        signal: attempt.signal,
      });
      setWaitingForServerClock(false);
      // Confirmed by read-back only now may the screen say clocked in.
      if (entry) setOpen({ ...entry, company_id: company.id, member_id: member.id });
      await boundedPunchWait(load).catch(() => {});
    } catch (e) {
      // The tap is preserved on screen with its time — never evaporated,
      // never silently queued. Try again re-runs this same tap.
      if (!attempt.signal.aborted) setFailedTap({ type: "in", ...tap, message: e.message });
    } finally {
      if (punchAttemptRef.current === attempt) {
        punchAttemptRef.current = null;
        setWaitingForServerClock(false);
        setShiftLoading(false);
        setBusy(false);
      }
    }
  }

  async function clockOut(original = null) {
    if (punchAttemptRef.current || !open) return;
    const tap = original || (failedTap?.type === "out" ? failedTap : null) || { id: crypto.randomUUID(), at: new Date().toISOString(), entryId: open.id };
    if (tap.entryId !== open.id) { setFailedTap({type:"out", ...tap, message:"The original shift changed; contact management."}); return; }
    const reasonCheck = lateReasonForClockOut(open, tap.lateReason ?? lateReasonValue);
    const reason = open.late_reason_required && reasonCheck.ok ? reasonCheck.reason : undefined;
    const legacyOut = legacyPending.find(p => p.type === "out" && p.entryId === open.id &&
      p.companyId === company.id && p.memberId === member.id);
    if (!reasonCheck.ok) {
      // Preserve the first attempted finishing timestamp while the worker
      // provides a reason; never replace their actual time on retry.
      if (!legacyOut) {
        // This tap was the employee's actual finish. Capture its own GPS
        // observation now as well, and reuse both on every reason retry.
        const capture = new AbortController();
        punchAttemptRef.current = capture;
        setBusy(true);
        try {
          if (!tap.outPositionCaptured) {
            const pos = await getPosition().catch(() => null);
            tap.outPositionCaptured = true;
            tap.outLat = pos?.lat ?? null;
            tap.outLng = pos?.lng ?? null;
          }
          if (!capture.signal.aborted) setFailedTap({ type:"out", ...tap, message:reasonCheck.error });
        } finally {
          if (punchAttemptRef.current === capture) {
            punchAttemptRef.current = null;
            setBusy(false);
          }
        }
      }
      return;
    }
    if (legacyOut) {
      // The old queue already contains the real finishing timestamp.
      // Deliver THAT record with the reason, not a new timestamp.
      await runLegacyDrain(reason === undefined ? null : { entryId: open.id, reason });
      return;
    }
    if (reason !== undefined) tap.lateReason = reason;
    const attempt = new AbortController();
    assignmentReadRef.current++;
    punchAttemptRef.current = attempt;
    setBusy(true);
    setLastShiftLength(null);
    setFailedTap(null);
    try {
      if (!tap.outPositionCaptured) {
        const pos = await getPosition();
        tap.outPositionCaptured = true;
        tap.outLat = pos?.lat ?? null;
        tap.outLng = pos?.lng ?? null;
      }
      // STAMP FIRST (restored baseline ordering): the clock-out
      // timestamp is saved and read-back confirmed BEFORE any proof
      // step. Proof is never a gate on the punch — the Dec 2, 2026
      // proof-before-punch gate is removed on the owner's order.
      // The route saves with upload_pending: true; proof completes
      // afterward through /api/time/clock-out/complete.
      const punch = {
        type: "out", id: tap.id, tappedAt: tap.at, companyId: company.id, memberId: member.id, entryId: open.id,
        locationId: open.location_id, lat: tap.outLat, lng: tap.outLng,
        ...(reason !== undefined ? { lateReason: reason } : {}),
      };
      const entry = await submitConfirmedPunch({
        send: () => sendPunchDirect(punch),
        confirm: (posted, options) => confirmPunchDirect(punch, posted, options),
        onServerTimeWait: () => setWaitingForServerClock(true),
        signal: attempt.signal,
      });
      setWaitingForServerClock(false);
      clockedOutEntryIdRef.current = open.id;
      confirmedClosedProofRef.current.add(open.id);
      const entryProof = entryProofRefs.current.get(open.id) || proofRef.current;
      setOpen(null);
      if (entry?.clock_in && entry?.clock_out) {
        const ms = new Date(entry.clock_out).getTime() - new Date(entry.clock_in).getTime();
        if (ms > 0) {
          const h = Math.floor(ms / 3600000);
          const m = Math.round((ms % 3600000) / 60000);
          setLastShiftLength(h > 0 ? `${h} hr ${m} min` : `${m} min`);
        }
      }
      // Timestamp saved and confirmed; never wait on an upload to
      // finish clock-out. Keep the proof component mounted when there
      // is an in-flight upload or failed local recording, so the
      // employee can retry it.
      const awaitingProof = entryProof?.hasPendingUploads() ||
        entryProof?.hasUnsavedRecording?.();
      setProofEntry(open);
      if (awaitingProof) {
        setProofNotice("Finishing time saved — confirmed, and it cannot be lost. ⚠ Your clock-out is NOT complete yet: the walkthrough is still uploading or needs Retry. Keep this screen open until it says uploaded.");
      } else {
        setProofNotice("Finishing time saved — confirmed. Checking shift proof…");
        try {
          await api("/api/time/clock-out/complete", {
            companyId: company.id,
            entryId: open.id,
          });
          const confirmed = entryProof?.hasVerifiedVideo?.();
          setProofEntry(null, open.id);
          setProofNotice(confirmed
            ? "Clock-out saved. Walkthrough video uploaded and verified."
            : "Clock-out saved. No walkthrough video was saved for this shift.");
        } catch (err) {
          setProofNotice(`Finishing time saved — confirmed, and it cannot be lost. ⚠ Your clock-out is NOT complete yet: required shift proof is still pending — ${err.message}. Finish it in the End of shift section below; the shift stays flagged here until the proof verifies.`);
        }
      }
      await boundedPunchWait(load).catch(() => {});
    } catch (e) {
      // Not confirmed = not clocked out. The tap stays on screen with
      // its time and a Try again button; the shift stays open.
      if (!attempt.signal.aborted) setFailedTap({ type: "out", ...tap, message: e.message });
    } finally {
      if (punchAttemptRef.current === attempt) {
        punchAttemptRef.current = null;
        setWaitingForServerClock(false);
        setShiftLoading(false);
        setBusy(false);
      }
    }
  }

  // Re-run a tap that could not be confirmed. Safe to repeat: the
  // clock-out route is idempotent and clock-in read-back resolves a
  // tap whose first attempt actually landed.
  async function retryFailedTap() {
    if (!failedTap) return;
    if (failedTap.type === "in") await clockIn(failedTap);
    else await clockOut(failedTap);
  }

  async function finalizeProofUpload(entryId) {
    // A video may upload before the worker clocks out. Do not mark the
    // timesheet finished just because one proof file was saved.
    if (clockedOutEntryIdRef.current !== entryId && !confirmedClosedProofRef.current.has(entryId) &&
        !entries.some(e => e.id === entryId && e.clock_out && e.company_id === company.id && e.member_id === member.id)) return;
    const entryProof = entryProofRefs.current.get(entryId);
    // Video/photo can finish AFTER clock-out. Never mark the proof complete
    // while another recorded item still needs uploading or retrying.
    if (entryProof?.hasPendingUploads() || entryProof?.hasUnsavedRecording?.()) {
      setProofNotice("Your finishing time is saved. One or more recordings or photos are still uploading — your clock-out is not complete until they land and verify.");
      return;
    }
    try {
      const result = await api("/api/time/clock-out/complete", {
        companyId: company.id,
        entryId,
      });
      if (result?.ok) {
        const confirmed = entryProof?.hasVerifiedVideo?.();
        setProofEntry(null, entryId);
        setProofNotice(confirmed
          ? "Clock-out saved. Walkthrough video uploaded and verified."
          : "Clock-out saved. No walkthrough video was saved for this shift.");
      }
    } catch (err) {
      setProofNotice(`Your finishing time is saved, but your clock-out is NOT complete yet — shift proof still needs attention: ${err.message}`);
    }
  }

  async function reviewTimestamp(entry) {
    const originalTimestamp = window.prompt("Original timestamp saved on the employee's phone (copy exactly):");
    if (!originalTimestamp) return;
    const punchId = window.prompt("Original punch ID saved on the employee's phone:");
    if (!punchId) return;
    const approvedTimestamp = window.prompt("Verified actual finishing time, including date and timezone offset (example: 2026-12-01T20:18:00-06:00):", originalTimestamp);
    if (!approvedTimestamp) return;
    const reason = window.prompt("Required review reason and evidence. Explain any difference from the original device time:");
    if (!reason || reason.trim().length < 3) return;
    if (!confirm(`Save finishing time ${approvedTimestamp} with a permanent review record?`)) return;
    setBusy(true);
    try {
      await api("/api/time/timestamp-review", { companyId: company.id, entryId: entry.id,
        expectedRevision: entry.punch_revision, originalTimestamp, punchId, approvedTimestamp, reason });
      await load();
    } catch (error) { alert(error.message); }
    finally { setBusy(false); }
  }

  // Audited manual entry: a manager enters the ACTUAL clock-in and
  // clock-out for a shift that was missed entirely (no entry exists to
  // correct). The server RPC re-verifies the manager role, requires a
  // reason, validates the times, and writes the permanent audit record
  // in the same transaction as the entry — if the audit write fails,
  // no entry is created.
  async function submitManualEntry() {
    const form = manualForm;
    if (!form.memberId) { setManualNotice("Choose the employee first."); return; }
    if (!form.clockIn || !form.clockOut) { setManualNotice("Enter both the actual clock-in and clock-out times."); return; }
    if (!form.reason || form.reason.trim().length < 3) { setManualNotice("A reason is required — it is kept permanently with the entry."); return; }
    const clockInIso = new Date(form.clockIn).toISOString();
    const clockOutIso = new Date(form.clockOut).toISOString();
    if (!(Date.parse(clockOutIso) > Date.parse(clockInIso))) { setManualNotice("Clock-out must be after clock-in."); return; }
    if (Date.parse(clockOutIso) > Date.now()) { setManualNotice("Times cannot be in the future."); return; }
    const target = allMembers.find((m) => m.id === form.memberId);
    if (!confirm(`Add a completed shift for ${target?.display_name || "this employee"}?\nIn: ${new Date(clockInIso).toLocaleString()}\nOut: ${new Date(clockOutIso).toLocaleString()}\nA permanent audit record is written with your name and reason.`)) return;
    setBusy(true);
    setManualNotice("");
    try {
      await api("/api/time/manual-entry", {
        companyId: company.id,
        targetMemberId: form.memberId,
        locationId: form.locationId || null,
        clockIn: clockInIso,
        clockOut: clockOutIso,
        reason: form.reason.trim(),
      });
      setManualForm({ memberId: "", locationId: "", clockIn: "", clockOut: "", reason: "" });
      setManualNotice("✅ Manual entry saved with its audit record.");
      await load();
    } catch (error) {
      setManualNotice(`Manual entry was NOT saved: ${error.message}`);
    } finally { setBusy(false); }
  }

  async function managerClock(targetMemberId, action) {
    if (!confirm(action === "in"
      ? "MANAGER OVERRIDE: Clock this person in without their own scheduled shift?"
      : "MANAGER OVERRIDE: Clock this person out?")) return;
    const reason = action === "in"
      ? window.prompt("Required: Why are you authorizing this unscheduled clock-in?")
      : "Manager requested clock-out";
    if (reason === null) return;
    if (action === "in" && !reason.trim()) {
      alert("Enter a reason for the unscheduled clock-in.");
      return;
    }
    setBusy(true);
    try {
      const { data: { session } } = await supabase().auth.getSession();
      if (!session?.access_token) throw new Error("Sign in as a manager before using overrides.");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      let res;
      try {
        res = await fetch("/api/time/manager-clock", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify({
            company_id: company.id,
            target_member_id: targetMemberId,
            action,
            reason: String(reason || "").trim(),
          }),
          signal: controller.signal,
        });
      } catch (e) {
        clearTimeout(timer);
        if (e?.name === "AbortError") throw new Error("The connection timed out.");
        throw e;
      }
      clearTimeout(timer);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed");
      await load();
    } catch (e) {
      alert("Failed: " + e.message);
    }
    setBusy(false);
  }

  if (loading || !company) return <p>Loading…</p>;

  // Legacy punches still on this phone, split for display: this
  // member's own (they deliver automatically above) and everyone else's
  // found in the device stores (never delivered under the wrong
  // session, never deleted — listed so a manager can reconcile them).
  const myLegacyPending = legacyPending.filter(
    (r) => r.companyId === company?.id && r.memberId === member?.id
  );
  const otherLegacyPending = legacyPending.filter(
    (r) => !(r.companyId === company?.id && r.memberId === member?.id)
  );

  // Recent entries roll-up (Wendy, WorkTeams walkthrough, 2026-11-19):
  // today's entries stay open; each older day rolls up behind a tap so
  // the list stops taking up the page, and any past day can be opened
  // from its header. Days follow the same viewer-local date each card
  // already prints.
  const entryDayKey = (e) => new Date(e.clock_in).toLocaleDateString();
  const todayEntryKey = new Date().toLocaleDateString();
  const entryGroups = [];
  for (const e of entries) {
    const k = entryDayKey(e);
    let g = entryGroups.find((x) => x.key === k);
    if (!g) { g = { key: k, items: [] }; entryGroups.push(g); }
    g.items.push(e);
  }

  return (
    <div>
      <p className="eyebrow">TIME CLOCK</p>
      <h2 style={{ fontSize: "1.8rem" }}>Clock in / out</h2>

      {desktopClock && (
        <p role="note" style={{ fontWeight: 800, padding: 14, border: "2px solid var(--brand-deep)", background: "#f5f7fa", borderRadius: 8 }}>
          Company computer time clock: this screen records clock-in and clock-out only. No walkthrough video or Communication Book photo is required for a shift started here. If your employer requires video or photo proof, you must clock in with the phone app instead.
        </p>
      )}

      {vaultCount > 0 && (
        <p role="status" style={{ fontWeight: 700, padding: 12, border: "2px solid #d9a400", background: "#fff7e0", borderRadius: 8 }}>
          📴 {vaultCount} proof item{vaultCount === 1 ? "" : "s"} saved on this phone, waiting to upload. Open the shift's End of shift section below with signal and they upload through it. They are never deleted from this phone until the upload is verified.
        </p>
      )}

      {legacyDelivered > 0 && (
        <p role="status" style={{ fontWeight: 700, padding: 12, border: "1px solid #a8dab5", background: "#e6f4ea", borderRadius: 8 }}>
          ✅ {legacyDelivered} punch{legacyDelivered === 1 ? "" : "es"} saved by the previous app version on this phone {legacyDelivered === 1 ? "was" : "were"} delivered and confirmed.
        </p>
      )}

      {myLegacyPending.length > 0 && (
        <div role="status" style={{ fontWeight: 700, padding: 12, border: "2px solid #d9a400", background: "#fff7e0", borderRadius: 8 }}>
          🕓 {myLegacyPending.length} punch{myLegacyPending.length === 1 ? "" : "es"} from the previous app version {myLegacyPending.length === 1 ? "is" : "are"} still on this phone, waiting to be confirmed by the server:
          <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
            {myLegacyPending.map((r) => (
              <li key={r.id}>{r.type === "out" ? "Clock-out" : "Clock-in"} tapped {new Date(r.tappedAt).toLocaleString()}{r.status === "blocked" ? ` — the server refused it: ${r.blockedReason || "see your manager"}` : ""}</li>
            ))}
          </ul>
          They send automatically when this page is open with signal. If one stays here, show it to your manager — it is never deleted from this phone until the server confirms it.
        </div>
      )}

      {isManager && otherLegacyPending.length > 0 && (
        <div role="status" style={{ fontWeight: 700, padding: 12, border: "2px solid #d9a400", background: "#fff7e0", borderRadius: 8 }}>
          🕓 Manager notice: {otherLegacyPending.length} punch{otherLegacyPending.length === 1 ? "" : "es"} from the previous app version {otherLegacyPending.length === 1 ? "is" : "are"} still pending on THIS device for other team members:
          <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
            {otherLegacyPending.map((r) => (
              <li key={r.id}>{r.type === "out" ? "Clock-out" : "Clock-in"} tapped {new Date(r.tappedAt).toLocaleString()} — member {r.memberId}, punch ID {r.id}{r.status === "blocked" ? ` — refused: ${r.blockedReason || ""}` : ""}</li>
            ))}
          </ul>
          These deliver only under their owner's sign-in. Reconcile any that cannot deliver through the audited manual entry below.
        </div>
      )}

      {offlineMode && (
        <p role="status" style={{ fontWeight: 800, padding: 12, border: "2px solid #b3261e", background: "#fdecea", borderRadius: 8 }}>
          📴 No connection. Clock in and out need a connection — a tap that cannot reach the server is not saved. If you cannot clock in or out, text your manager your actual time and take a timestamped photo of a clock; management will enter your time through the audited manual entry.
        </p>
      )}

      <section data-wt-update-managed="time-page" className="panel" style={{ padding: 24, margin: "18px 0", textAlign: "center" }}>
        {open ? (
          <div>
            <p style={{ fontWeight: 800, fontSize: "1.1rem" }}>
              🟢 You're clocked in{open.locations ? ` at ${open.locations.name}` : ""} since{" "}
              {new Date(open.clock_in).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })}
              {open.clock_in_role ? ` (${open.clock_in_role === "manager" ? "Manager" : "Cleaner"})` : ""}
            </p>
            {elapsedNow !== null && <p>Elapsed time: {Math.max(0,Math.floor((elapsedNow-Date.parse(open.clock_in))/3600000))}h {Math.max(0,Math.floor((elapsedNow-Date.parse(open.clock_in))/60000)) % 60}m {Math.max(0,Math.floor((elapsedNow-Date.parse(open.clock_in))/1000)) % 60}s</p>}
            {open.late_reason_required && (
              <label style={{ display: "block", margin: "12px auto", maxWidth: 420, textAlign: "left" }}>
                Late arrival: your manager was notified. Enter one reason before clocking out.
                <textarea value={lateReasonValue} maxLength={500}
                  disabled={busy || (failedTap?.type === "out" && !!failedTap.lateReason)}
                  onChange={e => setLateReasonDraft({ entryId: open.id, value: e.target.value })}
                  style={{ ...input, display: "block", marginTop: 6, minHeight: 70 }} />
              </label>
            )}
            <button onClick={() => clockOut()} disabled={busy} style={{ ...bigButton, background: "#28704a" }}>
              {busy ? "Working…" : "Clock out"}
            </button>
          </div>
        ) : (
          <div>
            {lastShiftLength && (
              <p style={{ fontWeight: 800, fontSize: "1.1rem", color: "var(--brand-deep)" }}>
                ✅ Clocked out — that shift took {lastShiftLength}.
              </p>
            )}
            <label style={{ display: "block", marginBottom: 8 }}>
              Assigned workday
              <input type="date" value={assignmentDate || assignmentDay(new Date(), company.timezone || "America/Chicago")}
                max={assignmentDay(new Date(), company.timezone || "America/Chicago")}
                disabled={busy || !!failedTap}
                onChange={e => {
                  assignmentReadRef.current++;
                  setAssignmentDate(e.target.value);
                  setShiftLoading(true); setMyShifts([]); setShiftId(""); setLocationId("");
                }} style={{ ...input, maxWidth: 190, marginLeft: 8 }} />
            </label>
            <select value={shiftId} onChange={(e) => {
                const sh = myShifts.find(s => s.id === e.target.value);
                setShiftId(sh?.id || ""); setLocationId(sh?.location_id || "");
              }}
              disabled={busy || !!failedTap || shiftLoading || !!shiftError || !myShifts.length}
              aria-label="Choose your scheduled assignment"
              style={{ ...input, maxWidth: 420, marginBottom: 14 }}>
              <option value="">Choose your scheduled assignment…</option>
              {myShifts.filter(sh => locations.some(l => l.id === sh.location_id && (l.employee_clock_mode || MOBILE_APP_CHANNEL) === requestedPunchChannel))
                .map(sh => <option key={sh.id} value={sh.id}>{sh.shift_date} · {locations.find(l => l.id === sh.location_id)?.name} · {formatTime12h(sh.start_time)}–{formatTime12h(sh.end_time)}</option>)}
            </select>
            {shiftLoading && <p role="status">Checking your assigned shifts…</p>}
            {shiftError && <p role="alert" style={{ color: "var(--danger)" }}>{shiftError}</p>}
            {!shiftLoading && !shiftError && myShifts.length === 0 && (
              <p role="status" style={{ fontWeight: 700 }}>
                {shiftNotice || "No unworked shift assigned to your account for this workday. Another employee's shifts do not count."}
              </p>
            )}
            <button type="button" onClick={() => void load()} disabled={busy || shiftLoading}
              style={{ marginBottom: 12 }}>↻ Refresh my shifts</button>
            {(() => {
              const sel = locations.find((l) => l.id === locationId);
              const fenced = geoEnforced && sel && sel.lat != null && sel.lng != null && sel.require_geofence !== false;
              return fenced ? (
                <p style={{ color: "var(--brand-deep)", fontSize: "0.88rem", fontWeight: 700, margin: "0 0 10px" }}>
                  📍 Geofence active — you must be within {parseInt(sel.geofence_radius_m, 10) || 300}m of {sel.name} to clock in.
                </p>
              ) : null;
            })()}
            <br />
            {hats.length > 1 && (
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: "0.9rem", fontWeight: 800, marginBottom: 8 }}>Clock in as:</div>
                <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
                  {hats.map((h) => (
                    <button
                      key={h.key}
                      type="button"
                      onClick={() => setClockInHat(h.key)}
                      style={{
                        ...bigButton,
                        width: "auto",
                        padding: "10px 22px",
                        background: clockInHat === h.key ? "var(--brand-deep)" : "#e8e2d5",
                        color: clockInHat === h.key ? "#fff" : "var(--brand-deep)",
                      }}
                    >
                      {h.title}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <button onClick={() => clockIn()} disabled={busy || !!failedTap || shiftLoading || !!shiftError || !locationId || !shiftId || !myShifts.some((s) => s.location_id === locationId && s.id === shiftId)} style={bigButton}>
              {busy ? "Working…" : "Clock in"}
            </button>
            <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 10 }}>
              Your phone's location is saved with each clock-in and clock-out.
            </p>
          </div>
        )}
      </section>

      {waitingForServerClock && (
        <p role="status">Waiting for the server to confirm your original tap. Keep this screen open; no need to tap again.</p>
      )}
      {failedTap && (
        <p role="alert" style={{ fontWeight: 700, padding: 12, border: "2px solid #b3261e", background: "#fdecea", borderRadius: 8 }}>
          ⚠ Your {failedTap.type === "out" ? "clock-out" : "clock-in"} tap at {new Date(failedTap.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })} was NOT confirmed: {failedTap.message}{" "}
          The tap stays on this screen — it has not been saved anywhere else.{" "}
          <button data-wt-update-managed="time-page" type="button" onClick={() => void retryFailedTap()} disabled={busy}
            style={{ fontWeight: 700, borderRadius: 999, padding: "4px 12px", cursor: "pointer" }}>
            Try again
          </button>
        </p>
      )}

      {proofNotice && <p role="status" style={{ fontWeight: 700, padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>{proofNotice}</p>}

      {evidenceEntries.filter(e => e.punch_channel !== DESKTOP_WEB_CHANNEL).map(evidenceEntry => {
        const evidenceLocation = locations.find(site => site.id === evidenceEntry.location_id);
        return (
        <section key={evidenceEntry.id} id={evidenceEntry.id === open?.id ? "end-shift-proof" : `end-shift-proof-${evidenceEntry.id}`} className="panel" style={{ padding: 20, margin: "18px 0", scrollMarginTop: 90 }}>
          <h3 style={{ margin: "0 0 4px" }}>📋 End of shift · {evidenceEntry.locations?.name || evidenceLocation?.name || "Assigned job"}</h3>
          <p style={{ color: "var(--muted)", fontSize: "0.88rem", margin: "0 0 14px" }}>
            Your clock-out time is always saved first. Upload the required proof here —
            before or after clocking out — and the shift stays flagged until the office verifies it.
            {(proofRequired(company, "walkthrough") || proofRequired(company, "book")) &&
              " Your company and location settings determine which proof is required."}
          </p>
          <EndShiftProof
            key={JSON.stringify([company.id, member.id, evidenceEntry.id])}
            ref={instance => {
              if (instance) entryProofRefs.current.set(evidenceEntry.id, instance);
              else entryProofRefs.current.delete(evidenceEntry.id);
              if (evidenceEntry.id === open?.id) proofRef.current = instance;
            }}
            companyId={company.id}
            memberId={member.id}
            entryId={evidenceEntry.id}
            locationId={evidenceEntry.location_id}
            locationName={evidenceEntry.locations?.name}
            onProofUploaded={finalizeProofUpload}
            enableVideo={company.enable_shift_videos !== false}
            enableBook={proofFeatureEnabled(company, "book")}
            requireVideo={proofRequired(company, "walkthrough", evidenceLocation)}
            requireBook={proofRequired(company, "book", evidenceLocation)}
          />
        </section>
        );
      })}

      <section className="panel" style={{ padding: 20, margin: "18px 0", textAlign: "center", border: "2px solid #b3261e" }}>
        <div style={{ fontWeight: 800, marginBottom: 10 }}>Something wrong right now?</div>
        <EmergencyButton />
        <p style={{ color: "var(--muted)", fontSize: "0.85rem", marginBottom: 0 }}>
          Instantly buzzes the owner or your managers.
        </p>
      </section>

      {canViewTeam && (
        <section className="panel" style={{ padding: 20, margin: "18px 0" }}>
          <h3 style={{ margin: "0 0 10px" }}>Who's working now</h3>
          {onClock.length === 0 ? (
            <p style={{ color: "var(--muted)", margin: 0 }}>Nobody is clocked in right now.</p>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {onClock.map((e) => (
                <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span style={{ color: "#1e8e4d", fontSize: "1.2rem" }}>🟢</span>
                  <div style={{ flex: 1 }}>
                    <strong>{e.company_members?.display_name || "Unknown"}</strong>
                    <span style={{ color: "var(--muted)" }}>
                      {" "}• {e.locations?.name || "No location"}
                      {workingAsByEntry[e.id] ? ` • Working as: ${workingAsByEntry[e.id]}` : ""} • since{" "}
                      {new Date(e.clock_in).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })}
                    </span>
                  </div>
                  {isManager && timestampReviewReady && (
                    <button disabled={busy} onClick={() => reviewTimestamp(e)}>Review saved clock-out</button>
                  )}
                  {isManager && e.member_id !== member.id && (
                    <button onClick={() => managerClock(e.member_id, "out")}
                      disabled={busy}
                      style={{ border: "1px solid #f0c9c4", background: "#fff", color: "#b3261e", borderRadius: 999, padding: "6px 14px", fontWeight: 700, cursor: "pointer", fontSize: "0.85rem" }}>
                      Clock out
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {isManager && teamOffClock.length > 0 && (
            <div style={{ marginTop: 16 }}>
              <h4 style={{ margin: "0 0 8px", fontSize: "0.95rem", color: "var(--muted)" }}>Off the clock</h4>
              <div style={{ display: "grid", gap: 8 }}>
                {teamOffClock.map((m) => (
                  <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span style={{ color: "var(--muted)", fontSize: "1.2rem" }}>⚪</span>
                    <div style={{ flex: 1 }}>
                      <strong>{m.display_name || "Unknown"}</strong>
                      <span style={{ marginLeft: 8, fontSize: "0.72rem", fontWeight: 800, letterSpacing: "0.04em", background: "#eef1f4", color: "#5f6b7a", border: "1px solid var(--line)", borderRadius: 999, padding: "2px 8px", verticalAlign: "middle" }}>OFF THE CLOCK</span>
                    </div>
                    <button onClick={() => managerClock(m.id, "in")}
                      disabled={busy}
                      style={{ border: "1px solid #a8dab5", background: "#e6f4ea", color: "#137333", borderRadius: 999, padding: "6px 14px", fontWeight: 700, cursor: "pointer", fontSize: "0.85rem" }}>
                      Clock in
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {isManager && manualEntryReady && (
        <section className="panel" style={{ padding: 20, margin: "18px 0" }}>
          <h3 style={{ margin: "0 0 6px" }}>Add a missed shift (manager)</h3>
          <p style={{ color: "var(--muted)", fontSize: "0.88rem", margin: "0 0 14px" }}>
            For an employee who was never clocked in at all: enter the ACTUAL clock-in and
            clock-out from their text, written time, or timestamped clock photo. A reason is
            required and a permanent audit record is saved with the entry.
          </p>
          <div style={{ display: "grid", gap: 10, maxWidth: 520 }}>
            <label style={{ fontSize: "0.9rem", fontWeight: 700 }}>Employee
              <select value={manualForm.memberId} onChange={(e) => setManualForm({ ...manualForm, memberId: e.target.value })} style={input}>
                <option value="">Choose employee…</option>
                {allMembers.map((m) => <option key={m.id} value={m.id}>{m.display_name || "Unknown"}</option>)}
              </select>
            </label>
            <label style={{ fontSize: "0.9rem", fontWeight: 700 }}>Location (optional)
              <select value={manualForm.locationId} onChange={(e) => setManualForm({ ...manualForm, locationId: e.target.value })} style={input}>
                <option value="">No location</option>
                {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </label>
            <label style={{ fontSize: "0.9rem", fontWeight: 700 }}>Actual clock-in
              <input type="datetime-local" value={manualForm.clockIn} onChange={(e) => setManualForm({ ...manualForm, clockIn: e.target.value })} style={input} />
            </label>
            <label style={{ fontSize: "0.9rem", fontWeight: 700 }}>Actual clock-out
              <input type="datetime-local" value={manualForm.clockOut} onChange={(e) => setManualForm({ ...manualForm, clockOut: e.target.value })} style={input} />
            </label>
            <label style={{ fontSize: "0.9rem", fontWeight: 700 }}>Reason (required, kept permanently)
              <textarea value={manualForm.reason} onChange={(e) => setManualForm({ ...manualForm, reason: e.target.value })} rows={3} style={input}
                placeholder="Example: Phone had no signal at the site; employee texted the owner at 5:12 PM and sent a timestamped clock photo." />
            </label>
            <button type="button" onClick={() => void submitManualEntry()} disabled={busy}
              style={{ border: "1px solid #a8dab5", background: "#e6f4ea", color: "#137333", borderRadius: 999, padding: "10px 18px", fontWeight: 800, cursor: "pointer" }}>
              {busy ? "Saving…" : "Save manual entry + audit record"}
            </button>
            {manualNotice && <p role="status" style={{ fontWeight: 700, margin: 0 }}>{manualNotice}</p>}
          </div>
        </section>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10 }}>
        <h3 style={{ margin: 0 }}>Recent entries</h3>
        {canViewTeam && (
          <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
            <button onClick={() => setFilter("mine")} style={filterBtn(filter === "mine")}>Mine</button>
            <button onClick={() => setFilter("everyone")} style={filterBtn(filter === "everyone")}>Everyone</button>
          </span>
        )}
      </div>

      <div style={{ display: "grid", gap: 8 }}>
        {entries.length === 0 && <p style={{ color: "var(--muted)" }}>No entries yet.</p>}
        {entryGroups.map((g) => {
          const isToday = g.key === todayEntryKey;
          const open = isToday || openEntryDays.has(g.key);
          const dayLabel = new Date(g.items[0].clock_in).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
          return (
            <div key={g.key} style={{ display: "grid", gap: 8 }}>
              {!isToday && (
                <button type="button"
                  onClick={() => setOpenEntryDays((prev) => { const next = new Set(prev); if (next.has(g.key)) next.delete(g.key); else next.add(g.key); return next; })}
                  style={{ border: "1px solid var(--line)", background: "#fff", borderRadius: 12, padding: "10px 14px", fontWeight: 700, cursor: "pointer", textAlign: "left", fontSize: "0.92rem" }}>
                  {open ? "▾" : "▸"} {dayLabel} — {g.items.length} {g.items.length === 1 ? "entry" : "entries"}
                </button>
              )}
              {open && g.items.map((e) => {
          const hrs = e.clock_out
            ? ((new Date(e.clock_out) - new Date(e.clock_in)) / 3600000).toFixed(2)
            : null;
          return (
            <div key={e.id} className="portal-card" style={{ minHeight: 0, padding: "12px 16px" }}>
              <span className="card-kicker">
                {new Date(e.clock_in).toLocaleDateString()} • {e.locations?.name || "No location"}
                {e.company_members ? ` • ${e.company_members.display_name}` : ""}
                {e.clock_in_role ? ` • ${e.clock_in_role === "manager" ? "Manager" : "Cleaner"}` : ""}
              </span>
              <p style={{ margin: "6px 0 0" }}>
                {new Date(e.clock_in).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })} →{" "}
                {e.clock_out
                  ? new Date(e.clock_out).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })
                  : <strong>open</strong>}{" "}
                {hrs && <span style={{ color: "var(--muted)" }}>({hrs} h)</span>}
              </p>
              {e.late_reason_required && (
                <p style={{ margin: "6px 0", fontWeight: 700 }}>
                  Late arrival: {e.late_reason || (e.clock_out ? "Reason not supplied (administrative closure; management review needed)" : "Reason required before employee clock-out")}
                </p>
              )}
              {isManager && timestampReviews.filter(review => review.entry_id === e.id).map(review => (
                <details key={review.id}>
                  <summary>Clock-out timestamp review — {new Date(review.reviewed_at).toLocaleString()}</summary>
                  <p>Original device timestamp: {review.original_device_timestamp}. Approved finish: {review.approved_clock_out}.</p>
                  <p>Reviewer: {review.actor_member_id}. Reason: {review.reason}. Punch ID: {review.punch_id}.</p>
                </details>
              ))}
              {isManager && entryAdditions.filter(addition => addition.entry_id === e.id).map(addition => (
                <details key={addition.id}>
                  <summary>Manual entry added by manager — {new Date(addition.added_at).toLocaleString()}</summary>
                  <p>Entered times: {new Date(addition.clock_in).toLocaleString()} → {new Date(addition.clock_out).toLocaleString()}.</p>
                  <p>Added by: {addition.actor_member_id}. Reason: {addition.reason}.</p>
                </details>
              ))}
              {e.clock_out && e.upload_pending && (
                <div style={{ marginTop: 8, padding: "8px 10px", background: "#fdecea", border: "1px solid #d66", borderRadius: 8 }}>
                  <strong style={{ fontSize: "0.9rem" }}>⚠ Proof pending — this shift is not complete</strong>
                  <p style={{ margin: "4px 0 0", fontSize: "0.88rem" }}>
                    The clock-out time is saved and the hours count, but the required shift proof has not been verified yet. This entry stays pending until the proof uploads and is verified, or an override with a recorded reason closes it — it never clears on its own.
                  </p>
                </div>
              )}
              {(overridesByEntry[e.id]?.length > 0 || e.proof_override_used) && (
                <div style={{ marginTop: 8, padding: "8px 10px", background: "#fff4e5", border: "1px solid #e0a458", borderRadius: 8 }}>
                  <strong style={{ fontSize: "0.9rem" }}>⚠ Proof override used — not real proof</strong>
                  {(overridesByEntry[e.id] || []).map((o) => (
                    <p key={o.id} style={{ margin: "4px 0 0", fontSize: "0.88rem" }}>
                      {o.proof_kind === "walkthrough" ? "📹 Walkthrough video" : "📷 Book photo"}
                      {" — “"}{o.reason}{"” · "}
                      {new Date(o.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                    </p>
                  ))}
                  {!overridesByEntry[e.id]?.length && (
                    <p style={{ margin: "4px 0 0", fontSize: "0.88rem" }}>See Shift Videos / Communication Book for the reason.</p>
                  )}
                </div>
              )}
            </div>
          );
        })}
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

const bigButton = {
  padding: "16px 54px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  fontSize: "1.15rem",
  cursor: "pointer",
};

const filterBtn = (active) => ({
  border: "1px solid var(--line)",
  background: active ? "var(--brand)" : "#fff",
  color: active ? "#fff" : "var(--ink)",
  borderRadius: 999,
  padding: "6px 14px",
  fontWeight: 700,
  cursor: "pointer",
  fontSize: "0.85rem",
});
