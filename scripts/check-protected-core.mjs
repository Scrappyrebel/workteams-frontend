import { execFileSync } from "node:child_process";

const protectedPaths = [
  "app/api/time/**",
  "app/app/[companyId]/time/**",
  "lib/punch-outbox.mjs",
  "lib/clockout-intent.mjs",
  "components/EndShiftProof.js",
  "lib/media-vault.mjs",
  "lib/offline-context.mjs",
  "lib/cold-clock-identity.mjs",
  "lib/cold-clock-client.mjs",
  "scripts/build-cold-clock.mjs",
  "public/sw.js",
  "app/app/[companyId]/comm-book/**",
  "lib/no-book-proof.js",
  "app/api/locations/geofence-check/route.js",
  "lib/location-geofence-validation.mjs",
  "lib/workteams-private-b2.mjs",
  "lib/workteams-internal-telegram-delivery.mjs",
  "middleware.js",
  "supabase/**"
];
const enforcementPaths = [
  ".github/CODEOWNERS",".github/workflows/protected-core.yml",".github/workflows/protected-core-enforcement.yml",
  "scripts/check-protected-core.mjs","docs/PROTECTED_CORE_INVENTORY.md",
  "scripts/check-protected-clock.mjs",
  "scripts/check-protected-video.mjs",
  "scripts/check-end-shift-proof.js",
  "scripts/check-proof-completion.mjs",
  "scripts/check-workteams-proof-receipt.mjs",
  "scripts/check-punch-outbox.mjs",
  "scripts/check-punch-recovery.mjs",
  "scripts/check-offline-shift-repair.mjs",
  "scripts/check-timestamp-review.mjs",
  "scripts/check-time-evidence-policy.mjs",
  "scripts/check-offline-clock.mjs",
  "scripts/check-geofence-location.mjs",
  "scripts/check-geofence-toggle.mjs",
  "scripts/check-ios-video-integrity.mjs",
  "scripts/check-workteams-comm-book-photo.mjs"
];

function matches(pattern,file) {
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0,-3);
    return file === prefix || file.startsWith(prefix + "/");
  }
  return file === pattern;
}
function isProtected(file) {
  return protectedPaths.some((pattern)=>matches(pattern,file)) || enforcementPaths.some((pattern)=>matches(pattern,file));
}
function hasOwnerApproval(body="",author="") {
  return author === "Scrappyrebel" && /^PROTECTED_CORE_APPROVAL:\s*OWNER-REVIEWED\s*$/m.test(body);
}
export function evaluateProtectedChanges(changedFiles,body="",bootstrapFiles=[],author="") {
  const protectedChanges = changedFiles.filter((file)=>isProtected(file) && !bootstrapFiles.includes(file));
  return {allowed:protectedChanges.length===0 || hasOwnerApproval(body,author),protectedChanges};
}
function selfTest() {
  if (!evaluateProtectedChanges(["app/company/new-department/page.tsx"]).allowed) throw new Error("Unrelated expansion was incorrectly blocked.");
  if (evaluateProtectedChanges(["app/api/time/**"]).allowed) throw new Error("Unauthorized protected change was incorrectly allowed.");
  if (evaluateProtectedChanges(["app/api/time/**"],"PROTECTED_CORE_APPROVAL: OWNER-REVIEWED").allowed) throw new Error("Unattributed approval marker was incorrectly accepted.");
  if (!evaluateProtectedChanges(["app/api/time/**"],"PROTECTED_CORE_APPROVAL: OWNER-REVIEWED",[],"Scrappyrebel").allowed) throw new Error("Owner-reviewed protected change was incorrectly blocked.");
  if (evaluateProtectedChanges(["scripts/check-protected-core.mjs"]).allowed) throw new Error("Enforcement change bypass was incorrectly allowed.");
  if (!evaluateProtectedChanges(["scripts/check-protected-core.mjs"],"",["scripts/check-protected-core.mjs"]).allowed) throw new Error("Bootstrap file was incorrectly blocked.");
  console.log("workteams-frontend protected-core policy self-test passed.");
}
function changedFiles(base) {
  const rows=execFileSync("git",["diff","--name-status","--diff-filter=ACMRTUXB",base+"...HEAD"],{encoding:"utf8"}).split("\n").map((line)=>line.trim()).filter(Boolean);
  const files=[]; const bootstrapFiles=[];
  for(const row of rows) {
    const parts=row.split(/\s+/); const status=parts[0]; const file=parts.slice(1).join(" ");
    files.push(file);
    if(status==="A" && enforcementPaths.includes(file)) {
      try { execFileSync("git",["cat-file","-e",base+":"+file]); } catch { bootstrapFiles.push(file); }
    }
  }
  return {files,bootstrapFiles};
}
const args=new Set(process.argv.slice(2));
if(args.has("--self-test")) selfTest();
if(args.has("--base")) {
  const index=process.argv.indexOf("--base"); const base=process.argv[index+1];
  if(!base) throw new Error("--base requires a commit SHA.");
  const diff=changedFiles(base); const result=evaluateProtectedChanges(diff.files,process.env.PR_BODY||"",diff.bootstrapFiles,process.env.PR_AUTHOR||"");
  if(!result.allowed) {
    console.error("Protected core change rejected.");
    for(const file of result.protectedChanges) console.error("- "+file);
    console.error("Owner authorization is required after review of defect, paths, correction, risk, and test plan:");
    console.error("PROTECTED_CORE_APPROVAL: OWNER-REVIEWED");
    process.exit(1);
  }
  console.log(result.protectedChanges.length ? "Protected core change has owner-review declaration; CODEOWNERS review is still required." : "No protected core paths changed.");
}
