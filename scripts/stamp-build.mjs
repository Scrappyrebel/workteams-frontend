// Runs on every supported npm build. Runtime never invents a replacement
// stamp: the actual compiled artifact and root version receipt agree.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const development = process.argv.includes("--dev");
const deploymentId = process.env.VERCEL_DEPLOYMENT_ID || null;
if (!development && process.env.VERCEL === "1" && !/^dpl_[A-Za-z0-9_-]{6,100}$/.test(deploymentId || "")) {
  throw new Error("WorkTeams production build requires the actual Vercel deployment ID.");
}
const build = development ? null : `wt-${deploymentId || "isolated"}-${randomUUID()}`;
const stamp = { build, deploymentId, gitCommit: process.env.VERCEL_GIT_COMMIT_SHA || null };
mkdirSync(fileURLToPath(new URL("../generated/",import.meta.url)), { recursive: true });
writeFileSync(fileURLToPath(new URL("../generated/wt-build.json",import.meta.url)), JSON.stringify(stamp)+"\n");
console.log(build ? "Stamped WorkTeams build " + build : "WorkTeams development (automatic release check disabled)");
