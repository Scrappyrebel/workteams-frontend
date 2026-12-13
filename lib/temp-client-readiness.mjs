const present = (value) => String(value || "").trim().length > 0;

export function tempClientReadiness(profile = {}) {
  const blockers = [];
  if (!present(profile.business_name)) blockers.push("business name is missing");
  if (!present(profile.contact_first) && !present(profile.contact_last)) blockers.push("client contact name is missing");
  if (!present(profile.email) && !present(profile.phone)) blockers.push("client email or phone is missing");
  if (!present(profile.site_address)) blockers.push("worksite address is missing");
  if (!present(profile.site_city)) blockers.push("worksite city is missing");
  if (!present(profile.on_site_contact_name)) blockers.push("on-site contact is missing");
  if (!present(profile.on_site_contact_phone)) blockers.push("on-site contact phone is missing");
  if (!Array.isArray(profile.task_checklist) || profile.task_checklist.filter(present).length === 0) blockers.push("standard duties are missing");
  if (!present(profile.access_info)) blockers.push("site access instructions are missing");
  if (!present(profile.hazards)) blockers.push("site hazards review is missing (enter none reported when applicable)");
  if (!present(profile.payment_terms)) blockers.push("payment terms are missing");
  return { ready: blockers.length === 0, blockers };
}

export function tempAgreementReadiness(agreement = {}) {
  const blockers = [];
  if (!present(agreement.client_legal_name)) blockers.push("client legal name is missing");
  if (!present(agreement.client_contact_name)) blockers.push("client contact name is missing");
  if (!present(agreement.client_contact_email)) blockers.push("client contact email is missing");
  if (!present(agreement.client_billing_address)) blockers.push("client billing or site address is missing");
  if (!present(agreement.payment_terms)) blockers.push("payment terms are missing");
  if (!(Number(agreement.markup_percent) > 0)) blockers.push("markup percentage is missing");
  if (!(Number(agreement.ot_bill_multiplier) >= 1)) blockers.push("overtime billing multiplier is invalid");
  if (!(Number(agreement.min_hours_per_shift) > 0)) blockers.push("minimum shift hours are missing");
  const duties = agreement.duties || {};
  const allowed = new Set(["agency", "client", "shared"]);
  const requiredDuties = ["payroll", "i9_everify", "background_checks", "drug_screens", "generic_training", "site_training", "ppe", "timekeeping", "injury_reporting"];
  if (requiredDuties.some((key) => !allowed.has(duties[key]))) blockers.push("responsibility split is incomplete");
  return { ready: blockers.length === 0, blockers };
}
