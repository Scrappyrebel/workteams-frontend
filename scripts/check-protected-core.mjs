import { execFileSync } from "node:child_process";

const protectedPaths = [
  "app/api/time/**",
  "app/app/[companyId]/time/**",
  "lib/punch-outbox.mjs",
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
  ".github/CODEOWNERS",
  ".github/workflows/protected-core.yml",
  "scripts/check-protected-core.mjs",
  "docs/PROTECTED_CORE_INVENTORY.md",
];

function matches(pattern, file) {
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0, -3);
    return file === prefix || file.startsWith(prefix + "/");
  }
  return file === pattern;
}

function isProtected(file) {
  return protectedPaths.some((pattern) => matches(pattern, file)) ||
    enforcementPaths.some((pattern) => matches(pattern, file));
}

function hasOwnerApproval(body = "") {
  return /^PROTECTED_CORE_APPROVAL:\s*OWNER-REVIEWED\s*$/m.test(body);
}

export function evaluateProtectedChanges(changedFiles, body = "") {
  const protectedChanges = changedFiles.filter(isProtected);
  if (!protectedChanges.length) return { allowed: true, protectedChanges };
  return { allowed: hasOwnerApproval(body), protectedChanges };
}

function selfTest() {
  if (!evaluateProtectedChanges(["app/company/new-department/page.tsx"]).allowed) {
    throw new Error("Unrelated expansion was incorrectly blocked.");
  }
  if (evaluateProtectedChanges(["app/api/time/**"]).allowed) {
    throw new Error("Unauthorized protected change was incorrectly allowed.");
  }
  if (!evaluateProtectedChanges(
    ["app/api/time/**"],
    "PROTECTED_CORE_APPROVAL: OWNER-REVIEWED",
  ).allowed) {
    throw new Error("Owner-reviewed protected change was incorrectly blocked.");
  }
  if (evaluateProtectedChanges(["scripts/check-protected-core.mjs"]).allowed) {
    throw new Error("Enforcement change bypass was incorrectly allowed.");
  }
  console.log("workteams-frontend protected-core policy self-test passed.");
}

function changedFiles(base) {
  return execFileSync(
    "git",
    ["diff", "--name-only", "--diff-filter=ACMRTUXB", base + "...HEAD"],
    { encoding: "utf8" },
  ).split("\n").map((file) => file.trim()).filter(Boolean);
}

const args = new Set(process.argv.slice(2));
if (args.has("--self-test")) selfTest();

if (args.has("--base")) {
  const index = process.argv.indexOf("--base");
  const base = process.argv[index + 1];
  if (!base) throw new Error("--base requires a commit SHA.");
  const result = evaluateProtectedChanges(changedFiles(base), process.env.PR_BODY || "");
  if (!result.allowed) {
    console.error("Protected core change rejected.");
    console.error("Changed protected paths:");
    for (const file of result.protectedChanges) console.error("- " + file);
    console.error("");
    console.error("Owner authorization is required. Add this exact line to the PR description only after owner review:");
    console.error("PROTECTED_CORE_APPROVAL: OWNER-REVIEWED");
    process.exit(1);
  }
  console.log(result.protectedChanges.length
    ? "Protected core change has the required owner-review declaration; CODEOWNERS review is still required."
    : "No protected core paths changed.");
}
