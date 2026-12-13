const day = 86400000;
const dateOnly = (value) => value ? new Date(`${String(value).slice(0, 10)}T00:00:00Z`) : null;

export function tempConversionReadiness(conversion = {}, today = new Date().toISOString().slice(0, 10)) {
  const eligibleDate = dateOnly(conversion.eligible_date);
  const current = dateOnly(today);
  const daysRemaining = eligibleDate && current ? Math.max(0, Math.ceil((eligibleDate - current) / day)) : null;
  const eligible = daysRemaining === 0;
  const feeCents = Math.max(0, Number(conversion.conversion_fee_cents) || 0);
  const blockers = [];
  if (!conversion.member_id) blockers.push("worker record is missing");
  if (!String(conversion.client_name || "").trim()) blockers.push("client name is missing");
  if (!conversion.first_work_date || !conversion.eligible_date) blockers.push("hire-track dates are incomplete");
  if (!eligible && feeCents <= 0) blockers.push("early-hire conversion fee is not recorded");
  return { eligible, daysRemaining, feeCents, blockers, canConvert: blockers.length === 0 };
}

export function tempDirectHireReadiness(request = {}, assignments = []) {
  const blockers = [];
  const accepted = assignments.filter((a) => ["accepted", "completed"].includes(a.status));
  if (request.engagement_type !== "direct_hire") blockers.push("request is not a direct-hire order");
  if (!String(request.customer_name || "").trim()) blockers.push("client name is missing");
  if (!(Number(request.quoted_cents) > 0)) blockers.push("placement fee is not confirmed");
  if (accepted.length === 0) blockers.push("no candidate has accepted the placement");
  return { ready: blockers.length === 0, blockers, acceptedCandidates: accepted.length, placementFeeCents: Math.max(0, Number(request.quoted_cents) || 0) };
}
