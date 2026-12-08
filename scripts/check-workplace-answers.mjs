import assert from "node:assert/strict";
import { cases, findCases } from "../lib/workplace-answers.mjs";
assert.equal(cases.length, 35);
assert.equal(new Set(cases.map((r) => r[0])).size, cases.length);
for (const row of cases) {
  assert.equal(row.length, 6);
  for (const x of row) assert.ok(x.trim());
  for (const i of [2, 3]) {
    assert.ok(row[i].endsWith("?"));
    assert.ok(findCases(row[i]).includes(row));
    assert.ok(row[i + 2].length > 70);
  }
}
for (const [q, topic] of [
  ["clock-out time", "Time entries"],
  ["foto libro", "Communication Book"],
  ["nómina diferencias", "Payroll review"],
  ["temp pay", "Temp Pay"],
  ["dispensador repuestos", "Supplies"],
  ["video pending", "Shift videos"],
  ["customer document", "Client portal"],
]) {
  assert.ok(
    findCases(q).some((row) => row[0] === topic),
    q,
  );
}
assert.equal(findCases("").length, 35);
for (const q of ["???", "how do I", "qué es", "unrelatedxyz"])
  assert.equal(findCases(q).length, 0);
console.log("35 bilingual workplace cases and matching checks passed");
