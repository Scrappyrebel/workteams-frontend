// Guard for the temp placement-gate build (C2, 2026-12-01).
// Pins: the janitorial battery at factory depth (HazCom, bloodborne
// pathogens, PPE, methods — screening record kept); the revised
// HazCom standard named in the content; expired passes stop
// satisfying the gate; ONE server gate shared by both offer doors
// (create + accept); the credential-expiry strip in the pool.
import { readFileSync } from "node:fs";

let failures = 0;
function check(cond, msg) {
  if (!cond) {
    console.error("FAIL: " + msg);
    failures += 1;
  }
}

const lib = readFileSync("lib/temp-tests.js", "utf8");
for (const key of ["cleaning-screening", "cleaning-hazcom", "cleaning-bbp", "cleaning-ppe", "cleaning-methods"]) {
  check(lib.includes(`key: "${key}"`), "gates: cleaning battery member — " + key);
}
check((lib.match(/requiredIn: \["cleaning"\]/g) || []).length >= 5, "gates: the battery is required for cleaning placements");
check(lib.includes("revised Hazard Communication standard"), "gates: HazCom content tracks the revised standard");
check(lib.includes("expiresAt") && lib.includes("expired: true"), "gates: expired passes flagged in the gate");
check(lib.includes("export function credentialAlerts"), "gates: credential watch helper exists");

const gate = readFileSync("lib/temp-gate.js", "utf8");
check(gate.includes("placementGate"), "gates: the server gate exists");
check(gate.includes("bg_check_required") && gate.includes("drug_test_required"),
  "gates: client screening requirements enforced");
check(gate.includes("laneGateStatus"), "gates: server gate uses the same rule as the dashboard");

const offers = readFileSync("app/api/temp/offers/route.js", "utf8");
check((offers.match(/placementGate\(db/g) || []).length >= 2, "gates: both offer doors run the gate (create + accept)");
check(offers.includes("This temp can't be placed yet."), "gates: offer creation refuses with the reason");
check(offers.includes("This placement isn't ready yet."), "gates: offer acceptance refuses with the reason");

const page = readFileSync("app/app/[companyId]/temp/page.js", "utf8");
check(page.includes("CredentialAlerts"), "gates: expiry strip mounted in the pool");
const alerts = readFileSync("app/app/[companyId]/temp/CredentialAlerts.js", "utf8");
check(alerts.includes("no longer placeable"), "gates: strip says plainly what an expiry means");

if (failures > 0) {
  console.error("check-temp-gates: " + failures + " failure(s)");
  process.exit(1);
}
console.log("check-temp-gates: OK");
