// All advertised monthly prices must come from a complete, valid current read.
export function validatePublicPrices(rows) {
  if (!Array.isArray(rows)) return null;
  const expected = ["starter", "plus", "pro"];
  const prices = {};
  for (const row of rows) {
    if (!row || !expected.includes(row.tier)) continue;
    if (Object.prototype.hasOwnProperty.call(prices, row.tier)) return null;
    const raw = row.price;
    if (typeof raw !== "number" && (typeof raw !== "string" || !/^[0-9]+(?:\.[0-9]{1,2})?$/.test(raw.trim()))) return null;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0 || Math.abs(value * 100 - Math.round(value * 100)) > 1e-7) return null;
    prices[row.tier] = value;
  }
  return expected.every(key => Object.prototype.hasOwnProperty.call(prices, key)) ? prices : null;
}
