import { afterEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  handleCallback: vi.fn<(
    handler: (message: unknown, metadata: { topicName: string }) => Promise<void>,
    options: { retry: (error: unknown) => { afterSeconds: number } | undefined }
  ) => void>(),
  send: vi.fn().mockResolvedValue({}),
  drain: vi.fn().mockResolvedValue(0),
  next: vi.fn<() => Promise<number | null>>(),
  fallback: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@vercel/queue", () => ({ handleCallback: calls.handleCallback, send: calls.send }));
vi.mock("@/lib/discord/channel-jobs", () => ({
  drainDiscordChannelJobs: calls.drain,
  drainDiscordChannelJobsSafely: calls.fallback,
  nextDiscordChannelJobAttempt: calls.next,
}));

import { startDiscordChannelJobs } from "@/lib/discord/channel-job-worker";
import { isSignedQueueMessage, signQueueMessage } from "@/lib/security/queue-signature";

vi.stubEnv("CRON_SECRET", "cron-secret");
afterEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv("CRON_SECRET", "cron-secret");
});

const signedWakeup = () => signQueueMessage("discord-channel-jobs", {});

describe("Discord channel worker", () => {
  it("publishes a wakeup on Vercel without running the Discord job in the approval request", async () => {
    vi.stubEnv("VERCEL", "1");
    await startDiscordChannelJobs();

    expect(calls.send).toHaveBeenCalledWith("discord-channel-jobs", expect.anything(), { delaySeconds: 0 });
    expect(isSignedQueueMessage("discord-channel-jobs", calls.send.mock.calls[0][1])).toBe(true);
    expect(calls.fallback).not.toHaveBeenCalled();
  });

  it("asks Vercel to deliver the wakeup again at the recorded retry time", async () => {
    calls.next.mockResolvedValueOnce(540).mockResolvedValueOnce(null);
    const [[handler, { retry }]] = calls.handleCallback.mock.calls;

    const delivery = handler(signedWakeup(), { topicName: "discord-channel-jobs" });
    await expect(delivery).rejects.toThrow("waiting for their next attempt");
    expect(await delivery.catch(retry)).toEqual({ afterSeconds: 540 });

    await expect(handler(signedWakeup(), { topicName: "discord-channel-jobs" })).resolves.toBeUndefined();
    expect(calls.drain).toHaveBeenCalledTimes(2);
  });

  it("drops a message this app did not sign without touching Discord", async () => {
    const [[handler]] = calls.handleCallback.mock.calls;
    calls.drain.mockClear();

    await expect(handler({}, { topicName: "discord-channel-jobs" })).resolves.toBeUndefined();
    await expect(handler({ sig: "0".repeat(64) }, { topicName: "discord-channel-jobs" })).resolves.toBeUndefined();
    await expect(
      handler(signQueueMessage("discord-reminders", {}), { topicName: "discord-channel-jobs" })
    ).resolves.toBeUndefined();

    expect(calls.drain).not.toHaveBeenCalled();
  });
});
