import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// The temp agency was explicitly authorized to open by Wendy on 2026-12-13.
// under construction, nobody can get into the module until she
// releases it after her own go-through. The Nov 21 tag alone was
// not off — the module underneath still worked. Three pins:
// * the switch itself stands at false;
// * the module's data loads are gated on the switch, so an off
//   agency loads nothing;
// * the render gate stands before BOTH the temp offers view and
//   the manager dashboard, so nobody reaches either while off.
// Temp Pay is a separate page and is deliberately NOT pinned
// here — what temps are owed on finished jobs stays reachable.
// When Wendy reopens the agency, flip the switch and revise
// these pins in the same pass (PIN REVISION).

const page = read("app/app/[companyId]/temp/page.js");

test("temp agency open: the owner-authorized switch stands at true", () => {
  assert.ok(page.includes("const TEMP_AGENCY_OPEN = true;"), "the owner-authorized agency switch is on");
});

test("temp agency open: board loading remains explicitly gated", () => {
  assert.ok(
    page.includes("if (j.isAgency && TEMP_AGENCY_OPEN) { loadAll(); loadConversions(); }"),
    "the board loads only when the agency is open"
  );
});

test("temp agency open: the closed-state fallback remains safe for rollback", () => {
  const wrapper = page.slice(page.indexOf("export default function TempDashboard()"), page.indexOf("function OpenTempDashboard()"));
  assert.ok(wrapper.includes("if (!TEMP_AGENCY_OPEN) {"), "hold is independent of company/agency identity");
  assert.ok(wrapper.includes("<TempAgencyConstructionNotice />"));
  assert.ok(wrapper.indexOf("<TempAgencyConstructionNotice />") < wrapper.indexOf("<OpenTempDashboard />"));
  for (const unsafe of ["useEffect", "supabase(", "fetch(", "isAgency", "TempOffersView", "enableTemp"])
    assert.ok(!wrapper.includes(unsafe), "closed wrapper does not access " + unsafe);
});

test("playbook local checks are separate for each company and member", async () => {
  const {runInNewContext} = await import("node:vm");
  const source = read("app/app/[companyId]/temp/Playbook.js");
  const body = source.slice(source.indexOf("function playbookKey"), source.indexOf("function useChecklist"));
  const key = runInNewContext(body+";playbookKey");
  const original = key("c1","m1","sales-step");
  assert.notEqual(original,key("c2","m1","sales-step"));
  assert.notEqual(original,key("c1","m2","sales-step"));
  assert.notEqual(original,key("c1","m1","other-step"));
  assert.equal(key("","m1","sales-step"),null);
  assert.equal(key("c1","","sales-step"),null);
  assert.ok(source.includes("if (key) localStorage.setItem"));
  assert.ok(source.includes("if (key) localStorage.removeItem"));
  assert.ok(source.includes("key={JSON.stringify([company.id, member.id, member.role])}"));
});

test("staffing playbook uses nationwide scope and preserves the screening review", () => {
  const source = read("app/app/[companyId]/temp/Playbook.js");
  assert.doesNotMatch(source,/Missouri|Lilly B's|\$15\.00\/hr/);
  assert.match(source,/Retain the required background-check step/);
  for(const lane of ["Cleaning / Janitorial","Office / Administrative","Manufacturing / Industrial","Hospitality / Events","General Labor"])
    assert.ok(source.includes(lane),lane);
  assert.match(source,/Work Location Review/);
  assert.match(source,/not authorization to operate equipment/);
});
