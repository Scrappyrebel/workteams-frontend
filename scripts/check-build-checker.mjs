import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// Automatic foreground build checker (Wendy's rule, 2026-12-27; review
// correction, 2026-12-29): a fix is finished only when it reaches the
// people already using the app. WorkTeams had a server version
// endpoint (/api/version, built for the monitoring hub) but nothing
// in the app ever compared against it. The checker:
// * reads the build baked into the bundle (NEXT_PUBLIC_BUILD_ID,
//   set from the deployment's git commit in next.config.mjs),
// * asks /api/version (no-store) on load and on every return to the
//   foreground,
// * reloads at most once per new build (sessionStorage mark), and
// * does nothing when either side cannot name its build.

test("the bundle carries its build id from the deployment commit", () => {
  const config = read("next.config.mjs");
  assert.ok(config.includes("NEXT_PUBLIC_BUILD_ID"), "the build id env is set");
  assert.ok(config.includes("VERCEL_GIT_COMMIT_SHA"), "it comes from the deployment commit");
});

test("the checker polls the version endpoint uncached, in the foreground only", () => {
  const checker = read("components/BuildChecker.js");
  assert.ok(checker.includes('fetch("/api/version", { cache: "no-store" })'), "version is fetched uncached");
  assert.ok(checker.includes("visibilitychange"), "it checks when the app returns to the foreground");
  assert.ok(checker.includes('document.visibilityState === "visible"'), "background tabs do not reload");
});

test("the checker reloads once per new build and never loops", () => {
  const checker = read("components/BuildChecker.js");
  assert.ok(checker.includes("sessionStorage.getItem(mark)"), "a build already reloaded for is skipped");
  assert.ok(checker.includes("sessionStorage.setItem(mark, \"1\")"), "the reload is marked before it happens");
  assert.ok(checker.includes("window.location.reload()"), "the reload is the plain foreground reload");
  assert.ok(checker.includes('BAKED_BUILD === "unknown"'), "an unnamed build never reloads");
});

test("the checker is mounted in the signed-in shell", () => {
  const shell = read("components/AppShell.js");
  assert.ok(shell.includes('import BuildChecker from "./BuildChecker"'), "the shell imports the checker");
  assert.ok(shell.includes("<BuildChecker />"), "the shell mounts the checker");
});

test("the version endpoint stays no-store and names the live commit", () => {
  const route = read("app/api/version/route.js");
  assert.ok(route.includes("VERCEL_GIT_COMMIT_SHA"), "the endpoint names the live commit");
  assert.ok(route.includes("no-store"), "the endpoint is never cached");
});
