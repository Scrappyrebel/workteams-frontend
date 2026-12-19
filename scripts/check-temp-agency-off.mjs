import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// The approved closed release must stop every staffing entry before accessing data.
// Temp Pay is intentionally outside the gate.

const page = read("app/app/[companyId]/temp/page.js");
const releaseMigration = read("supabase/114_temp_staffing_release_training_gates.sql");

test("staffing release is closed in the dashboard, public pages, and API", async () => {
  const { TEMP_AGENCY_OPEN } = await import("../lib/temp-agency-release.mjs");
  assert.equal(TEMP_AGENCY_OPEN, false);
  const layout = read("app/temp/layout.js");
  const middleware = read("middleware.js");
  for (const file of [page, layout, middleware]) {
    assert.match(file, /import \{ TEMP_AGENCY_OPEN \} from .*temp-agency-release\.mjs/);
  }
  assert.match(layout, /if \(!TEMP_AGENCY_OPEN\)[\s\S]*?<TempAgencyConstructionNotice \/>[\s\S]*?return children/);
  assert.match(middleware, /if \(!TEMP_AGENCY_OPEN \|\| process\.env\.TEMP_AGENCY_OPEN !== "true"\)/);
  assert.match(middleware, /matcher: \["\/api\/temp\/:path\*", "\/api\/portal\/temp\/:path\*"\]/);
  assert.doesNotMatch(read("app/app/[companyId]/temp-pay/page.js"), /temp-agency-release/);
});

test("temp agency closed: board loading remains explicitly gated", () => {
  assert.ok(
    page.includes("if (j.isAgency && TEMP_AGENCY_OPEN) { loadAll(); loadConversions(); }"),
    "the board loads only when the agency is open"
  );
});

test("saved company activation cannot reopen staffing after the global hold", () => {
  assert.match(releaseMigration, /alter column enabled set default false/);
  assert.match(releaseMigration, /update public\.temp_agency_config set enabled = false where enabled = true/);
  assert.ok(page.includes('.insert({ company_id: company.id, enabled: false })'));
  assert.ok(page.includes("Wendy's release approval is required before it can open."));
  assert.ok(!page.includes('.insert({ company_id: company.id, enabled: true })'));
});

test("temp agency closed: the closed-state fallback remains safe for rollback", () => {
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
