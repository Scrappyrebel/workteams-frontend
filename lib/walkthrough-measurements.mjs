// Walkthrough measurement inputs. Optional blank dimensions are still null;
// an unmeasured area can still be saved with zero footage.
export function areaNumber(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!/^(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)$/.test(raw)) throw Error("Enter a valid nonnegative number.");
  const n = Number(raw.replace(/,/g, ""));
  if (!Number.isFinite(n) || n > Number.MAX_SAFE_INTEGER) throw Error("Number is too large.");
  return n;
}
function fixtureCount(value) {
  const n = areaNumber(value);
  if (n !== null && (!Number.isInteger(n) || n > 2147483647)) throw Error("Fixture counts must be whole numbers.");
  return n || null;
}
function computedFeet(length, width) {
  if (!length || !width) return 0;
  const scaled = length * width * 100;
  if (!Number.isSafeInteger(Math.round(scaled))) throw Error("Square footage is too large.");
  return Math.round(scaled) / 100;
}
export function measuredAreaPreview(length, width) {
  try {
    const l = areaNumber(length), w = areaNumber(width);
    return l && w ? String(computedFeet(l, w)) : "";
  } catch { return ""; }
}
export function useManualAreaOnEdit(area) {
  try {
    const l = areaNumber(area.length_ft), w = areaNumber(area.width_ft);
    return !l || !w || areaNumber(area.square_footage) !== computedFeet(l, w);
  } catch { return true; }
}
export function areaMeasurementPayload(form, manual, withFixtures) {
  const length = areaNumber(form.length_ft), width = areaNumber(form.width_ft);
  if (!manual && Boolean(length) !== Boolean(width)) throw Error("Enter both dimensions, or enter square footage directly.");
  const sqft = manual ? areaNumber(form.square_footage) ?? 0 : computedFeet(length, width);
  const result = { length_ft: length || null, width_ft: width || null, square_footage: sqft };
  if (withFixtures) {
    result.toilets_count = fixtureCount(form.toilets_count);
    result.urinals_count = fixtureCount(form.urinals_count);
    result.sinks_count = fixtureCount(form.sinks_count);
  }
  return result;
}
