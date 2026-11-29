import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { and, asc, eq, ne, or } from "drizzle-orm";
import { ArrowRight } from "lucide-react";

import { MyUpcomingList } from "@/components/my/my-upcoming-list";
import type { PipelineStage, UpcomingItem } from "@/components/my/my-upcoming-list";
import { myGroupLabelClassName, myListPanelClassName, mySectionTitleClassName, myTextLinkClassName } from "@/components/my/my-styles";
import { PastHackathonRow } from "@/components/my/past-hackathon-row";
import type { PastItem } from "@/components/my/past-hackathon-row";
import { getCurrentUserId } from "@/lib/auth";
import { db } from "@/lib/db";
import { hackathonDates, hackathonLocations, hackathons, userHackathons } from "@/lib/db/schema";
import { formatDateRange, formatLocation } from "@/lib/hackathons/card-format";
import { discordLinkSql, voteFieldsSql, voteStateFromRow } from "@/lib/hackathons/row-extras";

export const metadata: Metadata = {
  title: "My Hackathons | Hackathons North America",
  description: "Track where you stand with every hackathon, from Interested to Attending.",
};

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
  upvotes: number;
  downvotes: number;
  viewerVote: number | null;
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
    endsAt: row.endsAt?.toISOString() ?? null,
    vote: voteStateFromRow(row),
  };
}

function toPastItem(row: MyRow): PastItem {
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
  };
}

export default async function MyHackathonsPage() {
  const userId = await getCurrentUserId();

  if (!userId) {
    redirect("/sign-in");
  }

  /* The whole page in one statement. Each row's Discord link and vote state
     are index probes per row over a list that is only ever one person's
     pipeline, so they ride along rather than needing a second round trip. */
  const rows: MyRow[] = await db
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
      ...voteFieldsSql(userId),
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

  const past = pastRows.map(toPastItem);
  /* Ended hackathons the viewer never confirmed lead the Past section so the
     "did you go?" question gets answered; the rest is their history. */
  const needsCheckIn = past.filter((item) => item.status === "ended");
  const history = past.filter((item) => item.status !== "ended");
  const attendedCount = history.length;
  const winCount = history.filter((item) => item.status === "won").length;

  const stats = [
    { label: "upcoming", value: upcoming.length },
    { label: "attended", value: attendedCount },
    ...(winCount ? [{ label: winCount === 1 ? "win" : "wins", value: winCount }] : []),
  ];

  return (
    <main className="min-h-screen px-4 pb-20 pt-10 sm:px-8 sm:pt-14 lg:px-12">
      <div className="mx-auto w-full max-w-[920px]">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">My hackathons</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-ink/55">
              {stats.map((stat, index) => (
                <span className="inline-flex items-center gap-2" key={stat.label}>
                  {index > 0 ? (
                    <span aria-hidden="true" className="text-ink/25">
                      ·
                    </span>
                  ) : null}
                  <span>
                    <span className="font-semibold tabular-nums text-ink">{stat.value}</span> {stat.label}
                  </span>
                </span>
              ))}
            </p>
          </div>
          <Link className={myTextLinkClassName} href="/hackathons">
            Browse hackathons
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </header>

        <div className="mt-10">
          <MyUpcomingList items={upcoming} />
        </div>

        {past.length ? (
          <section aria-labelledby="my-past-heading" className="mt-14">
            <h2 className={mySectionTitleClassName} id="my-past-heading">
              Past <span className="font-normal tabular-nums text-ink/40">{past.length}</span>
            </h2>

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
        ) : null}
      </div>
    </main>
  );
}
