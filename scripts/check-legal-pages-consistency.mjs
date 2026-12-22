// Guard for the legal-pages verification pass (D-WT-09).
// VERIFICATION ONLY: this pass changed NO legal text — legal
// text is attorney-gated, flagged and never rewritten here.
// What the verification found on current main (2026-11-04):
//   CONSISTENT — both documents name the same provider
//   (Ridgefront Tech LLC, a Missouri limited liability company)
//   and print the identical contact block (same street address),
//   the same contact email, and the same pending-attorney-review
//   footer.
//   The third document this guard once covered — the EULA page —
//   existed solely for the third-party accounting integration
//   Wendy ordered removed from every app on 2026-12-02, so the
//   page is gone with it and the guard covers Terms and Privacy.
//   This guard pins the AS-FOUND state exactly, so any future
//   edit to these facts fails CI until a human reviews it, in
//   either direction.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const pages = {
  terms: readFileSync("app/terms/page.js", "utf8"),
  privacy: readFileSync("app/privacy/page.js", "utf8"),
};

for (const [name, text] of Object.entries(pages)) {
  check(
    text.includes("Ridgefront Tech LLC"),
    name + ": provider entity is Ridgefront Tech LLC"
  );
  check(
    text.includes("29108 State Highway Y, Cabin A"),
    name + ": contact street address matches the other documents"
  );
  check(
    text.includes("Jonesburg, MO 63351"),
    name + ": contact city/state/ZIP matches the other documents"
  );
  check(
    text.includes("pending review by a licensed Missouri business attorney"),
    name + ": the pending-attorney-review footer is present"
  );
}

// Contact-only draft correction for review: use the owner-approved Dec 1
// Ridgefront Tech support address. Attorney-review and other legal pins remain unchanged.
check(
  pages.terms.includes('href="mailto:ridgefronttech@gmail.com"'),
  "terms: approved contact email (ridgefronttech@gmail.com)"
);
check(
  pages.privacy.includes('href="mailto:ridgefronttech@gmail.com"'),
  "privacy: approved contact email (ridgefronttech@gmail.com)"
);

// As-found version stamps (each document amends on its own
// schedule; the dates are pinned so a stamp change is visible).
check(pages.terms.includes("Last updated: October 7, 2026"), "terms: version stamp as found");
check(pages.privacy.includes("Last updated: October 20, 2026"), "privacy: version stamp as found");

if (failures > 0) {
  console.error("check-legal-pages-consistency: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-legal-pages-consistency: OK");
