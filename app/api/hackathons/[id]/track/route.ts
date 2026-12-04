import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { isUuid, readJsonBody } from "@/lib/api/request";
import { getCurrentIdentity } from "@/lib/auth";
import { db } from "@/lib/db";
import { hackathons, userHackathons } from "@/lib/db/schema";
import { hasPublicDetailPage } from "@/lib/hackathons/public-visibility";
import { revalidatePublicProfiles } from "@/lib/profile/public-profile-cache";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { hackathonTrackSchema } from "@/lib/validations/hackathon";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/* Each write also drops the user's cached public profile. Generous for
   someone working through the board, tight for a script. Shared by PATCH and
   DELETE. */
const TRACK_LIMIT = 60;
const TRACK_WINDOW_MS = 60 * 1000;

function trackRateLimit(userId: string) {
  return consumeRateLimit({ key: `hackathon-track:${userId}`, limit: TRACK_LIMIT, windowMs: TRACK_WINDOW_MS });
}

function tooManyRequests(retryAfterSeconds: number) {
  return NextResponse.json(
    { error: "Too many changes. Try again shortly." },
    { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } }
  );
}

export async function PATCH(request: Request, context: RouteContext) {
  const userContext = await getCurrentIdentity();

  if (!userContext) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const parsed = hackathonTrackSchema.safeParse(await readJsonBody(request));

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await context.params;

  if (!isUuid(id)) {
    return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
  }

  const rateLimit = await trackRateLimit(userContext.userId);

  if (!rateLimit.allowed) {
    return tooManyRequests(rateLimit.retryAfterSeconds);
  }

  // Only events with a public page: a tracked (and pinned) event shows on the
  // user's public profile, which must not reveal unpublished ones.
  const [hackathon] = await db
    .select({ id: hackathons.id })
    .from(hackathons)
    .where(and(eq(hackathons.id, id), hasPublicDetailPage()))
    .limit(1);

  if (!hackathon) {
    return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
  }

  const [tracked] = await db
    .insert(userHackathons)
    .values({
      userId: userContext.userId,
      hackathonId: id,
      applicationStatus: parsed.data.applicationStatus,
      isSaved: true,
    })
    .onConflictDoUpdate({
      target: [userHackathons.userId, userHackathons.hackathonId],
      set: {
        applicationStatus: parsed.data.applicationStatus,
        isSaved: true,
        updatedAt: new Date(),
      },
    })
    .returning({
      id: userHackathons.id,
      applicationStatus: userHackathons.applicationStatus,
      isSaved: userHackathons.isSaved,
    });

  revalidatePublicProfiles([userContext.userId]);

  return NextResponse.json({ data: tracked });
}

export async function DELETE(_request: Request, context: RouteContext) {
  const userContext = await getCurrentIdentity();

  if (!userContext) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const { id } = await context.params;

  if (!isUuid(id)) {
    return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
  }

  const rateLimit = await trackRateLimit(userContext.userId);

  if (!rateLimit.allowed) {
    return tooManyRequests(rateLimit.retryAfterSeconds);
  }

  // Drop the tracking row entirely so the hackathon leaves the pipeline — this
  // undoes the interested/applied/attending tag in one go.
  await db
    .delete(userHackathons)
    .where(and(eq(userHackathons.userId, userContext.userId), eq(userHackathons.hackathonId, id)));

  revalidatePublicProfiles([userContext.userId]);

  return NextResponse.json({ data: { hackathonId: id } });
}
