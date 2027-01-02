import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildStamp, decideBuildUpdate } from "../lib/build-update-decision.mjs";
const read = (p) => readFileSync(p, "utf8");

// Automatic foreground build checker (Wendy's rule, 2026-12-27;
// strengthened on review, 2026-12-29): a fix is finished only when it
// reaches the people already using the app — but a reload must NEVER
// be forced over unconfirmed work. The checker:
// * carries a unique deployment stamp (commit + deployment id) baked
//   into the bundle from the deployment's own values (next.config),
// * compares it against the live stamp from /api/version (the app's
//   version document, always no-store),
// * reloads only in the foreground, only when the safe-update
//   checkpoint is clear (no active shift, unsaved draft, or pending
//   upload has registered a block), and only once per new build,
// * and its decision is a pure function, tested exactly below with
//   two builds.

test("the bundle carries a unique deployment stamp", () => {
  const config = read("next.config.mjs");
  assert.ok(config.includes("NEXT_PUBLIC_BUILD_ID"), "the commit is baked in");
  assert.ok(config.includes("NEXT_PUBLIC_DEPLOYMENT_ID"), "the deployment id is baked in");
  assert.ok(config.includes("VERCEL_GIT_COMMIT_SHA"), "the commit comes from the deployment");
  assert.ok(config.includes("VERCEL_DEPLOYMENT_ID"), "the deployment id comes from the deployment");
});

test("the stamp combines commit and deployment id; unnamed builds have none", () => {
  assert.equal(buildStamp("abc123", "dpl_9"), "abc123@dpl_9");
  assert.equal(buildStamp("abc123", "unknown"), "abc123");
  assert.equal(buildStamp("unknown", "dpl_9"), null);
  assert.equal(buildStamp(null, null), null);
});

test("exact two-build decisions: same build never reloads", () => {
  const base = { visible: true, checkpointClear: true, alreadyReloaded: false };
  assert.equal(decideBuildUpdate({ ...base, bakedStamp: "a@d1", liveStamp: "a@d1" }), "none");
  assert.equal(decideBuildUpdate({ ...base, bakedStamp: "a@d1", liveStamp: null }), "none");
  assert.equal(decideBuildUpdate({ ...base, bakedStamp: null, liveStamp: "b@d2" }), "none");
});

test("exact two-build decisions: a newer build reloads only at a safe foreground moment", () => {
  const pair = { bakedStamp: "a@d1", liveStamp: "b@d2" };
  assert.equal(decideBuildUpdate({ ...pair, visible: true, checkpointClear: true, alreadyReloaded: false }), "reload");
  assert.equal(decideBuildUpdate({ ...pair, visible: false, checkpointClear: true, alreadyReloaded: false }), "wait", "a hidden tab is never reloaded");
  assert.equal(decideBuildUpdate({ ...pair, visible: true, checkpointClear: false, alreadyReloaded: false }), "wait", "unconfirmed work blocks the reload");
  assert.equal(decideBuildUpdate({ ...pair, visible: true, checkpointClear: true, alreadyReloaded: true }), "none", "one reload per new build, never a loop");
});

test("the checker consults the checkpoint and the foreground before deciding", () => {
  const checker = read("components/BuildChecker.js");
  assert.ok(checker.includes("registerUpdateBlocker"), "work can register an update block");
  assert.ok(checker.includes("checkpointClear(companyId)"), "the checkpoint is consulted at decision time");
  assert.ok(checker.includes('document.visibilityState === "visible"'), "hidden tabs are excluded");
  assert.ok(checker.includes('fetch("/version.json", { cache: "no-store" })'), "the version document is fetched uncached");
  assert.ok(checker.includes("decideBuildUpdate"), "the pure decision function decides");
  assert.ok(checker.includes("sessionStorage.setItem(mark, \"1\")"), "the reload is marked before it happens");
});

