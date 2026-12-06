import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* The weekly recurring-hackathon watch against a real database: which series
   are read, what is stored, and the card a changed page puts in the import
   queue. Page reads are stubbed; side effects as in import-queue.test.ts. */
process.env.DISCORD_GUILD_ID = "900000000000000000";

vi.mock("@/lib/security/remote-page", () => ({ fetchSafeRemotePage: vi.fn() }));
vi.mock("@/lib/discord/sync", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/discord/sync")>()),
  ensureHackathonDiscordChannelOrThrow: vi.fn(async () => ({ status: "skipped" })),
  guildChannelListingForPreview: vi.fn(async () => null),
  reportHackathonSyncFailure: vi.fn(),
  retireHackathonDiscordChannel: vi.fn(async () => undefined),
  syncHackathonDiscordChannel: vi.fn(async () => ({ status: "skipped" })),
  syncHackathonDiscordChannelSafely: vi.fn(async () => ({ status: "skipped" })),
}));
vi.mock("@/lib/hackathons/catalog", () => ({ revalidateHackathonCaches: vi.fn() }));
vi.mock("@/lib/hackathons/image-ingest", () => ({
  assertReachableImageUrl: vi.fn(async () => undefined),
  fetchVerifiedImage: vi.fn(async (url?: string | null) =>
    url ? { bytes: new Uint8Array([1]), contentType: "image/png" } : undefined
  ),
  verifiedImageUrl: vi.fn(async (url?: string | null) => url ?? undefined),
}));
vi.mock("@/lib/hackathons/cover-thumbnails", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/hackathons/cover-thumbnails")>()),
  generateCoverThumbnails: vi.fn(async () => ({ status: "skipped", reason: "unreachable" })),
  replaceCoverThumbnails: vi.fn(async () => undefined),
}));

const { fetchSafeRemotePage } = await import("@/lib/security/remote-page");
const { db } = await import("@/lib/db");
const { hackathonSeriesWatches, hackathonSubmissions, users } = await import("@/lib/db/schema");
const { importAdminHackathons } = await import("@/lib/hackathons/review-service");
const { decideImportCard, listImportCards } = await import("@/lib/hackathons/import-queue");
const { watchRecurringHackathons } = await import("@/lib/hackathons/recurring-watch-service");
const { adminHackathonImportSchema } = await import("@/lib/validations/hackathon");

let reviewerUserId: string;
let pageText = "HackMIT 2026 was amazing. Thanks for coming!";

const fetchPage = vi.mocked(fetchSafeRemotePage);

/* Friday to Sunday, ending more than three months before the real now. */
const LAST_EDITION = {
  name: "HackMIT 2026",
  websiteUrl: "https://hackmit.example.org/",
  sourceUrl: "https://hackmit.example.org/",
  imageUrl: "https://example.com/hackmit.png",
  source: "mlh",
  city: "Cambridge",
  region: "MA",
  country: "United States",
  venue: "MIT",
  startDate: "2026-07-10T13:00:00.000Z",
  endDate: "2026-07-12T21:00:00.000Z",
  format: "in_person",
  recurring: true,
  externalId: "mlh:hackmit-2026",
  autoApprove: true,
};

async function publish(rows: Record<string, unknown>[]) {
  const parsed = adminHackathonImportSchema.parse({ hackathons: rows });

  return importAdminHackathons({ payloads: parsed.hackathons, reviewerUserId });
}

function watch(now = new Date()) {
  return watchRecurringHackathons({ deadline: Date.now() + 30_000, reviewerUserId, now });
}

async function watchRows() {
  return db.select().from(hackathonSeriesWatches);
}

beforeEach(async () => {
  await db.execute(
    sql`TRUNCATE hackathon_series_watches, hackathon_external_ids, hackathon_submissions, hackathons, hackathon_series, organizations, discord_guilds, users CASCADE`
  );
  const [user] = await db
    .insert(users)
    .values({ clerkUserId: "user_admin", email: "admin@example.test", username: "admin", role: "admin" })
    .returning({ id: users.id });
  reviewerUserId = user.id;
  pageText = "HackMIT 2026 was amazing. Thanks for coming!";
  fetchPage.mockReset();
  fetchPage.mockImplementation(async (url: string) => ({ html: `<html><body><p>${pageText}</p></body></html>`, url }));
});

