import { describe, expect, it } from "vitest";

import {
  categoryForHackathon,
  channelMatchKey,
  channelNameForHackathon,
  channelReuseKey,
  hackathonChannelMatchKey,
  insertionIndexByDate,
  isArchiveCategoryName,
  normalizeChannelName,
  pastCategoryDiscordName,
} from "@/lib/discord/channel-rules";

describe("Discord channel rules", () => {
  it("prefixes the channel with the UTC start month and day", () => {
    expect(
      channelNameForHackathon({
        name: "Hack North 2026",
        startsAt: new Date("2026-09-13T00:00:00.000Z"),
      })
    ).toBe("sep-13-hack-north");
  });

  it("drops year words from the name but keeps the rest", () => {
    expect(
      channelNameForHackathon({
        name: "Hack Canada 2027",
        startsAt: new Date("2027-01-08T00:00:00.000Z"),
      })
    ).toBe("jan-08-hack-canada");
    expect(channelNameForHackathon({ name: "2027 Hack the Valley", startsAt: null })).toBe("hack-the-valley");
    // A number that only looks like a year inside a word stays.
    expect(channelNameForHackathon({ name: "Hack2027", startsAt: null })).toBe("hack2027");
  });

  it("drops a trailing edition number, ordinal, or Roman numeral", () => {
    expect(
      channelNameForHackathon({
        name: "uOttaHack 9",
        startsAt: new Date("2027-01-15T00:00:00.000Z"),
      })
    ).toBe("jan-15-uottahack");
    expect(channelNameForHackathon({ name: "UofTHacks 13 2027", startsAt: null })).toBe("uofthacks");
    expect(channelNameForHackathon({ name: "Hack the Valley X", startsAt: null })).toBe("hack-the-valley");
    expect(channelNameForHackathon({ name: "McHacks XII", startsAt: null })).toBe("mchacks");
    expect(channelNameForHackathon({ name: "HackWestern 12th", startsAt: null })).toBe("hackwestern");
  });

  it("keeps numbers that are not at the end, inside a word, or the whole name", () => {
    expect(channelNameForHackathon({ name: "Hack 4 Humanity", startsAt: null })).toBe("hack-4-humanity");
    expect(channelNameForHackathon({ name: "Web3 Hacks", startsAt: null })).toBe("web3-hacks");
    expect(channelNameForHackathon({ name: "Hack the Mix", startsAt: null })).toBe("hack-the-mix");
    expect(channelNameForHackathon({ name: "404", startsAt: null })).toBe("404");
  });

  it("counts the five-word limit after years are dropped", () => {
    expect(channelNameForHackathon({ name: "One Two Three Four 2027 Five Six", startsAt: null })).toBe(
      "one-two-three-four-five"
    );
  });

  it("keeps the year when it is the whole name", () => {
    expect(channelNameForHackathon({ name: "2027", startsAt: null })).toBe("2027");
  });

  it("pads single-digit start days", () => {
    expect(
      channelNameForHackathon({
        name: "Delta Hacks 2027",
        startsAt: new Date("2027-01-05T00:00:00.000Z"),
      })
    ).toBe("jan-05-delta-hacks");
  });

  it("places active Canadian and US hackathons in their own categories", () => {
    const event = {
      endsAt: new Date("2027-09-15T00:00:00.000Z"),
      now: new Date("2027-09-01T00:00:00.000Z"),
      status: "upcoming",
    };

    expect(categoryForHackathon({ ...event, country: "Canada" })).toBe("canada");
    expect(categoryForHackathon({ ...event, country: "USA" })).toBe("us");
  });

  it("places eligible completed hackathons in the half-year past category of their end date", () => {
    expect(
      categoryForHackathon({
        country: "United States",
        endsAt: new Date("2026-09-15T00:00:00.000Z"),
        now: new Date("2026-10-01T00:00:00.000Z"),
        status: "upcoming",
      })
    ).toBe("past-h2-2026");
  });

  it("splits the year at the June/July boundary", () => {
    const event = { country: "Canada", now: new Date("2027-01-01T00:00:00.000Z"), status: "completed" };

    expect(categoryForHackathon({ ...event, endsAt: new Date("2026-06-30T00:00:00.000Z") })).toBe("past-h1-2026");
    expect(categoryForHackathon({ ...event, endsAt: new Date("2026-07-01T00:00:00.000Z") })).toBe("past-h2-2026");
  });

  it("falls back to the start date when a past-status event has no end date", () => {
    expect(
      categoryForHackathon({
        country: "Canada",
        endsAt: null,
        now: new Date("2026-07-18T00:00:00.000Z"),
        startsAt: new Date("2025-03-08T00:00:00.000Z"),
        status: "archived",
      })
    ).toBe("past-h1-2025");
  });

  it("does not assign a Discord category to other countries", () => {
    expect(
      categoryForHackathon({
        country: "Mexico",
        endsAt: new Date("2025-09-15T00:00:00.000Z"),
        now: new Date("2026-10-01T00:00:00.000Z"),
        status: "completed",
      })
    ).toBeNull();
  });
});

