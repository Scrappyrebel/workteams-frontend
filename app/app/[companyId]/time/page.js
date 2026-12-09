"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "../../../../lib/supabase";
import { useCompany } from "../../../../lib/company-context";
import { canUseWithRole } from "../../../../lib/tiers";
import { isManagerRole, isSupervisorRole } from "../../../../lib/roles";
import EmergencyButton from "../../../../components/EmergencyButton";
import EndShiftProof from "../../../../components/EndShiftProof";
import { chooseAssignedShift, shiftBounds } from "../../../../lib/attendance-shifts.mjs";
import { dateInTz } from "../../../../lib/dates";
import { proofRequired, proofFeatureEnabled } from "../../../../lib/proof-policy";
import { createPunchOutbox, openBrowserPunchStorage, newPunchId } from "../../../../lib/punch-outbox.mjs";
import { createClockOutIntent, readClockOutIntent, saveClockOutIntent, clearClockOutIntent } from "../../../../lib/clockout-intent.mjs";
import { browserOfflineStorage, loadOfflineContext, saveOfflineContext, clockInSnapshot, openEntrySnapshot } from "../../../../lib/offline-context.mjs";
import { localShift } from "../../../../lib/local-shift.mjs";
import { vaultCountFor } from "../../../../lib/media-vault.mjs";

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
  const { company, member, loading, offline: shellOffline } = useCompany();

  const [serverOpen, setOpen] = useState(null);
  const [serverReadStartedAt, setServerReadStartedAt] = useState(0);
  const [vaultCount, setVaultCount] = useState(0);
  const [entries, setEntries] = useState([]);
  const [locations, setLocations] = useState([]);
  const [myShifts, setMyShifts] = useState([]);
  const [shiftLoading, setShiftLoading] = useState(true);
  const [shiftError, setShiftError] = useState("");
  const [shiftNotice, setShiftNotice] = useState("");
  const [locationId, setLocationId] = useState("");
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
  const clockedOutEntryIdRef = useRef(null);
  // An online proof failure must not erase the employee's original finishing
  // attempt. This intent is local-only until proof is verified; it never
  // closes the server entry or bypasses the online proof gate.
  const clockOutIntentRef = useRef(null);
  // Clock-punch outbox (lib/punch-outbox.mjs): every Clock In / Clock Out
  // tap is written to durable on-device storage FIRST and delivered by the
  // outbox until the server confirms it. punchState mirrors the outbox so
  // the screen always shows the truth: saved on this phone / sending /
  // confirmed / blocked with the server's reason.
  const [punchState, setPunchState] = useState({ records: [], lastDelivered: null });
  const liveAuthUserRef=useRef(null);
  useEffect(()=>{
    const {data:{subscription}}=supabase().auth.onAuthStateChange((_event,session)=>{
      liveAuthUserRef.current=session?.user?.id||null;
      Promise.resolve().then(()=>outboxRef.current?.kick());
    });
    return()=>{subscription.unsubscribe();liveAuthUserRef.current=null;};
  },[]);
  const outboxRef = useRef(null);
  const outboxInitRef = useRef(null);
  const punchHandlersRef = useRef(null);
  // Offline mode (Wendy, 2026-11-21): this page is running on the
  // saved on-phone context (lib/offline-context.mjs) because there is
  // no connection. The banner says so in plain words; punches still
  // save locally first and deliver when signal returns.
  const [offlineMode, setOfflineMode] = useState(false);
  const [lastShiftLength, setLastShiftLength] = useState(null);
  const [proofEntry, setProofEntry] = useState(null);
  const [proofNotice, setProofNotice] = useState("");
  // Employee proof overrides by time entry id (shift_proof_overrides,
  // migration 052) — shown on each entry card so an override is never
  // mistaken for real proof.
  const [overridesByEntry, setOverridesByEntry] = useState({});
  const [timestampReviews, setTimestampReviews] = useState([]);
  const [timestampReviewReady, setTimestampReviewReady] = useState(false);

  const projectedOpen = localShift(serverOpen, punchState.records, company?.id, member?.id, punchState.receipts || [], serverReadStartedAt);
  const open = projectedOpen?.id === clockedOutEntryIdRef.current ? null : projectedOpen;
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
  const savedOut = punchState.records.find(r => r.companyId === company?.id && r.memberId === member?.id && r.type === "out");
  const evidenceEntry = open || proofEntry || (savedOut ? {id:savedOut.entryId,location_id:savedOut.locationId} : null) || entries.find(e => e.member_id === member?.id && e.company_id === company?.id && e.clock_out && e.upload_pending);
  const evidenceLocation = locations.find(site => site.id === evidenceEntry?.location_id);

  useEffect(() => {
    if (!company?.id || !member?.id || !open?.id || typeof window === "undefined") return;
    const intent = readClockOutIntent(window.localStorage, company.id, member.id, open.id);
    if (intent) {
      clockOutIntentRef.current = intent;
      setProofNotice((previous) => previous || `Clock-out attempt saved on this phone at ${intent.tappedAt}. Complete the required proof to send it.`);
    }
  }, [company?.id, member?.id, open?.id]);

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
    if(navigator.onLine===false) {
      const snap=loadOfflineContext(browserOfflineStorage(),member.user_id,company.id);
      const saved=openEntrySnapshot(snap);
      setServerReadStartedAt(Number(snap?.time?.serverReadStartedAt)||0);
      setOpen(saved ? {...saved,company_id:company.id,member_id:member.id} : null);
      const today=dateInTz(new Date(),company.timezone || "America/Chicago");
      const time=clockInSnapshot(snap,today);
      setLocations(time?.locations || snap?.time?.locations || []);setHats(time?.hats || []);
      const assigned=(time?.shifts || []).filter(shift=>!!chooseAssignedShift([shift],new Date(),new Set(),company.timezone || "America/Chicago"));
      setMyShifts(assigned);setShiftError(time ? "" : "No current assigned schedule is saved on this phone. Management must review unscheduled work.");
      setLocationId(previous=>assigned.some(shift=>shift.location_id===previous) ? previous : assigned.length===1 ? assigned[0].location_id : "");
      setOfflineMode(true);setShiftLoading(false);return;
    }
    const sb = supabase();
    // Which hats can this member clock in as? (titles only, never pay rates)
    // `got` is declared here, outside the try, because the offline
    // snapshot save at the end of load() reads it — declared inside the
    // try it is out of scope there and the save throws, which left
    // "Checking your assigned shifts…" up forever (2026-11-22).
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
    const offlineSnap = loadOfflineContext(browserOfflineStorage(), member.user_id, company.id);
    const openReadStartedAt=Date.now();
    const { data: openRows, error: openError } = await sb
      .from("time_entries")
      .select("*, locations(name)")
      .eq("company_id", company.id)
      .eq("member_id", member.id)
      .is("clock_out", null)
      .order("clock_in", { ascending: false })
      .limit(1);
    if (openRows && !openError) {
      setServerReadStartedAt(openReadStartedAt);
      setOpen(openRows[0] ? openRows[0] : null);
    } else if (openError) {
      // No connection: an open shift saved on this phone still clocks
      // out — the entry id is all the outbox needs, and the punch
      // carries its own time and GPS when it delivers.
      const savedOpen = openEntrySnapshot(offlineSnap);
      setServerReadStartedAt(Number(offlineSnap?.time?.serverReadStartedAt)||0);
      if (savedOpen) {
        setOpen({...savedOpen,company_id:company.id,member_id:member.id});
        setOfflineMode(true);
      } else {
        setOpen(null);
      }
    }

    let q = sb
      .from("time_entries")
      .select("*, locations(name), company_members(display_name)")
      .eq("company_id", company.id)
      .order("clock_in", { ascending: false })
      .limit(30);
    if (!canViewTeam || filter === "mine") q = q.eq("member_id", member.id);
    const { data } = await q;
    setEntries(data || []);
    setTimestampReviews([]);
    setTimestampReviewReady(false);
    if (isManager) {
      try {
        const { data: reviews, error: reviewError } = await sb.from("time_punch_reviews")
          .select("id,entry_id,actor_member_id,reviewed_at,reason,original_device_timestamp,approved_clock_out,punch_id")
          .eq("company_id", company.id).order("reviewed_at", { ascending: false }).limit(100);
        if (!reviewError) { setTimestampReviews(reviews || []); setTimestampReviewReady(true); }
      } catch { /* Recovery becomes available only after its audit migration. */ }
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

    let locsRes = await sb.from("locations").select("id, name, lat, lng, geofence_radius_m, require_geofence, require_walkthrough_video, require_book_photo").eq("company_id", company.id).order("name");
    if (locsRes.error) locsRes = await sb.from("locations").select("id, name, lat, lng, geofence_radius_m").eq("company_id", company.id).order("name");
    const { data: locs } = locsRes;
    if (locs) {
      setLocations(locs);
    } else if (Array.isArray(offlineSnap?.time?.locations)) {
      setLocations(offlineSnap.time.locations);
      setOfflineMode(true);
    } else {
      setLocations([]);
    }

    // Show ONLY this signed-in member's assigned locations. The clock-in API
    // repeats this check server-side, so a stale phone or edited request
    // cannot use Kristin's schedule for another person.
    setShiftLoading(true);
    const now = new Date();
    const today = chicagoDate(now);
    const yesterday = chicagoDate(new Date(now.getTime() - 24 * 60 * 60 * 1000));
    const { data: assigned, error: scheduleError } = await sb.from("shifts")
      .select("id,location_id,shift_date,start_time,end_time")
      .eq("company_id", company.id)
      .eq("member_id", member.id)
      .in("shift_date", [yesterday, today]);
    if (scheduleError) {
      // Offline: fall back to today's shifts as the server confirmed
      // them earlier on this phone, re-checked against the clock-in
      // windows right now. Yesterday's snapshot never applies — the
      // helper returns null unless it was saved for today.
      const savedTime = clockInSnapshot(offlineSnap, today);
      if (savedTime) {
        const tzSaved = company.timezone || "America/Chicago";
        const relevantSaved = (savedTime.shifts || []).filter((shift) =>
          shift.shift_date === today ||
          (shift.shift_date === yesterday && shift.start_time > shift.end_time)
        );
        const validSaved = relevantSaved.filter((shift) =>
          !!chooseAssignedShift([shift], now, new Set(), tzSaved)
        );
        setShiftError("");
        setShiftNotice(relevantSaved.length > 0 && validSaved.length === 0
          ? "Your scheduled shift's 30-minute clock-in window has passed. Ask management to authorize clock-in."
          : "");
        setMyShifts(validSaved);
        setLocationId((id) => {
          if (validSaved.some((shift) => shift.location_id === id)) return id;
          const distinct = [...new Set(validSaved.map((shift) => shift.location_id).filter(Boolean))];
          return distinct.length === 1 ? distinct[0] : "";
        });
        setOfflineMode(true);
      } else {
        setShiftError("Could not check your assigned shifts. Tap Refresh my shifts.");
        setShiftNotice("");
        setMyShifts([]);
        setLocationId("");
      }
    } else {
      const tz = company.timezone || "America/Chicago";
      const relevant = (assigned || []).filter((shift) =>
        shift.shift_date === today ||
        (shift.shift_date === yesterday && shift.start_time > shift.end_time)
      );
      const valid = relevant.filter((shift) =>
        !!chooseAssignedShift([shift], now, new Set(), tz)
      );
      setShiftError("");
      setShiftNotice(relevant.length > 0 && valid.length === 0
        ? "Your scheduled shift's 30-minute clock-in window has passed. Ask management to authorize clock-in."
        : "");
      setMyShifts(valid);
      // Wendy's rule (walkthrough, 2026-11-19): when the person's valid
      // shifts point at exactly one location, that scheduled location is
      // simply there, ready — no hunting through the picker. A current
      // pick that is still valid is kept; several locations still ask.
      setLocationId((id) => {
        if (valid.some((shift) => shift.location_id === id)) return id;
        const distinct = [...new Set(valid.map((shift) => shift.location_id).filter(Boolean))];
        return distinct.length === 1 ? distinct[0] : "";
      });
    }
    if (!scheduleError) {
      // Save the server-confirmed picture for a future no-signal
      // open: today's assigned shifts, the locations, the open entry
      // and the hats, all stamped with today's date.
      saveOfflineContext(browserOfflineStorage(), member.user_id, company.id, {
        time: {
          forDate: today,
          serverReadStartedAt: !openError&&openRows ? openReadStartedAt : Number(offlineSnap?.time?.serverReadStartedAt)||0,
          shifts: assigned || [],
          locations: locs || offlineSnap?.time?.locations || [],
          // If the open-entry read itself failed this load, keep the
          // previously saved entry rather than wiping it.
          openEntry: openRows
            ? (openRows[0]
              ? {
                  id: openRows[0].id,
                  clock_in: openRows[0].clock_in,
                  clock_out: null,
                  punch_revision: openRows[0].punch_revision,
                  location_id: openRows[0].location_id,
                  clock_in_role: openRows[0].clock_in_role || null,
                  locations: openRows[0].locations ? { name: openRows[0].locations.name } : null,
                }
              : null)
            : openEntrySnapshot(offlineSnap),
          hats: got,
        },
      });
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
        setTeamOffClock((allMembers || []).filter((m) => !onClockIds.has(m.id) && m.id !== member.id));
      } else {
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
  }, [loading, company, member, filter]);

  // Offline tracking: the browser's own signal events plus the
  // layout's word that this whole session opened from the snapshot.
  // Coming back online reloads from the server right away.
  useEffect(() => {
    if (shellOffline) setOfflineMode(true);
  }, [shellOffline]);

  useEffect(() => {
    const goOffline = () => setOfflineMode(true);
    const goOnline = () => {
      setOfflineMode(false);
      if (company && member) void load();
    };
    if (typeof navigator !== "undefined" && navigator.onLine === false) setOfflineMode(true);
    window.addEventListener("offline", goOffline);
    window.addEventListener("online", goOnline);
    return () => {
      window.removeEventListener("offline", goOffline);
      window.removeEventListener("online", goOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company, member]);

  // Warn before leaving while proof uploads are still in flight.
  // Once uploads finish, hasPendingUploads() is false and no warning shows.
  useEffect(() => {
    const handler = (e) => {
      if (proofRef.current?.hasPendingUploads() || proofRef.current?.hasUnsavedRecording?.()) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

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
      err.timestampReview = json.timestampReview ? { ...json.timestampReview, code: json.code } : null;
      throw err;
    }
    return json;
  }

  function intentStorage() {
    return typeof window === "undefined" ? null : window.localStorage;
  }

  function intentFor(entryId) {
    if (!company?.id || !member?.id || !entryId) return null;
    const existing = clockOutIntentRef.current;
    if (existing?.entryId === entryId && existing.companyId === company.id && existing.memberId === member.id) return existing;
    const found = readClockOutIntent(intentStorage(), company.id, member.id, entryId);
    if (found) clockOutIntentRef.current = found;
    return found;
  }

  function clearIntent(entryId) {
    if (!company?.id || !member?.id || !entryId) return;
    clearClockOutIntent(intentStorage(), company.id, member.id, entryId);
    if (clockOutIntentRef.current?.entryId === entryId) clockOutIntentRef.current = null;
  }

  // ---- Punch outbox wiring -------------------------------------------------
  // The outbox is created once per signed-in member. Its send/confirm/
  // delivered callbacks always dispatch through punchHandlersRef so they
  // use the latest render's closures, never a stale page state.

  async function sendPunch(punch) {
    try {
      if (punch.type === "out") {
        // Phase 1: save the clock-out timestamp (idempotent — the route
        // answers an already-closed entry with its recorded state).
        // Offline proof may finish afterward; online proof is verified by the route.
        const res1 = await api("/api/time/clock-out", {
          companyId: punch.companyId,
          entryId: punch.entryId,
          lat: punch.lat,
          lng: punch.lng,
          punchId: punch.id,
          tappedAt: punch.tappedAt,
          offlineAtTap: punch.offlineAtTap === true,
        });
        return res1?.entry || null;
      }
      const res = await api("/api/time/clock-in", {
        companyId: punch.companyId,
        locationId: punch.locationId,
        lat: punch.lat,
        lng: punch.lng,
        clockInRole: punch.clockInRole,
        punchId: punch.id,
        tappedAt: punch.tappedAt,
      });
      return res?.entry || null;
    } catch (e) {
      // Refusals the server will repeat forever must not retry silently;
      // everything else (401 session blips, 429, 5xx, timeouts, dead
      // signal) stays queued and keeps trying.
      if (e?.status === 400 || e?.status === 403 || e?.status === 404) e.permanent = true;
      // Clock-in 409 = "already clocked in": if read-back finds this
      // punch's own entry, it landed; if not, it is a real conflict.
      if (e?.status === 409) e.blockedIfUnconfirmed = true;
      throw e;
    }
  }

  async function confirmPunch(punch) {
    const sb = supabase();
    if (punch.type === "in") {
      const {data} = await sb.from("time_entries").select("id,company_id,member_id,clock_in,clock_out,location_id,punch_revision").eq("id",punch.id).eq("company_id",punch.companyId).eq("member_id",punch.memberId).maybeSingle();
      return data || null;
    }
    if (punch.type === "out") {
      const { data } = await sb
        .from("time_entries")
        .select("id, company_id, member_id, clock_in, clock_out, location_id, punch_revision")
        .eq("id", punch.entryId)
        .eq("company_id",punch.companyId).eq("member_id",punch.memberId)
        .maybeSingle();
      return data && data.clock_out ? data : null;
    }
    return null;
  }

  async function handlePunchDelivered(punch, entry) {
    if (punch.type === "in") {
      if (entry) setOpen({...entry,company_id:punch.companyId,member_id:punch.memberId});
      await load();
      return;
    }
    // Clock-out delivered AND confirmed against the server's record. Only
    // now may the screen say the shift is over.
    clockedOutEntryIdRef.current = punch.entryId;
    clearIntent(punch.entryId);
    setOpen(previous => previous?.id === punch.entryId ? null : previous);
    if (entry?.clock_in && entry?.clock_out) {
      const ms = new Date(entry.clock_out).getTime() - new Date(entry.clock_in).getTime();
      if (ms > 0) {
        const h = Math.floor(ms / 3600000);
        const m = Math.round((ms % 3600000) / 60000);
        setLastShiftLength(h > 0 ? `${h} hr ${m} min` : `${m} min`);
      }
    }
    // Timestamp saved; never wait on an upload to finish clock-out.
    // Keep the proof component mounted when there is an in-flight
    // upload or failed local recording, so the employee can retry it.
    const awaitingProof = proofRef.current?.hasPendingUploads() ||
      proofRef.current?.hasUnsavedRecording?.();
    if (awaitingProof) {
      setProofNotice("✅ Clocked out — confirmed. The walkthrough is still uploading or needs Retry. Keep this screen open until it says uploaded.");
    }
    // Do not clear upload_pending while a video/photo is being uploaded
    // or retained for retry, even if company proof requirements are off.
    if (!awaitingProof) {
      setProofNotice("✅ Clocked out — confirmed. Checking shift proof…");
      try {
        await api("/api/time/clock-out/complete", {
          companyId: punch.companyId,
          entryId: punch.entryId,
        });
        const confirmed = proofRef.current?.hasVerifiedVideo?.();
        setProofEntry(null);
        setProofNotice(confirmed
          ? "Clock-out saved. Walkthrough video uploaded and verified."
          : "Clock-out saved. No walkthrough video was saved for this shift.");
      } catch (err) {
        setProofNotice(`Clocked out successfully. Shift proof is still pending: ${err.message}.`);
      }
    }
    await load();
  }

  punchHandlersRef.current = { sendPunch, confirmPunch, handlePunchDelivered };

  function ensureOutbox() {
    if (outboxRef.current) return Promise.resolve(outboxRef.current);
    if (!outboxInitRef.current) {
      outboxInitRef.current = (async () => {
        const storage = await openBrowserPunchStorage();
        const outbox = createPunchOutbox({
          storage,
          canSend: (r) => r.companyId === company?.id && r.memberId === member?.id && liveAuthUserRef.current === member?.user_id,
          send: (punch) => punchHandlersRef.current.sendPunch(punch),
          confirm: (punch) => punchHandlersRef.current.confirmPunch(punch),
          onChange: (snap) => setPunchState(snap),
          onDelivered: (punch, entry) => {
            void punchHandlersRef.current.handlePunchDelivered(punch, entry);
          },
        });
        outboxRef.current = outbox;
        return outbox;
      })();
    }
    return outboxInitRef.current;
  }

  // Open the outbox as soon as the member is known: leftover punches from
  // a previous session start delivering right away, and reconnect /
  // back-to-foreground give the sender an extra kick.
  useEffect(() => {
    if (loading || !company || !member) return;
    let stop = () => {};
    let outbox = null;
    ensureOutbox()
      .then((ob) => {
        outbox = ob;
        stop = ob.start();
      })
      .catch(() => { /* storage unavailable — taps surface the failure */ });
    const kick = () => outbox?.kick();
    const onVisible = () => {
      if (document.visibilityState === "visible") kick();
    };
    window.addEventListener("online", kick);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stop();
      window.removeEventListener("online", kick);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, company, member]);

  // Busy self-heal: no single action on this page may disable the buttons
  // for longer than the slowest bounded step (GPS ≤10s, request ≤15s).
  useEffect(() => {
    if (!busy) return;
    const t = setTimeout(() => setBusy(false), 25000);
    return () => clearTimeout(t);
  }, [busy]);

  async function clockIn() {
    if (shiftLoading || shiftError || !myShifts.some((s) => s.location_id === locationId)) {
      alert("You must have your own assigned shift at this location today. Tap Refresh my shifts or contact management.");
      return;
    }
    if (!locationId) {
      alert("Pick the location you're working at first.");
      return;
    }
    setBusy(true);
    try {
      const outbox = await ensureOutbox();
      const punch = await outbox.enqueue({
        type: "in", companyId: company.id, memberId: member.id, locationId,
        clockInRole: hats.length > 1 ? clockInHat : null, awaitingGps: true,
      });
      // Authorization remains on the server; no GPS result can erase the tap.
      void getPosition().then(pos => outbox.attachGps(punch.id, pos)).catch(() => {});
    } catch (e) {
      alert("Clock-in failed: " + e.message);
    }
    setBusy(false);
  }

  async function clockOut() {
    if (!open) return;
    const offlineAtTap = navigator.onLine === false;
    const site = locations.find(location => location.id === open.location_id);
    let intent = offlineAtTap ? null : intentFor(open.id);
    if (offlineAtTap) {
      // A genuinely offline tap is a new authorized finishing event. It
      // remains separate from an earlier online proof attempt.
      clearIntent(open.id);
      intent = createClockOutIntent({
        companyId: company.id, memberId: member.id, entryId: open.id,
        punchId: newPunchId(), tappedAtMs: Date.now(),
      });
    } else if (!intent) {
      intent = createClockOutIntent({
        companyId: company.id, memberId: member.id, entryId: open.id,
        punchId: newPunchId(), tappedAtMs: Date.now(),
      });
    }

    if (!offlineAtTap) {
      const missing = [];
      if (proofRequired(company, "walkthrough", site) && !proofRef.current?.hasVerifiedVideo?.()) missing.push("walkthrough video");
      if (proofRequired(company, "book", site) && !proofRef.current?.hasVerifiedPhoto?.()) missing.push("Communication Book photo");
      if (missing.length) {
        try {
          saveClockOutIntent(intentStorage(), intent);
          clockOutIntentRef.current = intent;
        } catch (error) {
          alert("The original clock-out attempt could not be saved on this phone: " + error.message);
          return;
        }
        setProofEntry(open);
        setProofNotice(`Attempt saved at ${intent.tappedAt}. Upload the required ${missing.join(" and ")} before the online clock-out can be sent.`);
        document.getElementById("end-shift-proof")?.scrollIntoView({ behavior: "smooth" });
        return;
      }
    }

    setBusy(true);
    setLastShiftLength(null);
    try {
      // The durable outbox still receives the punch before GPS or network
      // activity. If an online proof attempt was previously blocked, reuse
      // its original ID and tap time; proof is verified before this enqueue.
      const outbox = await ensureOutbox();
      const punch = await outbox.enqueue({
        id: intent.punchId,
        tappedAtMs: intent.tappedAtMs,
        type: "out",
        offlineAtTap,
        companyId: company.id,
        memberId: member.id,
        entryId: open.id,
        locationId: open.location_id,
        lat: null,
        lng: null,
        awaitingGps: true,
      });
      if (punch.status === "delivered" && punch.deliveredEntry) {
        clearIntent(open.id);
        await handlePunchDelivered(punch, punch.deliveredEntry);
      } else {
        clockedOutEntryIdRef.current = open.id;
        setProofEntry(open);
        getPosition()
          .then((pos) => { void outbox.attachGps(punch.id, pos); })
          .catch(() => {});
      }
    } catch (e) {
      alert("Clock-out could not be saved on this phone: " + e.message);
    }
    setBusy(false);
  }

  async function finalizeProofUpload(entryId) {
    // A proof upload can finish after an online clock-out attempt was blocked.
    // Once every required item is verified, reuse the original durable intent;
    // never replace its tap time with the upload/retry time.
    const intent = intentFor(entryId);
    if (intent && clockedOutEntryIdRef.current !== entryId) {
      if (proofRef.current?.hasPendingUploads() || proofRef.current?.hasUnsavedRecording?.()) {
        setProofNotice("Clock-out attempt saved. One or more recordings or photos are still uploading.");
        return;
      }
      await clockOut();
      return;
    }
    // A video may upload before the worker clocks out. Do not mark the
    // timesheet finished just because one proof file was saved.
    if (clockedOutEntryIdRef.current !== entryId) return;
    // Video/photo can finish AFTER clock-out. Never mark the proof complete
    // while another recorded item still needs uploading or retrying.
    if (proofRef.current?.hasPendingUploads() || proofRef.current?.hasUnsavedRecording?.()) {
      setProofNotice("Clock-out saved. One or more recordings or photos are still uploading.");
      return;
    }
    try {
      const result = await api("/api/time/clock-out/complete", {
        companyId: company.id,
        entryId,
      });
      if (result?.ok) {
        const confirmed = proofRef.current?.hasVerifiedVideo?.();
        setProofEntry(null);
        setProofNotice(confirmed
          ? "Clock-out saved. Walkthrough video uploaded and verified."
          : "Clock-out saved. No walkthrough video was saved for this shift.");
      }
    } catch (err) {
      setProofNotice(`Clock-out saved, but shift proof still needs attention: ${err.message}`);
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

  // This member's own punches, as the outbox currently knows them.
  const myPunches = punchState.records.filter(
    (r) => r.companyId === company?.id && r.memberId === member?.id
  );
  const activePunches = myPunches.filter((r) => r.status === "queued" || r.status === "sending");
  const blockedPunches = myPunches.filter((r) => r.status === "blocked");
  const outPunchPending = open
    ? activePunches.some((r) => r.type === "out" && r.entryId === open.id)
    : false;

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

      {vaultCount > 0 && (
        <p role="status" style={{ fontWeight: 700, padding: 12, border: "2px solid #d9a400", background: "#fff7e0", borderRadius: 8 }}>
          📴 {vaultCount} proof item{vaultCount === 1 ? "" : "s"} saved on this phone, waiting to upload. They send themselves when the shift's proof section opens with signal.
        </p>
      )}

      {offlineMode && (
        <p role="status" style={{ fontWeight: 800, padding: 12, border: "2px solid #b3261e", background: "#fdecea", borderRadius: 8 }}>
          📴 No connection — you are working offline. Clock in and out as usual: every punch is saved on this phone with its time and location, and sends itself when you are back in signal.
        </p>
      )}

      <section className="panel" style={{ padding: 24, margin: "18px 0", textAlign: "center" }}>
        {open ? (
          <div>
            <p style={{ fontWeight: 800, fontSize: "1.1rem" }}>
              {open.local ? "Saved on this phone — awaiting authorization/synchronization. " : ""}🟢 You're clocked in{open.locations ? ` at ${open.locations.name}` : ""} since{" "}
              {new Date(open.clock_in).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true })}
              {open.clock_in_role ? ` (${open.clock_in_role === "manager" ? "Manager" : "Cleaner"})` : ""}
            </p>
            {elapsedNow !== null && <p>Elapsed time: {Math.max(0,Math.floor((elapsedNow-Date.parse(open.clock_in))/3600000))}h {Math.max(0,Math.floor((elapsedNow-Date.parse(open.clock_in))/60000)) % 60}m {Math.max(0,Math.floor((elapsedNow-Date.parse(open.clock_in))/1000)) % 60}s</p>}
            <button onClick={clockOut} disabled={busy || outPunchPending} style={{ ...bigButton, background: "#28704a" }}>
              {busy ? "Working…" : outPunchPending ? "Clock-out saved ✓" : "Clock out"}
            </button>
          </div>
        ) : (
          <div>
            {lastShiftLength && (
              <p style={{ fontWeight: 800, fontSize: "1.1rem", color: "var(--brand-deep)" }}>
                ✅ Clocked out — that shift took {lastShiftLength}.
              </p>
            )}
            <select value={locationId} onChange={(e) => setLocationId(e.target.value)}
              disabled={shiftLoading || !!shiftError || !myShifts.length}
              style={{ ...input, maxWidth: 420, marginBottom: 14 }}>
              <option value="">Choose your scheduled work location…</option>
              {locations.filter((l) => myShifts.some((sh) => sh.location_id === l.id))
                .map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
            {shiftLoading && <p role="status">Checking your assigned shifts…</p>}
            {shiftError && <p role="alert" style={{ color: "var(--danger)" }}>{shiftError}</p>}
            {!shiftLoading && !shiftError && myShifts.length === 0 && (
              <p role="status" style={{ fontWeight: 700 }}>
                {shiftNotice || "No shift assigned to your account today. Clock-in is unavailable. Another employee's shifts do not count."}
              </p>
            )}
            <button type="button" onClick={() => void load()} disabled={busy || shiftLoading}
              style={{ marginBottom: 12 }}>↻ Refresh my shifts</button>
            {(() => {
              const sel = locations.find((l) => l.id === locationId);
              const fenced = geoEnforced && sel && sel.lat != null && sel.lng != null && sel.require_geofence !== false;
              return fenced ? (
                <p style={{ color: "var(--brand-deep)", fontSize: "0.88rem", fontWeight: 700, margin: "0 0 10px" }}>
                  📍 Geofence active — you must be within {parseInt(sel.geofence_radius_m, 10) || 100}m of {sel.name} to clock in.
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
            <button onClick={clockIn} disabled={busy || shiftLoading || !!shiftError || !locationId || !myShifts.some((s) => s.location_id === locationId)} style={bigButton}>
              {busy ? "Working…" : "Clock in"}
            </button>
            <p style={{ color: "var(--muted)", fontSize: "0.88rem", marginTop: 10 }}>
              Your phone's location is saved with each clock-in and clock-out.
            </p>
          </div>
        )}
      </section>

      {activePunches.map((r) => (
        <p key={r.id} role="status" style={{ fontWeight: 700, padding: 12, border: "1px solid #e0a458", background: "#fff4e5", borderRadius: 8 }}>
          {r.status === "sending"
            ? (r.type === "out" ? "Sending your clock-out…" : "Sending your clock-in…")
            : (r.type === "out"
              ? "🕓 Clock-out saved on this phone — will send when you have signal. You can leave this screen; it will keep trying."
              : "🕓 Clock-in saved on this phone — will send when you have signal. You can leave this screen; it will keep trying.")}
        </p>
      ))}

      {blockedPunches.map((r) => (
        <p key={r.id} role="alert" style={{ fontWeight: 700, padding: 12, border: "1px solid #b3261e", background: "#fdecea", borderRadius: 8 }}>
          ⚠ Your {r.type === "out" ? "clock-out" : "clock-in"} could not be sent: {r.blockedReason}{" "}
          It is still saved on this phone — please show this to your manager.{" "}
          Original timestamp: {r.tappedAt}. Punch ID: {r.id}. Entry ID: {r.entryId || r.id}.{" "}
          {r.lastTimestampReview && <span>Review reason: {r.lastTimestampReview.code}. Server timestamp: {r.lastTimestampReview.serverTimestamp}. Difference: {r.lastTimestampReview.clockDifferenceMs} ms. </span>}
          <button type="button" onClick={() => void outboxRef.current?.retryBlocked(r.id)}
            style={{ fontWeight: 700, borderRadius: 999, padding: "4px 12px", cursor: "pointer" }}>
            Try again
          </button>
        </p>
      ))}

      {proofNotice && <p role="status" style={{ fontWeight: 700, padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>{proofNotice}</p>}

      {evidenceEntry && (
        <section id="end-shift-proof" className="panel" style={{ padding: 20, margin: "18px 0", scrollMarginTop: 90 }}>
          <h3 style={{ margin: "0 0 4px" }}>📋 End of shift</h3>
          <p style={{ color: "var(--muted)", fontSize: "0.88rem", margin: "0 0 14px" }}>
            Online: complete and upload required proof here before clocking out.
            Offline: save your finishing time, then upload the required proof after reconnecting.
            {(proofRequired(company, "walkthrough") || proofRequired(company, "book")) &&
              " Your company and location settings determine which proof is required."}
          </p>
          <EndShiftProof
            key={JSON.stringify([company.id, member.id, evidenceEntry.id])}
            ref={proofRef}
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
            hasExistingVideoOverride={(overridesByEntry[evidenceEntry.id] || []).some((o) => o.proof_kind === "walkthrough" && typeof o.reason === "string" && o.reason.trim())}
            hasExistingBookOverride={(overridesByEntry[evidenceEntry.id] || []).some((o) => o.proof_kind === "book" && typeof o.reason === "string" && o.reason.trim())}
          />
        </section>
      )}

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
              {isManager && timestampReviews.filter(review => review.entry_id === e.id).map(review => (
                <details key={review.id}>
                  <summary>Clock-out timestamp review — {new Date(review.reviewed_at).toLocaleString()}</summary>
                  <p>Original device timestamp: {review.original_device_timestamp}. Approved finish: {review.approved_clock_out}.</p>
                  <p>Reviewer: {review.actor_member_id}. Reason: {review.reason}. Punch ID: {review.punch_id}.</p>
                </details>
              ))}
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
