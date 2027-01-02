"use client";

import { useEffect } from "react";
import { buildStamp, decideBuildUpdate } from "../lib/build-update-decision.mjs";
import { supabase } from "../lib/supabase";

// Automatic foreground build checker (Wendy's rule, 2026-12-27: a fix
// is not finished until it reaches the people already using the app).
// Strengthened on review (2026-12-29, rounds 2–3): a reload is NEVER
// forced over unconfirmed work, and clearance is never assumed.
//
// The checker compares the deployment stamp baked into this bundle
// (commit + deployment id, set in next.config.mjs) against the live
// stamp in /version.json — the app's version document, generated from
// the same deployment values as /api/version, always no-store. The
// pure decision in lib/build-update-decision.mjs allows a reload only
// when the tab is visible, the tab has not already reloaded for that
// build, and the SAFE-UPDATE CHECKPOINT is clear.
//
// The checkpoint is a set of probes, and it FAILS CLOSED: a probe
// that cannot answer counts as busy, never as clear. Clearance comes
// from the probes — an empty blocker registry can no longer read as
// "clear", because blockers are only one veto among them:
//   1. Active shift — the signed-in member has an open time entry in
//      this company (read from the server at decision time).
//   2. Punch outbox — the offline punch queue (IndexedDB
//      "workteams-punch-outbox", localStorage fallback
//      "workteams-punch-outbox-v1") still holds unconfirmed punches.
//   3. Pending uploads — any in-flight request to the storage
//      endpoints (proof/video uploads travel there) keeps the tab
//      put; the checker counts them itself.
//   4. Registered blockers — any part of the app with unsaved work
//      registers one (the customers pages register their drafts):
//
//        import { registerUpdateBlocker } from "./BuildChecker";
//        const unblock = registerUpdateBlocker(() => workIsUnconfirmed());
//
//      A blocker that throws counts as blocking.

const blockers = new Set();

export function registerUpdateBlocker(fn) {
  blockers.add(fn);
  return () => blockers.delete(fn);
}

let inflightStorageRequests = 0;
let networkProbeInstalled = false;

function installNetworkProbe() {
  if (networkProbeInstalled || typeof window === "undefined") return;
  networkProbeInstalled = true;
  const isStorage = (url) => typeof url === "string" && (url.includes("/storage/v1/") || url.includes("tus") || url.includes("/rest/v1/time_entries"));
  const origFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const url = typeof args[0] === "string" ? args[0] : args[0] && args[0].url;
    if (!isStorage(url)) return origFetch(...args);
    inflightStorageRequests += 1;
    try {
      return await origFetch(...args);
    } finally {
      inflightStorageRequests -= 1;
    }
  };
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__wtStorage = isStorage(url);
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__wtStorage) {
      inflightStorageRequests += 1;
      this.addEventListener("loadend", () => { inflightStorageRequests -= 1; }, { once: true });
    }
    return origSend.apply(this, args);
  };
}

async function punchOutboxBusy() {
  // ONLY the queue counts. The receipts store is history — confirmed
  // punches kept for the record — and must never block an update;
  // treating receipts as pending would wedge updates forever. The
  // direct-punch flow's genuinely unconfirmed work is covered by the
  // in-flight request probe (its POST) and the active-shift read.
  try {
    const raw = window.localStorage.getItem("workteams-punch-outbox-v1");
    if (raw) {
      const rows = JSON.parse(raw);
      if (Array.isArray(rows) && rows.length > 0) return true;
    }
  } catch (e) {
    return true; // unreadable storage is not clearance
  }
  try {
    const count = await new Promise((resolve, reject) => {
      const open = window.indexedDB.open("workteams-punch-outbox");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains("punches")) { resolve(0); return; }
        const req = db.transaction("punches", "readonly").objectStore("punches").count();
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      };
    });
    return count > 0;
  } catch (e) {
    return true; // an unanswerable probe counts as busy
  }
}

// Generic unsaved-draft guard: any text a person has typed into a
// field and not yet saved blocks the reload — on every page, not just
// the ones that register a blocker. A field counts from the moment
// its value differs from what it held when focused until it is
// restored to that value or removed from the page. SUBMITTING A FORM
// DOES NOT CLEAR A FIELD: a submit only starts the save, and the
// draft is not safe until the save is confirmed — the app confirms
// by navigating, re-rendering the field away, or restoring it.
// Search boxes never count (nobody saves a search). Pages can also
// mark a field data-update-safe.
const dirtyFields = new Set();
let draftGuardInstalled = false;

