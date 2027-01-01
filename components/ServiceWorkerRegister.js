"use client";

import { useEffect } from "react";

// Registers the plain PWA service worker (public/sw.js) and checks for
// updates periodically. Restored 2026-12-11: the offline-startup probe
// and cold-clock scope check are gone with the cold clock itself — the
// worker now only caches static assets and delivers push alerts.
export default function ServiceWorkerRegister({ build = null }) {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let registration;
    let lastUpdate = 0;
    const update = () => {
      if (!registration || navigator.onLine === false || Date.now() - lastUpdate < 30000) return;
      lastUpdate = Date.now();
      registration.update().catch(() => {});
    };
    const resume = () => { if (document.visibilityState !== "hidden") update(); };
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    navigator.serviceWorker.register(build ? "/sw.js?wt-build=" + encodeURIComponent(build) : "/sw.js", { scope: "/", updateViaCache: "none" })
      .then((value) => { registration = value; update(); })
      .catch(() => { /* no worker: the app simply runs without one */ });
    const updateTimer = window.setInterval(update, 30 * 60 * 1000);
    return () => {
      window.clearInterval(updateTimer);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [build]);
  return null;
}
