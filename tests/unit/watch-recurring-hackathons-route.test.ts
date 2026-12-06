import { beforeEach, describe, expect, it, vi } from "vitest";

const { testEnv, watchRecurringHackathons, enqueueAndDrainSafely, findScraperImportReviewerId, captureException, afterCallbacks } =
  vi.hoisted(() => ({
    testEnv: { CRON_SECRET: "cron-secret" },
    watchRecurringHackathons: vi.fn(),
    enqueueAndDrainSafely: vi.fn(),
    findScraperImportReviewerId: vi.fn(),
    captureException: vi.fn(),
    afterCallbacks: [] as Array<() => unknown>,
  }));

vi.mock("@/lib/env", () => ({ env: testEnv }));
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("@/lib/hackathons/recurring-watch-service", () => ({ watchRecurringHackathons }));
vi.mock("@/lib/hackathons/scraper-import", () => ({ findScraperImportReviewerId }));
vi.mock("@/lib/discord/review-queue", () => ({
  enqueueAndDrainSafely,
  submissionReviewItems: (ids: string[]) => ids.map((submissionId) => ({ dedupeKey: submissionId, kind: "submission", submissionId })),
}));
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (callback: () => unknown) => afterCallbacks.push(callback),
}));

const { GET } = await import("@/app/api/cron/watch-recurring-hackathons/route");

function cronRequest(secret = "cron-secret") {
  return new Request("https://example.com/api/cron/watch-recurring-hackathons", {
    headers: { authorization: `Bearer ${secret}` },
  });
}

const totals = {
  series: 3,
  skipped: 1,
  baselined: 0,
  quiet: 0,
  unchanged: 0,
  changed: 1,
  queued: 1,
  failed: 1,
  deferred: 0,
  submissionIds: ["submission-1"],
  failures: [{ seriesId: "series-3", url: "https://down.example", error: "Page answered HTTP 503." }],
};

describe("GET /api/cron/watch-recurring-hackathons", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    afterCallbacks.length = 0;
    findScraperImportReviewerId.mockResolvedValue("admin-1");
    watchRecurringHackathons.mockResolvedValue(totals);
  });

  it("refuses a request without the cron secret", async () => {
    const response = await GET(cronRequest("wrong"));

    expect(response.status).toBe(401);
    expect(watchRecurringHackathons).not.toHaveBeenCalled();
  });

  it("checks within the time budget, reports page failures without failing, and posts new cards to Discord", async () => {
    const before = Date.now();
    const response = await GET(cronRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.data).toEqual(totals);
    const [{ deadline, reviewerUserId }] = watchRecurringHackathons.mock.calls[0];
    expect(reviewerUserId).toBe("admin-1");
    expect(deadline).toBeGreaterThanOrEqual(before + 40_000);
    expect(deadline).toBeLessThanOrEqual(Date.now() + 40_000);

    expect(afterCallbacks).toHaveLength(1);
    await afterCallbacks[0]();
    expect(enqueueAndDrainSafely).toHaveBeenCalledWith([{ dedupeKey: "submission-1", kind: "submission", submissionId: "submission-1" }]);
  });

  it("posts nothing to Discord when no card was queued", async () => {
    watchRecurringHackathons.mockResolvedValue({ ...totals, queued: 0, submissionIds: [] });

    await GET(cronRequest());

    expect(afterCallbacks).toHaveLength(0);
  });

  it("answers 500 and reports when the run itself fails", async () => {
    watchRecurringHackathons.mockRejectedValue(new Error("db down"));

    const response = await GET(cronRequest());

    expect(response.status).toBe(500);
    expect(captureException).toHaveBeenCalled();
  });
});
