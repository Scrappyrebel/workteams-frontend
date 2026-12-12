// Clock-out employee-state drill (Wendy's online clock-out rule,
// Dec 12, 2026).
//
// The rule: displaying proof-pending warnings does not by itself
// enforce the original online clock-out rule. The EMPLOYEE's own
// state between the stamp and server-verified proof must read
// clock-out-incomplete / proof-required — never "clocked out" —
// while the finishing timestamp is already preserved server-side.
//
// Before this fix, the time page announced "✅ Clocked out —
// confirmed." the moment the stamp landed (even while the
// walkthrough was still uploading), and when /complete refused for
// missing proof the notice read "Clocked out successfully. Shift
// proof is still pending: ..." — the employee side closed as done
// while only warnings chased the proof. This drill pins the
// corrected notices and the invariants around them:
//   * no employee-facing notice declares the clock-out confirmed /
//     successful while required proof is outstanding;
//   * the stamp, the still-uploading state, and the /complete
//     refusal all pair "finishing time saved — confirmed, and it
//     cannot be lost" with "your clock-out is NOT complete yet";
//   * the proof component stays mounted for the stamped entry and
//     a pending entry resurfaces via the upload_pending finder on
//     the employee's own screen at next open;
//   * server-side, /complete still verifies the actual stored
//     proof (savedProofExists) and refuses with 409 pending kinds
//     BEFORE upload_pending is ever cleared.
// Run: node scripts/check-clock-out-employee-state.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const pageSource = readFileSync(
  new URL("../app/app/[companyId]/time/page.js", import.meta.url),
  "utf8"
);
const completeSource = readFileSync(
  new URL("../app/api/time/clock-out/complete/route.js", import.meta.url),
  "utf8"
);

// --- The discrepancy itself is gone --------------------------------
assert.doesNotMatch(pageSource, /✅ Clocked out — confirmed/, "no 'Clocked out — confirmed' notice remains");
assert.doesNotMatch(pageSource, /Clocked out successfully/, "no 'Clocked out successfully' notice remains");
console.log("ok - discrepancy wording removed from the employee flow");

// --- Stamp + outstanding proof reads incomplete --------------------
assert.match(
  pageSource,
  /Finishing time saved — confirmed, and it cannot be lost\. ⚠ Your clock-out is NOT complete yet: the walkthrough is still uploading or needs Retry/,
  "stamp with uploads in flight reads NOT complete"
);
assert.match(
  pageSource,
  /Finishing time saved — confirmed, and it cannot be lost\. ⚠ Your clock-out is NOT complete yet: required shift proof is still pending/,
  "a /complete refusal reads NOT complete, timestamp cannot be lost"
);
assert.match(
  pageSource,
  /your clock-out is NOT complete yet — shift proof still needs attention/,
  "late proof finalization failure reads NOT complete"
);
assert.match(
  pageSource,
  /your clock-out is not complete until they land and verify/,
  "still-uploading finalization notice reads not complete"
);
console.log("ok - every proof-outstanding notice reads clock-out-incomplete");

// --- Obligation stays mounted and resurfaces ------------------------
assert.match(pageSource, /setProofEntry\(open\)/, "the stamped entry stays mounted in the proof section");
assert.match(
  pageSource,
  /e\.clock_out && e\.upload_pending/,
  "a pending entry resurfaces on the employee's own screen at next open"
);
console.log("ok - obligation stays mounted and resurfaces at next open");

// --- Server: stored-proof verification precedes clearing -----------
assert.match(completeSource, /Required walkthrough video has not finished uploading\./, "missing video refuses with a pending kind");
assert.match(completeSource, /Required book proof is pending/, "missing book proof refuses with a pending kind");
const verifyIdx = completeSource.indexOf("savedProofExists");
const clearIdx = completeSource.indexOf("upload_pending: false");
assert.ok(verifyIdx > -1 && clearIdx > verifyIdx, "upload_pending clears only after stored proof verifies");
console.log("ok - server: stored-proof verification precedes clearing upload_pending");

console.log("check-clock-out-employee-state: PASS");
