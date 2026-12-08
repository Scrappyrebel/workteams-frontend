// Read only records already visible to the caller. Exact counts prevent a
// server row cap or an interrupted page from masquerading as complete stock.
export async function readSupplyRows(query) {
  const rows = [], ids = new Set();
  let count = null;
  const failure = { data: null, error: { message: "Inventory read could not be verified" } };
  try {
    do {
      const result = await query().range(rows.length, rows.length + 249);
      if (result.error) return { data: null, error: result.error };
      if (!Array.isArray(result.data) || !Number.isInteger(result.count) ||
          result.count < 0 || result.count > 10000 || (count !== null && count !== result.count)) return failure;
      count = result.count;
      if (!result.data.length && rows.length < count) return failure;
      for (const row of result.data) {
        if (!row.id || ids.has(row.id)) return failure;
        ids.add(row.id);
        rows.push(row);
      }
      if (rows.length > count) return failure;
    } while (rows.length < count);
    return { data: rows, error: null };
  } catch { return failure; }
}
export function missingSupplyReadColumn(error, columns) {
  return !!error && ["42703", "PGRST204"].includes(error.code) &&
    columns.some(column => new RegExp("\\b" + column + "\\b", "i").test(error.message || ""));
}
