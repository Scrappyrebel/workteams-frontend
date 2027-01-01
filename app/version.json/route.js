import stamp from "../../generated/wt-build.json";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export async function GET() {
  return Response.json(stamp, {
    status: stamp.build ? 200 : 503,
    headers: {
      "Cache-Control": "private, no-store, no-cache, max-age=0, must-revalidate",
      "CDN-Cache-Control": "no-store",
      "Vercel-CDN-Cache-Control": "no-store",
    },
  });
}
