// Read-only loaders: do not derive a pipeline stage from incomplete area data.
const OPTIONAL_COLUMN_CODES = new Set(["42703", "PGRST204"]);
const PAGE = 250;

async function allRows(query, label) {
  const rows = [];
  let expected = null;
  while (expected === null || rows.length < expected) {
    const result = await query().range(rows.length, rows.length + PAGE - 1);
    if (result.error) throw Object.assign(new Error(label + " could not be loaded"), { code: result.error.code });
    if (!Array.isArray(result.data) || !Number.isInteger(result.count) || result.count < 0) throw new Error(label + " returned incomplete data");
    if (expected !== null && expected !== result.count) throw new Error(label + " changed during loading");
    expected = result.count;
    if (!result.data.length && rows.length < expected) throw new Error(label + " returned incomplete data");
    rows.push(...result.data);
    if (rows.length > expected) throw new Error(label + " returned inconsistent data");
  }
  if (new Set(rows.map(row => row.id)).size !== rows.length) throw new Error(label + " returned duplicate records");
  return rows;
}

export async function readWalkthroughList(sb, companyId, fullSelect, legacySelect) {
  const query = (select) => () => sb.from("walkthroughs").select(select, { count: "exact" }).eq("company_id", companyId).order("created_at", { ascending: false }).order("id");
  let rows, qReady = true;
  try { rows = await allRows(query(fullSelect), "Walkthroughs"); }
  catch (error) {
    if (!OPTIONAL_COLUMN_CODES.has(error.code)) throw error;
    qReady = false;
    rows = await allRows(query(legacySelect), "Walkthroughs");
  }
  const ids = rows.map(row => row.id);
  const stats = new Map();
  for (let start = 0; start < ids.length; start += 100) {
    const batch = ids.slice(start, start + 100);
    const areas = await allRows(() => sb.from("walkthrough_areas").select("id, walkthrough_id, square_footage", { count: "exact" }).in("walkthrough_id", batch).order("id"), "Walkthrough areas");
    for (const area of areas) {
      if (!batch.includes(area.walkthrough_id)) throw new Error("Walkthrough areas returned an unexpected record");
      const stat = stats.get(area.walkthrough_id) || { count: 0, sqft: 0 };
      stat.count++;
      stat.sqft += Number(area.square_footage || 0);
      stats.set(area.walkthrough_id, stat);
    }
  }
  const [locations, draftBids] = await Promise.all([
    allRows(() => sb.from("locations").select("id, name", { count: "exact" }).eq("company_id", companyId).order("name").order("id"), "Locations"),
    allRows(() => sb.from("bids").select("id, title, client_name", { count: "exact" }).eq("company_id", companyId).eq("status", "draft").order("created_at", { ascending: false }).order("id"), "Draft bids"),
  ]);
  return { qReady, walkthroughs: rows.map(row => ({ ...row, ...(stats.get(row.id) || { count: 0, sqft: 0 }) })), locations, draftBids };
}
