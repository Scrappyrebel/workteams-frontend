import { NextResponse } from "next/server";
import { TEMP_AGENCY_OPEN } from "./lib/temp-agency-release.mjs";
export function middleware() {
  if (!TEMP_AGENCY_OPEN || process.env.TEMP_AGENCY_OPEN !== "true") return NextResponse.json(
    { error: "Temporary staffing is not available right now." },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
  return NextResponse.next();
}
export const config = { matcher: ["/api/temp/:path*", "/api/portal/temp/:path*"] };
