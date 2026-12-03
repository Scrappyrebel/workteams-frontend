import assert from "node:assert/strict";
import { buildTierPriceReadout, readTierPriceValue } from "../lib/tier-price-read.mjs";

const accepted = [0, 45, 19.99, "45", " 45 ", "19.99"];
for (const value of accepted) {
  assert.equal(readTierPriceValue(value), Number(value), `accepted numeric value: ${String(value)}`);
}

for (const value of [null, undefined, "", "   ", true, false, {}, [], "NaN", "Infinity", "0x10", "1e3", "45abc", 19.999, "19.999", -1, 100001]) {
  assert.equal(readTierPriceValue(value), null, `rejected malformed value: ${String(value)}`);
}

const tiers = {
  starter: { examplePrice: 45 },
  plus: { examplePrice: 90 },
  pro: { examplePrice: 150 },
};
const verified = buildTierPriceReadout([
  { tier: "starter", price: 45 },
  { tier: "plus", price: "90" },
  { tier: "pro", price: 150 },
], tiers);
assert.deepEqual(verified.prices, { starter: 45, plus: 90, pro: 150 });
assert.equal(verified.source, "database");
assert.deepEqual(verified.fallbackTiers, []);

const partial = buildTierPriceReadout([
  { tier: "starter", price: null },
  { tier: "plus", price: true },
  { tier: "pro", price: 175 },
], tiers);
assert.deepEqual(partial.prices, { starter: 45, plus: 90, pro: 175 });
assert.equal(partial.source, "fallback");
assert.deepEqual(partial.fallbackTiers, ["starter", "plus"]);

console.log("tier-price malformed-value and fallback-source checks passed");
