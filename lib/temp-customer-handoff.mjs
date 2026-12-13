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
  if (order.status === 'cancelled') blockers.push('order is cancelled');
  const accepted = new Map();
  for (const a of assignments) {
    if (a.status !== 'accepted' || a.orderReference !== order.reference) continue;
    if (!clean(a.workerId)) { blockers.push('accepted assignment has no worker identifier'); continue; }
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
