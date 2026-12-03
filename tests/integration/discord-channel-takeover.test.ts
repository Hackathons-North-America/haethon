import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* Taking over a channel made by hand: the sync adopts one whose name matches
   even with an unpadded day ("jan-8-hack-canada"), and an admin can move a
   hackathon onto a duplicate channel. Either way the bot's reminder pin is
   posted in the channel it ends up with. Runs the real sync against a small
   fake Discord guild. */
process.env.DISCORD_GUILD_ID = "900000000000000000";
process.env.DISCORD_BOT_TOKEN = "test-token";

const GUILD = "900000000000000000";
const CANADA = "910000000000000000";
const HAND_MADE = "920000000000000000";
const BOT_MADE = "930000000000000000";

type FakeChannel = { guild_id: string; id: string; name: string; parent_id: string | null; topic?: string | null; type: number };

const guild: { channels: FakeChannel[] } = { channels: [] };
const calls: Array<{ method: string; route: string }> = [];
let nextId = 1;

function fakeDiscord(method: string) {
  return async (route: string, options?: { body?: Record<string, unknown> }) => {
    calls.push({ method, route });
    const body = options?.body ?? {};

    if (method === "GET" && route === `/guilds/${GUILD}/channels`) {
      return guild.channels;
    }

    if (method === "GET" && route === `/guilds/${GUILD}`) {
      return { id: GUILD, name: "Test Guild" };
    }

    if (method === "GET" && route === "/users/@me") {
      return { id: "1" };
    }

    if (method === "GET" && route.endsWith("/messages/pins")) {
      return { items: [] };
    }

    if (method === "POST" && route.endsWith("/messages")) {
      return { id: `98000000000000000${nextId++}` };
    }

    if (method === "POST" && route === `/guilds/${GUILD}/channels`) {
      const created = { guild_id: GUILD, id: `97000000000000000${nextId++}`, parent_id: null, ...body } as FakeChannel;
      guild.channels.push(created);
      return created;
    }

    const channel = guild.channels.find((entry) => route === `/channels/${entry.id}`);

    if (channel && method === "GET") {
      return channel;
    }

    if (channel && method === "PATCH") {
      Object.assign(channel, body);
      return channel;
    }

    return {};
  };
}

vi.mock("@/lib/discord/rest", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/discord/rest")>();

  return {
    ...actual,
    discordRest: () => ({
      delete: fakeDiscord("DELETE"),
      get: fakeDiscord("GET"),
      patch: fakeDiscord("PATCH"),
      post: fakeDiscord("POST"),
      put: fakeDiscord("PUT"),
    }),
  };
});
vi.mock("@/lib/hackathons/catalog", () => ({ revalidateHackathonCaches: vi.fn() }));

const { db } = await import("@/lib/db");
const { discordChannels, discordGuilds, hackathonDates, hackathonLocations, hackathons, hackathonSeries } = await import(
  "@/lib/db/schema"
);
const { switchToDuplicateDiscordChannel, syncHackathonDiscordChannel } = await import("@/lib/discord/sync");

const DAY = 24 * 60 * 60 * 1000;

async function createHackathon(name: string, seriesId: string) {
  const startsAt = new Date(Date.now() + 30 * DAY);
  const [hackathon] = await db
    .insert(hackathons)
    .values({
      discordChannelDecision: "approved",
      hnaApproved: true,
      name,
      publishedAt: new Date(),
      seriesId,
      slug: name.toLowerCase().replace(/\s+/g, "-"),
      status: "upcoming",
    })
    .returning({ id: hackathons.id });
  await db.insert(hackathonDates).values({ hackathonId: hackathon.id, startsAt, endsAt: new Date(startsAt.getTime() + DAY) });
  await db.insert(hackathonLocations).values({ hackathonId: hackathon.id, city: "Toronto", country: "Canada" });

  return { hackathonId: hackathon.id, startsAt };
}

async function createSeries(name: string) {
  const [series] = await db
    .insert(hackathonSeries)
    .values({ name, slug: name.toLowerCase().replace(/\s+/g, "-") })
    .returning({ id: hackathonSeries.id });

  return series.id;
}

