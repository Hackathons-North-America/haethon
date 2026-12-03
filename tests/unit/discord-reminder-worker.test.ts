import { describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  handleCallback: vi.fn<(handler: (message: unknown, metadata: { topicName: string }) => Promise<void>) => void>(),
  send: vi.fn().mockResolvedValue({}),
  sendReminderChunk: vi.fn(),
}));

vi.mock("@vercel/queue", () => ({ handleCallback: calls.handleCallback, send: calls.send }));
vi.mock("@/lib/discord/event-reminders", () => ({ sendReminderChunk: calls.sendReminderChunk }));

vi.stubEnv("CRON_SECRET", "cron-secret");

await import("@/lib/discord/reminder-worker");
const { isSignedQueueMessage, signQueueMessage } = await import("@/lib/security/queue-signature");

const [[handler]] = calls.handleCallback.mock.calls;
const topic = { topicName: "discord-reminders" };

describe("Discord reminder worker", () => {
  it("drops forged, tampered and other-topic messages without sending anything", async () => {
    const signed = signQueueMessage("discord-reminders", { day: "2026-12-03", step: 0 });

    await handler({ day: "x1", step: 0 }, topic);
    await handler({ ...signed, step: 5 }, topic);
    await handler(signQueueMessage("discord-channel-jobs", { day: "2026-12-03", step: 0 }), topic);
    await handler(signQueueMessage("discord-reminders", { day: "2026-12-03", step: -1 }), topic);

    expect(calls.sendReminderChunk).not.toHaveBeenCalled();
    expect(calls.send).not.toHaveBeenCalled();
  });

  it("runs a signed step and queues the next one, signed", async () => {
    calls.sendReminderChunk.mockResolvedValueOnce({ status: "busy", retryAfterSeconds: 300 });

    await handler(signQueueMessage("discord-reminders", { day: "2026-12-03", step: 0 }), topic);

    expect(calls.sendReminderChunk).toHaveBeenCalledTimes(1);
    const [[sentTopic, next, options]] = calls.send.mock.calls;
    expect(sentTopic).toBe("discord-reminders");
    expect(next).toMatchObject({ day: "2026-12-03", step: 1 });
    expect(isSignedQueueMessage("discord-reminders", next)).toBe(true);
    expect(options).toEqual({ delaySeconds: 300, idempotencyKey: "reminders:2026-12-03:1" });
  });
});
