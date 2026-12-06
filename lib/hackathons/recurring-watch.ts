/* Pure rules for the weekly recurring-hackathon watch. DB access and fetching
   live in recurring-watch-service.ts.

   A series an admin marked "Repeats yearly" usually stops appearing on the
   feeds the scraper reads once its edition is over, and its next edition is
   often announced only on the organizers' own website. So once a week the
   website of each such series' latest edition is read, reduced to its visible
   text and hashed. When the hash changes, the next edition is assumed to be
   on its way: last year's edition is copied with its dates moved forward a
   year (same weekday) and put in the /admin/import queue for a yes or no.

   Right after an event its site changes for reasons that say nothing about
   the next one (photos, winners, "thanks for coming"), so for QUIET_MONTHS
   after the latest edition ends a changed page only becomes the new baseline. */

import { createHash } from "node:crypto";

import { slugify } from "@/lib/hackathons/utils";

export const QUIET_MONTHS = 3;
/* Prefix of the feed id a watcher card carries. */
export const RECURRING_EXTERNAL_ID_PREFIX = "recurring:";

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
/* Below this much visible text the page is most likely a client-rendered
   shell, whose text never changes; its asset URLs (which change when the site
   is redeployed) are hashed as well. */
const THIN_PAGE_CHARS = 200;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1] === "x" || entity[1] === "X" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);

      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }

    return ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function attribute(tag: string, name: string) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));

  return match ? (match[1] ?? match[2] ?? match[3] ?? "").trim() : "";
}

/* The page's title and the descriptions it gives link previews: organizers
   update these with the new year even on sites that render client-side. */
function headSummary(html: string) {
  const title = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  const metas = [...html.matchAll(/<meta\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => /^(description|og:title|og:description|twitter:title|twitter:description)$/i.test(attribute(tag, "name") || attribute(tag, "property")))
    .map((tag) => attribute(tag, "content"));

  return [title, ...metas].map((part) => decodeEntities(part).replace(/\s+/g, " ").trim()).filter(Boolean);
}

function assetUrls(html: string) {
  const urls = [
    ...[...html.matchAll(/<script\b[^>]*>/gi)].map(([tag]) => attribute(tag, "src")),
    ...[...html.matchAll(/<link\b[^>]*>/gi)]
      .map(([tag]) => tag)
      .filter((tag) => /\bstylesheet\b/i.test(attribute(tag, "rel")))
      .map((tag) => attribute(tag, "href")),
  ].filter(Boolean);

  return [...new Set(urls)].sort();
}

/** The visible text of a page, one space between words, without markup, scripts or styles. */
export function visiblePageText(html: string) {
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<head\b[\s\S]*?<\/head>/gi, " ")
    .replace(/<(script|style|noscript|template|svg|iframe|canvas)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]+>/g, " ");

  return decodeEntities(body).replace(/\s+/g, " ").trim();
}

/**
 * What is hashed for a page: where it ended up after redirects (a site that
 * starts redirecting to next year's subdomain has moved on), its title and
 * preview descriptions, and its visible text. Markup, scripts, nonces and
 * build ids are left out, since they change on every request or deploy, except
 * for a page with almost no text, where a redeploy is the only sign of life.
 */
export function pageFingerprintText(html: string, finalUrl: string) {
  const text = visiblePageText(html);
  const parts = [`url: ${finalUrl}`, ...headSummary(html).map((part) => `head: ${part}`), `text: ${text}`];

  if (text.length < THIN_PAGE_CHARS) {
    parts.push(...assetUrls(html).map((url) => `asset: ${url}`));
  }

  return parts.join("\n");
}

