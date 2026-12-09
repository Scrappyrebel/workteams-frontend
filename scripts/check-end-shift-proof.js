// Regression guard: end-of-shift proof (MediaRecorder repair).
// Fails the build unless the required behaviors remain in the source.
// Run: node scripts/check-end-shift-proof.js
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

let failures = [];
if (!read("app/app/[companyId]/time/page.js").includes("key={JSON.stringify([company.id, member.id, evidenceEntry.id])}")) failures.push("Proof panel must reset between shifts");
const panel = read("components/EndShiftProof.js");
if (panel.includes("safe to clock out") || !panel.includes('recState === "uploaded" && videoSaved') || !panel.includes("Walkthrough video still required") || panel.includes("window.__endShiftVideoBlob")) failures.push("Book-only proof must not complete walkthrough");
function check(name, file, test) {
  let src;
  try { src = read(file); }
  catch { failures.push(`${name}: file missing (${file})`); return; }
  if (!test(src)) failures.push(`${name}: FAILED in ${file}`);
  else console.log(`ok - ${name}`);
}

const C = "components/EndShiftProof.js";
const T = "app/app/[companyId]/time/page.js";
const CO = "app/api/time/clock-out/route.js";
const CC = "app/api/time/clock-out/complete/route.js";
const OI = "lib/clockout-intent.mjs";

// 0. A blocked online proof attempt preserves its original time and identity.
check("durable clock-out intent module", OI, (s) =>
  s.includes("createClockOutIntent") && s.includes("saveClockOutIntent") &&
  s.includes("readClockOutIntent") && s.includes("clearClockOutIntent"));
check("proof retry reuses original clock-out intent", T, (s) =>
  s.includes("createClockOutIntent") && s.includes("intent.punchId") &&
  s.includes("intent.tappedAtMs") && s.includes("saveClockOutIntent"));
check("outbox accepts original ID/time for idempotent retry", "lib/punch-outbox.mjs", (s) =>
  s.includes("intent.id || newPunchId()") && s.includes("intent.tappedAtMs") &&
  s.includes("receipts.has(intent.id)"));

// 1. MediaRecorder live capture exists.
check("MediaRecorder live capture", C, (s) => s.includes("new MediaRecorder("));
// 2. iOS uses recorder.start() with NO repeating timeslice.
check("iOS plain start()", C, (s) => s.includes("if (isiOS) recorder.start();"));
// 3. Pause calls recorder.pause().
check("pause() on recorder", C, (s) => s.includes("r.pause()"));
// 4. Pause does NOT force requestData() (ignore comments).
check("no requestData before pause/stop", C, (s) => {
  const code = s.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  return !code.includes("requestData(");
});
// 5. Resume calls recorder.resume().
check("resume() on recorder", C, (s) => s.includes("r.resume()"));
// 6. Paused time excluded from 10-minute counter.
check("active-time tracking", C, (s) =>
  s.includes("activeMsRef") && s.includes("Paused time does NOT count") || s.includes("excludes paused"));
// 7. Video upload is resumable and chunked.
check("TUS resumable chunked upload", C, (s) =>
  s.includes("new tus.Upload") && s.includes("chunkSize") && s.includes("retryDelays"));
// 8. Clock-out timestamp saves before proof upload completes.
check("phase-1 clock-out first", T, (s) =>
  s.includes('await api("/api/time/clock-out"') && s.includes('setProofEntry(open)') &&
  !s.includes('await proofRef.current.waitForUploads()'));
check("recording retained after clock-out", T, (s) =>
  s.includes('evidenceEntry &&') && s.includes("hasUnsavedRecording") &&
  s.includes("onProofUploaded={finalizeProofUpload}"));
check("multipart 10-minute upload", C, (s) =>
  s.includes("VIDEO_PART_BYTES = 40 * 1024 * 1024") &&
  s.includes("workteams-walkthrough-parts") && s.includes("uploadTusFile(") &&
  !s.includes('Try a shorter walkthrough'));
check("failed uploads preserve retry", C, (s) =>
  s.includes("recordingRef.current = blob") &&
  s.includes("hasUnsavedRecording()") &&
  s.includes("setUploadFailed(true)"));
