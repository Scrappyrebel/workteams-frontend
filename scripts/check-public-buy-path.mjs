// Commercial release is on hold. Verify the signed-out site does not sell
// staffing or start a new trial, while preserving account and billing routes
// used by existing users and any future authorized launch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("the public WorkTeams site explains the staffing and subscription holds", () => {
  const landing = read("components/LandingContent.js");
  const guides = read("components/WorkTeamsPublicGuide.js");
  assert.match(landing, /Temporary staffing is closed/);
  assert.match(landing, /not accepting staffing bookings or applications/);
  assert.match(guides, /not accepting staffing bookings or applications/);
  assert.match(landing, /New subscriptions are not being offered through this website/);
  for (const source of [landing, guides]) {
    assert.doesNotMatch(source, /["`']\/(?:temp\/(?:book|apply)|signup|api\/.*checkout)/i);
    assert.doesNotMatch(source, /December 15 launch|start (?:a |my )?(?:7-day )?free trial/i);
  }
  for (const route of ["/features", "/help", "/login", "/customer-login", "/terms", "/privacy"]) {
    assert.ok(landing.includes('"' + route + '"'), route);
  }
});

test("signup names and remembers the picked tier", () => {
  const signup = read("app/signup/page.js");
  for (const needle of [
    'new URLSearchParams(window.location.search).get("tier")',
    'localStorage.setItem("workteams:chosen-tier", key)',
    "You picked <strong>{TIERS[pickedTier].name}</strong>",
    "the Plans page will",
  ]) {
    assert.ok(signup.includes(needle), `signup keeps: ${needle}`);
  }
});

test("plans page arms the remembered pick and clears it once subscribed", () => {
  const page = read("app/app/[companyId]/plans/page.js");
  for (const needle of [
    'localStorage.getItem("workteams:chosen-tier")',
    'localStorage.removeItem("workteams:chosen-tier")',
    "setConfirmKey(key)",
    "You picked <strong>{TIERS[homePick].name}</strong> on the home page",
  ]) {
    assert.ok(page.includes(needle), `plans keeps: ${needle}`);
  }
});
