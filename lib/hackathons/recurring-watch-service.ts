import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  hackathonDates,
  hackathonLocations,
  hackathonSeries,
  hackathonSeriesWatches,
  hackathons,
  hackathonSubmissions,
} from "@/lib/db/schema";
import { hasPublicDetailPage } from "@/lib/hackathons/public-visibility";
import {
  decideWatch,
  estimateNextEditionDates,
  hashPageText,
  latestEditions,
  nextEditionPayload,
  pageFingerprintText,
  watchedUrl,
  type WatchDecision,
  type WatchedEdition,
} from "@/lib/hackathons/recurring-watch";
import { importAdminHackathons } from "@/lib/hackathons/review-service";
import { adminHackathonImportPayloadSchema } from "@/lib/validations/hackathon";
import { fetchSafeRemotePage } from "@/lib/security/remote-page";

/* Pages read at once. Each read is capped at 8s (remote-page.ts). */
const CONCURRENCY = 6;

export type RecurringWatchTotals = {
  /* Series marked recurring with a dated, published edition. */
  series: number;
  /* Not read: an edition that has not ended is listed, the series' last card
     still waits for a decision, or the series has no website. */
  skipped: number;
  baselined: number;
  quiet: number;
  unchanged: number;
  changed: number;
  /* Cards put in the /admin/import queue (changed series whose card was new). */
  queued: number;
  failed: number;
  /* Not read because the time budget ran out; read first next week. */
  deferred: number;
  /* Submissions of the queued cards, for the Discord review channel. */
  submissionIds: string[];
  failures: Array<{ seriesId: string; url: string; error: string }>;
};

type WatchRow = typeof hackathonSeriesWatches.$inferSelect;

function numberOrNull(value: string | null) {
  if (value === null) return null;
  const parsed = Number(value);

  return Number.isFinite(parsed) ? parsed : null;
}

async function recurringEditions(): Promise<WatchedEdition[]> {
  const rows = await db
    .select({
      seriesId: hackathonSeries.id,
      seriesName: hackathonSeries.name,
      seriesSlug: hackathonSeries.slug,
      seriesWebsiteUrl: hackathonSeries.websiteUrl,
      hackathonId: hackathons.id,
      name: hackathons.name,
      websiteUrl: hackathons.websiteUrl,
      imageUrl: hackathons.imageUrl,
      shortDescription: hackathons.shortDescription,
      venue: hackathons.venue,
      format: hackathons.format,
      beginnerFriendly: hackathons.beginnerFriendly,
      travelReimbursement: hackathons.travelReimbursement,
      highSchoolersOnly: hackathons.highSchoolersOnly,
      startsAt: hackathonDates.startsAt,
      endsAt: hackathonDates.endsAt,
      city: hackathonLocations.city,
      region: hackathonLocations.region,
      country: hackathonLocations.country,
      countryCode: hackathonLocations.countryCode,
      latitude: hackathonLocations.latitude,
      longitude: hackathonLocations.longitude,
    })
    .from(hackathonSeries)
    .innerJoin(hackathons, and(eq(hackathons.seriesId, hackathonSeries.id), hasPublicDetailPage()))
    .innerJoin(hackathonDates, eq(hackathonDates.hackathonId, hackathons.id))
    .leftJoin(hackathonLocations, eq(hackathonLocations.hackathonId, hackathons.id))
    .where(eq(hackathonSeries.isRecurring, true));

  return rows.map((row) => ({ ...row, latitude: numberOrNull(row.latitude), longitude: numberOrNull(row.longitude) }));
}

/* Series whose last watcher card is still waiting on /admin/import. */
async function seriesWithPendingCard(watches: WatchRow[]) {
  const submissionIds = watches.map((watch) => watch.submissionId).filter((id): id is string => Boolean(id));

  if (!submissionIds.length) {
    return new Set<string>();
  }

  const pending = await db
    .select({ id: hackathonSubmissions.id })
    .from(hackathonSubmissions)
    .where(and(inArray(hackathonSubmissions.id, submissionIds), eq(hackathonSubmissions.status, "pending")));
  const pendingIds = new Set(pending.map((row) => row.id));

  return new Set(watches.filter((watch) => watch.submissionId && pendingIds.has(watch.submissionId)).map((watch) => watch.seriesId));
}

type WatchWrite = Pick<WatchRow, "url" | "contentHash" | "checkedAt"> & Partial<Pick<WatchRow, "changedAt" | "submissionId">>;

/* A successful read: the page's hash becomes the series' baseline. */
async function saveWatch(seriesId: string, values: WatchWrite) {
  const now = new Date();
  const set = { ...values, lastError: null, updatedAt: now };

  await db
    .insert(hackathonSeriesWatches)
    .values({ seriesId, ...set })
    .onConflictDoUpdate({ target: hackathonSeriesWatches.seriesId, set });
}

