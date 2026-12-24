// A complete read of the existing register, within the caller's existing
// company/assignment scope. Never treat a capped or interrupted list as all.
const PAGE_SIZE = 250;
const MAX_ROWS = 10000;

export async function readWorkOrderRows(query, acceptsRow) {
  const rows = [], ids = new Set();
  let expected = null;
  do {
    const result = await query().range(rows.length, rows.length + PAGE_SIZE - 1);
    if (result.error || !Array.isArray(result.data) ||
        !Number.isSafeInteger(result.count) || result.count < 0 ||
        result.count > MAX_ROWS || (expected !== null && result.count !== expected) ||
        result.data.length > PAGE_SIZE) {
      throw new Error("Work order read could not be verified");
    }
    expected = result.count;
    if (!result.data.length && rows.length < expected) {
      throw new Error("Work order read ended early");
    }
    for (const row of result.data) {
      if (!row || typeof row.id !== "string" || !row.id || ids.has(row.id) ||
          !acceptsRow(row)) throw new Error("Work order read did not reconcile");
      ids.add(row.id);
      rows.push(row);
    }
    if (rows.length > expected) throw new Error("Work order count did not reconcile");
  } while (rows.length < expected);
  return rows;
}

export async function loadWorkOrderRegister(sb, companyId, memberId, isManager) {
  if (!companyId || !memberId) throw new Error("Work order scope unavailable");
  const inCompany = row => row.company_id === companyId;
  const rows = await readWorkOrderRows(() => {
    let q = sb.from("work_orders")
      .select("id, company_id, title, description, priority, status, due_date, assigned_to, created_at, source, agreed_price, locations(name)", { count: "exact" })
      .eq("company_id", companyId)
      .order("created_at", { ascending: false }).order("id");
    if (!isManager) q = q.eq("assigned_to", memberId);
    return q;
  }, row => inCompany(row) && (isManager || row.assigned_to === memberId));

  let locations = [], members = [], directory = [];
  if (isManager) {
    [locations, members] = await Promise.all([
      readWorkOrderRows(() => sb.from("locations")
        .select("id, company_id, name", { count: "exact" })
        .eq("company_id", companyId).order("name").order("id"), inCompany),
      readWorkOrderRows(() => sb.from("team_directory")
        .select("id, company_id, display_name", { count: "exact" })
        .eq("company_id", companyId).order("display_name").order("id"), inCompany),
    ]);
    directory = members;
  } else if (rows.length) {
    // This same employee's existing directory record only.
    directory = await readWorkOrderRows(() => sb.from("team_directory")
      .select("id, company_id, display_name", { count: "exact" })
      .eq("company_id", companyId).eq("id", memberId).order("id"),
    row => inCompany(row) && row.id === memberId);
  }
  const names = new Map(directory.map(m => [m.id, m.display_name]));
  return {
    orders: rows.map(row => ({
      ...row,
      assignee_name: row.assigned_to
        ? names.get(row.assigned_to) || "Assigned team member (name unavailable)"
        : "Unassigned",
    })),
    locations,
    members,
  };
}
