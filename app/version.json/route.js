export const dynamic = "force-dynamic";

// The app's version document. /api/version serves the monitoring hub;
// this serves the app's own build checker. Both are generated from the
// same deployment values, so their stamps always match: the checker
// compares the stamp baked into its bundle against this document's.
export async function GET() {
  const gitCommit = process.env.VERCEL_GIT_COMMIT_SHA || "unknown";
  const deploymentId = process.env.VERCEL_DEPLOYMENT_ID || "unknown";
  return Response.json(
    {
      application: "WorkTeams",
      build: gitCommit === "unknown" ? "unknown" : gitCommit + "@" + deploymentId,
      gitCommit,
      deploymentId,
      time: new Date().toISOString(),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
