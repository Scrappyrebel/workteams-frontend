// Temp staffing — client service agreement (MSA) text builder.
//
// ATTORNEY GATE: ATTORNEY_REVIEWED is false. Until an attorney clears
// this clause set, every rendered agreement carries the DRAFT banner
// below, and the module must present it as a draft. Flip the constant
// only on an attorney's written clearance — never on a builder's say-so.
//
// The builder is a pure function of its inputs so the text frozen at
// signing can be reproduced exactly in tests. Clause coverage follows
// the 2026-12-01 completeness research (REQUIREMENTS.md §1 and §4):
// employer of record, written duty split, rates/markup and overtime
// billing, rate confirmations, conversion step-down, scope limits,
// joint safety duties with same-day injury notice, no-poaching,
// insurance/indemnification, non-discrimination, e-signatures.

export const ATTORNEY_REVIEWED = false;
export const AGREEMENT_TEXT_VERSION = "msa-v1-draft";

export const DUTY_KEYS = [
  ["payroll", "Paying the worker (wages, withholding, W-2)"],
  ["i9_everify", "Form I-9 and E-Verify"],
  ["background_checks", "Background checks"],
  ["drug_screens", "Drug screening"],
  ["generic_training", "General safety training"],
  ["site_training", "Site-specific hazard training"],
  ["ppe", "Personal protective equipment (PPE)"],
  ["timekeeping", "Timekeeping records"],
  ["injury_reporting", "Injury reporting and OSHA recording"],
];

export const DEFAULT_DUTIES = {
  payroll: "agency",
  i9_everify: "agency",
  background_checks: "agency",
  drug_screens: "agency",
  generic_training: "agency",
  site_training: "client",
  ppe: "shared",
  timekeeping: "shared",
  injury_reporting: "shared",
};

const DUTY_WHO = {
  agency: "the Agency",
  client: "the Client",
  shared: "the Agency and the Client together",
};

function money(n) {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return "$" + v.toFixed(2);
}

function pct(n) {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return (Math.round(v * 100) / 100).toString() + "%";
}

function stepdownLines(stepdown) {
  if (!Array.isArray(stepdown) || stepdown.length === 0) return [];
  const rows = [...stepdown]
    .filter((s) => s && Number.isFinite(Number(s.hours)) && Number.isFinite(Number(s.percent)))
    .sort((a, b) => Number(a.hours) - Number(b.hours));
  return rows.map(
    (s) => `    - After ${Number(s.hours)} billed hours: ${pct(s.percent)} of first-year pay.`
  );
}

