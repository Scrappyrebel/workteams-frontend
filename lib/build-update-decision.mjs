// The build-update decision, kept pure so it can be tested exactly.
//
// The foreground build checker (components/BuildChecker.js) asks this
// one function what to do. A reload is allowed ONLY when every one of
// these holds:
//   * both builds are named and different (a two-build situation),
//   * the tab is in the foreground (never reload a hidden tab),
//   * the safe-update checkpoint is clear — no active shift, unsaved
//     draft, or pending upload has registered a block, and
//   * this tab has not already reloaded for that live build.
// Anything else is "wait" (a newer build exists but now is not a safe
// moment) or "none" (nothing to do).

export function buildStamp(commit, deploymentId) {
  if (!commit || commit === "unknown") return null;
  return deploymentId && deploymentId !== "unknown" ? commit + "@" + deploymentId : commit;
}

export function decideBuildUpdate({ bakedStamp, liveStamp, visible, checkpointClear, alreadyReloaded }) {
  if (!bakedStamp || !liveStamp) return "none";
  if (bakedStamp === liveStamp) return "none";
  if (alreadyReloaded) return "none";
  if (!visible) return "wait";
  if (!checkpointClear) return "wait";
  return "reload";
}
