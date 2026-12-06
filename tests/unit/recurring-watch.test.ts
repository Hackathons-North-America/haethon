import { describe, expect, it } from "vitest";

import { isImportVia, toImportCardView } from "@/lib/hackathons/import-cards";
import {
  decideWatch,
  estimateNextEditionDates,
  hashPageText,
  latestEditions,
  nextEditionName,
  nextEditionPayload,
  pageFingerprintText,
  visiblePageText,
  watchedUrl,
  type WatchedEdition,
} from "@/lib/hackathons/recurring-watch";
import { adminHackathonImportPayloadSchema } from "@/lib/validations/hackathon";

const UTC_DAY = 24 * 60 * 60 * 1000;

function edition(overrides: Partial<WatchedEdition> = {}): WatchedEdition {
  return {
    seriesId: "series-1",
    seriesName: "HackMIT",
    seriesSlug: "hackmit",
    seriesWebsiteUrl: "https://hackmit.org",
    hackathonId: "hackathon-1",
    name: "HackMIT 2025",
    websiteUrl: "https://hackmit.org/",
    imageUrl: "https://example.com/cover.png",
    shortDescription: "MIT's annual hackathon.",
    venue: "MIT",
    format: "in_person",
    beginnerFriendly: true,
    travelReimbursement: true,
    highSchoolersOnly: false,
    // Friday 2025-09-12 to Sunday 2025-09-14.
    startsAt: new Date("2025-09-12T13:00:00Z"),
    endsAt: new Date("2025-09-14T21:00:00Z"),
    city: "Cambridge",
    region: "Massachusetts",
    country: "United States",
    countryCode: "US",
    latitude: 42.36,
    longitude: -71.09,
    ...overrides,
  };
}

describe("page fingerprint", () => {
  const page = (body: string, head = "<title>HackMIT</title>") =>
    `<!doctype html><html><head>${head}<script nonce="abc">window.x=1</script></head><body>${body}</body></html>`;

  it("keeps visible text and drops scripts, styles, comments and markup", () => {
    const html = page(
      `<h1>HackMIT&nbsp;2026</h1><!-- build 123 --><style>.a{}</style><script>track()</script><p class="x">Sept &amp; more</p>`
    );

    expect(visiblePageText(html)).toBe("HackMIT 2026 Sept & more");
  });

  it("ignores changes to markup, nonces and inline scripts", () => {
    const text = "Thanks to everyone who came to HackMIT 2025! See you next year. ".repeat(5);
    const before = page(`<div class="a1">${text}</div><script>id="r1"</script>`, '<title>HackMIT</title><meta name="csrf" content="t1">');
    const after = page(`<section class="b2">${text}</section><script>id="r2"</script>`, '<title>HackMIT</title><meta name="csrf" content="t2">');

    expect(hashPageText(pageFingerprintText(before, "https://hackmit.org/"))).toBe(
      hashPageText(pageFingerprintText(after, "https://hackmit.org/"))
    );
  });

  it("changes when the text, preview description or redirect target changes", () => {
    const text = "HackMIT 2025 is over. ".repeat(20);
    const base = pageFingerprintText(page(text), "https://hackmit.org/");

    expect(pageFingerprintText(page(text.replace(/2025/g, "2026")), "https://hackmit.org/")).not.toBe(base);
    expect(
      pageFingerprintText(page(text, '<title>HackMIT</title><meta property="og:description" content="Applications open">'), "https://hackmit.org/")
    ).not.toBe(base);
    expect(pageFingerprintText(page(text), "https://2026.hackmit.org/")).not.toBe(base);
  });

  it("hashes asset URLs only for a page with almost no text, where a redeploy is the only signal", () => {
    const shell = (bundle: string) => page(`<div id="root"></div><script src="/static/${bundle}.js"></script>`);
    const full = (bundle: string) => page(`${"Plenty of text here. ".repeat(20)}<script src="/static/${bundle}.js"></script>`);

    expect(pageFingerprintText(shell("main.a1"), "https://x.dev/")).not.toBe(pageFingerprintText(shell("main.b2"), "https://x.dev/"));
    expect(pageFingerprintText(full("main.a1"), "https://x.dev/")).toBe(pageFingerprintText(full("main.b2"), "https://x.dev/"));
  });
});

describe("estimateNextEditionDates", () => {
  it("moves the dates forward 52 weeks, keeping the weekday and length", () => {
    const dates = estimateNextEditionDates(edition(), new Date("2026-01-01T00:00:00Z"));

    expect(dates).toEqual({
      startsAt: new Date("2026-09-11T13:00:00Z"),
      endsAt: new Date("2026-09-13T21:00:00Z"),
      years: 1,
    });
    expect(dates!.startsAt.getUTCDay()).toBe(edition().startsAt.getUTCDay());
  });

  it("moves forward again for a series that skipped a year, staying near the calendar date", () => {
    const dates = estimateNextEditionDates(edition(), new Date("2026-12-01T00:00:00Z"));

    expect(dates?.years).toBe(2);
    expect(dates!.startsAt.getUTCDay()).toBe(edition().startsAt.getUTCDay());
    expect(Math.abs(dates!.startsAt.getTime() - new Date("2027-09-12T13:00:00Z").getTime())).toBeLessThanOrEqual(3.5 * UTC_DAY);
  });
});

