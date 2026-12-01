import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* The reminder worker's chunks against a real database and a fake Discord:
   who reacted comes from `reactors`, every DM sent is recorded in `dms`, and
   every channel post in `channelPosts`. */
process.env.DISCORD_GUILD_ID = "900000000000000000";
process.env.DISCORD_BOT_TOKEN = "test-token";

const reactors: Record<string, Array<{ bot?: boolean; id: string }>> = {};
const dms: Array<{ content: string; to: string }> = [];
const channelPosts: Array<{ channel: string; content: string }> = [];
let dmFailure: ((userId: string) => Error | null) | null = null;
let messageFailure: Error | null = null;
let channelFailure: Error | null = null;

vi.mock("@/lib/discord/rest", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/discord/rest")>();

  return {
    ...actual,
    discordRest: () => ({
      // Keyed "pin|emoji" for one pin, or by emoji alone for every pin.
      get: async (route: string) => {
        const emoji = decodeURIComponent(route.split("/reactions/")[1] ?? "");
        const pin = decodeURIComponent(route.split("/")[4] ?? "");

        return reactors[`${pin}|${emoji}`] ?? reactors[emoji] ?? [];
      },
      post: async (route: string, { body }: { body: { content?: string; recipient_id?: string } }) => {
        if (route === "/users/@me/channels") {
          const error = dmFailure?.(body.recipient_id!);

          if (error) {
            throw error;
          }

          return { id: `dm-${body.recipient_id}` };
        }

        if (messageFailure) {
          throw messageFailure;
        }

        const channel = decodeURIComponent(route.split("/")[2]);

        if (!channel.startsWith("dm-") && channelFailure) {
          throw channelFailure;
        }

        if (channel.startsWith("dm-")) {
          dms.push({ content: body.content!, to: channel.replace("dm-", "") });
        } else {
          channelPosts.push({ channel, content: body.content! });
        }

        return { id: "message" };
      },
    }),
  };
});

const { db } = await import("@/lib/db");
const { discordChannels, discordGuilds, hackathonDates, hackathons } = await import("@/lib/db/schema");
const { sendReminderChunk, setReminderOptOut, stopEventReminders } = await import("@/lib/discord/event-reminders");

const HOUR = 60 * 60 * 1000;
const HEART = "\u2764\uFE0F";
const ONE = "1\uFE0F\u20E3";
const TWO = "2\uFE0F\u20E3";

async function createEvent(name: string, startsInHours: number, options: { opensInHours?: number } = {}) {
  const now = Date.now();
  const [hackathon] = await db
    .insert(hackathons)
    .values({ name, publishedAt: new Date(), slug: name.toLowerCase().replace(/\s+/g, "-"), status: "upcoming" })
    .returning({ id: hackathons.id });
  await db.insert(hackathonDates).values({
    applicationOpensAt: options.opensInHours === undefined ? null : new Date(now + options.opensInHours * HOUR),
    endsAt: new Date(now + (startsInHours + 24) * HOUR),
    hackathonId: hackathon.id,
    startsAt: new Date(now + startsInHours * HOUR),
  });
  const [guild] = await db
    .insert(discordGuilds)
    .values({ guildSnowflake: "900000000000000000", name: "Test Guild" })
    .onConflictDoUpdate({ set: { name: "Test Guild" }, target: discordGuilds.guildSnowflake })
    .returning({ id: discordGuilds.id });
  await db.insert(discordChannels).values({
    channelSnowflake: `chan-${name}`,
    guildId: guild.id,
    hackathonId: hackathon.id,
    introHackathonId: hackathon.id,
    introMessageSnowflake: `pin-${name}`,
    name,
  });

  return hackathon.id;
}

beforeEach(async () => {
  await db.execute(sql`TRUNCATE hackathons, discord_guilds, discord_reminder_opt_outs CASCADE`);
  for (const key of Object.keys(reactors)) delete reactors[key];
  dms.length = 0;
  channelPosts.length = 0;
  dmFailure = null;
  messageFailure = null;
  channelFailure = null;
});

const blocked = () => Object.assign(new Error("You are opening direct messages too fast"), { code: 40003, status: 429 });
/* Stands in for time passing: the five-minute gap, or the cooldown. */
const endCooldown = () => db.update(discordGuilds).set({ reminderLeaseUntil: null });

