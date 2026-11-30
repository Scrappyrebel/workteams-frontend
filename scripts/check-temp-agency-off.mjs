import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(p, "utf8");

// The temp agency is switched OFF (Wendy's ruling, 2026-11-30):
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

test("temp agency off: the switch stands at false", () => {
  assert.ok(page.includes("const TEMP_AGENCY_OPEN = false;"), "the agency switch is off");
});

test("temp agency off: no module data loads while off", () => {
  assert.ok(
    page.includes("if (j.isAgency && TEMP_AGENCY_OPEN) { loadAll(); loadConversions(); }"),
    "the board loads only when the agency is open"
  );
});

test("temp agency off: the notice is the whole page for everyone", () => {
  const gate = page.indexOf("if (isAgency && !TEMP_AGENCY_OPEN) {");
  assert.ok(gate !== -1, "the off gate exists");
  assert.ok(gate < page.indexOf("if (!isManager) {"), "the gate stands before the temp offers view");
  assert.ok(gate < page.indexOf("Agency dashboard"), "the gate stands before the manager dashboard");
  const gateBlock = page.slice(gate, gate + 700);
  assert.ok(gateBlock.includes("<TempAgencyConstructionNotice />"), "the gate renders the notice");
});
