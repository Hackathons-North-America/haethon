import { ComponentType, InteractionResponseType, InteractionType } from "discord-api-types/v10";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/env", () => ({ env: { DISCORD_GUILD_ID: "guild-1", NEXT_PUBLIC_APP_URL: "https://hna.dev" } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: new Proxy({}, { get: () => { throw new Error("database used"); } }) }));
vi.mock("@/lib/hackathons/review-service", () => ({}));

const setReminderOptOut = vi.fn(async () => undefined);
const stopEventReminders = vi.fn(async () => ({ channelSnowflake: "c1", messageSnowflake: "m1" }));

vi.mock("@/lib/discord/event-reminders", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/discord/event-reminders")>()),
  setReminderOptOut,
  stopEventReminders,
}));

const { dueReminderKinds, reminderDirectMessage } = await import("@/lib/discord/event-reminders");
const { handleInteraction } = await import("@/lib/discord/interactions/handle");

const HOUR = 60 * 60 * 1000;
const now = new Date("2026-12-01T15:00:00Z");
const inHours = (hours: number) => new Date(now.getTime() + hours * HOUR);

const event = {
  applicationClosesAt: null,
  applicationOpensAt: null,
  applicationUrl: "https://apply.example",
  channelSnowflake: "123",
  hackathonId: "8b0c3c1e-6f5a-4c7b-9a51-0d2f1e9b7a11",
  messageSnowflake: "456",
  name: "Hack_the *Rex*",
  slug: "hack-the-rex",
  startsAt: inHours(20),
  websiteUrl: null,
};

describe("dueReminderKinds", () => {
  it("sends the day and week reminders inside their own windows, never both", () => {
    expect(dueReminderKinds({ ...event, startsAt: inHours(20) }, now)).toEqual(["day"]);
    expect(dueReminderKinds({ ...event, startsAt: inHours(29) }, now)).toEqual(["day"]);
    expect(dueReminderKinds({ ...event, startsAt: inHours(31) }, now)).toEqual(["week"]);
    expect(dueReminderKinds({ ...event, startsAt: inHours(7 * 24 + 5) }, now)).toEqual(["week"]);
    expect(dueReminderKinds({ ...event, startsAt: inHours(7 * 24 + 7) }, now)).toEqual([]);
  });

  it("sends nothing once the event has started", () => {
    expect(dueReminderKinds({ ...event, applicationOpensAt: inHours(-48), startsAt: inHours(-1) }, now)).toEqual([]);
  });

  it("sends the applications reminder only while applications are open", () => {
    const far = inHours(60 * 24);

    expect(dueReminderKinds({ ...event, startsAt: far }, now)).toEqual([]);
    expect(dueReminderKinds({ ...event, applicationOpensAt: inHours(1), startsAt: far }, now)).toEqual([]);
    expect(dueReminderKinds({ ...event, applicationOpensAt: inHours(-1), startsAt: far }, now)).toEqual(["applications"]);
    expect(
      dueReminderKinds({ ...event, applicationClosesAt: inHours(-2), applicationOpensAt: inHours(-48), startsAt: far }, now)
    ).toEqual([]);
  });
});

describe("reminderDirectMessage", () => {
  it("says what the reminder is for and offers both stop buttons", () => {
    const message = reminderDirectMessage(event, ["applications", "day", "week"], "https://hna.dev");

    expect(message.content).toBe(
      [
        "Hey! This is your reminder that applications for **Hack\\_the \\*Rex\\*** are open, and **Hack\\_the \\*Rex\\*** starts on Dec 2, 2026.",
        "Apply: <https://apply.example>",
        "https://hna.dev/hackathons/hack-the-rex",
        "",
        "You get this because you reacted in <#123>. Remove your reaction there, or press a button below, to stop.",
      ].join("\n")
    );
    expect(message.components[0].components.map((button) => button.custom_id)).toEqual([
      `er:stop:${event.hackathonId}`,
      "er:stopall",
    ]);
  });
});

describe("reminder DM buttons", () => {
  const click = (customId: string) =>
    handleInteraction({
      application_id: "app",
      data: { component_type: ComponentType.Button, custom_id: customId },
      message: { content: "Hey! This is your reminder that…" },
      token: "tok",
      type: InteractionType.MessageComponent,
      user: { id: "u1", username: "hacker" },
    } as never);

  beforeEach(() => {
    setReminderOptOut.mockClear();
    stopEventReminders.mockClear();
  });

  it("works from a DM, which has no guild", async () => {
    const outcome = await click("er:stopall");

    expect(setReminderOptOut).toHaveBeenCalledWith("u1", true);
    expect(outcome.response).toMatchObject({
      data: {
        components: [{ components: [{ custom_id: "er:resume" }] }],
        content: "Hey! This is your reminder that…\n\n🔕 Done. You won't get any more HNA reminder DMs.",
      },
      type: InteractionResponseType.UpdateMessage,
    });
  });

  it("turns reminders back on", async () => {
    await click("er:resume");

    expect(setReminderOptOut).toHaveBeenCalledWith("u1", false);
  });

  it("stops one event's reminders and removes the reactions after replying", async () => {
    const outcome = await click(`er:stop:${event.hackathonId}`);

    expect(stopEventReminders).toHaveBeenCalledWith("u1", event.hackathonId);
    expect(outcome.after).toBeTypeOf("function");
    expect(outcome.response).toMatchObject({
      data: { components: [{ components: [{ custom_id: "er:stopall" }] }] },
      type: InteractionResponseType.UpdateMessage,
    });
  });

  it("ignores a malformed event id", async () => {
    await click("er:stop:not-a-uuid");

    expect(stopEventReminders).not.toHaveBeenCalled();
  });
});
