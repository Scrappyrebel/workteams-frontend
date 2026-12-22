// Public pages + buying (Wendy, 2026-11-06, decided): the public
// pages are a real sales front door, and buying starts from the
// homepage / Plans / sign-up page. The WorkTeams landing was rebuilt
// to the owner's approved design on 2026-10-20; this check pins the
// pieces this pass added on top of it:
//
//   * Honesty: the landing's staffing section carries the temp
//     agency's under-construction status and the December 15 line,
//     matching the banner on the temp pages themselves (Wendy,
//     2026-11-21: the temp agency is NOT part of the Dec 15 launch).
//   * The buy path: each pricing card's button carries its tier to
//     signup (?tier=<key>); signup names the picked plan + price,
//     remembers the pick on the device, and the Plans page arms that
//     plan's subscribe button with a plain explanation — so a buyer
//     who chose on the homepage is one tap from checkout instead of
//     starting over.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("landing staffing section is honest about the temp agency's status", () => {
  const landing = read("components/LandingContent.js");
  const copy = read("lib/public-i18n.mjs");
  for (const needle of [
    "the temp agency is still being built and tested",
    "Temporary staffing remains closed",
    "available at a later date",
    "They are not available for use yet",
    "El servicio de personal temporal sigue cerrado",
  ]) assert.ok(copy.includes(needle), `staffing copy keeps: ${needle}`);
  assert.ok(landing.includes("s.constructionText"), "landing renders the closed message");
  assert.ok(!copy.includes("runs on this same app"), "staffing not sold as running");
});

test("pricing buttons carry the chosen tier to signup", () => {
  const landing = read("components/LandingContent.js");
  assert.ok(landing.includes("href={`/signup?tier=${key}`}"), "pricing link carries the tier");
});

test("signup names and remembers the picked tier", () => {
  const signup = read("app/signup/page.js");
  for (const needle of [
    'new URLSearchParams(window.location.search).get("tier")',
    'localStorage.setItem("workteams:chosen-tier", key)',
    "You picked <strong>{TIERS[pickedTier].name}</strong>",
    "Creating an account does not activate paid features",
  ]) {
    assert.ok(signup.includes(needle), `signup keeps: ${needle}`);
  }
});

test("plans page remembers the pick without pre-arming payment consent and clears it once subscribed", () => {
  const page = read("app/app/[companyId]/plans/page.js");
  for (const needle of [
    'localStorage.getItem("workteams:chosen-tier")',
    'localStorage.removeItem("workteams:chosen-tier")',
    "Never pre-arm the explicit paid-purchase confirmation.",
    "You picked <strong>{TIERS[homePick].name}</strong> on the home page",
  ]) {
    assert.ok(page.includes(needle), `plans keeps: ${needle}`);
  }
});

test("a remembered plan cannot automatically arm paid confirmation", () => {
  const page = read("app/app/[companyId]/plans/page.js");
  const pick = page.slice(page.indexOf('const key = localStorage.getItem'), page.indexOf('// eslint-disable-next-line react-hooks/exhaustive-deps'));
  assert.ok(!pick.includes("setConfirmKey"));
  assert.ok(page.includes("confirmPayment: true, confirmedAmountCents:"));
});
