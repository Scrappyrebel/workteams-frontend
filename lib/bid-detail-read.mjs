// Internal bid detail: a complete read is required before displaying totals
// or using a stored approval token. No price formulas or writes here.
async function allRows(query, label) {
  const rows = [], ids = new Set();
  let count = null;
  do {
    const r = await query().range(rows.length, rows.length + 249);
    if (r.error || !Array.isArray(r.data) || !Number.isInteger(r.count) || r.count < 0 ||
        (count !== null && r.count !== count)) throw new Error(label + " could not be loaded completely");
    count = r.count;
    if (!r.data.length && rows.length < count) throw new Error(label + " could not be loaded completely");
    for (const row of r.data) {
      if (!row.id || ids.has(row.id)) throw new Error(label + " returned inconsistent records");
      ids.add(row.id);
      rows.push(row);
    }
    if (rows.length > count) throw new Error(label + " returned inconsistent records");
  } while(rows.length < count);
  return rows;
}
export async function readBidDetail(sb, companyId, bidId) {
  const r = await sb.from("bids").select("*, locations(name, address, rate_area_id)").eq("id",bidId).eq("company_id",companyId).maybeSingle();
  if (r.error) throw new Error("Bid could not be loaded");
  if (!r.data) return null;
  const bid = r.data;
  if (bid.id !== bidId || bid.company_id !== companyId) throw new Error("Bid returned an unexpected record");
  const [items, walkthroughs] = await Promise.all([
    allRows(() => sb.from("bid_items").select("*",{count:"exact"}).eq("bid_id",bidId).order("created_at").order("id"),"Bid line items"),
    allRows(() => sb.from("walkthroughs").select("id, name",{count:"exact"}).eq("bid_id",bidId).eq("company_id",companyId).order("created_at",{ascending:false}).order("id"),"Linked walkthroughs"),
  ]);
  let rateAreaName = "";
  if (bid.locations?.rate_area_id) {
    const rate = await sb.from("rate_areas").select("id, name").eq("id",bid.locations.rate_area_id).eq("company_id",companyId).maybeSingle();
    if (rate.error || !rate.data || rate.data.id !== bid.locations.rate_area_id) throw new Error("Rate-area reference could not be verified");
    rateAreaName = rate.data.name || "";
  }
  return {bid,items,walkthroughs,rateAreaName};
}
export async function readBidApprovalToken(sb, companyId, bidId) {
  const r = await sb.from("bids").select("id, approve_token").eq("id",bidId).eq("company_id",companyId).maybeSingle();
  if (r.error || !r.data || r.data.id !== bidId || !Object.hasOwn(r.data,"approve_token") || (r.data.approve_token !== null && typeof r.data.approve_token !== "string")) throw new Error("Approval link could not be verified");
  return r.data.approve_token;
}
