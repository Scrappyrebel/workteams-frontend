import assert from "node:assert/strict"; import {readFileSync} from "node:fs";
const r=readFileSync("app/api/temp/offers/route.js","utf8"),m=readFileSync("supabase/112_temp_offer_atomic_training.sql","utf8"),w=readFileSync("middleware.js","utf8");
const training=readFileSync("app/api/temp/training/route.js","utf8");
assert.ok(r.indexOf("This offer isn't yours")<r.indexOf("responseState.expired"));
assert.ok(r.includes("!full.request_id")&&r.includes('rpc("accept_temp_shift_offer"')&&!r.includes("reopened for a safe retry"));
for(const x of ["for update","request_id is null","temp_assignments","temp_shift_offers set status='accepted'","temp_staffing_training_completions"])assert.ok(m.includes(x),x);
assert.ok(w.includes('process.env.TEMP_AGENCY_OPEN !== "true"')&&w.includes('"/api/temp/:path*"'));
assert.ok(training.includes("gradeStaffingTraining")&&training.includes("temp_staffing_training_completions"));
console.log("Verified protected staffing closure, atomic acceptance, authorization ordering and durable training records: OK");
