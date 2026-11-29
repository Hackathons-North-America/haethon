import type { ProfilePageData, ProfileTotals } from "@/lib/profile/profile-page-data";

// Presentational only (no hooks): safe for server and client parents.

/**
 * All-time totals. `data.totals` is computed from every attendance and win
 * row; the fallback only covers a cached payload written before totals
 * existed (the public page caches ProfilePageData for up to ten minutes),
 * where summing the last three years (same per-year rules: distinct
 * hackathons, distinct won hackathons, distinct days) is the best available
 * approximation.
 */
function allTimeTotals(data: ProfilePageData): ProfileTotals {
  const totals = (data as Partial<ProfilePageData>).totals;

  if (totals) {
    return totals;
  }

  return data.yearActivity.reduce<ProfileTotals>(
    (sum, year) => ({
      hackathonsAttended: sum.hackathonsAttended + year.hackathonsAttended,
      wins: sum.wins + year.wins,
      daysHacked: sum.daysHacked + year.totalDays,
    }),
    { hackathonsAttended: 0, wins: 0, daysHacked: 0 }
  );
}

export function ProfileStats({ data }: { data: ProfilePageData }) {
  const totals = allTimeTotals(data);
  const stats = [
    { key: "hackathons", label: totals.hackathonsAttended === 1 ? "Hackathon" : "Hackathons", value: totals.hackathonsAttended },
    { key: "wins", label: totals.wins === 1 ? "Win" : "Wins", value: totals.wins },
    { key: "days", label: totals.daysHacked === 1 ? "Day hacked" : "Days hacked", value: totals.daysHacked },
  ];

  return (
    // A labelled region: aria-label on a bare <dl> isn't reliably announced.
    <section aria-label="Profile stats">
      {/* Vertical padding on the <dl> insets the dividers, so they float
          between the cells instead of running edge to edge. */}
      <dl className="grid grid-cols-3 rounded-3xl border border-ink/10 py-4 sm:py-5">
        {stats.map((stat) => (
          <div
            className="flex min-w-0 flex-col items-center gap-1 border-l border-ink/10 px-2 text-center first:border-l-0 sm:px-4"
            key={stat.key}
          >
            <dt className="text-sm leading-snug text-ink/60 sm:text-base">{stat.label}</dt>
            <dd className="order-first text-lg font-medium tabular-nums tracking-tight text-ink sm:text-xl">
              {stat.value.toLocaleString("en-US")}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
