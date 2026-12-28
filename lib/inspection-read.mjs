// Read-only inspection history. Count every accessible row, never interpret
// a failed/partial response as an empty history or a zero issue count.
const PAGE = 250;
const MISSING = new Set(["42P01", "PGRST205"]);

async function allRows(query, label) {
  let total = null;
  const rows = [];
  const ids = new Set();
  do {
    const response = await query().range(rows.length, rows.length + PAGE - 1);
    if (response.error) throw Object.assign(new Error(label + " could not be loaded"), { code: response.error.code });
    if (!Array.isArray(response.data) || !Number.isInteger(response.count) || response.count < 0 ||
        (total !== null && response.count !== total)) throw new Error(label + " returned incomplete data");
    total = response.count;
    if (!response.data.length && rows.length < total) throw new Error(label + " returned incomplete data");
    for (const row of response.data) {
      if (!row.id || ids.has(row.id)) throw new Error(label + " returned inconsistent records");
      ids.add(row.id);
      rows.push(row);
    }
    if (rows.length > total) throw new Error(label + " returned inconsistent data");
  } while (rows.length < total);
  return rows;
}
async function byIds(sb, table, fields, key, ids, label, companyId) {
  const rows = [];
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const result = await allRows(() => {
      let q = sb.from(table).select(fields, { count: "exact" }).in(key, batch);
      if (companyId) q = q.eq("company_id", companyId);
      return q.order("id");
    }, label);
    if (result.some(row => !batch.includes(row[key]))) throw new Error(label + " returned an unexpected record");
    rows.push(...result);
  }
  return rows;
}
async function optional(read) {
  try { return { status: "ready", rows: await read() }; }
  catch (error) { return { status: MISSING.has(error?.code) ? "unavailable" : "error", rows: [] }; }
}
export async function readInspectionHistory(sb, companyId) {
  const [inspections, locations] = await Promise.all([
    allRows(() => sb.from("inspections").select("id, location_id, inspection_date, score, notes, inspector_id, locations(name)", { count: "exact" }).eq("company_id", companyId).order("inspection_date", { ascending: false }).order("id"), "Inspections"),
    allRows(() => sb.from("locations").select("id, name", { count: "exact" }).eq("company_id", companyId).order("name").order("id"), "Locations"),
  ]);
  const ids = inspections.map(row => row.id);
  const people = [...new Set(inspections.map(row => row.inspector_id).filter(Boolean))];
  const [members, sections, templates, results] = await Promise.all([
    byIds(sb, "team_directory", "id, display_name", "id", people, "Inspectors", companyId),
    byIds(sb, "inspection_items", "id, inspection_id", "inspection_id", ids, "Inspection sections"),
    optional(() => allRows(() => sb.from("inspection_checklist_templates").select("id, name, site_type, location_id, items, created_at", { count: "exact" }).eq("company_id", companyId).order("created_at").order("id"), "Checklist templates")),
    optional(() => byIds(sb, "inspection_checklist_results", "id, inspection_id, outcome", "inspection_id", ids, "Inspection results")),
  ]);
  const names = new Map(members.map(m => [m.id, m.display_name]));
  const sectionCounts = new Map();
  for (const section of sections) sectionCounts.set(section.inspection_id, (sectionCounts.get(section.inspection_id) || 0) + 1);
  const resultCounts = {};
  for (const result of results.rows) {
    const count = resultCounts[result.inspection_id] ||= { resulted: 0, issues: 0 };
    count.resulted++;
    if (result.outcome === "issue") count.issues++;
  }
  return {
    inspections: inspections.map(row => ({ ...row, inspector_name: names.get(row.inspector_id) || "Unknown inspector", section_count: sectionCounts.get(row.id) || 0 })),
    locations, templates, resultStatus: results.status, resultCounts,
  };
}

// Read the selected copy source before the inspector can start a new
// inspection. No score, result, note or photo data is requested.
export async function readInspectionCopyPlan(sb, companyId, inspectionId, expectedCount) {
  if (typeof companyId !== "string" || !companyId || typeof inspectionId !== "string" ||
      !inspectionId || !Number.isSafeInteger(expectedCount) || expectedCount < 0)
    throw new Error("Select a loaded inspection to copy.");
  const verifyParent = async () => {
    const { data, error, count } = await sb.from("inspections")
      .select("id, company_id", { count: "exact" }).eq("company_id", companyId)
      .eq("id", inspectionId).range(0, 0);
    if (error || count !== 1 || !Array.isArray(data) || data.length !== 1 ||
        data[0].id !== inspectionId || data[0].company_id !== companyId)
      throw new Error("Copy source could not be verified.");
  };
  const readSections = async () => {
    const rows = await allRows(() => sb.from("inspection_items")
      .select("id, inspection_id, section_name, sort_order", { count: "exact" })
      .eq("inspection_id", inspectionId).order("sort_order").order("id"), "Copy sections");
    if (rows.length !== expectedCount || rows.some(row => row.inspection_id !== inspectionId ||
        typeof row.section_name !== "string" || !row.section_name.trim() ||
        !Number.isInteger(row.sort_order))) throw new Error("Copy sections changed or are incomplete.");
    return rows;
  };
  await verifyParent();
  const first = await readSections();
  const second = await readSections();
  await verifyParent();
  if (first.some((row, i) => row.id !== second[i].id || row.section_name !== second[i].section_name ||
      row.sort_order !== second[i].sort_order)) throw new Error("Copy sections changed while loading.");
  return first.map(row => ({ name: row.section_name, focus: [], lookFor: "" }));
}