describe("nextEditionName", () => {
  it.each([
    ["HackMIT 2025", 1, "HackMIT 2026"],
    ["nwHacks 2026", 2, "nwHacks 2028"],
    ["Hack the North", 1, "Hack the North"],
    ["SpartaHack 12", 1, "SpartaHack 12"],
  ])("%s + %i year(s) -> %s", (name, years, expected) => {
    expect(nextEditionName(name, years)).toBe(expected);
  });
});

describe("decideWatch", () => {
  const lastEndsAt = new Date("2025-09-14T21:00:00Z");
  const afterQuiet = new Date("2026-01-05T13:00:00Z");
  const previous = { url: "https://hackmit.org/", contentHash: "old" };

  it("only re-baselines inside the three months after the edition ended", () => {
    expect(decideWatch({ previous, url: previous.url, contentHash: "new", lastEndsAt, now: new Date("2025-12-01T13:00:00Z") })).toBe("quiet");
  });

  it("stores a first read, or a read of a different URL, as the baseline", () => {
    expect(decideWatch({ previous: null, url: previous.url, contentHash: "new", lastEndsAt, now: afterQuiet })).toBe("baseline");
    expect(decideWatch({ previous, url: "https://hackmit.com/", contentHash: "new", lastEndsAt, now: afterQuiet })).toBe("baseline");
  });

  it("reports a changed hash after the quiet period", () => {
    expect(decideWatch({ previous, url: previous.url, contentHash: "old", lastEndsAt, now: afterQuiet })).toBe("unchanged");
    expect(decideWatch({ previous, url: previous.url, contentHash: "new", lastEndsAt, now: afterQuiet })).toBe("changed");
  });
});

describe("latestEditions", () => {
  it("picks each series' latest edition and notes series with an edition still to come", () => {
    const now = new Date("2026-01-05T00:00:00Z");
    const old = edition({ hackathonId: "old", startsAt: new Date("2024-09-13T00:00:00Z"), endsAt: new Date("2024-09-15T00:00:00Z") });
    const last = edition({ hackathonId: "last" });
    const upcoming = edition({
      seriesId: "series-2",
      hackathonId: "upcoming",
      startsAt: new Date("2026-02-01T00:00:00Z"),
      endsAt: new Date("2026-02-02T00:00:00Z"),
    });

    const { latest, withCurrentEdition } = latestEditions([old, last, upcoming], now);

    expect(latest.get("series-1")?.hackathonId).toBe("last");
    expect([...withCurrentEdition]).toEqual(["series-2"]);
  });

  it("falls back to the series website", () => {
    expect(watchedUrl(edition({ websiteUrl: null }))).toBe("https://hackmit.org");
    expect(watchedUrl(edition({ websiteUrl: null, seriesWebsiteUrl: null }))).toBeNull();
  });
});

describe("nextEditionPayload", () => {
  it("is a valid import row in the same recurring series, waiting for review", () => {
    const now = new Date("2026-01-05T13:00:00Z");
    const dates = estimateNextEditionDates(edition(), now)!;
    const payload = nextEditionPayload(edition(), dates, now, "https://hackmit.org/");
    const parsed = adminHackathonImportPayloadSchema.parse(payload);

    expect(parsed).toMatchObject({
      name: "HackMIT 2026",
      seriesSlug: "hackmit",
      recurring: true,
      autoApprove: false,
      source: "organizer_site",
      externalId: "recurring:hackmit:2026-01-05",
      city: "Cambridge",
      country: "United States",
    });
    expect(parsed.startDate).toEqual(new Date("2026-09-11T13:00:00Z"));
    expect(payload).not.toHaveProperty("applicationUrl");
    expect(payload).not.toHaveProperty("prizeAmountUsd");
  });
});

describe("recurring import cards", () => {
  it("are recognised as coming from the recurring watch", () => {
    expect(isImportVia("recurring")).toBe(true);
    expect(isImportVia("elsewhere")).toBe(false);

    const view = toImportCardView({
      id: "card-1",
      payload: { name: "HackMIT 2026", origin: "admin_import", importVia: "recurring" },
      matchedHackathonId: null,
      matchedHackathonName: null,
      duplicateScore: null,
      createdAt: new Date("2026-01-05T13:00:00Z"),
    });

    expect(view.via).toBe("recurring");
    expect(view.payload).not.toHaveProperty("importVia");
  });
});
