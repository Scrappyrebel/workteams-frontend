// Collect all visible rows, respecting a smaller server-imposed page size.
// A failed or changing result must never be represented as an empty list.
export async function readInspectionRelatedRows(query, accepts = () => true) {
  const rows = [], ids = new Set();
  let count = null;
  do {
    const result = await query().range(rows.length, rows.length + 249);
    if (result.error || !Array.isArray(result.data) || !Number.isInteger(result.count) ||
        result.count < 0 || (count !== null && result.count !== count)) {
      throw new Error("Related records could not be verified");
    }
    count = result.count;
    if (!result.data.length && rows.length < count) throw new Error("Related records were incomplete");
    for (const row of result.data) {
      if (!row.id || ids.has(row.id) || !accepts(row)) throw new Error("Inconsistent related records");
      ids.add(row.id); rows.push(row);
    }
    if (rows.length > count) throw new Error("Inconsistent related record count");
  } while (rows.length < count);
  return rows;
}

export async function readInspectionNames(sb, companyId, ids) {
  const names = {};
  const unique = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < unique.length; i += 100) {
    const batch = unique.slice(i, i + 100);
    const rows = await readInspectionRelatedRows(() => sb.from("team_directory")
      .select("id, display_name", { count: "exact" }).eq("company_id", companyId)
      .in("id", batch).order("id"), row => batch.includes(row.id));
    for (const row of rows) names[row.id] = row.display_name;
  }
  return names;
}
