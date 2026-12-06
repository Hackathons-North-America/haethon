import * as Sentry from "@sentry/nextjs";
import { after, NextResponse } from "next/server";

import { enqueueAndDrainSafely, submissionReviewItems } from "@/lib/discord/review-queue";
import { env } from "@/lib/env";
import { watchRecurringHackathons } from "@/lib/hackathons/recurring-watch-service";
import { findScraperImportReviewerId } from "@/lib/hackathons/scraper-import";
import { hasBearerSecret } from "@/lib/security/bearer-secret";

export const maxDuration = 60;

/* No page read starts after this, so the reads in flight (8s each at most)
   and their writes still finish inside maxDuration. Series left over are read
   first next week. */
const READ_BUDGET_MS = 40_000;

/**
 * Weekly check of hackathon series marked "Repeats yearly" (Mondays, after the
 * scraper's daily import): when the website of a series whose last edition
 * ended over three months ago has changed, its next edition, with last year's
 * dates moved forward a year, waits on /admin/import and in the Discord review
 * channel. See lib/hackathons/recurring-watch.ts.
 */
export async function GET(request: Request) {
  if (!hasBearerSecret(request.headers.get("authorization"), env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const totals = await watchRecurringHackathons({
      deadline: Date.now() + READ_BUDGET_MS,
      reviewerUserId: await findScraperImportReviewerId(),
    });

    if (totals.submissionIds.length) {
      after(() => enqueueAndDrainSafely(submissionReviewItems(totals.submissionIds)));
    }

    // A site that is down or refuses bots is expected and is in the report;
    // only a failure of the whole run is a 500.
    return NextResponse.json({ data: totals });
  } catch (error) {
    Sentry.captureException(error, { tags: { feature: "recurring-watch" } });
    console.error("Recurring hackathon watch failed.", { error });

    return NextResponse.json({ error: "Unable to check recurring hackathons." }, { status: 500 });
  }
}
