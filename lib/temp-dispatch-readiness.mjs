export function tempDispatchReadiness({ application = {}, request = {}, laneGate = {} } = {}) {
  const blockers = [];
  const warnings = [];
  if (application.status !== "approved") blockers.push("application is not approved");
  if (!application.member_id) blockers.push("worker is not linked to the employee roster");
  if (application.bg_check_consent !== true) blockers.push("background-check consent is not on file");
  if (request.bg_check_required && application.bg_check_status !== "clear") blockers.push("client requires a cleared background check");
  if (request.drug_test_required && application.drug_test_status !== "negative") blockers.push("client requires a completed negative drug test");
  for (const test of laneGate.missing || []) blockers.push(`${test.label || test.key || "required skills test"}${test.expired ? " is expired" : " is not passed"}`);
  if (application.reliable_transportation === false) warnings.push("worker reported no reliable transportation");
  if (!application.emergency_contact_name && !application.emergency_contact_phone) warnings.push("emergency contact is missing");
  if (!application.availability) warnings.push("availability is not recorded");
  return { ready: blockers.length === 0, blockers, warnings };
}
