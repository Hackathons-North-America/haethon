import { type HalfYear, halfYearOf } from "@/lib/hackathons/half-year";
import { normalizeCountry } from "@/lib/hackathons/location-normalization";
import { slugify } from "@/lib/hackathons/utils";

/* Past hackathons are filed per half-year ("past-h1-2026" = ended Jan–Jun 2026)
   instead of one shared archive, mirroring the guild's category layout. */
export type PastDiscordCategoryKey = `past-h${1 | 2}-${number}`;
export type DiscordCategoryKey = "canada" | "us" | PastDiscordCategoryKey;

export function pastCategoryKey({ half, year }: HalfYear): PastDiscordCategoryKey {
  return `past-h${half}-${year}`;
}

/* Discord category name for a past bucket, e.g. "past-hackathons-h1-2026". */
export function pastCategoryDiscordName(key: PastDiscordCategoryKey) {
  return `past-hackathons-${key.slice("past-".length)}`;
}

const pastCategoryNamePattern = /^past-hackathons-h[12]-\d{4}$/i;

// The pre-half-year guild had one "Past Hackathons" archive category; channels
// still parked there stay adoptable while the layout migrates.
const legacyPastCategoryName = "past hackathons";

/**
 * True for guild categories that hold archived hackathon channels — every
 * half-year bucket plus the legacy single archive. Channel adoption scans all
 * of them so a returning event reuses its old channel from any year.
 */
export function isArchiveCategoryName(name: string) {
  return pastCategoryNamePattern.test(name) || name.trim().toLowerCase() === legacyPastCategoryName;
}

const monthAbbreviations = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
] as const;

export function categoryForHackathon(input: {
  country: string | null;
  endsAt: Date | null;
  startsAt?: Date | null;
  status: string;
  now?: Date;
}): DiscordCategoryKey | null {
  const country = input.country ? normalizeCountry(input.country) : null;

  if (country !== "Canada" && country !== "United States") {
    return null;
  }

  const now = input.now ?? new Date();

  if (input.status === "completed" || input.status === "archived" || (input.endsAt && input.endsAt < now)) {
    // Bucketed by when the event happened; "now" only backstops rows whose
    // status says past but whose dates were never recorded.
    return pastCategoryKey(halfYearOf(input.endsAt ?? input.startsAt ?? now));
  }

  return country === "Canada" ? "canada" : "us";
}

const yearTokenPattern = /^(?:19|20)\d{2}$/;

// An edition number at the end of a name: "9", "13th", or a Roman numeral up
// to XXXIX ("X", "ix"). Kept small so real words that happen to be valid
// numerals ("mix", "civ") are left alone.
const iterationTokenPattern = /^(?:\d+(?:st|nd|rd|th)?|(?=[ivx])x{0,3}(?:ix|iv|v?i{0,3}))$/i;

/* Drops trailing edition words ("uottahack-9" -> "uottahack"), always keeping
   the first word so a name never empties out. */
function dropTrailingIterations(words: string[]) {
  const kept = [...words];

  while (kept.length > 1 && iterationTokenPattern.test(kept[kept.length - 1])) {
    kept.pop();
  }

  return kept;
}

/**
 * The channel name the sync gives a hackathon: its start date and up to five
 * words of its name, e.g. "jan-08-hack-canada" for "Hack Canada 2027" and
 * "jan-15-uottahack" for "uOttaHack 9". Year words and a trailing edition
 * number are dropped because the start date already places the event, and one
 * channel carries a series from edition to edition. A name that is nothing but
 * a year or number keeps it, so the channel still has a name.
 */
export function channelNameForHackathon(input: {
  name: string;
  startsAt: Date | null;
}) {
  const words = slugify(input.name).split("-");
  const withoutYears = words.filter((word) => !yearTokenPattern.test(word));
  const eventName = dropTrailingIterations(withoutYears.length ? withoutYears : words)
    .slice(0, 5)
    .join("-");

  if (!input.startsAt) {
    return eventName.slice(0, 100);
  }

  const month = monthAbbreviations[input.startsAt.getUTCMonth()];
  const day = input.startsAt.getUTCDate().toString().padStart(2, "0");

  return `${month}-${day}-${eventName}`.slice(0, 100);
}

/* Display names of the two active categories. They are also how the sync finds
   them when no category ID is configured. */
export const activeCategoryDisplayNames = {
  canada: "Canadian Hackathons",
  us: "US Hackathons",
} as const;

// Generated names pad the day ("jan-08-"), but hand-made channels often don't
// ("jan-8-"), so one- and two-digit days are both stripped.
const channelDatePrefixPattern = new RegExp(`^(?:${monthAbbreviations.join("|")})-\\d{1,2}-`);

/**
 * Key used to match a retired channel to a new edition of the same event.
 * Channel names carry the start date and often the year or edition number, so
 * all three are stripped: "sep-13-hack-north-2026", "sep-3-hack-north",
 * "hack-north-2027", and "hack-north-12" all reduce to "hack-north". An empty
 * key means the name was nothing but a date/year and must not be matched on.
 */
export function channelReuseKey(channelName: string) {
  const words = channelName
    .replace(channelDatePrefixPattern, "")
    .replace(/(?:19|20)\d{2}/g, "")
    .split("-")
    .filter(Boolean);

  return dropTrailingIterations(words).join("-");
}

/**
 * Looser form of the reuse key for matching channels that were made by hand.
 * Separators, punctuation, emoji, and accents are dropped too, so
 * "hackthenorth", "hack-the-north-2026", and "sep-12-hack-the-north" all reduce
 * to "hackthenorth". Like the reuse key, an empty result must not be matched on.
 */
export function channelMatchKey(channelName: string) {
  return channelReuseKey(channelName.toLowerCase())
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

/* The match key a hackathon's channel would have, whatever its date, year, or edition number. */
export function hackathonChannelMatchKey(hackathonName: string) {
  return channelMatchKey(channelNameForHackathon({ name: hackathonName, startsAt: null }));
}

/**
 * Where a channel belongs among its category siblings so the category reads
 * earliest-start-date first, top to bottom. `siblingStartDates` is the
 * siblings' start dates in their current display order (null for channels the
 * bot cannot date — untracked or missing a start date). The channel is slotted
 * after the last sibling that starts on or before it, so undated siblings keep
 * their place and an undated channel itself goes to the bottom.
 */
export function insertionIndexByDate(siblingStartDates: (Date | null)[], startsAt: Date | null) {
  if (!startsAt) {
    return siblingStartDates.length;
  }

  let index = 0;

  siblingStartDates.forEach((date, position) => {
    if (date && date.getTime() <= startsAt.getTime()) {
      index = position + 1;
    }
  });

  return index;
}

/**
 * Shapes an admin-typed channel name the way Discord shapes text channel
 * names (lowercase, no spaces) without stripping unicode, so names like
 * "hack-the-north-🍁" survive. Returns null when nothing usable remains.
 */
export function normalizeChannelName(value: string) {
  const name = value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);

  return name || null;
}
