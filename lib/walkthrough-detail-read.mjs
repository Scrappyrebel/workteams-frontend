// Read-only room scope checks. Never turn incomplete rooms into zero footage.
export function missingAreaQuestionColumn(error) {
  return Boolean(error && ["42703", "PGRST204"].includes(error.code) &&
    /\bfloor_type\b/i.test(error.message || ""));
}

export async function readWalkthroughAreas(sb, wid) {
  const rows = [], ids = new Set();
  let total = null;
  do {
    const r = await sb.from("walkthrough_areas").select("*",{count:"exact"})
      .eq("walkthrough_id",wid).order("sort_order",{ascending:true})
      .order("created_at",{ascending:true}).order("id").range(rows.length,rows.length+249);
    if (r.error || !Array.isArray(r.data) || !Number.isInteger(r.count) || r.count < 0 ||
        (total !== null && r.count !== total)) throw new Error("Walkthrough rooms could not be loaded completely");
    total = r.count;
    if (!r.data.length && rows.length < total) throw new Error("Walkthrough rooms could not be loaded completely");
    for (const row of r.data) {
      if (!row.id || row.walkthrough_id !== wid || ids.has(row.id)) throw new Error("Walkthrough rooms returned inconsistent records");
      ids.add(row.id); rows.push(row);
    }
    if (rows.length > total) throw new Error("Walkthrough rooms returned inconsistent records");
  } while(rows.length < total);
  return rows;
}
