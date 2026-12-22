import { NextResponse } from "next/server";

// The Plans page has used in-app subscribe since W25 (Nov 29).
// This legacy subscription-only endpoint must not bypass the durable
// per-company billing attempt. Existing checkout sessions are not canceled.
export async function POST() {
  return NextResponse.json({error:"Hosted subscription checkout has been retired. Use the Plans page to subscribe."},{status:410});
}