export function hashPageText(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

function addUtcYears(date: Date, years: number) {
  const shifted = new Date(date.getTime());
  shifted.setUTCFullYear(date.getUTCFullYear() + years);

  return shifted;
}

function addUtcMonths(date: Date, months: number) {
  const shifted = new Date(date.getTime());
  shifted.setUTCMonth(date.getUTCMonth() + months);

  return shifted;
}

/**
 * The next edition's dates, assuming it repeats on the same weekday in the
 * same week of the year: start and end move forward by whole weeks (52 for
 * one year, 104 for two, ...), the number closest to that many years, so a
 * Friday-to-Sunday event stays Friday to Sunday. Moved one year at a time
 * until the edition has not ended yet, for a series that skipped a year.
 */
export function estimateNextEditionDates(edition: { startsAt: Date; endsAt: Date }, now: Date) {
  for (let years = 1; years <= 10; years += 1) {
    const weeks = Math.round((addUtcYears(edition.startsAt, years).getTime() - edition.startsAt.getTime()) / WEEK_MS);
    const offset = weeks * WEEK_MS;
    const endsAt = new Date(edition.endsAt.getTime() + offset);

    if (endsAt.getTime() >= now.getTime()) {
      return { startsAt: new Date(edition.startsAt.getTime() + offset), endsAt, years };
    }
  }

  return null;
}

/** "HackMIT 2025" -> "HackMIT 2026": every four-digit year in the name moves forward by `years`. */
export function nextEditionName(name: string, years: number) {
  return name.replace(/\b(19|20)\d{2}\b/g, (year) => String(Number(year) + years));
}

/** The end of the quiet period after an edition, during which a changed page only becomes the new baseline. */
export function quietUntil(lastEndsAt: Date) {
  return addUtcMonths(lastEndsAt, QUIET_MONTHS);
}

/* What a week's read of a series' page means:
   - "baseline": first read of this URL; the hash is stored and nothing else.
   - "quiet": inside the quiet period; the hash replaces the baseline.
   - "unchanged": same hash as last time.
   - "changed": a new hash after the quiet period; the next edition is queued. */
export type WatchDecision = "baseline" | "quiet" | "unchanged" | "changed";

export function decideWatch(input: {
  previous: { url: string; contentHash: string } | null;
  url: string;
  contentHash: string;
  lastEndsAt: Date;
  now: Date;
}): WatchDecision {
  if (input.now.getTime() < quietUntil(input.lastEndsAt).getTime()) {
    return "quiet";
  }

  if (!input.previous || input.previous.url !== input.url) {
    return "baseline";
  }

  return input.previous.contentHash === input.contentHash ? "unchanged" : "changed";
}

export type WatchedEdition = {
  seriesId: string;
  seriesName: string;
  seriesSlug: string;
  seriesWebsiteUrl: string | null;
  hackathonId: string;
  name: string;
  websiteUrl: string | null;
  imageUrl: string | null;
  shortDescription: string | null;
  venue: string | null;
  format: "online" | "in_person";
  beginnerFriendly: boolean;
  travelReimbursement: boolean;
  highSchoolersOnly: boolean;
  startsAt: Date;
  endsAt: Date;
  city: string | null;
  region: string | null;
  country: string | null;
  countryCode: string | null;
  latitude: number | null;
  longitude: number | null;
};

/** The page watched for a series: its latest edition's website, else the series' own. */
export function watchedUrl(edition: Pick<WatchedEdition, "websiteUrl" | "seriesWebsiteUrl">) {
  return edition.websiteUrl || edition.seriesWebsiteUrl || null;
}

/**
 * The latest edition of each series (by start, then end), and the series that
 * already have an edition that has not ended. Such a series is not watched:
 * its next edition is already listed.
 */
export function latestEditions(rows: WatchedEdition[], now: Date) {
  const latest = new Map<string, WatchedEdition>();
  const withCurrentEdition = new Set<string>();

  for (const row of rows) {
    if (row.endsAt.getTime() >= now.getTime()) {
      withCurrentEdition.add(row.seriesId);
    }

    const current = latest.get(row.seriesId);

    if (
      !current ||
      row.startsAt.getTime() > current.startsAt.getTime() ||
      (row.startsAt.getTime() === current.startsAt.getTime() && row.endsAt.getTime() > current.endsAt.getTime())
    ) {
      latest.set(row.seriesId, row);
    }
  }

  return { latest, withCurrentEdition };
}

function day(date: Date) {
  return date.toISOString().slice(0, 10);
}

/**
 * The import row for the next edition: last year's edition with the name's
 * year and the dates moved forward, in the same series, kept recurring.
 * Application dates and the prize are last year's, so they are left out. The
 * feed id carries the day the change was seen, so the card is queued once per
 * change, and a later change can raise a new card after an admin said no.
 */
export function nextEditionPayload(
  edition: WatchedEdition,
  dates: { startsAt: Date; endsAt: Date; years: number },
  detectedAt: Date,
  url: string
) {
  return {
    name: nextEditionName(edition.name, dates.years),
    seriesName: edition.seriesName,
    seriesSlug: edition.seriesSlug,
    websiteUrl: url,
    imageUrl: edition.imageUrl ?? undefined,
    shortDescription: edition.shortDescription ?? undefined,
    venue: edition.venue ?? undefined,
    format: edition.format,
    beginnerFriendly: edition.beginnerFriendly,
    travelReimbursement: edition.travelReimbursement,
    highSchoolersOnly: edition.highSchoolersOnly,
    startDate: dates.startsAt.toISOString(),
    endDate: dates.endsAt.toISOString(),
    city: edition.city ?? undefined,
    region: edition.region ?? undefined,
    country: edition.country ?? undefined,
    countryCode: edition.countryCode ?? undefined,
    latitude: edition.latitude ?? undefined,
    longitude: edition.longitude ?? undefined,
    recurring: true,
    source: "organizer_site" as const,
    externalId: `${RECURRING_EXTERNAL_ID_PREFIX}${slugify(edition.seriesSlug).slice(0, 160)}:${day(detectedAt)}`,
    autoApprove: false,
  };
}
