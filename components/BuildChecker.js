"use client";

import { useLayoutEffect } from "react";
import { supabase } from "../lib/supabase";
import {
  stampKnown, installCheckpointWatchers, queuedPunchBusy,
  storeBusy, serverOpenBusy, stampedDocumentMatches, decideUpdate,
} from "../lib/update-checkpoint.mjs";

const CHECK_INTERVAL_MS = 30000;
const DEFER_INTERVAL_MS = 2500;
function within(promise, ms, fallback) {
  let timer;
  return Promise.race([promise, new Promise(resolve => { timer = setTimeout(() => resolve(fallback), ms); })])
    .finally(() => clearTimeout(timer));
}
async function readUncached(url, accept) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { cache: "no-store", credentials: "same-origin", headers: { Accept: accept }, signal: controller.signal });
    if (!response.ok || !response.headers.get("cache-control")?.includes("no-store") || !response.headers.get("content-type")?.includes(accept)) return null;
    return accept === "application/json" ? await response.json() : await response.text();
  } finally { clearTimeout(timer); }
}

export default function BuildChecker({ build }) {
  useLayoutEffect(() => {
    if (!stampKnown(build)) return;
    const watcher = installCheckpointWatchers();
    let stopped = false, checking = false, deferred = false;
    let visibilitySerial = 0, timer;
    const visible = () => document.visibilityState === "visible" && navigator.onLine !== false;
    const markFor = stamp => "wt-safe-reload:" + stamp;

    async function checkpointBusy() {
      if (watcher.busy() || queuedPunchBusy(window.localStorage)) return true;
      const checks = await Promise.all([
        storeBusy(window.indexedDB,"workteams-punch-outbox","punches"),
        storeBusy(window.indexedDB,"workteams-media-vault","media"),
        within(serverOpenBusy(supabase(), window.location.pathname.startsWith("/app")),6000,true),
      ]);
      return checks.some(value => value !== false);
    }

    function schedule() {
      clearTimeout(timer);
      if (!stopped && visible()) timer = setTimeout(check,deferred ? DEFER_INTERVAL_MS : CHECK_INTERVAL_MS);
    }
    async function check() {
      if (stopped || checking || !visible()) return;
      checking = true;
      const visibilityAtStart = visibilitySerial;
      const pathAtStart = window.location.href;
      try {
        const version = await readUncached("/version.json?wt_check="+Date.now(),"application/json");
        const live = version?.build;
        if (!stampKnown(live) || live === build) { deferred = false; return; }
        deferred = true;
        // A stale document served after a reload must not loop. The same
        // session will not reload repeatedly for this target stamp.
        const tried = sessionStorage.getItem(markFor(live)) !== null;
        if (tried) { deferred = false; return; }
        if (await checkpointBusy()) return;
        // Confirm the actual current page is serving this exact stamped
        // HTML, not merely a newly updated API beside stale CDN HTML.
        const current = new URL(pathAtStart);
        current.hash = ""; current.searchParams.set("__wt_probe",live);
        const html = await readUncached(current.href,"text/html");
        if (!stampedDocumentMatches(html,live)) return;
        const beforeFinal = watcher.serial();
        // Fresh durable queue/vault/server reads immediately before the
        // reload. A foreground interruption, user input or work starting
        // during the probes vetoes it; no await after the synchronous gate.
        const busy = await checkpointBusy();
        const safe = !busy && !watcher.busy() && !queuedPunchBusy(window.localStorage) &&
          beforeFinal === watcher.serial() && pathAtStart === window.location.href &&
          visibilityAtStart === visibilitySerial;
        if (stopped || decideUpdate({baked:build,live,visible:visible(),safe,tried:sessionStorage.getItem(markFor(live))!==null}) !== "reload") return;
        sessionStorage.setItem(markFor(live),"1");
        window.location.reload(); // exact path/query/hash, no manual step
      } catch {
        // Network/auth/storage/receipt uncertainty is not authorization.
      } finally { checking = false; schedule(); }
    }
    function foreground() {
      if (!visible()) { visibilitySerial++; clearTimeout(timer); return; }
      void check();
    }
    window.addEventListener("focus",foreground);
    window.addEventListener("online",foreground);
    window.addEventListener("offline",foreground);
    window.addEventListener("pageshow",foreground);
    document.addEventListener("visibilitychange",foreground);
    void check();
    return () => {
      stopped = true; clearTimeout(timer);
      window.removeEventListener("focus",foreground);
      window.removeEventListener("online",foreground);
      window.removeEventListener("offline",foreground);
      window.removeEventListener("pageshow",foreground);
      document.removeEventListener("visibilitychange",foreground);
    };
  },[build]);
  return null;
}