describe("Discord past category names", () => {
  it("maps a past category key onto the guild's category naming", () => {
    expect(pastCategoryDiscordName("past-h1-2026")).toBe("past-hackathons-h1-2026");
  });

  it("recognizes half-year archive categories and the legacy archive", () => {
    expect(isArchiveCategoryName("past-hackathons-h2-2025")).toBe(true);
    expect(isArchiveCategoryName("Past-Hackathons-H1-2023")).toBe(true);
    expect(isArchiveCategoryName("Past Hackathons")).toBe(true);
    expect(isArchiveCategoryName("Canadian Hackathons")).toBe(false);
    expect(isArchiveCategoryName("past-hackathons")).toBe(false);
  });
});

describe("Discord channel reuse key", () => {
  it("matches channel names for the same event across years", () => {
    expect(channelReuseKey("sep-13-hack-north-2026")).toBe("hack-north");
    expect(channelReuseKey(channelNameForHackathon({ name: "Hack North 2027", startsAt: null }))).toBe("hack-north");
  });

  it("strips only the leading date prefix and year tokens", () => {
    expect(channelReuseKey("jan-05-delta-hacks")).toBe("delta-hacks");
    expect(channelReuseKey("delta-hacks-2027")).toBe("delta-hacks");
  });

  it("strips unpadded days from hand-made date prefixes", () => {
    expect(channelReuseKey("jan-8-hack-canada")).toBe("hack-canada");
    expect(channelReuseKey("jan-08-hack-canada-2027")).toBe("hack-canada");
  });

  it("returns an empty key when nothing but a date or year remains", () => {
    expect(channelReuseKey("sep-13-2026")).toBe("");
    expect(channelReuseKey("sep-3-2026")).toBe("");
  });

  it("strips a trailing edition number from channel names", () => {
    expect(channelReuseKey("jan-15-uottahack-9")).toBe("uottahack");
    expect(channelReuseKey("jan-15-uottahack")).toBe("uottahack");
    expect(channelReuseKey("hack-the-valley-x-2027")).toBe("hack-the-valley");
  });
});

describe("Discord channel match key", () => {
  it("ignores dashes so hand-made names match generated ones", () => {
    const key = hackathonChannelMatchKey("Hack the North 2026");

    expect(key).toBe("hackthenorth");
    expect(channelMatchKey("hackthenorth")).toBe(key);
    expect(channelMatchKey("hack-the-north-2026")).toBe(key);
    expect(channelMatchKey("sep-12-hack-the-north")).toBe(key);
    expect(channelMatchKey("sep-2-hack-the-north")).toBe(key);
  });

  it("matches a hand-made unpadded-day channel to the next edition", () => {
    const key = hackathonChannelMatchKey("Hack Canada 2027");

    expect(key).toBe("hackcanada");
    expect(channelMatchKey("jan-8-hack-canada")).toBe(key);
    expect(channelMatchKey("Jan-8-Hack-Canada")).toBe(key);
  });

  it("matches a hand-made channel to an event with an edition number", () => {
    const key = hackathonChannelMatchKey("uOttaHack 9");

    expect(key).toBe("uottahack");
    expect(channelMatchKey("jan-15-uottahack")).toBe(key);
    expect(channelMatchKey("jan-15-uottahack-9")).toBe(key);
    expect(channelMatchKey("uOttaHack-8")).toBe(key);
    expect(hackathonChannelMatchKey("uOttaHack")).toBe(key);
  });

  it("ignores case, emoji, punctuation, and accents", () => {
    expect(channelMatchKey("Hack-The-North-🍁")).toBe("hackthenorth");
    expect(channelMatchKey("hack_the.north")).toBe("hackthenorth");
    expect(channelMatchKey("québec-hacks")).toBe("quebechacks");
  });

  it("returns an empty key when nothing but a date, year, or symbols remains", () => {
    expect(channelMatchKey("sep-13-2026")).toBe("");
    expect(channelMatchKey("🍁")).toBe("");
  });
});

describe("Discord channel date placement", () => {
  const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

  it("slots a channel between its dated neighbours", () => {
    expect(insertionIndexByDate([date("2026-01-10"), date("2026-03-05")], date("2026-02-01"))).toBe(1);
  });

  it("puts the earliest start date at the top", () => {
    expect(insertionIndexByDate([date("2026-03-05"), date("2026-06-20")], date("2026-01-10"))).toBe(0);
  });

  it("orders across a year boundary", () => {
    expect(insertionIndexByDate([date("2026-12-05")], date("2027-01-15"))).toBe(1);
  });

  it("keeps undated siblings below the dated ones", () => {
    expect(insertionIndexByDate([date("2026-01-10"), null, null], date("2026-05-01"))).toBe(1);
  });

  it("sends an undated channel to the bottom", () => {
    expect(insertionIndexByDate([date("2026-01-10"), date("2026-03-05")], null)).toBe(2);
  });

  it("places after an equal start date", () => {
    expect(insertionIndexByDate([date("2026-01-10")], date("2026-01-10"))).toBe(1);
  });
});

describe("Discord channel name normalization", () => {
  it("lowercases and dashes whitespace like Discord does", () => {
    expect(normalizeChannelName("  Hack The North  ")).toBe("hack-the-north");
  });

  it("collapses repeated separators", () => {
    expect(normalizeChannelName("hack -- the -- north")).toBe("hack-the-north");
  });

  it("keeps unicode characters", () => {
    expect(normalizeChannelName("hack-the-north-🍁")).toBe("hack-the-north-🍁");
  });

  it("returns null when nothing usable remains", () => {
    expect(normalizeChannelName("  -- ")).toBeNull();
  });
});