check("multipart playback protected", "components/PrivateWalkthroughPlayer.js", (s) =>
  s.includes('info?.kind !== "workteams-walkthrough-parts"') &&
  s.includes('storage.from("shift-videos").download(part)') &&
  s.includes('new Blob(chunks'));
check("multipart deletion removes all parts", "app/app/[companyId]/shift-videos/page.js", (s) =>
  s.includes("paths = [...manifest.parts, video.video_url]"));
check("playback-only WebM seek repair", "components/PrivateWalkthroughPlayer.js", s =>
  s.includes("repairWebmPlayback(") && s.includes("durationSeconds") &&
  s.includes('storage.from("shift-videos").download(storagePath)') &&
  s.includes('URL.createObjectURL(fixed?.blob || blob)'));
check("repair preserves original evidence", "lib/webm-playback-repair.mjs", s =>
  s.includes("export async function repairWebmPlayback") &&
  s.includes("new Blob(parts, { type: blob.type })") &&
  !s.includes(".upload(") && !s.includes(".update("));
// 9. Retry does not create a new timestamp (idempotent clock-out).
check("idempotent clock-out", CO, (s) =>
  s.includes("alreadyClosed") && !s.includes('status: 409') || s.includes("alreadyClosed"));
// 10. Video and book proof attach independently.
check("independent proof attach", C, (s) =>
  s.includes('kind: "walkthrough"') && s.includes('kind: "book"'));
// 11. Final proof completion checks company policy server-side.
check("server-side policy check", CC, (s) =>
  s.includes("require_walkthrough_video") && s.includes("require_book_photo"));
// 12. beforeunload guard for in-flight uploads.
check("leave-page protection", T, (s) => s.includes("beforeunload"));
// 13. 7-day expiry on videos (retention).
check("video expiry", "app/app/[companyId]/shift-videos/page.js", (s) =>
  s.includes("video_expires_at") || s.includes("7 * 24"));
// 14. Required book-photo control is obvious on mobile.
check("book photo control", C, (s) =>
  s.includes("Take book photo") && s.includes('capture="environment"'));
// 15. Full workflow reachable from Time Clock.
check("time page integration", T, (s) => s.includes("EndShiftProof"));

// Verified proof receipts: an uploaded-looking progress bar isn't proof.
check("verified video receipt", C, (src) =>
  src.includes("verifiedObject") && src.includes("verifiedRow") &&
  src.includes("Walkthrough uploaded and verified"));
check("clock-out isn't video receipt", T, (src) =>
  src.includes("No walkthrough video was saved for this shift") &&
  src.includes("Walkthrough video uploaded and verified"));
check("clock-out keeps proof pending", T, (src) =>
  src.includes("if (!awaitingProof)") &&
  src.includes("clockedOutEntryIdRef.current !== entryId"));
check("video listing errors visible", "app/app/[companyId]/shift-videos/page.js", (src) =>
  src.includes("Refresh videos") && src.includes("setListError") &&
  src.includes("if (plain.error) throw plain.error"));

// No-book path: the employee can check a box instead of taking a fake photo.
// Persist a manager-visible note, validate it on the server, and keep
// timestamp saving independent from optional proof upload completion.
check("no-book checkbox visible", C, (src) =>
  src.includes('type="checkbox"') &&
  src.includes('No communication book at this location') &&
  src.includes('checked={noBookAtLocation}'));
check("no-book photo exemption", C, (src) =>
  src.includes('noBookAtLocation ? (') &&
  src.includes('onChange={(e) => handleNoBookChange(e.target.checked)}') &&
  src.includes('noBookSelectedRef.current'));
check("no-book manager report and retry", C, (src) =>
  src.includes('from("comm_book").insert') &&
  src.includes('message: NO_COMMUNICATION_BOOK_NOTE') &&
  src.includes('Retry no-book report') &&
  src.includes('noBookSavedRef.current = true'));
