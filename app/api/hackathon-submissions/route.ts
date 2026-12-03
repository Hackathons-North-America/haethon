import { desc, eq } from "drizzle-orm";
import { after, NextResponse } from "next/server";

import { readJsonBody } from "@/lib/api/request";
import { publicErrorMessage } from "@/lib/api/errors";
import { getCurrentIdentity, getCurrentUserContext } from "@/lib/auth";
import { db } from "@/lib/db";
import { hackathonSubmissions } from "@/lib/db/schema";
import { enqueueAndDrainSafely, submissionReviewItems } from "@/lib/discord/review-queue";
import { createHackathonSubmission } from "@/lib/hackathons/review-service";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { hackathonSubmissionSchema } from "@/lib/validations/hackathon";

export async function GET(request: Request) {
  const identity = await getCurrentIdentity();

  if (!identity) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const searchParams = new URL(request.url).searchParams;

  if (searchParams.get("mine") !== "true") {
    return NextResponse.json({ error: "Only mine=true is supported on this endpoint." }, { status: 400 });
  }

  const rows = await db
    .select()
    .from(hackathonSubmissions)
    .where(eq(hackathonSubmissions.submittedByUserId, identity.userId))
    .orderBy(desc(hackathonSubmissions.createdAt))
    .limit(50);

  return NextResponse.json({ data: rows });
}

export async function POST(request: Request) {
  // The one mutation that needs the whole users row: the submission records
  // the submitter's email and name alongside the id.
  const context = await getCurrentUserContext();

  if (!context) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const parsed = hackathonSubmissionSchema.safeParse(await readJsonBody(request));

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const rateLimit = await consumeRateLimit({
    key: `hackathon-submission:${context.user.id}`,
    limit: 10,
    windowMs: 60 * 60 * 1000,
  });

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many submissions. Try again later." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
    );
  }

  try {
    const result = await createHackathonSubmission(parsed.data, context.user, context.role);

    if (!result.publishedDirectly) {
      // Also posted to the team's private review channel in Discord.
      after(() => enqueueAndDrainSafely(submissionReviewItems([result.submission.id])));
    }

    return NextResponse.json({ data: result }, { status: result.publishedDirectly ? 201 : 202 });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, "Unable to create submission.") },
      { status: 500 }
    );
  }
}
