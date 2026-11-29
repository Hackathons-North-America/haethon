import { NextResponse } from "next/server";

import { getCurrentUserRecord } from "@/lib/auth";

/* The nav's fallback target for the avatar and "My Hackathons" while the
   session token doesn't carry appUsername yet (accounts from before it was
   mirrored, until their first visit to their own profile syncs it). Sends the
   signed-in user to their /account/<username>. The proxy already requires a
   session for /api/account/*. */
export async function GET(request: Request) {
  const user = await getCurrentUserRecord();

  if (!user) {
    return NextResponse.redirect(new URL("/sign-in", request.url));
  }

  return NextResponse.redirect(new URL(`/account/${encodeURIComponent(user.username)}`, request.url));
}
