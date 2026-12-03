import { NextResponse } from "next/server";

/**
 * The old unrestricted Stripe Customer Portal doorway is intentionally
 * retired. WorkTeams manages plan changes, payment methods, and the
 * owner-confirmed cancellation flow inside the app. Keeping this route
 * as an explicit 410 prevents stale clients or bookmarked requests from
 * bypassing those application safeguards.
 */
export async function POST() {
  return NextResponse.json(
    {
      error:
        "The legacy billing portal is disabled. Use the Billing section inside WorkTeams.",
    },
    {
      status: 410,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
