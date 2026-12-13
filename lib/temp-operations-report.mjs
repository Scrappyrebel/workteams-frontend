export function tempOperationsSummary(requests = [], assignments = [], conversions = []) {
  const activeStatuses = new Set(["pending", "quoted", "paid", "assigned", "in_progress"]);
  const workingStatuses = new Set(["accepted", "completed"]);
  const active = requests.filter((r) => activeStatuses.has(r.status));
  const activeIds = new Set(active.map((r) => r.id));
  const activeAssignments = assignments.filter((a) => activeIds.has(a.job_request_id) && workingStatuses.has(a.status));
  const filledOrderIds = new Set(activeAssignments.map((a) => a.job_request_id));
  const workersRequested = active.reduce((sum, r) => sum + Math.max(0, Number(r.cleaners_needed) || 0), 0);
  const workersCommitted = activeAssignments.length;
  const directHireFeesCents = requests
    .filter((r) => r.engagement_type === "direct_hire" && r.status === "completed")
    .reduce((sum, r) => sum + Math.max(0, Number(r.quoted_cents) || 0), 0);
  const conversionFeesCents = conversions
    .filter((c) => c.status === "converted")
    .reduce((sum, c) => sum + Math.max(0, Number(c.conversion_fee_cents) || 0), 0);

  return {
    orders: {
      total: requests.length,
      active: active.length,
      completed: requests.filter((r) => r.status === "completed").length,
      cancelled: requests.filter((r) => r.status === "cancelled").length,
      unfilledActive: active.filter((r) => !filledOrderIds.has(r.id)).length,
    },
    staffing: {
      workersRequested,
      workersCommitted,
      workerGap: Math.max(0, workersRequested - workersCommitted),
    },
    hiring: {
      cooling: conversions.filter((c) => c.status === "cooling").length,
      eligible: conversions.filter((c) => c.status === "eligible").length,
      converted: conversions.filter((c) => c.status === "converted").length,
      directHireFeesCents,
      conversionFeesCents,
      totalHireFeesCents: directHireFeesCents + conversionFeesCents,
    },
  };
}
