"use client";

import { useEffect } from "react";

// Automatic foreground build checker (Wendy's rule, 2026-12-27: a fix
// is not finished until it reaches the people already using the app —
// nobody should ever have to reinstall, manually refresh, or clear a
// cache to get an update).
//
// The build this tab was loaded with is baked into the bundle at
// build time (NEXT_PUBLIC_BUILD_ID, set in next.config.mjs from the
// deployment's git commit). Whenever the app comes back to the
// foreground, this asks the server — through /api/version, the
// monitoring endpoint, always no-store — what build is live now. If
// the server has moved on, the tab reloads ONCE for that build, so a
// phone left open on the app quietly lands on the current version.
// The sessionStorage mark stops a reload loop: one automatic reload
// per new build, never a spin. When either side cannot name its build
// (local development), the checker does nothing.

const BAKED_BUILD = process.env.NEXT_PUBLIC_BUILD_ID || "unknown";

export default function BuildChecker() {
  useEffect(() => {
    if (!BAKED_BUILD || BAKED_BUILD === "unknown") return undefined;
    let stop = false;

    async function check() {
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const live = await res.json();
        const liveBuild = live && live.gitCommit;
        if (!liveBuild || liveBuild === "unknown" || liveBuild === BAKED_BUILD) return;
        const mark = "wt-build-reload:" + liveBuild;
        if (sessionStorage.getItem(mark)) return;
        sessionStorage.setItem(mark, "1");
        window.location.reload();
      } catch (e) {
        // A failed check says nothing about the build — stay put and
        // let the next foreground return try again.
      }
    }

    function onVisible() {
      if (!stop && document.visibilityState === "visible") check();
    }

    check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      stop = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  return null;
}