describe("sendReminderChunk", () => {
  it("sends one DM per hacker due, and never the same reminder twice", async () => {
    await createEvent("Soon Hacks", 20);
    reactors[ONE] = [{ id: "alice" }, { id: "bob" }, { bot: true, id: "hna-sync" }];
    reactors[TWO] = [{ id: "alice" }, { id: "carol" }];

    expect(await sendReminderChunk()).toMatchObject({ failed: 0, sent: 2 });
    expect(dms.map((dm) => dm.to).sort()).toEqual(["alice", "bob"]);
    expect(dms[0].content).toMatch(/^Hey! This is your reminder that \*\*Soon Hacks\*\* starts on \w{3} \d+, \d{4}\./);

    dms.length = 0;
    expect(await sendReminderChunk()).toMatchObject({ sent: 0 });
    expect(dms).toEqual([]);
  });

  it("sends the week reminder a week out", async () => {
    await createEvent("Week Hacks", 24 * 6);
    reactors[ONE] = [{ id: "alice" }];
    reactors[TWO] = [{ id: "bob" }];

    expect(await sendReminderChunk()).toMatchObject({ sent: 1 });
    expect(dms.map((dm) => dm.to)).toEqual(["bob"]);
  });

  it("does not read reactions for reminders that are not due", async () => {
    await createEvent("Far Hacks", 24 * 30, { opensInHours: 48 });
    reactors[HEART] = [{ id: "alice" }];
    reactors[ONE] = [{ id: "alice" }];

    expect(await sendReminderChunk()).toMatchObject({ sent: 0, status: "done" });
  });

  it("sends the applications reminder once applications are open", async () => {
    await createEvent("Open Hacks", 24 * 30, { opensInHours: -1 });
    reactors[HEART] = [{ id: "alice" }];

    expect(await sendReminderChunk()).toMatchObject({ sent: 1 });
    expect(dms[0].content).toContain("applications for **Open Hacks** are open");
  });

  it("skips hackers who stopped all reminders, until they turn them back on", async () => {
    await createEvent("Soon Hacks", 20);
    reactors[ONE] = [{ id: "alice" }];
    await setReminderOptOut("alice", true);

    expect(await sendReminderChunk()).toMatchObject({ sent: 0 });

    await setReminderOptOut("alice", false);
    expect(await sendReminderChunk()).toMatchObject({ sent: 1 });
  });

  it("skips an event a hacker stopped", async () => {
    const hackathonId = await createEvent("Soon Hacks", 20);
    reactors[ONE] = [{ id: "alice" }];

    expect(await stopEventReminders("alice", hackathonId)).toEqual({ channelSnowflake: "chan-Soon Hacks", messageSnowflake: "pin-Soon Hacks" });
    expect(await sendReminderChunk()).toMatchObject({ sent: 0 });
  });

  it("logs a hacker whose DMs are closed, so the worker does not try every five minutes", async () => {
    await createEvent("Soon Hacks", 20);
    reactors[ONE] = [{ id: "closed" }, { id: "alice" }];
    dmFailure = (userId) => (userId === "closed" ? Object.assign(new Error("closed"), { code: 50007, status: 403 }) : null);

    expect(await sendReminderChunk()).toMatchObject({ sent: 1, status: "done", undeliverable: 1 });
    expect(await sendReminderChunk()).toMatchObject({ sent: 0, undeliverable: 0 });
  });

  it("sends in chunks, the most urgent first, and says when more are waiting", async () => {
    await createEvent("Open Hacks", 24 * 30, { opensInHours: -1 });
    await createEvent("Soon Hacks", 20);
    reactors[HEART] = [{ id: "a" }, { id: "b" }, { id: "c" }];
    reactors[ONE] = [{ id: "d" }, { id: "e" }];

    expect(await sendReminderChunk({ chunkSize: 2 })).toMatchObject({ retryAfterSeconds: 300, sent: 2, status: "more" });
    expect(dms.map((dm) => dm.content.includes("starts on"))).toEqual([true, true]);
    // A redelivered step inside the five minutes sends nothing.
    expect(await sendReminderChunk({ chunkSize: 2 })).toMatchObject({ sent: 0, status: "busy" });
    await endCooldown();
    expect(await sendReminderChunk({ chunkSize: 2 })).toMatchObject({ sent: 2, status: "more" });
    await endCooldown();
    expect(await sendReminderChunk({ chunkSize: 2 })).toMatchObject({ sent: 1, status: "done" });
    expect(dms).toHaveLength(5);
  });

  it("fills the chunk by urgency across events, not by which event is read first", async () => {
    await createEvent("Open Hacks", 20, { opensInHours: -1 });
    await createEvent("Later Hacks", 25);
    reactors[HEART] = [{ id: "a" }, { id: "b" }, { id: "c" }];
    reactors[`pin-Open Hacks|${ONE}`] = [];
    reactors[`pin-Later Hacks|${ONE}`] = [{ id: "d" }];

    expect(await sendReminderChunk({ chunkSize: 2 })).toMatchObject({ sent: 2, status: "more" });
    expect(dms.find((dm) => dm.to === "d")?.content).toContain("**Later Hacks** starts on");
  });

  it("tries a DM again in five minutes when Discord had an outage", async () => {
    await createEvent("Soon Hacks", 20);
    reactors[ONE] = [{ id: "alice" }];
    dmFailure = () => Object.assign(new Error("Service Unavailable"), { status: 503 });

    expect(await sendReminderChunk()).toMatchObject({ failed: 1, sent: 0, status: "more" });

    dmFailure = null;
    await endCooldown();
    expect(await sendReminderChunk()).toMatchObject({ sent: 1, status: "done" });
  });

  it("keeps the day-before DMs due when the channel refuses the fallback post", async () => {
    await createEvent("Tonight Hacks", 4);
    reactors[ONE] = [{ id: "alice" }];
    dmFailure = blocked;
    channelFailure = Object.assign(new Error("Missing Permissions"), { code: 50013, status: 403 });

    expect(await sendReminderChunk()).toMatchObject({ channelPosts: 0, status: "blocked" });

    dmFailure = null;
    channelFailure = null;
    await endCooldown();
    expect(await sendReminderChunk()).toMatchObject({ sent: 1, status: "done" });
  });

  it("drops a hacker who removed their reaction between chunks", async () => {
    await createEvent("Soon Hacks", 20);
    reactors[ONE] = [{ id: "alice" }, { id: "bob" }];

    expect(await sendReminderChunk({ chunkSize: 1 })).toMatchObject({ sent: 1, status: "more" });
    reactors[ONE] = [];
    await endCooldown();
    expect(await sendReminderChunk({ chunkSize: 1 })).toMatchObject({ sent: 0, status: "done" });
    expect(dms).toHaveLength(1);
  });

  it("stops at once when Discord blocks DMs, and holds off every worker for the cooldown", async () => {
    await createEvent("Soon Hacks", 20);
    reactors[ONE] = [{ id: "alice" }, { id: "bob" }];
    dmFailure = blocked;

    expect(await sendReminderChunk()).toMatchObject({ channelPosts: 0, retryAfterSeconds: 900, sent: 0, status: "blocked" });
    expect(await sendReminderChunk()).toMatchObject({ status: "busy" });

    dmFailure = null;
    await endCooldown();
    expect(await sendReminderChunk()).toMatchObject({ sent: 2, status: "done" });
  });

  it("posts a day-before reminder that cannot wait in the channel, once, and sends no DM for it after", async () => {
    await createEvent("Tonight Hacks", 4);
    reactors[ONE] = [{ id: "alice" }, { id: "bob" }];
    dmFailure = blocked;

    expect(await sendReminderChunk()).toMatchObject({ channelPosts: 1, status: "blocked" });
    expect(channelPosts).toEqual([
      { channel: "chan-Tonight Hacks", content: expect.stringMatching(/^⏰ Reminder for everyone who reacted 1️⃣: \*\*Tonight Hacks\*\* starts on/) },
    ]);

    dmFailure = null;
    await endCooldown();
    expect(await sendReminderChunk()).toMatchObject({ channelPosts: 0, sent: 0, status: "done" });
    expect(dms).toEqual([]);
  });

  it("never retries a DM whose send may have reached Discord", async () => {
    await createEvent("Soon Hacks", 20);
    reactors[ONE] = [{ id: "alice" }];
    messageFailure = Object.assign(new Error("Bad Gateway"), { status: 502 });

    expect(await sendReminderChunk()).toMatchObject({ failed: 1, sent: 0 });

    messageFailure = null;
    expect(await sendReminderChunk()).toMatchObject({ sent: 0 });
  });
});
