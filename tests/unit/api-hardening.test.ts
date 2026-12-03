import { DrizzleQueryError } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const captureException = vi.hoisted(() => vi.fn());
vi.mock("@sentry/nextjs", () => ({ captureException }));
vi.mock("@/lib/db", () => ({ db: {} }));

const { publicErrorMessage } = await import("@/lib/api/errors");
const { isUuid, readJsonBody } = await import("@/lib/api/request");
const { hasBearerSecret } = await import("@/lib/security/bearer-secret");
const { isSignedQueueMessage, signQueueMessage } = await import("@/lib/security/queue-signature");
const { escapeLikePattern } = await import("@/lib/hackathons/city-lookup");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  captureException.mockClear();
});

describe("publicErrorMessage", () => {
  it("passes service messages through", () => {
    expect(publicErrorMessage(new Error("A hackathon with this slug already exists."), "Fallback")).toBe(
      "A hackathon with this slug already exists."
    );
  });

  it("hides database errors, which carry the SQL and its parameters, and reports them", () => {
    const error = new DrizzleQueryError("select * from users where email = $1", ["a@b.c"], new Error("boom"));

    expect(publicErrorMessage(error, "Unable to update hackathon.")).toBe("Unable to update hackathon.");
    expect(captureException).toHaveBeenCalledWith(error);
  });

  it("hides a database error wrapped as another error's cause", () => {
    const neon = Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
      name: "NeonDbError",
    });

    expect(publicErrorMessage(new Error("Save failed", { cause: neon }), "Fallback")).toBe("Fallback");
  });

  it("uses the fallback for non-Error values", () => {
    expect(publicErrorMessage("oops", "Fallback")).toBe("Fallback");
  });
});

describe("request helpers", () => {
  it("reads malformed JSON as undefined instead of throwing", async () => {
    const request = new Request("https://example.org", { method: "POST", body: "{not json" });

    await expect(readJsonBody(request)).resolves.toBeUndefined();
  });

  it("accepts only UUID path ids", () => {
    expect(isUuid("3f1d2c4b-8a7e-4c1d-9b2a-0e5f6a7b8c9d")).toBe(true);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid("1 or 1=1")).toBe(false);
  });
});

describe("hasBearerSecret", () => {
  it("accepts only the exact bearer secret", () => {
    expect(hasBearerSecret("Bearer s3cret", "s3cret")).toBe(true);
    expect(hasBearerSecret("Bearer s3cret!", "s3cret")).toBe(false);
    expect(hasBearerSecret("s3cret", "s3cret")).toBe(false);
    expect(hasBearerSecret(null, "s3cret")).toBe(false);
    expect(hasBearerSecret("Bearer undefined", undefined)).toBe(false);
  });
});

describe("queue message signatures", () => {
  it("verifies a message this app signed for the same topic", () => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    const message = signQueueMessage("discord-reminders", { day: "2026-12-03", step: 4 });

    expect(isSignedQueueMessage("discord-reminders", message)).toBe(true);
    expect(isSignedQueueMessage("discord-reminders", { sig: message.sig, step: 4, signedAt: message.signedAt, day: "2026-12-03" })).toBe(true);
  });

  it("rejects unsigned, tampered, other-topic and other-secret messages", () => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    const message = signQueueMessage("discord-reminders", { day: "2026-12-03", step: 4 });

    expect(isSignedQueueMessage("discord-reminders", { day: "2026-12-03", step: 4 })).toBe(false);
    expect(isSignedQueueMessage("discord-reminders", { ...message, day: "x1" })).toBe(false);
    expect(isSignedQueueMessage("discord-reminders", { ...message, step: 0 })).toBe(false);
    expect(isSignedQueueMessage("discord-reminders", { ...message, extra: "field" })).toBe(false);
    expect(isSignedQueueMessage("discord-channel-jobs", message)).toBe(false);
    expect(isSignedQueueMessage("discord-reminders", null)).toBe(false);
    expect(isSignedQueueMessage("discord-reminders", { ...message, sig: 42 })).toBe(false);

    vi.stubEnv("CRON_SECRET", "another-secret");
    expect(isSignedQueueMessage("discord-reminders", message)).toBe(false);
  });

  it("drops (never throws on) messages when CRON_SECRET is unset, and rejects a non-finite signedAt", () => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    const message = signQueueMessage("discord-reminders", { day: "2026-12-03", step: 4 });

    // Signed with a NaN timestamp, so only the finiteness check can reject it.
    const signedWithNaN = signQueueMessage("discord-reminders", { day: "2026-12-03", step: 4 }, Number.NaN);
    expect(isSignedQueueMessage("discord-reminders", signedWithNaN)).toBe(false);

    vi.stubEnv("CRON_SECRET", "");
    expect(isSignedQueueMessage("discord-reminders", message)).toBe(false);
  });
});

describe("queue message age", () => {
  it("refuses a validly signed message once it is older than two days, or from the future", () => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    const sentAt = Date.parse("2026-12-03T12:00:00Z");
    const message = signQueueMessage("discord-channel-jobs", {}, sentAt);
    const hour = 60 * 60 * 1000;

    expect(isSignedQueueMessage("discord-channel-jobs", message, sentAt + 30 * hour)).toBe(true);
    expect(isSignedQueueMessage("discord-channel-jobs", message, sentAt + 49 * hour)).toBe(false);
    expect(isSignedQueueMessage("discord-channel-jobs", message, sentAt - hour)).toBe(false);
    expect(isSignedQueueMessage("discord-channel-jobs", { ...message, signedAt: sentAt + 49 * hour }, sentAt + 49 * hour)).toBe(false);
  });
});

describe("escapeLikePattern", () => {
  it("makes typed wildcards match literally", () => {
    expect(escapeLikePattern("%%")).toBe("\\%\\%");
    expect(escapeLikePattern("san_fr")).toBe("san\\_fr");
    expect(escapeLikePattern("a\\b")).toBe("a\\\\b");
    expect(escapeLikePattern("Montréal")).toBe("Montréal");
  });
});
