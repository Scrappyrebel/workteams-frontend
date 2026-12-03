export const MAX_TIER_PRICE = 100000;

// Database/API reads may contain nulls, blank strings, booleans or other
// malformed values. Only a real finite number or a nonblank numeric string
// is accepted; everything else is rejected before Number() conversion.
export function readTierPriceValue(value) {
  if (value === null || value === undefined || typeof value === "boolean") return null;
  if (typeof value !== "number" && typeof value !== "string") return null;
  const trimmed = typeof value === "string" ? value.trim() : null;
  if (trimmed === "") return null;
  if (trimmed !== null && !/^\d+(?:\.\d{1,2})?$/.test(trimmed)) return null;
  const numeric = typeof value === "number" ? value : Number(trimmed);
  if (!Number.isFinite(numeric) || numeric < 0 || numeric > MAX_TIER_PRICE) return null;
  if (numeric !== Math.round(numeric * 100) / 100) return null;
  return numeric;
}

export function buildTierPriceReadout(rows, tiers) {
  const prices = {};
  const fallbackTiers = [];
  for (const key of Object.keys(tiers)) prices[key] = tiers[key].examplePrice;
  for (const row of rows || []) {
    const tier = row?.tier;
    if (prices[tier] === undefined) continue;
    const value = readTierPriceValue(row?.price);
    if (value === null) {
      if (!fallbackTiers.includes(tier)) fallbackTiers.push(tier);
      continue;
    }
    prices[tier] = value;
  }
  for (const key of Object.keys(tiers)) {
    if (!(rows || []).some((row) => row?.tier === key && readTierPriceValue(row?.price) !== null)) {
      if (!fallbackTiers.includes(key)) fallbackTiers.push(key);
    }
  }
  return {
    prices,
    source: fallbackTiers.length === 0 ? "database" : "fallback",
    fallbackTiers,
  };
}
