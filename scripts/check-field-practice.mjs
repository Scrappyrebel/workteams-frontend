import assert from "node:assert/strict";
import { topics, calculate, findTopics } from "../lib/field-practice.mjs";
const answers = {
  stock: 3,
  survey: 525,
  bid: 360,
  quality: 2,
  equipment: 1,
  orders: 3,
  service: 5,
  documents: 5,
  training: 2,
  contract: 4,
};
assert.deepEqual(
  topics.map((t) => t.id),
  Object.keys(answers),
);
for (const t of topics) {
  for (const pair of [
    t.title,
    t.start,
    t.tools,
    t.check,
    t.unit,
    t.explain,
    t.prompt,
    ...t.fields,
  ]) {
    const parts = pair.split("|");
    assert.equal(parts.length, 2);
    assert.ok(parts.every((s) => s.trim()));
  }
  assert.equal(calculate(t, t.example), answers[t.id]);
  for (const bad of ["", " ", "-1", "1.1", "1e2", "1000000", "abc"])
    assert.equal(calculate(t, [bad, ...t.example.slice(1)]), null);
  assert.equal(calculate(t, []), null);
  for (const title of t.title.split("|"))
    assert.ok(findTopics(title).includes(t));
}
const calc = (id, x) =>
  calculate(
    topics.find((t) => t.id === id),
    x,
  );
assert.equal(calc("stock", [5, 2, 0, 0, 10]), 1);
assert.equal(calc("stock", [5, 2, 0, 99, 10]), 0);
assert.equal(calc("stock", [5, 2, 0, 0, 0]), null);
assert.equal(calc("equipment", [2, 2, 3]), null);
assert.equal(calc("survey", [4, 3, 13]), null);
assert.equal(calc("quality", [8, 6, 3]), null);
assert.equal(calc("training", [8, 6, 2]), 0);
assert.equal(calc("bid", [999999, 999999, 999999, 999999]), null);
assert.equal(findTopics("cuantas CAJAS")[0].id, "stock");
assert.equal(
  findTopics("revisión inspección").some((t) => t.id === "quality"),
  true,
);
assert.equal(findTopics("nonsense-xyz").length, 0);
console.log(
  "Bilingual field practice, searches, all worked answers and invalid totals passed.",
);
