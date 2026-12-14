// Pure formatter: no data access, mutations, dispatch, or sending.
// Caller must supply an authorized, current order snapshot and approved display names.
const clean = value => String(value ?? '').trim();
export function buildCustomerHandoff(order = {}, assignments = []) {
  const blockers = [];
  const fields = ['reference','clientName','siteAddress','reportTo','duties','billingTerms','agencyContact'];
  for (const field of fields) if (!clean(order[field])) blockers.push(`${field} is required`);
  const direct = order.staffingType === 'direct_hire';
  if (!direct) for (const field of ['shiftDate','startTime','endTime','timeZone','accessInfo','safetyInstructions']) if (!clean(order[field])) blockers.push(`${field} is required`);
  const requested = Number(order.workerCount);
  if (!Number.isSafeInteger(requested) || requested < 1) blockers.push('valid worker count is required');
  if (['cancelled', 'completed'].includes(order.status)) blockers.push('order is closed');
  const accepted = new Map();
  const conflicting = new Set(assignments.filter(a => a.orderReference === order.reference && ['no_show','cancelled','declined','expired'].includes(a.status)).map(a => a.workerId));
  for (const a of assignments) {
    if (a.status !== 'accepted' || a.orderReference !== order.reference) continue;
    if (!clean(a.workerId)) { blockers.push('accepted assignment has no worker identifier'); continue; }
    if (conflicting.has(a.workerId)) blockers.push('conflicting assignment status requires review');
    const prior = accepted.get(a.workerId);
    if (prior && clean(prior.customerDisplayName) !== clean(a.customerDisplayName)) blockers.push('conflicting approved display names');
    accepted.set(a.workerId, a);
  }
  if (accepted.size > requested) blockers.push('accepted coverage exceeds requested coverage');
  const names = [...accepted.values()].map(a => clean(a.customerDisplayName));
  if (names.some(n => !n)) blockers.push('approved customer display name is missing');
  const confirmed = accepted.size;
  const kind = confirmed ? 'coverage_confirmation' : 'request_acknowledgment';
  const lines = [`Order: ${clean(order.reference)}`, `Client: ${clean(order.clientName)}`, `Site: ${clean(order.siteAddress)}`, `Report to: ${clean(order.reportTo)}`, `Duties: ${clean(order.duties)}`, `Billing: ${clean(order.billingTerms)}`, `Agency contact: ${clean(order.agencyContact)}`];
  if (!direct) lines.push(`Shift: ${clean(order.shiftDate)} ${clean(order.startTime)}–${clean(order.endTime)} (${clean(order.timeZone)})`, `Access: ${clean(order.accessInfo)}`, `Safety: ${clean(order.safetyInstructions)}`);
  lines.push(`Requested: ${requested}`, `Accepted: ${confirmed}`, `Unfilled: ${Math.max(0, requested-confirmed)}`);
  if (confirmed) lines.push(`Confirmed workers: ${names.join(', ')}`);
  else lines.push('Request received; coverage is not guaranteed.');
  return { ready: blockers.length === 0, blockers, kind, requested, confirmed, unfilled: Math.max(0, requested-confirmed), text: blockers.length ? null : lines.join('\n') };
}

// Internal coverage summary only; never a customer dispatch authorization.
export function staffingCoveragePreview(order, rows, companyId, loadError = false) {
  if (loadError || !companyId || order.company_id !== companyId || rows.length >= 500 || ['cancelled','completed'].includes(order.status) || order.engagement_type === 'direct_hire') return null;
  const requested = Number(order.cleaners_needed);
  if (!Number.isSafeInteger(requested) || requested < 1) return null;
  const linked = rows.filter(a => a.job_request_id === order.id);
  if (linked.some(a => a.status === 'accepted' && !clean(a.member_id))) return null;
  const acceptedIds = new Set(linked.filter(a => a.status === 'accepted').map(a => a.member_id));
  if (linked.some(a => acceptedIds.has(a.member_id) && ['no_show','cancelled','declined','expired'].includes(a.status))) return null;
  const accepted = acceptedIds.size;
  if (accepted > requested) return null;
  return { requested, accepted, unfilled: requested - accepted };
}
