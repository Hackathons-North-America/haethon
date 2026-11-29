import { and, asc, eq, ne, or, sql } from "drizzle-orm";

import { AccountDevpostImportButton } from "@/components/account/account-devpost-import";
import type { DevpostImportState } from "@/components/forms/devpost-import-dialog";
import { MyUpcomingList } from "@/components/my/my-upcoming-list";
import type { PipelineStage, UpcomingItem } from "@/components/my/my-upcoming-list";
import { myGroupLabelClassName, myListPanelClassName, mySectionTitleClassName, myTextLinkClassName } from "@/components/my/my-styles";
import { PastHackathonRow } from "@/components/my/past-hackathon-row";
import type { PastItem } from "@/components/my/past-hackathon-row";
import { db } from "@/lib/db";
import { hackathonDates, hackathonLocations, hackathons, userHackathons } from "@/lib/db/schema";
import { VERIFIED_ATTENDANCE_SOURCES } from "@/lib/hackathons/attendance-rules";
import { evaluateCheckinWindow } from "@/lib/hackathons/checkin";
import { formatDateRange, formatLocation } from "@/lib/hackathons/card-format";
import { discordLinkSql } from "@/lib/hackathons/row-extras";

type MyRow = {
  id: string;
  applicationStatus: string;
  isPinned: boolean;
  awardName: string | null;
  devpostUrl: string | null;
  hackathonId: string;
  hackathonName: string;
  slug: string;
  imageUrl: string | null;
  venue: string | null;
  format: "online" | "in_person";
  city: string | null;
  region: string | null;
  country: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  discordUrl: string | null;
  attendanceVerified: boolean;
};

const pipelineStages: readonly string[] = ["interested", "applied", "attending"] satisfies PipelineStage[];

const DAY_MS = 86_400_000;

/* Dates are stored as UTC instants and printed in UTC everywhere else
   (formatDateRange), so the month headings and day tiles do the same. */
const monthFormat = new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" });
const monthYearFormat = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const weekdayFormat = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });

function monthGroup(startsAt: Date | null, now: Date) {
  if (!startsAt) {
    return "Dates TBA";
  }

  // The current year is implied; later years are spelled out.
  return startsAt.getUTCFullYear() === now.getUTCFullYear() ? monthFormat.format(startsAt) : monthYearFormat.format(startsAt);
}

/* Whole calendar days from today to the start date, counted in UTC. */
function daysUntil(startsAt: Date, now: Date) {
  const startDay = Date.UTC(startsAt.getUTCFullYear(), startsAt.getUTCMonth(), startsAt.getUTCDate());
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());

  return Math.round((startDay - today) / DAY_MS);
}

/* The short "when" badge beside an upcoming hackathon's name. Far-off events
   (two months or more) get none: the month heading already says enough. */
function countdown(startsAt: Date | null, endsAt: Date | null, now: Date): UpcomingItem["countdown"] {
  if (!startsAt) {
    return null;
  }

  if (startsAt <= now) {
    return endsAt && endsAt >= now ? { label: "Happening now", live: true } : null;
  }

  const days = daysUntil(startsAt, now);

  if (days <= 0) {
    return { label: "Today", live: false };
  }

  if (days === 1) {
    return { label: "Tomorrow", live: false };
  }

  if (days < 14) {
    return { label: `In ${days} days`, live: false };
  }

  if (days < 60) {
    return { label: `In ${Math.round(days / 7)} weeks`, live: false };
  }

  return null;
}

function toUpcomingItem(row: MyRow, now: Date): UpcomingItem {
  return {
    userHackathonId: row.id,
    hackathonId: row.hackathonId,
    name: row.hackathonName,
    slug: row.slug,
    image: row.imageUrl,
    stage: row.applicationStatus as PipelineStage,
    dateLabel: formatDateRange(row.startsAt, row.endsAt),
    monthGroup: monthGroup(row.startsAt, now),
    weekday: row.startsAt ? weekdayFormat.format(row.startsAt) : null,
    day: row.startsAt ? String(row.startsAt.getUTCDate()) : null,
    location: formatLocation(row),
    countdown: countdown(row.startsAt, row.endsAt, now),
    discordUrl: row.discordUrl,
  };
}

/* Whether an organizer, an admin or the system has verified the viewer's
   attendance: the same sources that make a profile row "Verified". Probes
   user_hackathon_attendance_unique_idx (user_id, hackathon_id, …). */
function attendanceVerifiedSql(userId: string) {
  return sql<boolean>`exists (
    select 1 from user_hackathon_attendance_days a
    where a.user_id = ${userId}
      and a.hackathon_id = "hackathons"."id"
      and a.source in (${sql.join(
        VERIFIED_ATTENDANCE_SOURCES.map((source) => sql`${source}`),
        sql`, `
      )})
  )`;
}

