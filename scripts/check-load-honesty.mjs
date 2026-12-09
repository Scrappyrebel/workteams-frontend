import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");

// Load honesty + label pass (audit findings W5, W10, W19, W20,
// W22, W23 — Candy, 2026-11-30). Standing rule behind W20/W23: a
// failed load must say so on the page — never a silent empty or
// zero state, and a failed write must never look saved. These
// pins keep the honest states, the category fallback, and the
// corrected labels from regressing. Existing pages' wording and
// behavior are otherwise unchanged: every true-empty string
// below is still present and still renders for a real empty.

const MESSAGES = "app/app/[companyId]/messages/page.js";
const EMERGENCY = "app/app/[companyId]/emergency/page.js";
const TRAINING = "app/app/[companyId]/training/page.js";
const APPROVALS = "app/app/[companyId]/training/approvals/page.js";
const DASHBOARD = "app/app/[companyId]/page.js";
const SETTINGS_LIB = "lib/settings-summary.js";
const SUPPLIES = "app/app/[companyId]/supplies/page.js";

test("W20 messages: a failed read is named, never a false empty chat", () => {
  const page = read(MESSAGES);
  assert.ok(page.includes("setLoadError(true)"), "messages load records failures");
  assert.ok(page.includes("Couldn’t load messages"), "messages failure is named on the page");
  assert.ok(page.includes("messages.length === 0 && !loadError"), "the empty state is gated behind a successful load");
  assert.ok(page.includes("No messages yet — say hello to the crew. 👋"), "the true-empty wording is unchanged");
});

test("W20 emergency: a failed read is named, never a false empty log", () => {
  const page = read(EMERGENCY);
  assert.ok(page.includes("setLoadError(true)"), "emergency load records failures");
  assert.ok(page.includes("Couldn’t load alerts"), "emergency failure is named on the page");
  assert.ok(page.includes("alerts.length === 0 && !loadError"), "the empty state is gated behind a successful load");
  assert.ok(page.includes("No alerts. Hopefully it stays that way."), "the true-empty wording is unchanged");
});

test("W22+W23 training center: every loaded category renders; failures are named", () => {
  const page = read(TRAINING);
  assert.ok(page.includes("groupCoursesByCategory(visibleCourses, CATEGORY_LABELS)"), "unknown categories get a readable heading, not invisibility");
  assert.ok(page.includes("setLoadError(true)"), "training load records failures");
  assert.ok(page.includes("Couldn’t load courses"), "training failure is named on the page");
  assert.ok(page.includes("courses.length === 0 && !loadError"), "the empty state is gated behind a successful load");
  assert.ok(page.includes("No courses yet — check back soon."), "the true-empty wording is unchanged");
});

test("W23 approvals: load failures named; decide() checks every write", () => {
  const page = read(APPROVALS);
  assert.ok(page.includes('setReadState("error")'), "approvals load records failures");
  assert.ok(page.includes("Couldn’t load approvals"), "approvals failure is named on the page");
  assert.ok(page.includes("pending.length === 0 && readState===\"ready\""), "the empty state is gated behind a successful load");
  assert.ok(page.includes("const must = (res, what)"), "decide() routes its writes through the error check");
  assert.ok(page.includes("Could not finish this decision."), "a failed decision tells the manager");
  assert.ok(page.includes("Nothing waiting for review."), "the true-empty wording is unchanged");
});

test("W5 dashboard: the Schedule caption matches the Monday–Sunday week", () => {
  const page = read(DASHBOARD);
  assert.ok(page.includes("Monday–Sunday calendar"), "caption corrected");
  assert.ok(!page.includes("Sunday–Saturday calendar"), "the wrong caption is gone");
});

test("W10 settings: a complimentary company shows the Pro Plus label", () => {
  const lib = read(SETTINGS_LIB);
  assert.ok(lib.includes('is_complimentary === true ? "Pro Plus"'), "planStanding applies the display rule");
});

test("W19 supplies: the default unit label singularizes at exactly 1", () => {
  const page = read(SUPPLIES);
  assert.ok(page.includes("function unitFor("), "the display helper exists");
  assert.ok(page.includes('unit === "units" ? "unit" : unit'), "only the exact default label singularizes");
  assert.ok(page.includes("unitFor(i.unit, i.quantity_on_hand)"), "item rows use the helper");
  assert.ok(page.includes("unitFor(scanItem.unit, scanItem.quantity_on_hand)"), "the scan view uses the helper");
});
