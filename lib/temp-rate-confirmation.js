// Temp staffing — rate confirmation text builder.
//
// The written confirmation issued to the client for one job order:
// what work, where, when, how many workers, and the exact rates that
// govern billing until a newer confirmation replaces it. Pure function
// of its inputs so the text frozen at issue can be reproduced in tests.
// Coverage follows the 2026-12-01 completeness research §1: a written
// rate confirmation for every order and every rate change.

function money(n) {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return "$" + v.toFixed(2);
}

function pct(n) {
  if (n === null || n === undefined || n === "") return null;
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return (Math.round(v * 100) / 100).toString() + "%";
}

function timeShort(t) {
  if (!t) return "";
  return String(t).slice(0, 5);
}

// input mirrors a temp_rate_confirmations row plus agencyName.
export function buildRateConfirmationText(input) {
  const a = input || {};
  const lines = [];
  lines.push("RATE CONFIRMATION");
  lines.push("");
  lines.push(`From: ${a.agencyName || "Agency"}`);
  lines.push(`To: ${a.client_name || "Client"}${a.client_email ? ` <${a.client_email}>` : ""}`);
  lines.push(`Confirmation #${a.version || 1} for job request ${a.job_request_id || ""}`.trim());
  lines.push("");
  lines.push("ORDER");
  lines.push(`    Work: ${a.service_label || a.service_type || "Temporary staffing"}`);
  if (a.site_address) lines.push(`    Worksite: ${a.site_address}`);
  if (a.job_date) {
    const shift = a.shift_start ? `, ${timeShort(a.shift_start)}–${timeShort(a.shift_end)}` : "";
    lines.push(`    Date: ${a.job_date}${shift}`);
  }
  if (a.headcount) lines.push(`    Workers: ${a.headcount}`);
  if (a.hours_requested) lines.push(`    Hours requested: ${a.hours_requested}`);
  lines.push("");
  lines.push("RATES (per hour, per worker)");
  lines.push(`    Bill rate: ${money(a.bill_rate)}`);
  const mk = pct(a.markup_percent);
  if (mk) lines.push(`    Markup over pay: ${mk}`);
  lines.push(`    Overtime (over 40 hrs/week): billed at ${a.ot_bill_multiplier || 1.5} x the bill rate`);
  lines.push(`    Shift minimum: ${a.min_hours_per_shift || 4} billed hours`);
  lines.push("");
  const req = [];
  if (Array.isArray(a.required_tests) && a.required_tests.length) {
    req.push(`Required tests/certificates: ${a.required_tests.join(", ")}`);
  }
  if (a.bg_check_required) req.push("Background check required for this order.");
  if (a.drug_test_required) req.push("Drug screening required for this order.");
  if (req.length) {
    lines.push("REQUIREMENTS");
    for (const r of req) lines.push(`    ${r}`);
    lines.push("");
  }
  lines.push("TERMS");
  if (a.agreement_id) {
    lines.push("    Issued under the parties' signed Service Agreement. If this confirmation and the");
    lines.push("    Agreement ever disagree on rates, this confirmation governs the rates for this order.");
  } else {
    lines.push("    The Agency is the employer of record for all assigned workers. The Client confirms");
    lines.push("    each worker's hours before payroll and billing; confirmed hours are the hours billed.");
    lines.push("    The Client will not assign duties outside this order without an amended confirmation.");
  }
  if (a.payment_terms) lines.push(`    Payment terms: ${a.payment_terms}.`);
  lines.push("    A shift cancelled with less than 24 hours' notice may be billed at the shift minimum.");
  lines.push("");
  lines.push("This confirmation governs billing for this order until a newer numbered");
  lines.push("confirmation for the same order replaces it.");
  return lines.join("\n");
}