function toPastItem(row: MyRow, now: Date): PastItem {
  return {
    userHackathonId: row.id,
    hackathonId: row.hackathonId,
    name: row.hackathonName,
    slug: row.slug,
    image: row.imageUrl,
    dateLabel: formatDateRange(row.startsAt, row.endsAt),
    location: formatLocation(row),
    status: row.applicationStatus === "won" ? "won" : row.applicationStatus === "attended" ? "attended" : "ended",
    awardName: row.awardName,
    devpostUrl: row.devpostUrl,
    isPinned: row.isPinned,
    attendanceVerified: row.attendanceVerified,
    // Organizer check-in codes redeem only inside this window; outside it the
    // row doesn't offer them.
    checkinOpen: evaluateCheckinWindow({ startsAt: row.startsAt, endsAt: row.endsAt, now }).allowed,
  };
}

/**
 * The owner-only half of /account/<username>, formerly the /my page: the
 * dated Upcoming list (Interested → Applied → Attending) and the Past list.
 * Callers render it only after checking that the viewer owns the page.
 *
 * Past always renders for the owner, even empty, because it carries the
 * Devpost import: imports land there as attended hackathons.
 */
export async function MyHackathonsSection({
  userId,
  devpostImport,
}: {
  userId: string;
  /** Started by the page alongside the profile, so it's usually settled. */
  devpostImport: Promise<DevpostImportState>;
}) {
  /* The whole section in one statement. Each row's Discord link and
     verified-attendance flag are index probes per row over a list that is only ever one person's
     pipeline, so they ride along rather than needing a second round trip. */
  const rowsQuery = db
    .select({
      id: userHackathons.id,
      applicationStatus: userHackathons.applicationStatus,
      isPinned: userHackathons.isPinned,
      awardName: userHackathons.awardName,
      devpostUrl: userHackathons.devpostUrl,
      hackathonId: hackathons.id,
      hackathonName: hackathons.name,
      slug: hackathons.slug,
      imageUrl: hackathons.imageUrl,
      venue: hackathons.venue,
      format: hackathons.format,
      city: hackathonLocations.city,
      region: hackathonLocations.region,
      country: hackathonLocations.country,
      startsAt: hackathonDates.startsAt,
      endsAt: hackathonDates.endsAt,
      discordUrl: discordLinkSql,
      attendanceVerified: attendanceVerifiedSql(userId),
    })
    .from(userHackathons)
    .innerJoin(hackathons, eq(hackathons.id, userHackathons.hackathonId))
    .leftJoin(hackathonLocations, eq(hackathonLocations.hackathonId, hackathons.id))
    .leftJoin(hackathonDates, eq(hackathonDates.hackathonId, hackathons.id))
    .where(
      and(
        eq(userHackathons.userId, userId),
        or(eq(userHackathons.isSaved, true), ne(userHackathons.applicationStatus, "interested"))
      )
    )
    .orderBy(asc(hackathonDates.startsAt));
  const [rows, devpostState]: [MyRow[], DevpostImportState] = await Promise.all([rowsQuery, devpostImport]);

  const now = new Date();
  const upcoming: UpcomingItem[] = [];
  const pastRows: MyRow[] = [];

  for (const row of rows) {
    const ended = row.endsAt ? row.endsAt < now : false;

    if (ended || !pipelineStages.includes(row.applicationStatus)) {
      pastRows.push(row);
    } else {
      upcoming.push(toUpcomingItem(row, now));
    }
  }

  pastRows.sort((a, b) => (b.endsAt?.getTime() ?? 0) - (a.endsAt?.getTime() ?? 0));

  const past = pastRows.map((row) => toPastItem(row, now));
  /* Ended hackathons the viewer never confirmed lead the Past section so the
     "did you go?" question gets answered; the rest is their history. */
  const needsCheckIn = past.filter((item) => item.status === "ended");
  const history = past.filter((item) => item.status !== "ended");

  return (
    <>
      <MyUpcomingList items={upcoming} />

      <section aria-labelledby="past-title" className="scroll-mt-24" id="past">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h2 className={mySectionTitleClassName} id="past-title">
            Past {past.length ? <span className="font-normal tabular-nums text-ink/40">{past.length}</span> : null}
          </h2>
          <AccountDevpostImportButton state={devpostState} triggerClassName={myTextLinkClassName} />
        </div>

        {past.length === 0 ? (
          <p className="mt-4 border-y border-ink/10 py-10 text-sm text-ink/55">
            Hackathons you&apos;ve been to will show up here once they end. Already been to some? Import them from
            Devpost.
          </p>
        ) : null}

        {needsCheckIn.length ? (
          <div className="mt-6">
            <h3 className={`${myGroupLabelClassName} mb-1`}>Did you go?</h3>
            <ul className={myListPanelClassName}>
              {needsCheckIn.map((item) => (
                <PastHackathonRow item={item} key={item.userHackathonId} />
              ))}
            </ul>
          </div>
        ) : null}

        {history.length ? (
          <div className={needsCheckIn.length ? "mt-10" : "mt-6"}>
            {needsCheckIn.length ? <h3 className={`${myGroupLabelClassName} mb-1`}>History</h3> : null}
            <ul className={myListPanelClassName}>
              {history.map((item) => (
                <PastHackathonRow item={item} key={item.userHackathonId} />
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </>
  );
}
