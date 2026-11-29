"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, ChevronDown } from "lucide-react";

import { DiscordGlyph } from "@/components/discord-glyph";
import { HackathonVoteControl } from "@/components/hackathon-vote-control";
import { useHackathonPanelOpen } from "@/components/hackathon-panel-open";
import { IntentPrefetchLink } from "@/components/intent-prefetch-link";
import { HackathonThumb } from "@/components/my/hackathon-thumb";
import { IconTooltip } from "@/components/my/icon-tooltip";
import {
  myFocusRingClassName,
  myGroupLabelClassName,
  myIconButtonClassName,
  myListPanelClassName,
  myRevealOnHoverClassName,
  mySectionTitleClassName,
  myTextLinkClassName,
} from "@/components/my/my-styles";
import { RemoveHackathonControl } from "@/components/remove-hackathon-control";
import { reportBackgroundFailure } from "@/lib/client/background-actions";
import { sendRequest } from "@/lib/client/request";
import { useKeyedLatestSave } from "@/lib/client/use-latest-save";
import { isVotingClosed, type HackathonVoteState } from "@/lib/hackathons/vote-state";

export type PipelineStage = "interested" | "applied" | "attending";

/** One hackathon on the viewer's upcoming list, shaped on the server. */
export type UpcomingItem = {
  /* The userHackathons row id: a stable React key across stage changes. */
  userHackathonId: string;
  hackathonId: string;
  name: string;
  slug: string;
  image: string | null;
  stage: PipelineStage;
  /** "Nov 26-30, 2026", or "Dates TBA". */
  dateLabel: string;
  /** The month heading this row sits under ("November", "January 2027", "Dates TBA"). */
  monthGroup: string;
  /** Start weekday and day of month for the row's date tile; null when TBA. */
  weekday: string | null;
  day: string | null;
  location: string;
  /** "Happening now", "Tomorrow", "In 5 days"…; null when far off or TBA. */
  countdown: { label: string; live: boolean } | null;
  discordUrl: string | null;
  endsAt: string | null;
  vote: HackathonVoteState;
};

const stages: { value: PipelineStage; label: string }[] = [
  { value: "interested", label: "Interested" },
  { value: "applied", label: "Applied" },
  { value: "attending", label: "Attending" },
];

const stageLabels: Record<PipelineStage, string> = {
  interested: "Interested",
  applied: "Applied",
  attending: "Attending",
};

/* Each stage reads a step stronger than the one before, through text and
   dot color alone: muted for Interested, ink for Applied, pine for Attending. */
const stageTextClassNames: Record<PipelineStage, string> = {
  interested: "text-ink/50",
  applied: "text-ink/80",
  attending: "text-pine",
};

const stageDotClassNames: Record<PipelineStage, string> = {
  interested: "bg-ink/25",
  applied: "bg-ink/60",
  attending: "bg-pine",
};

type Filter = PipelineStage | "all";

/* Groups rows under their month heading, keeping the server's date order. */
function groupByMonth(items: UpcomingItem[]) {
  const groups: { label: string; items: UpcomingItem[] }[] = [];

  for (const item of items) {
    const last = groups.at(-1);

    if (last?.label === item.monthGroup) {
      last.items.push(item);
    } else {
      groups.push({ label: item.monthGroup, items: [item] });
    }
  }

  return groups;
}

/* The viewer's upcoming hackathons as one chronological list grouped by
   month, filterable by stage. Each row's stage pill is a native select:
   picking a stage shows at once and saves in the background (last pick wins
   per hackathon). A failed save puts the row back on its last confirmed
   stage with a retry toast. Once every save has landed the page refreshes so
   the list and header counts resync with the server. */
