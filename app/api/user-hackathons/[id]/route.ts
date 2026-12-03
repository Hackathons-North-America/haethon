import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { isUuid, readJsonBody } from "@/lib/api/request";
import { getCurrentIdentity } from "@/lib/auth";
import { db } from "@/lib/db";
import { userHackathons } from "@/lib/db/schema";
import {
  evaluateAttendanceClaimForHackathon,
  evaluateAttendancePlausibilityForClaim,
  syncInferredAttendanceDays,
} from "@/lib/hackathons/attendance";
import { applyPassiveAttendanceVerification } from "@/lib/hackathons/passive-verification";
import { revalidatePublicProfiles } from "@/lib/profile/public-profile-cache";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { statusShouldInferAttendance } from "@/lib/hackathons/utils";
import { userHackathonUpdateSchema } from "@/lib/validations/hackathon";

type RouteContext = {
  params: Promise<{ id: string }>;
};

/* Each edit re-syncs attendance days and drops the cached public profile. */
const EDIT_LIMIT = 60;
const EDIT_WINDOW_MS = 60 * 1000;

function stripUndefined<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

export async function PATCH(request: Request, context: RouteContext) {
  const userContext = await getCurrentIdentity();

  if (!userContext) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const parsed = userHackathonUpdateSchema.safeParse(await readJsonBody(request));

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await context.params;

  if (!isUuid(id)) {
    return NextResponse.json({ error: "Saved hackathon not found." }, { status: 404 });
  }

  const rateLimit = await consumeRateLimit({
    key: `user-hackathon-edit:${userContext.userId}`,
    limit: EDIT_LIMIT,
    windowMs: EDIT_WINDOW_MS,
  });

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many changes. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
    );
  }

  const values = stripUndefined(parsed.data);

  const [existing] = await db
    .select({ hackathonId: userHackathons.hackathonId })
    .from(userHackathons)
    .where(and(eq(userHackathons.id, id), eq(userHackathons.userId, userContext.userId)))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Saved hackathon not found." }, { status: 404 });
  }

  const claim = await evaluateAttendanceClaimForHackathon({
    hackathonId: existing.hackathonId,
    applicationStatus: parsed.data.applicationStatus,
  });

  if (!claim.allowed) {
    return NextResponse.json({ error: claim.error }, { status: 422 });
  }

  const plausibility = await evaluateAttendancePlausibilityForClaim({
    userId: userContext.userId,
    hackathonId: existing.hackathonId,
    applicationStatus: parsed.data.applicationStatus,
  });

  if (!plausibility.plausible) {
    return NextResponse.json({ error: plausibility.error }, { status: 409 });
  }

  const [updated] = await db
    .update(userHackathons)
    .set({
      ...values,
      updatedAt: new Date(),
    })
    .where(and(eq(userHackathons.id, id), eq(userHackathons.userId, userContext.userId)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Saved hackathon not found." }, { status: 404 });
  }

  if (parsed.data.applicationStatus) {
    await syncInferredAttendanceDays({
      userId: userContext.userId,
      hackathonId: updated.hackathonId,
      applicationStatus: parsed.data.applicationStatus,
      source: claim.source,
    });

    // After the self-report rows are re-synced, let existing hard evidence
    // (submitted project, recorded win) upgrade them to system_verified.
    if (statusShouldInferAttendance(parsed.data.applicationStatus)) {
      await applyPassiveAttendanceVerification({
        userId: userContext.userId,
        hackathonId: updated.hackathonId,
      });
    }
  }

  // Status, pin, and award changes all feed the shared profile page.
  revalidatePublicProfiles([userContext.userId]);

  return NextResponse.json({ data: updated });
}