async function recordOf(seriesId: string) {
  const [row] = await db
    .select({
      channelSnowflake: discordChannels.channelSnowflake,
      introHackathonId: discordChannels.introHackathonId,
      introMessageSnowflake: discordChannels.introMessageSnowflake,
    })
    .from(discordChannels)
    .where(eq(discordChannels.seriesId, seriesId));

  return row;
}

const introPostedIn = (snowflake: string) =>
  calls.some((call) => call.method === "POST" && call.route === `/channels/${snowflake}/messages`);
const channelCreated = () => calls.some((call) => call.method === "POST" && call.route === `/guilds/${GUILD}/channels`);

beforeEach(async () => {
  await db.execute(sql`TRUNCATE hackathons, hackathon_series, discord_guilds CASCADE`);
  calls.length = 0;
  guild.channels = [
    { guild_id: GUILD, id: CANADA, name: "Canadian Hackathons", parent_id: null, type: 4 },
    { guild_id: GUILD, id: HAND_MADE, name: "jan-8-hack-canada", parent_id: CANADA, type: 0 },
  ];
});

describe("taking over a hand-made channel", () => {
  it("adopts a channel whose day isn't padded instead of making a new one, and pins the intro there", async () => {
    const seriesId = await createSeries("Hack Canada");
    const { hackathonId } = await createHackathon("Hack Canada 2027", seriesId);

    expect(await syncHackathonDiscordChannel(hackathonId)).toMatchObject({ action: "recycled", channelSnowflake: HAND_MADE });
    expect(channelCreated()).toBe(false);
    // Renamed to the bot's format: date and name, no year.
    expect(guild.channels.find((channel) => channel.id === HAND_MADE)?.name).toMatch(/^[a-z]{3}-\d{2}-hack-canada$/);
    expect(introPostedIn(HAND_MADE)).toBe(true);
    expect(await recordOf(seriesId)).toMatchObject({ channelSnowflake: HAND_MADE, introHackathonId: hackathonId });

    // A second sync leaves the pin alone.
    calls.length = 0;
    await syncHackathonDiscordChannel(hackathonId);
    expect(introPostedIn(HAND_MADE)).toBe(false);
  });

  it("moves a hackathon onto its duplicate channel and pins a fresh intro there", async () => {
    const seriesId = await createSeries("Hack Canada");
    const { hackathonId } = await createHackathon("Hack Canada 2027", seriesId);
    // The bot made its own channel before the hand-made one could be matched.
    guild.channels.push({ guild_id: GUILD, id: BOT_MADE, name: "jan-08-hack-canada-2027", parent_id: CANADA, type: 0 });
    const [guildRow] = await db
      .insert(discordGuilds)
      .values({ guildSnowflake: GUILD, name: "Test Guild" })
      .returning({ id: discordGuilds.id });
    await db.insert(discordChannels).values({
      channelSnowflake: BOT_MADE,
      guildId: guildRow.id,
      hackathonId,
      introHackathonId: hackathonId,
      introMessageSnowflake: "960000000000000000",
      name: "jan-08-hack-canada-2027",
      seriesId,
    });

    expect(await switchToDuplicateDiscordChannel(hackathonId, HAND_MADE)).toMatchObject({ channelSnowflake: HAND_MADE });

    expect(channelCreated()).toBe(false);
    expect(introPostedIn(HAND_MADE)).toBe(true);
    const record = await recordOf(seriesId);
    expect(record).toMatchObject({ channelSnowflake: HAND_MADE, introHackathonId: hackathonId });
    // Reminders now read the new pin, not the one in the channel left behind.
    expect(record.introMessageSnowflake).not.toBe("960000000000000000");
    // The channel left behind is untouched.
    expect(calls.some((call) => call.route === `/channels/${BOT_MADE}` && call.method !== "GET")).toBe(false);
    expect(guild.channels.find((channel) => channel.id === BOT_MADE)?.name).toBe("jan-08-hack-canada-2027");
  });
});
