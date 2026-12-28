import { readInspectionRelatedRows } from "./inspection-related-read.mjs";

const fields = "id, company_id, status, client_name, location_id, description, pricing_mode, hours, hourly_rate, square_footage, rate_per_sqft, frequency";
function finite(raw, positive = false) {
  if (raw === null || raw === undefined || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(String(raw).trim())) throw Error("Invalid bid pricing");
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || (positive && n <= 0) || n > Number.MAX_SAFE_INTEGER) throw Error("Invalid bid pricing");
  return n;
}
function bounded(total) {
  if (!Number.isFinite(total) || total > Number.MAX_SAFE_INTEGER / 100) throw Error("Invalid bid total");
  return total;
}
export async function readAcceptedBidPrefill(db, companyId, bidId) {
  const result = await db.from("bids").select(fields).eq("company_id", companyId)
    .eq("id", bidId).eq("status", "accepted").maybeSingle();
  const b = result.data;
  if (result.error || !b || b.id !== bidId || b.company_id !== companyId || b.status !== "accepted") throw Error("Accepted bid could not be verified");
  const mode = b.pricing_mode || "line_items";
  let perVisit;
  if (mode === "hourly") perVisit = bounded(finite(b.hours) * finite(b.hourly_rate));
  else if (mode === "sqft") perVisit = bounded(finite(b.square_footage) * finite(b.rate_per_sqft));
  else if (mode === "line_items") {
    const rows = await readInspectionRelatedRows(() => db.from("bid_items")
      .select("id, bid_id, quantity, unit_price", { count: "exact" })
      .eq("bid_id", bidId).order("id"), row => row.bid_id === bidId);
    perVisit = 0;
    for (const row of rows) perVisit = bounded(perVisit + finite(row.quantity, true) * finite(row.unit_price));
  } else throw Error("Invalid bid pricing mode");
  const visitsPerWeek = { weekly: 1, "2x-week": 2, "3x-week": 3, "5x-week": 5, biweekly: 0.5, monthly: 0.23 }[b.frequency] || "";
  return {
    bid_id: bidId, client_name: b.client_name || "", location_id: b.location_id || "",
    scope: b.description || "", price_per_visit: perVisit ? String(Math.round(perVisit * 100) / 100) : "",
    visits_per_week: visitsPerWeek === "" ? "" : String(visitsPerWeek),
  };
}