// input: {
//   agencyName, agencyAddress,
//   clientBusinessName, clientLegalName, clientBillingAddress,
//   clientContactName, clientContactEmail,
//   duties, markupPercent, otBillMultiplier, minHoursPerShift,
//   paymentTerms, conversionFeePercent, conversionStepdown,
//   conversionWaiveHours, hireTrackOptions, stateCode, effectiveDate
// }
export function buildAgreementText(input) {
  const a = input || {};
  const duties = { ...DEFAULT_DUTIES, ...(a.duties || {}) };
  const clientName = a.clientLegalName || a.clientBusinessName || "the Client";
  const agencyName = a.agencyName || "the Agency";
  const tracks = Array.isArray(a.hireTrackOptions) && a.hireTrackOptions.length
    ? a.hireTrackOptions.join(" or ")
    : "90 or 180";
  const lines = [];

  if (!ATTORNEY_REVIEWED) {
    lines.push("DRAFT — PENDING ATTORNEY REVIEW. DO NOT RELY ON THIS DOCUMENT UNTIL CLEARED.");
    lines.push("");
  }

  lines.push("TEMPORARY STAFFING SERVICE AGREEMENT");
  lines.push("");
  lines.push(`Between: ${agencyName} ("Agency")`);
  if (a.agencyAddress) lines.push(`         ${a.agencyAddress}`);
  lines.push(`And:     ${clientName} ("Client")`);
  if (a.clientBillingAddress) lines.push(`         ${a.clientBillingAddress}`);
  if (a.effectiveDate) lines.push(`Effective date: ${a.effectiveDate}`);
  lines.push("");
  lines.push(
    "The Agency supplies temporary workers to the Client under the terms below. " +
    "The Agency is the employer of record for every worker it assigns."
  );
  lines.push("");

  lines.push("1. Employer of record. The Agency hires, pays, and issues W-2s for all assigned workers, " +
    "carries workers' compensation and unemployment insurance for them, and remains their employer " +
    "for the whole assignment. Nothing in this agreement makes an assigned worker an employee of the Client " +
    "unless and until a conversion under section 9 is completed.");
  lines.push("");

  lines.push("2. Division of duties. The parties divide the following duties as marked. " +
    "Marking a duty to one party does not remove any duty the law places on the other; " +
    "both parties remain responsible for worker safety as joint employers.");
  for (const [key, label] of DUTY_KEYS) {
    lines.push(`    - ${label}: ${DUTY_WHO[duties[key]] || DUTY_WHO.shared}.`);
  }
  lines.push("");

  lines.push("3. Job orders and rate confirmations. Each placement starts with a job order stating the position, " +
    "worksite, shift, headcount, pay rate, bill rate, required tests or certificates, and any required screening. " +
    "The Agency issues a written rate confirmation for every order and every rate change; the confirmed rates " +
    "govern billing for that order until replaced in writing.");
  lines.push("");

  let rates = "4. Rates and billing basis. Bill rates are set per job classification";
  if (a.markupPercent !== null && a.markupPercent !== undefined && a.markupPercent !== "") {
    rates += ` at the worker's pay rate plus a markup of ${pct(a.markupPercent)}`;
  }
  rates += `. Hours over 40 in a workweek are billed at ${a.otBillMultiplier || 1.5} times the regular bill rate. ` +
    `Each shift carries a minimum of ${a.minHoursPerShift || 4} billed hours. ` +
    "A shift cancelled with less than 24 hours' notice may be billed at the shift minimum.";
  lines.push(rates);
  lines.push("");

  lines.push("5. Timekeeping and approval. Assigned workers record their time through the Agency's system. " +
    "The Client's named approver confirms each worker's hours before payroll and billing run; " +
    "hours the Client confirms are the hours billed.");
  lines.push("");

  let pay = "6. Invoicing and payment. The Agency invoices from confirmed hours only. ";
  pay += a.paymentTerms
    ? `Payment terms: ${a.paymentTerms}. `
    : "Invoices are due on the terms stated on the invoice. ";
  pay += "The Client must raise any dispute with an invoice within 10 business days of its date.";
  if ((a.stateCode || "").toUpperCase() === "MO") {
    pay += " Temporary staffing and placement fees are not subject to Missouri sales tax.";
  }
  lines.push(pay);
  lines.push("");

  lines.push("7. Workplace safety. The Client provides a safe worksite, tells the Agency about the hazards " +
    "at the site before the first worker starts, gives site-specific hazard training, and notifies the Agency " +
    "the same day if an assigned worker is injured or reports a hazard. The Agency gives general safety " +
    "training before assignment and confirms the Client's site-specific training and PPE are in place.");
  lines.push("");

  lines.push("8. Scope of duties. The Client will not assign a worker duties outside the job order — " +
    "different work can mean a different workers' compensation class and a different hazard profile — " +
    "without a new or amended job order.");
  lines.push("");

  let conv = "9. Temp-to-hire conversion. The Client may hire an assigned worker ";
  conv += `after the agreed track (${tracks} days) or earlier by paying the conversion fee. `;
  if (a.conversionFeePercent !== null && a.conversionFeePercent !== undefined && a.conversionFeePercent !== "") {
    conv += `The conversion fee starts at ${pct(a.conversionFeePercent)} of the worker's first-year pay and steps down as billed hours accumulate:`;
    lines.push(conv);
    const steps = stepdownLines(a.conversionStepdown);
    if (steps.length) lines.push(...steps);
    else lines.push("    - (Step-down schedule to be confirmed in the rate confirmation.)");
  } else {
    conv += "The conversion fee, if any, is the amount stated in the rate confirmation for the order.";
    lines.push(conv);
  }
  if (a.conversionWaiveHours) {
    lines.push(`    The conversion fee is waived entirely after ${a.conversionWaiveHours} billed hours.`);
  }
  lines.push("    On conversion, the worker's employment with the Agency ends and the Client's employment begins.");
  lines.push("");

  lines.push("10. No direct engagement. During an assignment and for 6 months after it ends, the Client will not " +
    "hire or engage an Agency worker outside this agreement, except through a conversion under section 9. " +
    "Engaging a worker in breach of this section is billed as a conversion at the full fee.");
  lines.push("");

  lines.push("11. Insurance and indemnification. The Agency maintains workers' compensation, general liability, " +
    "and fidelity coverage for its workers and will provide certificates on request. Each party is responsible " +
    "for the consequences of its own negligence and will indemnify the other accordingly.");
  lines.push("");

  lines.push("12. Non-discrimination. The Agency supplies workers without regard to race, color, religion, " +
    "national origin, ancestry, sex, disability, or age, and will not honor a request to select workers " +
    "on any of those grounds.");
  lines.push("");

  lines.push("13. Term and termination. This agreement runs from the effective date until either party ends it " +
    "in writing. Ending the agreement does not cancel amounts already billed, conversions already completed, " +
    "or the duties in sections 9 and 10 for assignments already worked.");
  lines.push("");

  lines.push("14. Counterparts; Electronic Signatures. This Agreement may be executed in counterparts, each of " +
    "which shall be deemed an original. Electronic signatures shall have the same force and effect as " +
    "original signatures.");
  lines.push("");
  lines.push("");
  lines.push("CLIENT");
  lines.push("Signature: ___________________________   Date: __________");
  lines.push(`Name: ${a.signerName || "___________________________"}`);
  lines.push(`Title: ${a.signerTitle || "___________________________"}`);
  lines.push("");
  lines.push("AGENCY");
  lines.push("Signature: ___________________________   Date: __________");
  lines.push(`Name: ${agencyName}`);

  return lines.join("\n");
}