/* A failed read keeps the stored hash and notes why. */
async function noteWatchFailure(seriesId: string, checkedAt: Date, error: string) {
  await db
    .update(hackathonSeriesWatches)
    .set({ checkedAt, lastError: error, updatedAt: new Date() })
    .where(eq(hackathonSeriesWatches.seriesId, seriesId));
}

/**
 * Puts the next edition of a series whose page changed in the import queue.
 * Returns the card's submission id, or null when the importer did not make a
 * card (it was already decided, or the row turned out invalid).
 */
async function queueNextEdition(edition: WatchedEdition, url: string, now: Date, reviewerUserId: string) {
  const dates = estimateNextEditionDates(edition, now);

  if (!dates) {
    return null;
  }

  const parsed = adminHackathonImportPayloadSchema.safeParse(nextEditionPayload(edition, dates, now, url));

  if (!parsed.success) {
    throw new Error(`The next edition is not a valid import row: ${parsed.error.issues[0]?.message ?? "invalid"}`);
  }

  const result = await importAdminHackathons({
    payloads: [parsed.data],
    reviewerUserId,
    ignoreDuplicates: false,
    review: "queue",
    via: "recurring",
  });
  const [row] = result.results;

  return row?.submissionId ?? null;
}

async function checkSeries(
  edition: WatchedEdition,
  url: string,
  previous: WatchRow | undefined,
  now: Date,
  reviewerUserId: string | null
): Promise<{ decision: WatchDecision; submissionId: string | null }> {
  const page = await fetchSafeRemotePage(url);
  const contentHash = hashPageText(pageFingerprintText(page.html, page.url));
  const decision = decideWatch({
    previous: previous ? { url: previous.url, contentHash: previous.contentHash } : null,
    url,
    contentHash,
    lastEndsAt: edition.endsAt,
    now,
  });

  if (decision !== "changed") {
    await saveWatch(edition.seriesId, { url, contentHash, checkedAt: now });

    return { decision, submissionId: null };
  }

  if (!reviewerUserId) {
    throw new Error("No admin user exists to record the card under.");
  }

  // Queue first: if that fails, the old hash stays and next week tries again.
  const submissionId = await queueNextEdition(edition, url, now, reviewerUserId);

  await saveWatch(edition.seriesId, {
    url,
    contentHash,
    checkedAt: now,
    changedAt: now,
    ...(submissionId ? { submissionId } : {}),
  });

  return { decision, submissionId };
}

/**
 * The weekly check of every series marked "Repeats yearly" whose latest
 * edition has ended (see recurring-watch.ts for the rules). Series read
 * longest ago go first, and no new read starts after `deadline`.
 */
export async function watchRecurringHackathons(input: { deadline: number; reviewerUserId: string | null; now?: Date }) {
  const now = input.now ?? new Date();
  const editions = await recurringEditions();
  const { latest, withCurrentEdition } = latestEditions(editions, now);
  const watches = latest.size
    ? await db.select().from(hackathonSeriesWatches).where(inArray(hackathonSeriesWatches.seriesId, [...latest.keys()]))
    : [];
  const watchBySeries = new Map(watches.map((watch) => [watch.seriesId, watch]));
  const pendingCards = await seriesWithPendingCard(watches);
  const totals: RecurringWatchTotals = {
    series: latest.size,
    skipped: 0,
    baselined: 0,
    quiet: 0,
    unchanged: 0,
    changed: 0,
    queued: 0,
    failed: 0,
    deferred: 0,
    submissionIds: [],
    failures: [],
  };

  const due: Array<{ edition: WatchedEdition; url: string }> = [];

  for (const edition of latest.values()) {
    const url = watchedUrl(edition);

    if (!url || withCurrentEdition.has(edition.seriesId) || pendingCards.has(edition.seriesId)) {
      totals.skipped += 1;
    } else {
      due.push({ edition, url });
    }
  }

  // Never read (no row) first, then the oldest reads.
  due.sort(
    (a, b) =>
      (watchBySeries.get(a.edition.seriesId)?.checkedAt.getTime() ?? 0) -
      (watchBySeries.get(b.edition.seriesId)?.checkedAt.getTime() ?? 0)
  );

  let next = 0;

  async function lane() {
    while (next < due.length) {
      if (Date.now() >= input.deadline) {
        return;
      }

      const { edition, url } = due[next++];
      const previous = watchBySeries.get(edition.seriesId);

      try {
        const { decision, submissionId } = await checkSeries(edition, url, previous, now, input.reviewerUserId);
        totals[decision === "baseline" ? "baselined" : decision] += 1;

        if (submissionId) {
          totals.queued += 1;
          totals.submissionIds.push(submissionId);
        }
      } catch (error) {
        const message = (error instanceof Error ? error.message : String(error)).slice(0, 500);
        totals.failed += 1;
        totals.failures.push({ seriesId: edition.seriesId, url, error: message });

        // A series never read successfully has no row (and no hash) to note it on.
        if (previous) {
          await noteWatchFailure(edition.seriesId, now, message).catch(() => undefined);
        }
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, lane));
  totals.deferred = due.length - next;

  return totals;
}
