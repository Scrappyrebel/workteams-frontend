// Temp staffing — FCRA background-check texts.
//
// The Fair Credit Reporting Act (15 USC 1681b(b)(2)) requires the
// disclosure that a consumer report may be obtained for employment
// purposes to be made in a document that consists SOLELY of the
// disclosure, with the applicant's written authorization obtained
// before the report is ordered. Burying the paragraph inside a long
// application form does not meet that standard — this builder produces
// the standalone document, and the apply route snapshots the exact
// text onto the application so the file can prove what was shown.
//
// Before any adverse action based on the report, 1681b(b)(3) requires
// a pre-adverse-action notice with a copy of the report and the CFPB
// summary of rights, a reasonable waiting period, then a final notice.
// The adverse-action log (migration 109) records each step.

export function buildFcraDisclosureText(agencyName) {
  const agency = agencyName || "The agency";
  return [
    "DISCLOSURE REGARDING BACKGROUND INVESTIGATION",
    "",
    `${agency} ("the Agency") may obtain information about you from a third-party`,
    "consumer reporting agency for employment purposes. As a result, you may be",
    "the subject of a consumer report and/or an investigative consumer report",
    "which may include information about your character, general reputation,",
    "personal characteristics, and/or mode of living, and which can involve",
    "personal interviews with sources such as your neighbors, friends, or",
    "associates. These reports may contain information regarding your criminal",
    "history, social security verification, motor vehicle records (\"driving",
    "records\"), credit history, education verification, employment history,",
    "professional licensing, drug screening, and workers' compensation claims.",
    "",
    "You have the right, upon written request made within a reasonable time, to",
    "request whether a consumer report has been run about you, disclosure of",
    "the nature and scope of any investigative consumer report, and a copy of",
    "your report. The scope of this disclosure is limited to the information in",
    "this document; it is the complete and standalone disclosure required by",
    "the Fair Credit Reporting Act, 15 U.S.C. section 1681b(b)(2).",
    "",
    "The consumer reporting agency that furnishes any report will be named in",
    "your file, together with its address and telephone number, and a copy of",
    "the federal Summary of Your Rights under the Fair Credit Reporting Act",
    "will be provided to you before any adverse action is taken based in whole",
    "or in part on a report.",
  ].join("\n");
}

export const FCRA_SUMMARY_RIGHTS_NOTE =
  "A Summary of Your Rights Under the Fair Credit Reporting Act (CFPB) must be " +
  "given to the applicant with the pre-adverse-action notice, together with a " +
  "copy of the report. Record both enclosures in the log below.";
