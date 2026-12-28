// Read-only work order history. Preserve the existing company and employee
// scopes; do not publish a partial set as a complete status/count/search list.
import { readInspectionRelatedRows as readCompleteRows } from "./inspection-related-read.mjs";

export async function readWorkOrderList(sb, companyId, memberId, isManager) {
  if (!companyId || (!isManager && !memberId)) throw new Error("Work order scope unavailable");
  const rows = await readCompleteRows(() => {
    let q = sb.from("work_orders")
      .select("id, title, description, priority, status, due_date, assigned_to, created_at, source, agreed_price, locations(name)", { count: "exact" })
      .eq("company_id", companyId)
      .order("created_at", { ascending: false }).order("id");
    // Employees only see their own assigned work orders.
    if (!isManager) q = q.eq("assigned_to", memberId);
    return q;
  }, row => isManager || row.assigned_to === memberId);

  let locations = [], members = [];
  const names = new Map();
  if (isManager) {
    [locations, members] = await Promise.all([
      readCompleteRows(() => sb.from("locations").select("id, name", { count: "exact" })
        .eq("company_id", companyId).order("name").order("id")),
      readCompleteRows(() => sb.from("team_directory").select("id, display_name", { count: "exact" })
        .eq("company_id", companyId).order("display_name").order("id")),
    ]);
    for (const m of members) names.set(m.id, m.display_name);
  } else {
    // The employee's list is already restricted to their own assignments.
    const ids = [...new Set(rows.map(row => row.assigned_to).filter(Boolean))];
    for (let i = 0; i < ids.length; i += 100) {
      const batch = ids.slice(i, i + 100);
      const records = await readCompleteRows(() => sb.from("team_directory").select("id, display_name", { count: "exact" })
        .eq("company_id", companyId).in("id", batch).order("id"), row => batch.includes(row.id));
      for (const m of records) names.set(m.id, m.display_name);
    }
  }
  return {
    orders: rows.map(row => ({ ...row, assignee_name: row.assigned_to ? names.get(row.assigned_to) || "Assigned team member" : "Unassigned" })),
    locations, members,
  };
}