function installDraftGuard() {
  if (draftGuardInstalled || typeof document === "undefined") return;
  draftGuardInstalled = true;
  const skip = (el) =>
    !el || !("value" in el) || el.type === "search" || el.getAttribute("role") === "searchbox" ||
    (el.closest && el.closest("[data-update-safe]"));
  document.addEventListener("focusin", (e) => {
    if (skip(e.target)) return;
    if (e.target.__wtInitial === undefined) e.target.__wtInitial = e.target.value;
  }, true);
  document.addEventListener("input", (e) => {
    if (skip(e.target)) return;
    if (e.target.__wtInitial === undefined) e.target.__wtInitial = "";
    if (e.target.value !== e.target.__wtInitial) dirtyFields.add(e.target);
    else dirtyFields.delete(e.target);
  }, true);
  // No submit listener: submitting is not confirmation (see above).
}

function draftsBusy() {
  for (const el of dirtyFields) {
    if (!el.isConnected) { dirtyFields.delete(el); continue; }
    return true;
  }
  return false;
}

async function activeShiftBusy(companyId) {
  if (!companyId) return false; // no company in view — no shift to protect
  try {
    const { data: auth } = await supabase().auth.getUser();
    const userId = auth && auth.user && auth.user.id;
    if (!userId) return true; // unknown member = not clear
    const { data, error } = await supabase()
      .from("time_entries")
      .select("id")
      .eq("company_id", companyId)
      .eq("user_id", userId)
      .is("clock_out", null)
      .limit(1);
    if (error) return true;
    return (data || []).length > 0;
  } catch (e) {
    return true;
  }
}

async function checkpointClear(companyId) {
  for (const fn of blockers) {
    try {
      if (fn()) return false;
    } catch (e) {
      return false;
    }
  }
  if (draftsBusy()) return false;
  if (inflightStorageRequests > 0) return false;
  if (await punchOutboxBusy()) return false;
  if (await activeShiftBusy(companyId)) return false;
  return true;
}

const BAKED_STAMP = buildStamp(
  process.env.NEXT_PUBLIC_BUILD_ID || "unknown",
  process.env.NEXT_PUBLIC_DEPLOYMENT_ID || "unknown"
);

export default function BuildChecker({ companyId = null }) {
  useEffect(() => {
    if (!BAKED_STAMP) return undefined;
    installNetworkProbe();
    installDraftGuard();
    let stop = false;
    let wentHidden = false;
    let checking = false;

    // The synchronous half of the checkpoint — everything that can
    // be sampled without waiting. The final gate ends on this, with
    // NO await between it and the reload call, so nothing can change
    // in between.
    function syncClear() {
      for (const fn of blockers) {
        try {
          if (fn()) return false;
        } catch (e) {
          return false;
        }
      }
      if (draftsBusy()) return false;
      if (inflightStorageRequests > 0) return false;
      return true;
    }

    async function check() {
      // Checks never overlap: a second trigger while one is running
      // is covered by the running check.
      if (checking || stop) return;
      checking = true;
      try {
        wentHidden = false;
        const res = await fetch("/version.json", { cache: "no-store" });
        if (!res.ok || stop) return;
        const live = await res.json();
        const liveStamp = buildStamp(live && live.gitCommit, live && live.deploymentId);
        const mark = "wt-build-reload:" + liveStamp;
        const clear = await checkpointClear(companyId);
        // Visibility is sampled AFTER the probes, not before: the
        // world can change while a read is pending.
        const action = decideBuildUpdate({
          bakedStamp: BAKED_STAMP,
          liveStamp,
          visible: document.visibilityState === "visible",
          checkpointClear: clear,
          alreadyReloaded: Boolean(liveStamp && sessionStorage.getItem(mark)),
        });
        if (stop || action !== "reload") return;
        // FINAL GATE — the decision above is already old news. Work
        // can start, and the tab can go to the background, in the
        // time the probes took. Immediately before reloading: the
        // tab must still be in front, it must not have gone to the
        // background at any point during this check, and the whole
        // checkpoint must still be clear — ending on the synchronous
        // half with no await between the last sample and the reload.
        // If anything changed, the update simply waits for the next
        // foreground return — nothing is lost by waiting.
        if (wentHidden || document.visibilityState !== "visible") return;
        if (!(await checkpointClear(companyId))) return;
        if (stop || wentHidden || document.visibilityState !== "visible") return;
        if (!syncClear()) return;
        sessionStorage.setItem(mark, "1");
        window.location.reload();
      } catch (e) {
        // A failed check says nothing about the build — stay put and
        // let the next foreground return try again.
      } finally {
        checking = false;
      }
    }

    function onForeground() {
      if (document.visibilityState === "hidden") { wentHidden = true; return; }
      if (!stop && document.visibilityState === "visible") check();
    }

    check();
    document.addEventListener("visibilitychange", onForeground);
    window.addEventListener("focus", onForeground);
    return () => {
      stop = true;
      document.removeEventListener("visibilitychange", onForeground);
      window.removeEventListener("focus", onForeground);
    };
  }, [companyId]);

  return null;
}
