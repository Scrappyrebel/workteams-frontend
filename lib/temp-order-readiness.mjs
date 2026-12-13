const positive = (value) => Number.isFinite(Number(value)) && Number(value) > 0;

export function tempOrderReadiness(request = {}) {
  const blockers = [];
  const warnings = [];
  const directHire = request.engagement_type === "direct_hire";

  if (!String(request.customer_name || "").trim()) blockers.push("client name is missing");
  if (!String(request.site_address || "").trim()) blockers.push("work-site address is missing");
  if (!positive(request.cleaners_needed)) blockers.push("required worker count is missing");
  if (!directHire && !positive(request.hours_requested)) blockers.push("requested hours are missing");
  if (!directHire && !request.job_date && !(request.recurring_days || []).length) blockers.push("work date or recurring days are missing");
  if (!directHire && (!request.shift_start || !request.shift_end)) blockers.push("shift start and end times are missing");

  const confirmedHourlyRate = positive(request.bill_rate_confirmed);
  const quotedPrice = positive(request.quoted_cents);
  if (!confirmedHourlyRate && !quotedPrice) blockers.push("client pricing is not confirmed");
  if (!confirmedHourlyRate && quotedPrice && !directHire) warnings.push("order has a quote but no confirmed hourly bill rate");
  if (!request.customer_email) warnings.push("client email is missing");
  if (!request.on_site_contact_name && !directHire) warnings.push("on-site contact is missing");
  if (!request.job_details) warnings.push("job details are missing");

  return { ready: blockers.length === 0, blockers, warnings, pricingBasis: confirmedHourlyRate ? "confirmed hourly rate" : quotedPrice ? "quoted price" : "none" };
}