check("no-book persisted policy exception", CC, (src) =>
  src.includes('NO_COMMUNICATION_BOOK_NOTE') &&
  src.includes('.eq("member_id", member.id)') &&
  src.includes('.eq("time_entry_id", entryId)') &&
  src.includes('.is("photo_url", null)') &&
  src.includes('if (!noBook)'));
check("clock-out never waits for book report", T, (src) =>
  src.includes('await api("/api/time/clock-out"') &&
  !src.includes('await proofRef.current.waitForUploads()') &&
  src.includes('setProofEntry(open)'));

const SV = "app/app/[companyId]/shift-videos/page.js";
const CB = "app/app/[companyId]/comm-book/page.js";
const EX = "lib/evidence-export.js";
check("private evidence export reconstructs large video", EX, src =>
  src.includes('kind !== "workteams-walkthrough-parts"') &&
  src.includes('new Blob(chunks') &&
  src.includes('.storage.from(bucket).download('));
check("owner-only video share and saved copy", SV, src =>
  src.includes('if (!isManager || exportingId) return') &&
  src.includes('↗ Share') &&
  src.includes('↓ Save copy') &&
  src.includes('preparedShare'));
check("owner-only communication book photo share", CB, src =>
  src.includes('canExport={isManager}') &&
  src.includes('Share book photo') &&
  src.includes('Save copy') &&
  src.includes('Open phone sharing options'));
check("browser native file share and download fallback", EX, src =>
  src.includes('navigator.share({ files: [file]') &&
  src.includes('navigator.canShare({ files: [file]') &&
  src.includes('link.download = filename') &&
  !src.includes('getPublicUrl('));

// Cache name bumped v3 -> v4 by the offline-clock build (2026-11-21),
// then v4 -> v5 for safe installs, v6 for cold clocks, v7 for embedded clocks:
// the purge-on-activate behaviour this pin protects is unchanged, and
// scripts/styles are still network-first with no-store below.
check("installed WorkTeams never keeps an old recorder script", "public/sw.js", src =>
  src.includes("workteams-v8-cold-clock-20261125") &&
  src.includes('fetch(request, { cache: "no-store" })') &&
  !src.includes("if (hit) return hit"));
// Automatic ten-minute recording stop. The recorder must stop itself, not
// merely display a countdown and wait for a manual tap.
check("one-shot automatic stop at ten active minutes", C, src =>
  src.includes("const MAX_ACTIVE_VIDEO_MS = MAX_VIDEO_SECONDS * 1000") &&
  src.includes("setTimeout(() => finishRecording(true), remaining)") &&
  src.includes("if (active >= MAX_ACTIVE_VIDEO_MS) finishRecording(true)"));
check("pause excludes time from automatic stop", C, src =>
  src.includes("clearTimeout(deadlineTimerRef.current)") &&
  src.includes("activeMsRef.current += pauseAt - segStartRef.current") &&
  src.includes("function resumeRecording()") &&
  src.includes("armAutoStopDeadline()"));
check("automatic stop immediately triggers real upload", C, src =>
  src.includes("recorder.onstop = () => {") &&
  src.includes("recordingRef.current = blob") &&
  src.includes("uploadVideo(blob)") &&
  src.includes('setRecState("uploading")') &&
  src.includes("setRecState(\"finishing\")"));
check("automatic stop avoids duplicate stop or discarded video", C, src =>
  src.includes("stopRequestedRef.current = true") &&
  src.includes("if (!r || ![\"recording\", \"paused\"].includes(r.state) || stopRequestedRef.current) return") &&
  src.includes('["recording", "paused", "finishing", "recorded", "uploading"]') &&
  src.includes("setUploadFailed(true)") &&
  src.includes("retryVideoUpload()"));
check("ten minute auto-upload explained on recorder", C, src =>
  src.includes("Automatically stops and starts uploading at 10 minutes") &&
  src.includes("stopping recording and starting upload automatically") &&
  src.includes("Paused time does not count"));

const SAFE = "lib/safe-shift-video-upload.js";
check("every alternate video upload uses the safe multipart path", SAFE, src =>
  src.includes("40 * 1024 * 1024") &&
  src.includes('kind: "workteams-walkthrough-parts"') &&
  src.includes('from("shift-videos").info(objectPath)') &&
  src.includes('return destination'));
