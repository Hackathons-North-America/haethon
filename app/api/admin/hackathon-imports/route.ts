import { after, NextResponse } from "next/server";

import { publicErrorMessage } from "@/lib/api/errors";
import { requireAdminUserId } from "@/lib/auth";
import { importReviewItems } from "@/lib/discord/review-items";
import { enqueueAndDrainSafely } from "@/lib/discord/review-queue";
import { revalidateHackathonCaches } from "@/lib/hackathons/catalog";
import { importAdminHackathons } from "@/lib/hackathons/review-service";
import { adminHackathonImportSchema } from "@/lib/validations/hackathon";

/* Also covers the work deferred with after(): vetting images and draining the
   Discord channel queue. */
export const maxDuration = 60;

export async function POST(request: Request) {
  const gate = await requireAdminUserId();

  if (!gate.ok) {
    return NextResponse.json({ error: gate.reason }, { status: gate.reason === "unauthenticated" ? 401 : 403 });
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = adminHackathonImportSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const result = await importAdminHackathons({
      payloads: parsed.data.hackathons,
      reviewerUserId: gate.userId,
      ignoreDuplicates: parsed.data.ignoreDuplicates ?? false,
      // An upload publishes only its auto-approved rows. Every other row, and
      // any possible duplicate, is saved as a card in the review queue
      // (lib/hackathons/import-queue.ts), where it waits for a yes or no
      // however long that takes.
      review: "queue",
      via: "upload",
      // Validation, duplicate checks and the writes are done before the
      // response; image vetting and Discord run after it.
      defer: after,
    });

    // Belt and braces for the prerendered catalog: drop it once the import's
    // writes are committed. Channel jobs queued for auto-approved rows
    // invalidate again when they finish in the background.
    revalidateHackathonCaches();

    // The cards and channel decisions this upload left waiting also go to the
    // team's review channel in Discord; deciding in either place settles both.
    const reviewItems = importReviewItems(parsed.data.hackathons, result.results);

    if (reviewItems.length) {
      after(() => enqueueAndDrainSafely(reviewItems));
    }

    return NextResponse.json({ data: result }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, "Unable to import hackathons.") },
      { status: 400 }
    );
  }
}