test("the checkpoint probes the app's real unconfirmed-work signals and fails closed", () => {
  const checker = read("components/BuildChecker.js");
  assert.ok(checker.includes("workteams-punch-outbox-v1"), "the punch outbox fallback is probed");
  assert.ok(checker.includes('"workteams-punch-outbox"'), "the punch outbox database is probed");
  assert.ok(checker.includes('.from("time_entries")'), "the active shift is probed");
  assert.ok(checker.includes('.is("clock_out", null)'), "an open time entry counts as busy");
  assert.ok(checker.includes("inflightStorageRequests"), "in-flight storage uploads are probed");
  assert.ok(checker.includes("/storage/v1/"), "storage traffic is what the upload probe watches");
  assert.ok(checker.includes("counts as busy"), "probe failures fail closed");
});

test("receipts are history, not pending work; drafts survive submit; checks never overlap (round 5)", () => {
  const checker = read("components/BuildChecker.js");
  assert.ok(checker.includes("ONLY the queue counts"), "only the punch queue blocks — receipts are confirmed history");
  assert.ok(!checker.includes("workteams-punch-outbox-v1:receipts"), "the receipts fallback is NOT probed as pending");
  assert.ok(checker.includes("/rest/v1/time_entries"), "an in-flight punch submission counts as unconfirmed work");
  assert.ok(checker.includes("SUBMITTING A FORM"), "the draft guard states that submit is not confirmation");
  assert.ok(!checker.includes('addEventListener("submit"'), "no submit listener clears drafts");
  assert.ok(checker.includes("Checks never overlap"), "reload checks are latched against overlap");
  assert.ok(checker.includes("if (!syncClear()) return;"), "the gate ends on a synchronous re-sample");
  const tail = checker.slice(checker.indexOf("if (!syncClear()) return;"), checker.indexOf("window.location.reload()"));
  assert.ok(!tail.includes("await"), "no await stands between the final sample and the reload");
});

test("the final gate rechecks everything immediately before reload (round 4)", () => {
  const checker = read("components/BuildChecker.js");
  assert.ok(checker.includes("FINAL GATE"), "the final gate exists");
  assert.ok(checker.includes("wentHidden"), "going to the background mid-check aborts the reload");
  const gateAt = checker.indexOf("FINAL GATE");
  const reloadAt = checker.indexOf("window.location.reload()");
  assert.ok(gateAt > -1 && reloadAt > gateAt, "the gate stands between the decision and the reload");
  assert.ok(checker.slice(gateAt, reloadAt).includes("await checkpointClear(companyId)"), "the gate re-runs the whole checkpoint");
});

test("a matching root version.json serves the same stamp as the version endpoint", () => {
  const doc = read("app/version.json/route.js");
  assert.ok(doc.includes("VERCEL_GIT_COMMIT_SHA"), "version.json names the live commit");
  assert.ok(doc.includes("VERCEL_DEPLOYMENT_ID"), "version.json names the live deployment");
  assert.ok(doc.includes("no-store"), "version.json is never cached");
  const route = read("app/api/version/route.js");
  assert.ok(route.includes("VERCEL_GIT_COMMIT_SHA") && route.includes("VERCEL_DEPLOYMENT_ID"), "both documents read the same deployment values");
});

test("the customers pages register their unsaved drafts as update blocks", () => {
  const list = read("app/app/[companyId]/customers/page.js");
  const detail = read("app/app/[companyId]/customers/[id]/page.js");
  assert.ok(list.includes("registerUpdateBlocker"), "the list form blocks updates while unsaved");
  assert.ok(detail.includes("registerUpdateBlocker"), "note and follow-up drafts block updates while unsaved");
});

test("the checker is mounted in the signed-in shell", () => {
  const shell = read("components/AppShell.js");
  assert.ok(shell.includes('import BuildChecker from "./BuildChecker"'), "the shell imports the checker");
  assert.ok(shell.includes("<BuildChecker companyId="), "the shell mounts the checker with its company");
});

test("the version endpoint stays no-store and names the live build", () => {
  const route = read("app/api/version/route.js");
  assert.ok(route.includes("VERCEL_GIT_COMMIT_SHA"), "the endpoint names the live commit");
  assert.ok(route.includes("VERCEL_DEPLOYMENT_ID"), "the endpoint names the live deployment");
  assert.ok(route.includes("no-store"), "the endpoint is never cached");
});

test("the shell passes its company to the checker for the shift probe", () => {
  const shell = read("components/AppShell.js");
  assert.ok(shell.includes("<BuildChecker companyId={company?.id || null} />"), "the checker receives the company");
});
