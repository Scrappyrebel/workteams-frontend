// Guard for the company picker depth pass (D-WT-10, app/app/page.js).
// The picker was verified sound in structure (membership-scoped
// read, invite-claim banner, wrong-company "Shift today" badge
// that can never fail the picker) but its memberships read
// IGNORED its error: a failed read looked exactly like "You're
// not on any team yet" and the create form invited a duplicate
// company. The pass binds the error (fail-closed, form hidden),
// and shows each company's subscription standing on its card
// using columns already inside the browser column grants.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const page = readFileSync("app/app/page.js", "utf8");

// The repaired read.
check(page.includes("error: membersErr"), "picker: memberships read binds its error");
check(page.includes("A failed load is not an empty list"), "picker: fail-closed load message present");
check(page.includes("setLoadError("), "picker: load error state is set");
check(
  /!loadError && memberships\.length === 0/.test(page),
  "picker: empty-state copy is suppressed on a failed load"
);
check(
  // PIN REVISION (2026-11-30, owner's company-creation ruling):
  // the form's guard gained the platformOwner term — creation is
  // owner-side only now (migration 104 enforces it in the
  // database too). The loadError term still hides it on a failed
  // load, which is what this pin exists to protect.
  page.includes("{!loadError && platformOwner && (") && page.includes("<form onSubmit={createCompany}>"),
  "picker: create form is hidden on a failed load (no duplicate-company trap)"
);

// Standing visibility (columns inside the existing grants).
check(
  page.includes("companies(id, name, tier, subscription_status, is_complimentary)"),
  "picker: membership read selects the granted standing columns"
);
check(
  page.includes('subscription_status !== "active"'),
  "picker: non-active subscription warning renders conditionally"
);
check(page.includes("Complimentary company"), "picker: complimentary marker renders");

// Owner display (Wendy, 2026-11-16): the subscription warning never
// tells a company's owner to "check with the owner", and an
// owner-exempt (complimentary) company carries no such warning for
// anyone; her companies are named "Pro Plus" on the card.
check(
  page.includes('m.role !== "owner"') && page.includes("!m.companies?.is_complimentary"),
  "picker: subscription warning is suppressed for owners and owner-exempt companies"
);
check(
  page.includes("planDisplayName(m.companies)"),
  "picker: card names the plan via planDisplayName (Pro Plus for owner-exempt companies)"
);

// Verified behavior pinned unchanged.
check(page.includes('.eq("user_id", u.id)'), "picker: read stays scoped to the signed-in user");
check(page.includes("linkMemberOnSignIn"), "picker: invite-claim on sign-in intact");
check(page.includes("Shift today"), "picker: wrong-company shift-today badge intact");
check(page.includes('tier: "starter"'), "picker: new companies still start on Starter");
check(page.includes('role: "owner"'), "picker: creator still becomes owner");

if (failures > 0) {
  console.error("check-company-picker-depth: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-company-picker-depth: OK");
