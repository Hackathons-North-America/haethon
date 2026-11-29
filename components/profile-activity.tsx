"use client";

import { useState } from "react";

import { ProfileSection } from "@/components/profile/profile-primitives";
import { profileFocusRingClassName } from "@/components/profile/profile-styles";

/** `key` is the week's Sunday (YYYY-MM-DD); `count` is distinct days hacked. */
type ActivityWeek = { key: string; count: number };

export type YearActivity = {
  year: number;
  /** Every week touching the calendar year; the first can start in late December. */
  weeks: ActivityWeek[];
  /** Distinct days hacked in the year (the same rule as the all-time total). */
  totalDays: number;
  hackathonsAttended: number;
  wins: number;
};

export type LatestAttended = { name: string; dateLabel: string } | null;

function formatChartDate(value: string | undefined) {
  if (!value) {
    return "";
  }

  const date = new Date(`${value}T00:00:00`);

  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function weekClassName(count: number) {
  if (count > 2) {
    return "bg-pine";
  }

  return count > 0 ? "bg-pine/55" : "bg-ink/[0.07]";
}

const monthFormatter = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

/**
 * One label per month, placed over the column of that month's first Sunday.
 * Week keys are YYYY-MM-DD strings, so the month is read straight from the
 * key; a leading week that starts in the previous December is skipped.
 */
function monthLabels(weeks: ActivityWeek[], year: number) {
  const labels: { column: number; text: string }[] = [];
  let lastMonth = -1;

  weeks.forEach((week, index) => {
    const weekYear = Number(week.key.slice(0, 4));
    const month = Number(week.key.slice(5, 7)) - 1;

    if (weekYear !== year || month === lastMonth) {
      return;
    }

    lastMonth = month;
    labels.push({ column: index + 1, text: monthFormatter.format(new Date(Date.UTC(year, month, 1))) });
  });

  return labels;
}

export function ProfileActivity({
  years,
  latestAttended,
}: {
  years: YearActivity[];
  latestAttended: LatestAttended;
}) {
  const [selectedYear, setSelectedYear] = useState(years[0]?.year);
  const active = years.find((year) => year.year === selectedYear) ?? years[0];

  if (!active) {
    return null;
  }

  const { weeks } = active;
  const labels = monthLabels(weeks, active.year);
  // About 12px per week keeps every month label readable; narrower screens
  // scroll the chart sideways instead of shrinking the dots to specks.
  const minWidth = Math.max(weeks.length * 12, 300);
  const columns = `repeat(${weeks.length}, minmax(0, 1fr))`;

  // Plain text tabs: the selected year is full ink, the rest muted.
  const yearPicker =
    years.length > 1 ? (
      <div aria-label="Activity year" className="-mr-2 flex items-center" role="group">
        {years.map((year) => {
          const selected = year.year === active.year;

          return (
            <button
              aria-pressed={selected}
              className={`min-h-11 rounded-full px-2 text-base tabular-nums transition-colors sm:min-h-9 ${
                selected ? "font-medium text-ink" : "text-ink/45 hover:text-ink"
              } ${profileFocusRingClassName}`}
              key={year.year}
              onClick={() => setSelectedYear(year.year)}
              type="button"
            >
              {year.year}
            </button>
          );
        })}
      </div>
    ) : null;

  return (
    <ProfileSection aside={yearPicker} id="activity" title="Activity">
      <p aria-live="polite" className="text-sm text-ink/60">
        <span className="font-medium text-ink">{plural(active.hackathonsAttended, "hackathon")}</span>
        {" · "}
        {plural(active.wins, "win")}
        {" · "}
        {plural(active.totalDays, "day")} hacked in {active.year}
      </p>

      <div className="mt-4 overflow-x-auto pb-1">
        <div
          aria-label={`Weekly hackathon days in ${active.year}`}
          className="grid gap-[3px]"
          role="img"
          style={{ minWidth: `${minWidth}px`, gridTemplateColumns: columns }}
        >
          {weeks.map((week) => (
            <div
              className={`aspect-square w-full rounded-full ${weekClassName(week.count)}`}
              key={week.key}
              title={`Week of ${formatChartDate(week.key)}: ${plural(week.count, "hackathon day")}`}
            />
          ))}
        </div>
        <div
          aria-hidden="true"
          className="mt-3 grid text-sm text-ink/55"
          style={{ minWidth: `${minWidth}px`, gridTemplateColumns: columns }}
        >
          {labels.map((label) => (
            <span className="col-span-3 whitespace-nowrap" key={label.text} style={{ gridColumnStart: label.column }}>
              {label.text}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-ink/55">
        {latestAttended ? (
          <p className="min-w-0">
            Latest: <span className="font-medium text-ink">{latestAttended.name}</span>
            {latestAttended.dateLabel ? ` · ${latestAttended.dateLabel}` : ""}
          </p>
        ) : (
          <span />
        )}
        <div aria-hidden="true" className="flex items-center gap-1.5">
          <span>Less</span>
          <span className="size-2.5 rounded-full bg-ink/[0.07]" />
          <span className="size-2.5 rounded-full bg-pine/55" />
          <span className="size-2.5 rounded-full bg-pine" />
          <span>More</span>
        </div>
      </div>
    </ProfileSection>
  );
}