describe("the weekly recurring watch", () => {
  it("baselines, then queues the next edition with estimated dates when the page changes", async () => {
    await publish([LAST_EDITION]);

    expect(await watch()).toMatchObject({ series: 1, baselined: 1, queued: 0 });
    const [baseline] = await watchRows();
    expect(baseline).toMatchObject({ url: "https://hackmit.example.org/", lastError: null, submissionId: null });

    expect(await watch()).toMatchObject({ unchanged: 1, queued: 0 });

    pageText = "HackMIT 2027 applications open soon!";
    const totals = await watch();

    expect(totals).toMatchObject({ changed: 1, queued: 1 });
    const cards = await listImportCards();
    expect(cards).toHaveLength(1);
    expect(cards[0].via).toBe("recurring");
    expect(cards[0].payload).toMatchObject({
      name: "HackMIT 2027",
      seriesSlug: "hackmit",
      recurring: true,
      city: "Cambridge",
      websiteUrl: "https://hackmit.example.org/",
    });
    // 52 weeks later: still Friday to Sunday.
    expect(new Date(cards[0].payload.startDate as string).toISOString()).toBe("2027-07-09T13:00:00.000Z");
    expect(new Date(cards[0].payload.endDate as string).toISOString()).toBe("2027-07-11T21:00:00.000Z");

    const [changed] = await watchRows();
    expect(changed.submissionId).toBe(totals.submissionIds[0]);
    expect(changed.contentHash).not.toBe(baseline.contentHash);
    expect(changed.changedAt).not.toBeNull();
  });

  it("only re-baselines during the three months after the edition", async () => {
    await publish([LAST_EDITION]);
    const august = new Date("2026-08-01T13:00:00Z");

    expect(await watch(august)).toMatchObject({ quiet: 1 });
    pageText = "Winners announced! Photos are up.";
    expect(await watch(august)).toMatchObject({ quiet: 1, queued: 0 });
    expect(await listImportCards()).toHaveLength(0);

    // The winners page is the baseline once the quiet period is over.
    expect(await watch()).toMatchObject({ unchanged: 1 });
  });

  it("leaves a series alone while its card waits, and watches again after a no", async () => {
    await publish([LAST_EDITION]);
    await watch();
    pageText = "HackMIT 2027 is coming.";
    const first = await watch();

    pageText = "HackMIT 2027: September!";
    expect(await watch()).toMatchObject({ skipped: 1, changed: 0 });
    expect(fetchPage).toHaveBeenCalledTimes(2);

    await decideImportCard({ action: "reject", reviewerUserId, submissionId: first.submissionIds[0] });

    // The next read compares against the hash stored with the rejected card.
    const later = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const second = await watch(later);

    expect(second).toMatchObject({ changed: 1, queued: 1 });
    expect(second.submissionIds[0]).not.toBe(first.submissionIds[0]);
    expect(await listImportCards()).toHaveLength(1);
  });

  it("stops reading a series once an approved next edition is listed", async () => {
    await publish([LAST_EDITION]);
    await watch();
    pageText = "HackMIT 2027 is coming.";
    const { submissionIds } = await watch();

    await decideImportCard({ action: "approve", reviewerUserId, submissionId: submissionIds[0] });
    const [submission] = await db.select().from(hackathonSubmissions).where(eq(hackathonSubmissions.id, submissionIds[0]));
    expect(submission.status).toBe("approved");

    pageText = "Something else entirely.";
    expect(await watch()).toMatchObject({ series: 1, skipped: 1, changed: 0 });
  });

  it("does not read series that are not marked recurring", async () => {
    await publish([{ ...LAST_EDITION, recurring: false }]);

    expect(await watch()).toMatchObject({ series: 0 });
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("keeps the stored hash and notes the error when a page cannot be read", async () => {
    await publish([LAST_EDITION]);
    await watch();
    const [before] = await watchRows();

    fetchPage.mockRejectedValueOnce(new Error("Page answered HTTP 503."));
    const totals = await watch();

    expect(totals).toMatchObject({ failed: 1, failures: [{ url: "https://hackmit.example.org/", error: "Page answered HTTP 503." }] });
    const [after] = await watchRows();
    expect(after.contentHash).toBe(before.contentHash);
    expect(after.lastError).toBe("Page answered HTTP 503.");

    expect(await watch()).toMatchObject({ unchanged: 1 });
    expect((await watchRows())[0].lastError).toBeNull();
  });

  it("stops starting reads once the deadline has passed", async () => {
    await publish([LAST_EDITION]);

    const totals = await watchRecurringHackathons({ deadline: Date.now() - 1, reviewerUserId });

    expect(totals).toMatchObject({ series: 1, deferred: 1, baselined: 0 });
    expect(fetchPage).not.toHaveBeenCalled();
  });
});
