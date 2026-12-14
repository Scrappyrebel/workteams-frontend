import { NextResponse } from "next/server";
export function middleware(request) {
  if (process.env.TEMP_AGENCY_OPEN !== "true") return NextResponse.json(
    { error: "Temporary staffing is not available right now." },
    { status: 503, headers: { "Cache-Control": "no-store" } }
  );
  return NextResponse.next();
}
export const config = { matcher: ["/api/temp/:path*", "/api/portal/temp/:path*"] };
