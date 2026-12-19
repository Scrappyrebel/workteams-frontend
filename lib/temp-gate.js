// Temp staffing — the SERVER-side placement gate (Group C2).
//
// Until C2, the test-to-place gate lived only in the dashboard's
// assign button (client-side). The shift-offer door had no gate at
// all: a temp could accept an offer and be assigned with none of the
// lane's required tests passed. This is the one gate every server
// path runs before a placement is created:
//
//   1. an approved application on file;
//   2. every required test for the lane passed and unexpired
//      (lib/temp-tests laneGateStatus — the same rule the dashboard
//      shows, so the two can never disagree);
//   3. when the CLIENT requires it: a clear background check and a
//      negative drug test on the worker's record.
//
// Returns { ok, reasons[] } — reasons are plain sentences the caller
// can show the manager or the temp as-is.

import {
  mergeTestRecords,
  testRecordsFromSkills,
  testRecordsFromTableRows,
  laneGateStatus,
} from "./temp-tests";
import { STAFFING_TRAINING_VERSION } from "./temp-staffing-training.mjs";

export async function placementGate(db, { companyId, memberId, lane, profile }) {
  const reasons = [];

  const { data: app } = await db
    .from("temp_applications")
    .select("*")
    .eq("company_id", companyId)
    .eq("member_id", memberId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!app) {
    return { ok: false, reasons: ["No application on file for this worker."] };
  }
  if (app.status !== "approved") {
    reasons.push("The application is not approved yet.");
  }

  // Staffing orientation is a placement requirement, not merely a page the
  // worker opened. Require the current course version and the manager's
  // observed-practice approval. This server check is repeated inside the
  // locked acceptance transaction so it cannot be bypassed by a stale read.
  const { data: training, error: trainingError } = await db
    .from("temp_staffing_training_completions")
    .select("id")
    .eq("company_id", companyId)
    .eq("member_id", memberId)
    .eq("role", "worker")
    .eq("course_version", STAFFING_TRAINING_VERSION)
    .not("approved_at", "is", null)
    .maybeSingle();
  if (trainingError || !training) {
    reasons.push("Current staffing orientation and manager sign-off are required.");
  }

  const [{ data: rows }, { data: skills }] = await Promise.all([
    db.from("temp_test_records").select("*")
      .eq("company_id", companyId).eq("member_id", memberId),
    db.from("temp_member_skills").select("*").eq("member_id", memberId),
  ]);
  const records = mergeTestRecords(
    testRecordsFromSkills(skills || []),
    testRecordsFromTableRows(rows || [])
  );
  const gate = laneGateStatus(records, lane || "cleaning");
  for (const t of gate.missing) {
    reasons.push(
      t.expired
        ? `${t.label} — the pass on file expired ${t.expiredOn}.`
        : `Missing required test: ${t.label}.`
    );
  }

  if (profile?.bg_check_required && app.bg_check_status !== "clear") {
    reasons.push("This client requires a clear background check first.");
  }
  if (profile?.drug_test_required && app.drug_test_status !== "negative") {
    reasons.push("This client requires a negative drug test first.");
  }

  return { ok: reasons.length === 0, reasons };
}

// Resolve the client profile behind a job request (for its screening
// requirements). Returns null when the request or profile is absent —
// the gate then runs on tests + approval alone.
export async function profileForRequest(db, companyId, requestId) {
  if (!requestId) return null;
  const { data: request } = await db
    .from("temp_job_requests")
    .select("client_profile_id")
    .eq("id", requestId)
    .eq("company_id", companyId)
    .maybeSingle();
  if (!request?.client_profile_id) return null;
  const { data: profile } = await db
    .from("temp_client_profiles")
    .select("bg_check_required, drug_test_required")
    .eq("id", request.client_profile_id)
    .maybeSingle();
  return profile || null;
}
