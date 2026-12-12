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
  receiving: 6,
  linen: 13,
  liners: 3,
  periodic: 5,
  handoff: 7,
  invoice: 5000,
  allocation: 1400,
  rework: 60,
  proposal: 6,
  opening: 5,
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
for (const [id, values] of [
  ["receiving", [10, 1, 2, 0, 3]],
  ["receiving", [10, 1, 0, 0, 0]],
  ["liners", [2, 3, 0, 0]],
  ["periodic", [3, 2, 2]],
  ["handoff", [10, 9, 2]],
  ["invoice", [100, 80, 30]],
  ["allocation", [500, 0, 0]],
  ["allocation", [500, 5, 6]],
  ["proposal", [7, 3, 3, 3]],
  ["opening", [4, 2, 3]],
])
  assert.equal(calc(id, values), null);
assert.equal(calc("allocation", [1, 2, 1]), 1);
assert.equal(calc("receiving", [1, 3, 2, 0, 1]), 0);
assert.equal(calc("invoice", [900, 100, 800]), 0);
assert.equal(findTopics("facturas cliente")[0].id, "invoice");
assert.equal(findTopics("bolsas basura")[0].id, "liners");
assert.equal(findTopics("???").length, 0);
assert.equal(findTopics("how do I").length, 0);
assert.equal(findTopics("  ").length, topics.length);
console.log(
  "Bilingual field practice, searches, all worked answers and invalid totals passed.",
);
