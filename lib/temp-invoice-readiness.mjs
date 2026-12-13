export function tempInvoiceReadiness(request = {}, assignments = []) {
  const blockers = [];
  const directHire = request.engagement_type === "direct_hire";
  const completedAssignments = (assignments || []).filter((a) => ["accepted", "completed"].includes(a.status));
  if (request.status !== "completed") blockers.push(directHire ? "placement is not marked completed" : "staffing order is not marked completed");
  if (!String(request.customer_name || "").trim()) blockers.push("client name is missing");
  if (directHire) {
    if (!(Number(request.quoted_cents) > 0)) blockers.push("placement fee is not confirmed");
    if (completedAssignments.length === 0) blockers.push("no accepted placement candidate is recorded");
    return { ready: blockers.length === 0, blockers, mode: "direct_hire", quantity: 1, unitPrice: Math.max(0, Number(request.quoted_cents) || 0) / 100 };
  }
  if (!(Number(request.hours_confirmed) > 0)) blockers.push("client-confirmed hours are missing");
  return { ready: blockers.length === 0, blockers, mode: "hourly", quantity: Math.max(0, Number(request.hours_confirmed) || 0), unitPrice: null };
}