check("shift video page never uploads an oversized single object", SV, src =>
  src.includes("uploadShiftVideoSafely({") && src.includes("MAX_VIDEO_BYTES") &&
  !src.includes("new tus.Upload(file, {"));
check("quick video picker never uploads an oversized single object", "components/ShiftVideoQuick.js", src =>
  src.includes("uploadShiftVideoSafely({") &&
  !src.includes("new tus.Upload(file, {"));
// Proof required by default + employee override (spec 2026-10-23, mig 052).
const OV = "app/api/time/clock-out/override/route.js";
const PP = "lib/proof-policy.js";
const MIG = "supabase/052_proof_required_default_override.sql";
check("proof policy tolerant read (absence = required)", PP, (s) =>
  s.includes("!== false") && s.includes("proofRequired"));
check("override requires a persisted reason", OV, (s) =>
  s.includes("shift_proof_overrides") && s.includes("cleanReason") &&
  s.includes("proof_override_used: true"));
check("completion accepts a persisted override only after finishing time", CC, (s) =>
  s.includes("shift_proof_overrides") && s.includes('overrideKinds.has("walkthrough")') &&
  s.includes('overrideKinds.has("book")') && s.includes("proof_override_used") &&
  s.includes("if (!validateOnly && !overrideError)"));

check("employee override control with required reason", C, (s) =>
  s.includes("I can't upload this") && s.includes("Save override reason") &&
  s.includes('"/api/time/clock-out/override"') && s.includes("renderProofOverride"));
check("audited override rehydrates without becoming online proof", C, (s) =>
  s.includes("hasExistingBookOverride") &&
  s.includes("setBookOverrideStatus(\"saved\")") &&
  s.includes("The original capture remains in the entry-scoped vault") &&
  s.includes("return photoSavedRef.current;"));
check("migration 052 defaults + override table + existing companies on", MIG, (s) =>
  s.includes("alter column require_walkthrough_video set default true") &&
  s.includes("alter column require_book_photo set default true") &&
  s.includes("create table if not exists public.shift_proof_overrides") &&
  s.includes("set require_walkthrough_video = true") &&
  s.includes("grant select, insert, update, delete on public.shift_proof_overrides to authenticated"));

if (failures.length) {
  console.error("\nREGRESSION FAILURES:");
  failures.forEach((f) => console.error("  x " + f));
  process.exit(1);
}
console.log("\nAll end-of-shift proof guards passed.");




// St. Joseph failed-book-upload recovery: selecting "I can't upload this
// book photo" must preserve the original entry-scoped capture for retry.
// The override is an audit exception, not permission to delete or replace
// the failed photo, and the vault must never be reusable by another shift.
{
  const endShift = fs.readFileSync(new URL("../components/EndShiftProof.js", import.meta.url), "utf8");
  const overrideStart = endShift.indexOf("async function saveProofOverride");
  const overrideEnd = endShift.indexOf("function renderProofOverride", overrideStart);
  assert.ok(overrideStart >= 0 && overrideEnd > overrideStart, "per-kind proof override function is present");
  const override = endShift.slice(overrideStart, overrideEnd);
  assert.match(override, /kind, reason/, "override submits the proof kind and audited reason");
  assert.match(override, /companyId, entryId/, "override is tied to the current shift");
  assert.doesNotMatch(override, /vaultRemove|setPhotoFile\(null\)|clear.*photo/i, "book override does not delete or replace the queued capture");
  assert.match(endShift, /vaultGet\(entryId, "photo"\)/, "failed book photo is recovered only for the current entry");
  assert.match(endShift, /await uploadPhoto\(file\)/, "reconnection retries the original book file through the normal upload path");
  assert.match(endShift, /vaultRemove\(entryId, "photo"\)/, "the queued photo is removed only after verified upload/receipt");
  assert.match(endShift, /const path = \`\$\{companyId\}\/\$\{entryId\}\/book-/, "book object path is entry-scoped and cannot carry into another shift");
  console.log("ok - failed book upload override preserves the original entry-scoped photo for retry");
}








