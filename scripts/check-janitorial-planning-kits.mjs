import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { janitorialPlanningKits as kits, sharedEquipment, equipmentSummary, equipmentStatuses, equipmentStatusLabels, label } from "../lib/janitorialPlanningKits.mjs";
const required = ["cleaning","office and common areas","restrooms","break rooms","floors and entrances","periodic detail","schools and childcare","medical office","bank and secure offices","retail and public facilities","carpet extraction","hard floor specialty","move-in move-out","post-construction","interior glass"];
assert.deepEqual(Object.keys(kits), required);
assert.equal(equipmentStatuses.length,equipmentStatusLabels.length);
for(const [key, kit] of Object.entries(kits)){
  assert.ok(kit.equipment.length>=3,key);
  assert.ok(kit.supplies.length>=3,key);
  assert.ok(kit.review.length>=1,key);
  for(const line of [kit.label,...kit.equipment,...kit.supplies,...kit.review,...sharedEquipment,...equipmentStatusLabels]){
    assert.equal(line.split("|").length,2,key);
    assert.ok(label(line,false).trim() && label(line,true).trim(),key);
  }
  const equipment = kit.equipment.concat(sharedEquipment).map(pair=>label(pair,false));
  assert.equal(new Set(equipment).size,equipment.length,key);
  assert.equal(new Set(kit.supplies.map(pair=>label(pair,false))).size,kit.supplies.length,key);
  const en = equipmentSummary(key,{[equipment[0]]:"Missing"},false);
  const es = equipmentSummary(key,{[equipment[0]]:"Missing"},true);
  assert.ok(en[1].endsWith("Missing"),key);
  assert.ok(es[1].endsWith("Falta"),key);
  assert.ok(es[2].endsWith("Revisar"),key);
}
const a = {"Vacuum":"Bring"};
const b = {};
assert.ok(equipmentSummary("office and common areas",a,false).includes("Vacuum — Bring"));
assert.ok(equipmentSummary("schools and childcare",b,false).includes("Vacuum — Review"));
const ui=readFileSync("lib/PlanningWorksheet.js","utf8");
assert.ok(ui.includes("tools[kit]?.[name]"));
assert.ok(ui.includes("[kit]: { ...old[kit], [name]: e.target.value }"));
assert.ok(ui.includes("equipmentSummary(k, tools[k], es)"));
assert.ok(ui.includes("Planning only. Copy before leaving. Nothing here is saved, signed or sent."));
console.log("15 bilingual janitorial kits, equipment and supplies, preparation prompts, isolated kit selections and copyable summaries passed.");
