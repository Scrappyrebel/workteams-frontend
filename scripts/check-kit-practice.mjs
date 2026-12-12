import assert from "node:assert/strict";
import {
  cases,
  choices,
  findKits,
  rotation,
  kitNotes,
} from "../lib/kit-practice.mjs";
import {
  janitorialPlanningKits as kits,
  label,
} from "../lib/janitorialPlanningKits.mjs";
assert.deepEqual(Object.keys(cases), Object.keys(kits));
for (const [key, lines] of Object.entries(cases)) {
  assert.equal(lines.length, 4);
  for (const line of lines) {
    assert.equal(line.split("|").length, 2);
    for (const es of [false, true]) assert.ok(label(line, es).length > 20);
  }
  assert.notEqual(lines[1], lines[2]);
  assert.deepEqual([...choices(key)].sort(), [1, 2]);
  assert.ok(findKits(label(kits[key].label, true)).includes(key));
}
assert.equal(new Set(Object.keys(cases).map((k) => choices(k)[0])).size, 2);
assert.ok(findKits("dispensador BANO").includes("restrooms"));
assert.ok(findKits("glass exterior").includes("interior glass"));
assert.deepEqual(findKits("zzzmissing"), []);
assert.equal(rotation(["6", "3", "2", "5"]), 15);
assert.equal(rotation(["6", "3", "2", "21"]), 0);
for (const v of ["", "-1", "1.5", "1e3", "1000000", "0"])
  assert.equal(rotation(["1", v, "0", "0"]), null);
const a = { note: "Supplier A", item: "cloths", counts: ["6", "3", "2", "5"] };
assert.match(
  kitNotes(a, (s) => label(s, true)).join(" "),
  /adicionales necesarias — 15/,
);
assert.doesNotMatch(
  kitNotes({}, (s) => label(s, false)).join(" "),
  /Supplier A/,
);
assert.match(
  kitNotes({ ...a, item: "" }, (s) => label(s, false)).join(" "),
  /Incomplete/,
);
console.log(
  "15 bilingual site exercises, search, per-kit quantity plans and summaries passed.",
);
