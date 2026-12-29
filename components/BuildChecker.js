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
  const isStorage = (url) => typeof url === "string" && (url.includes("/storage/v1/") || url.includes("tus"));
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
    let stop = false;

    async function check() {
      try {
        const res = await fetch("/version.json", { cache: "no-store" });
        if (!res.ok || stop) return;
        const live = await res.json();
        const liveStamp = buildStamp(live && live.gitCommit, live && live.deploymentId);
        const mark = "wt-build-reload:" + liveStamp;
        const action = decideBuildUpdate({
          bakedStamp: BAKED_STAMP,
          liveStamp,
          visible: document.visibilityState === "visible",
          checkpointClear: await checkpointClear(companyId),
          alreadyReloaded: Boolean(liveStamp && sessionStorage.getItem(mark)),
        });
        if (stop || action !== "reload") return;
        sessionStorage.setItem(mark, "1");
        window.location.reload();
      } catch (e) {
        // A failed check says nothing about the build — stay put and
        // let the next foreground return try again.
      }
    }

    function onForeground() {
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
