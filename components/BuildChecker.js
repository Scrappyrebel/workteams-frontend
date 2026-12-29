"use client";

import { useEffect } from "react";
import { buildStamp, decideBuildUpdate } from "../lib/build-update-decision.mjs";

// Automatic foreground build checker (Wendy's rule, 2026-12-27: a fix
// is not finished until it reaches the people already using the app).
// Strengthened on review (2026-12-29): a reload is NEVER forced over
// unconfirmed work.
//
// How it works:
// * The build this tab was loaded with is baked into the bundle as a
//   unique deployment stamp — git commit + deployment id — set in
//   next.config.mjs from the deployment's own values.
// * The checker asks /api/version (the app's version document, always
//   no-store) for the live stamp, on load and on every return to the
//   foreground.
// * The pure decision in lib/build-update-decision.mjs allows a
//   reload only when the tab is visible AND the safe-update
//   checkpoint is clear AND this tab has not already reloaded for
//   that live build. Otherwise it waits and re-asks at the next
//   foreground return — work in progress is never interrupted.
//
// The safe-update checkpoint: any part of the app with unconfirmed
// work — an active shift, an unsaved draft, a pending upload —
// registers a blocker for as long as that work is unconfirmed:
//
//   import { registerUpdateBlocker } from "./BuildChecker";
//   const unblock = registerUpdateBlocker(() => workIsUnconfirmed());
//   ...call unblock() when the work is confirmed or discarded.
//
// While any registered blocker reports unconfirmed work, the checker
// waits. Blockers are consulted fresh at every decision, so a reload
// happens only at a moment when every blocker is clear.

const blockers = new Set();

export function registerUpdateBlocker(fn) {
  blockers.add(fn);
  return () => blockers.delete(fn);
}

function checkpointClear() {
  for (const fn of blockers) {
    try {
      if (fn()) return false;
    } catch (e) {
      // A blocker that cannot answer is treated as blocking: when in
      // doubt, the update waits rather than risking unconfirmed work.
      return false;
    }
  }
  return true;
}

const BAKED_STAMP = buildStamp(
  process.env.NEXT_PUBLIC_BUILD_ID || "unknown",
  process.env.NEXT_PUBLIC_DEPLOYMENT_ID || "unknown"
);

export default function BuildChecker() {
  useEffect(() => {
    if (!BAKED_STAMP) return undefined;
    let stop = false;

    async function check() {
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok || stop) return;
        const live = await res.json();
        const liveStamp = buildStamp(live && live.gitCommit, live && live.deploymentId);
        const mark = "wt-build-reload:" + liveStamp;
        const action = decideBuildUpdate({
          bakedStamp: BAKED_STAMP,
          liveStamp,
          visible: document.visibilityState === "visible",
          checkpointClear: checkpointClear(),
          alreadyReloaded: Boolean(liveStamp && sessionStorage.getItem(mark)),
        });
        if (action !== "reload") return;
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
  }, []);

  return null;
}