export function MyUpcomingList({ items: initialItems }: { items: UpcomingItem[] }) {
  const router = useRouter();
  const [items, setItems] = useState(initialItems);
  const [syncedItems, setSyncedItems] = useState(initialItems);
  const [filter, setFilter] = useState<Filter>("all");
  /* Rows hidden by the trash button while their undo window runs. */
  const [removedIds, setRemovedIds] = useState<ReadonlySet<string>>(() => new Set());
  /* Last server-confirmed stage per hackathon, for rolling back a failed change. */
  const confirmedStagesRef = useRef(new Map<string, PipelineStage>());

  // Resync when the server re-renders the list (e.g. after router.refresh)
  // by adjusting state during render rather than in an effect.
  if (syncedItems !== initialItems) {
    setSyncedItems(initialItems);
    setItems(initialItems);
  }

  const { save, isSaving } = useKeyedLatestSave<string, PipelineStage, unknown>(
    (hackathonId, to) =>
      sendRequest(`/api/hackathons/${encodeURIComponent(hackathonId)}/track`, {
        method: "PATCH",
        json: { applicationStatus: to },
      }),
    {
      onSuccess: (_result, to, { key }) => {
        confirmedStagesRef.current.set(key, to);
        refreshWhenIdle();
      },
      onError: (error, to, { key }) => {
        const confirmed = confirmedStagesRef.current.get(key);
        const name = items.find((item) => item.hackathonId === key)?.name;

        if (confirmed) {
          setItems((current) => current.map((item) => (item.hackathonId === key ? { ...item, stage: confirmed } : item)));
        }

        reportBackgroundFailure(error, {
          message: name ? `Couldn't move ${name} to ${stageLabels[to]}.` : "Couldn't update that hackathon.",
          retry: confirmed ? () => changeStage(key, confirmed, to) : undefined,
        });
      },
    }
  );

  // A refresh while another row is still saving would snap that row back to
  // the server's (older) stage, so wait until every save has landed.
  function refreshWhenIdle() {
    if (!isSaving()) {
      router.refresh();
    }
  }

  function changeStage(hackathonId: string, from: PipelineStage, to: PipelineStage) {
    if (from === to) {
      return;
    }

    // The stage a row had before its first unsaved change is what the server
    // has; later changes keep that until a save confirms a new one.
    if (!confirmedStagesRef.current.has(hackathonId)) {
      confirmedStagesRef.current.set(hackathonId, from);
    }

    setItems((current) => current.map((item) => (item.hackathonId === hackathonId ? { ...item, stage: to } : item)));
    save(hackathonId, to);
  }

  function setRemoved(hackathonId: string, removed: boolean) {
    setRemovedIds((current) => {
      const next = new Set(current);

      if (removed) {
        next.add(hackathonId);
      } else {
        next.delete(hackathonId);
      }

      return next;
    });
  }

  const visible = items.filter((item) => !removedIds.has(item.hackathonId));
  const counts = Object.fromEntries(
    stages.map((stage) => [stage.value, visible.filter((item) => item.stage === stage.value).length])
  ) as Record<PipelineStage, number>;
  const shown = filter === "all" ? visible : visible.filter((item) => item.stage === filter);
  const groups = groupByMonth(shown);

  return (
    <section aria-labelledby="my-upcoming-heading">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <h2 className={mySectionTitleClassName} id="my-upcoming-heading">
          Upcoming
        </h2>
        {visible.length ? (
          <div aria-label="Filter by stage" className="flex flex-wrap items-center gap-x-4 gap-y-1" role="group">
            {[{ value: "all" as const, label: "All", count: visible.length }, ...stages.map((stage) => ({ ...stage, count: counts[stage.value] }))].map(
              (option) => {
                const active = filter === option.value;

                return (
                  <button
                    aria-pressed={active}
                    className={`inline-flex min-h-8 items-center gap-1 rounded-sm text-sm transition-colors ${myFocusRingClassName} ${
                      active ? "font-semibold text-ink" : "font-medium text-ink/45 hover:text-ink"
                    }`}
                    key={option.value}
                    onClick={() => setFilter(option.value)}
                    type="button"
                  >
                    {option.label}
                    <span className="text-xs tabular-nums text-ink/35">{option.count}</span>
                  </button>
                );
              }
            )}
          </div>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <div className="mt-4 border-y border-ink/10 py-10">
          <p className="text-sm text-ink/55">
            Nothing coming up yet. Mark hackathons you&apos;re interested in and they&apos;ll line up here by date.
          </p>
          <Link className={`${myTextLinkClassName} mt-3 text-pine hover:text-pine/80`} href="/hackathons">
            Browse hackathons
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>
      ) : shown.length === 0 ? (
        <p className="mt-4 border-y border-ink/10 py-8 text-sm text-ink/55">
          Nothing marked {filter === "all" ? "" : stageLabels[filter]} right now.
        </p>
      ) : (
        <div className="mt-6 space-y-8">
          {groups.map((group) => (
            <div key={group.label}>
              <h3 className={`${myGroupLabelClassName} mb-1`}>{group.label}</h3>
              <ul className={myListPanelClassName}>
                {group.items.map((item) => (
                  <UpcomingRow
                    item={item}
                    key={item.userHackathonId}
                    onRemoved={refreshWhenIdle}
                    onRemove={() => setRemoved(item.hackathonId, true)}
                    onRestore={() => setRemoved(item.hackathonId, false)}
                    onStageChange={(to) => changeStage(item.hackathonId, item.stage, to)}
                  />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function UpcomingRow({
  item,
  onRemove,
  onRemoved,
  onRestore,
  onStageChange,
}: {
  item: UpcomingItem;
  onRemove: () => void;
  onRemoved: () => void;
  onRestore: () => void;
  onStageChange: (to: PipelineStage) => void;
}) {
  const panelOpen = useHackathonPanelOpen();

  return (
    <li className="group relative">
      {/* The whole row opens the detail panel; controls sit above it (z-20). */}
      <IntentPrefetchLink
        aria-label={`View ${item.name} details`}
        className="absolute inset-0 z-[1] rounded-lg focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine"
        href={`/hackathons/${item.slug}`}
        replace={panelOpen}
        scroll={false}
      />

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
        <div className="flex min-w-0 flex-1 basis-72 items-center gap-3 sm:gap-4">
          <div
            aria-hidden="true"
            className="flex w-11 shrink-0 flex-col items-center leading-none text-ink"
          >
            {item.day ? (
              <>
                <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink/45">{item.weekday}</span>
                <span className="mt-1 text-xl font-semibold tabular-nums tracking-tight">{item.day}</span>
              </>
            ) : (
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-ink/45">TBA</span>
            )}
          </div>

          <HackathonThumb image={item.image} name={item.name} />

          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h4 className="truncate text-[15px] font-semibold tracking-tight text-ink transition-colors group-hover:text-pine sm:text-base">
                {item.name}
              </h4>
              {item.countdown ? (
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${
                    item.countdown.live ? "text-success" : "text-ink/40"
                  }`}
                >
                  {item.countdown.live ? (
                    <span aria-hidden="true" className="size-1.5 animate-pulse rounded-full bg-current motion-reduce:animate-none" />
                  ) : null}
                  {item.countdown.label}
                </span>
              ) : null}
            </div>
            <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-ink/50">
              <span className="whitespace-nowrap">{item.dateLabel}</span>
              <span aria-hidden="true" className="text-ink/25">
                ·
              </span>
              <span className="truncate">{item.location}</span>
            </p>
          </div>
        </div>

        <div className="relative z-20 flex w-full items-center gap-1 sm:ml-auto sm:w-auto">
          <label className="relative inline-flex items-center">
            <span className="sr-only">Stage for {item.name}</span>
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute left-0 size-1.5 rounded-full ${stageDotClassNames[item.stage]}`}
            />
            <select
              className={`h-8 cursor-pointer appearance-none rounded-sm bg-transparent pl-3.5 pr-5 text-sm font-medium transition-colors hover:text-ink ${myFocusRingClassName} ${stageTextClassNames[item.stage]}`}
              onChange={(event) => onStageChange(event.target.value as PipelineStage)}
              value={item.stage}
            >
              {stages.map((stage) => (
                <option key={stage.value} value={stage.value}>
                  {stage.label}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-1/2 size-3.5 -translate-y-1/2 text-ink/35"
            />
          </label>

          <div className="ml-auto flex items-center gap-0.5 sm:ml-3">
            <HackathonVoteControl
              closed={isVotingClosed(item.endsAt)}
              hackathonId={item.hackathonId}
              hackathonName={item.name}
              initialState={item.vote}
              /* Seeds once; fresh totals after a refresh get a fresh control. */
              key={`${item.vote.upvotes}:${item.vote.downvotes}:${item.vote.viewerVote ?? 0}`}
            />
            {item.discordUrl ? (
              <IconTooltip label="Open Discord">
                <a
                  aria-label={`Open the ${item.name} Discord channel`}
                  className={`${myIconButtonClassName} hover:text-[#5865F2] dark:hover:text-[#8b93ff]`}
                  href={item.discordUrl}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <DiscordGlyph className="size-4" />
                </a>
              </IconTooltip>
            ) : null}
            <IconTooltip label="Remove">
              <RemoveHackathonControl
                className={`${myIconButtonClassName} ${myRevealOnHoverClassName}`}
                hackathonId={item.hackathonId}
                hackathonName={item.name}
                listLabel={stageLabels[item.stage]}
                onRemove={onRemove}
                onRemoved={onRemoved}
                onRestore={onRestore}
              />
            </IconTooltip>
          </div>
        </div>
      </div>
    </li>
  );
}
