"use client";

import { useEffect, useId, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import Image from "next/image";
import { ArrowUpRight, CalendarDays, Check, ChevronRight, Menu } from "lucide-react";

import { DiscordGlyph } from "@/components/discord-glyph";
import { IntentPrefetchLink } from "@/components/intent-prefetch-link";
import type { TrackableStatus } from "@/components/hackathon-status-tracker";
import { useHackathonPanelOpen } from "@/components/hackathon-panel-open";
import { trackEvent, type HackathonCardAction } from "@/lib/analytics/events";
import { calendarProviderLinks, type CalendarEvent } from "@/lib/hackathons/calendar-links";
import { countryCodeLabel } from "@/lib/hackathons/country-code";
import { coverImageAttributes } from "@/lib/hackathons/cover-image";
import { hackathonLogoSrc } from "@/lib/hackathons/logo-hosts";
import type { HackathonSourceBadge } from "@/lib/hackathons/source-badges";
import { useTrackStatus } from "@/lib/hackathons/use-track-status";
import type { VoteValue } from "@/lib/hackathons/vote-state";
import { STREAK_NOISE_URI } from "@/lib/streak-wash";

export type HackathonCardData = {
  /** Search metadata sent with the cached catalog snapshot. */
  beginnerFriendly?: boolean;
  country?: string | null;
  /** Two-letter ISO code — used for the "near me" local-country boost. */
  countryCode?: string | null;
  date: string;
  description?: string | null;
  /* The blurb hasn't arrived yet: the catalog page draws cards from its
     catalog file and fills the blurbs in from a second one
     (lib/hackathons/catalog-client.ts). Shows a placeholder meanwhile. */
  descriptionPending?: boolean;
  /* Deep link to the event's Discord channel, when available. */
  discordUrl?: string | null;
  /** ISO end date. */
  endsAt?: string | null;
  format?: "online" | "in_person";
  hasDiscord?: boolean;
  highSchoolersOnly?: boolean;
  id: string;
  image?: string | null;
  /** Resized WebP copies of `image` (640w, 1280w). Covers use them when both
      are present and fall back to `image` otherwise. */
  imageThumbSmall?: string | null;
  imageThumbLarge?: string | null;
  /** The event's dates have passed; shown only for recurring (annual) series
      until the next edition is published. */
  isPast?: boolean;
  /** City-centroid coordinates used by the browser-side distance filter. */
  latitude?: number | null;
  longitude?: number | null;
  location: string;
  name: string;
  slug?: string | null;
  /* Where the listing came from. The bookmark card shows its label and
     analytics records it; cover cards don't display it. */
  source?: HackathonSourceBadge | null;
  startsAt?: string | null;
  tags?: string[];
  /** The signed-in user's pipeline stage for this hackathon (null/undefined
      when it isn't on their My Hackathons board). */
  trackedStatus?: string | null;
  /** Live vote totals and the viewer's own vote. Cards don't show them; the
      catalog's "Votes" sort ranks by the totals. */
  upvotes?: number;
  downvotes?: number;
  viewerVote?: VoteValue | null;
  travelReimbursement?: boolean;
  /** The organizer's own site. Clicking anywhere on a cover card opens it in a
      new tab; cards without one link to our detail page instead. */
  websiteUrl?: string | null;
};

/* Only Canada and the United States get flag-colored treatment (an
   underline on the bookmark card's country code); every other country renders
   in the line's default ink color. */
function countryUnderlineClass(code: string | null) {
  if (code === "US") {
    return "underline decoration-[#5A6CFF] underline-offset-2 dark:decoration-[#8f9bff]";
  }

  if (code === "CA") {
    return "underline decoration-[#D9043D] underline-offset-2 dark:decoration-[#ff5c84]";
  }

  return "";
}

/* "City, State, US": the locality first, then the two-letter country code
   (see countryCodeLabel). Online events have no country and read "Online". */
function cardLocationLine(hackathon: HackathonCardData) {
  const code = countryCodeLabel(hackathon.country, hackathon.countryCode);
  return { code, line: [hackathon.location, code].filter(Boolean).join(", ") };
}

function getInitials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join("");
}

function getAccentStyle(name: string) {
  const palette = [
    [102, 0, 0],
    [217, 4, 61],
    [31, 93, 135],
    [24, 120, 92],
    [138, 83, 18],
    [86, 64, 148],
    [160, 62, 43],
  ] as const;
  const hash = Array.from(name).reduce((total, character) => total + character.charCodeAt(0), 0);
  const [r, g, b] = palette[hash % palette.length] ?? palette[0];

  return {
    "--hackathon-accent-rgb": `${r} ${g} ${b}`,
  } as CSSProperties & { "--hackathon-accent-rgb": string };
}

/* The tints a cover with no image fades into (red, orange, yellow, green,
   blue). Each card draws one, seeded off its name so the pick is stable. */
const STREAK_RGB_PALETTE = [
  "248 113 113",
  "251 146 60",
  "250 204 21",
  "74 222 128",
  "96 165 250",
] as const;

/* Where a catalog card sits, for its click events. Cards without it (admin and
   organizer previews, the landing demo) send nothing. */
export type HackathonCardAnalytics = {
  /* 1-based, within its section. */
  position: number;
  section: "upcoming" | "archived";
};

const cardActions = new Set<string>([
  "open_website",
  "open_details",
  "track_stage",
  "add_to_calendar",
  "open_discord",
] satisfies HackathonCardAction[]);

/* One handler on the card reports clicks on any of its controls, each marked
   with data-card-action. The status menu's Clear also carries
   data-card-removed, which reports the stage it removes. */
function trackCardClick(
  event: MouseEvent<HTMLElement>,
  hackathon: HackathonCardData,
  analytics: HackathonCardAnalytics
) {
  if (!(event.target instanceof Element)) {
    return;
  }

  const element = event.target.closest<HTMLElement>("[data-card-action]");
  const action = element?.dataset.cardAction;

  if (!element || !action || !cardActions.has(action) || !event.currentTarget.contains(element)) {
    return;
  }

  // A middle-click only does something on a link (opens it in a new tab).
  if (event.type === "auxclick" && (event.button !== 1 || element.tagName !== "A")) {
    return;
  }

  const value = element.dataset.cardValue;
  const removed = element.dataset.cardRemoved === "true";

  trackEvent("hackathon_card_clicked", {
    action: action as HackathonCardAction,
    hackathon_id: hackathon.id,
    hackathon_name: hackathon.name,
    hackathon_slug: hackathon.slug ?? null,
    position: analytics.position,
    section: analytics.section,
    source: hackathon.source?.label ?? null,
    ...(action === "track_stage" ? { stage: value, removed } : {}),
  });
}

/* Tiny LCG so a card's cover wash can be \"random\" yet deterministic: seeding off
   the name keeps the shape identical between server and client renders (no
   hydration mismatch) and stable across visits, unlike Math.random(). */
function seededRandom(seed: number) {
  let state = seed >>> 0 || 1;

  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/* Stable 32-bit seed from a hackathon's name, for seededRandom. */
function nameSeed(name: string) {
  return Array.from(name).reduce(
    (total, character) => (total * 31 + character.charCodeAt(0)) >>> 0,
    0
  );
}

/* The wash for a cover with no image: a vertical gradient from dark brown at
   the top down to one seeded palette color at the bottom. The color is picked
   with the same first seeded draw the old two-bloom wash used, so each cover
   keeps the hue it already had. The top stays dark so the title set there in
   cream reads in both themes. The grain mask follows the same ramp, so the
   speckle rides the colored lower half and fades out into the brown. */
const COVER_TOP_BROWN = "#24190f";

function getCoverWash(name: string) {
  const random = seededRandom(nameSeed(name));
  const rgb = STREAK_RGB_PALETTE[Math.floor(random() * STREAK_RGB_PALETTE.length)];

  return {
    wash: `linear-gradient(to bottom, ${COVER_TOP_BROWN} 0%, ${COVER_TOP_BROWN} 12%, rgb(${rgb} / 0.85) 100%)`,
    mask: "linear-gradient(to bottom, transparent 15%, black 100%)",
  };
}

const cardStages: { value: TrackableStatus; label: string }[] = [
  { value: "interested", label: "Interested" },
  { value: "applied", label: "Applied" },
  { value: "attending", label: "Attending" },
];

const cardLabelClassName =
  "font-mono text-[10px] font-medium uppercase tracking-[0.12em] @[26rem]:text-[11px]";

/* Controls laid over the cover sit on small paper chips so they stay readable
   on any photo, light or dark, in either theme. */
const coverChipClassName = "rounded-full bg-paper/90 text-ink shadow-sm ring-1 ring-ink/10 backdrop-blur-sm";

const cardStatusStackClassName = "flex flex-col items-start gap-1";

const cardStatusClassName =
  `inline-flex h-6 w-max items-center gap-1 px-2.5 leading-4 ${coverChipClassName} ${cardLabelClassName}`;

/* The dark chip in the cover's top-left corner: the status, or the menu icon
   when there is none. */
const cardCornerChipClassName =
  `inline-flex h-6 items-center gap-1.5 rounded-[5px] bg-black/30 px-2 text-white backdrop-blur-[2px] ${cardLabelClassName}`;

const statusLabels: Record<string, string> = {
  interested: "Interested",
  applied: "Applied",
  attending: "Attending",
  attended: "Attended",
  won: "Won",
};

/* The cover's top-left corner. With no status it shows a three-line menu
   button; with one, the status chip, and the chip is the button. Clicking
   either drops down Interested / Applied / Attending, the current one filled
   in and checked, then a plain "Clear" when there is a status. Picking a
   stage or Clear closes the menu, and so do a click outside it and Escape.
   Attended and Won come from check-in, not this menu, so they show as a
   plain chip that doesn't open. Previews draw the corner but never open. */
function CardStatusMenu({
  hackathon,
  preview = false,
  select,
  status,
}: {
  hackathon: HackathonCardData;
  preview?: boolean;
  select: (next: TrackableStatus | null) => void;
  status: string | null;
}) {
  const hackathonName = hackathon.name;
  const [open, setOpen] = useState(false);
  /* Add to Calendar swaps itself for the Google Calendar / Outlook choice.
     Closing the menu resets it. */
  const [choosingCalendar, setChoosingCalendar] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const label = status ? statusLabels[status] : null;
  const trackable = !status || cardStages.some((stage) => stage.value === status);

  /* Every way the menu opens or closes starts the calendar choice over. */
  const setMenuOpen = (next: boolean) => {
    setOpen(next);
    setChoosingCalendar(false);
  };

  useEffect(() => {
    if (!open) {
      return;
    }

    const closeOnOutside = (event: PointerEvent) => {
      if (!(event.target instanceof Node) || !rootRef.current?.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", closeOnOutside);
    document.addEventListener("keydown", closeOnEscape);

    return () => {
      document.removeEventListener("pointerdown", closeOnOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  const chipContent = label ? (
    <>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label}
    </>
  ) : (
    <Menu aria-hidden="true" className="size-3.5" strokeWidth={2.25} />
  );
  const chipClassName = `${cardCornerChipClassName} ${label ? "" : "w-7 justify-center px-0"}`;
  const cornerClassName =
    "absolute left-3 top-3 z-20 flex flex-col items-start gap-1 @[26rem]:left-4 @[26rem]:top-4";

  if (preview || !trackable) {
    return (
      <div aria-hidden={preview || undefined} className={`pointer-events-none ${cornerClassName}`} data-card-status="">
        <span className={chipClassName}>{chipContent}</span>
      </div>
    );
  }

  /* Picking the stage that's already chosen just closes the menu, so it
     carries no data-card-action and isn't reported as a pick. */
  const pick = (next: TrackableStatus | null) => {
    setMenuOpen(false);

    if (next !== status) {
      select(next);
    }
  };

  return (
    <div className={cornerClassName} data-card-status="" ref={rootRef}>
      <button
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        aria-label={label ? `${label}. Change your status for ${hackathonName}` : `Track ${hackathonName}`}
        className={`${chipClassName} transition-colors hover:bg-black/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine`}
        onClick={() => setMenuOpen(!open)}
        ref={triggerRef}
        type="button"
      >
        {chipContent}
      </button>

      {open ? (
        <div aria-label={`Track ${hackathonName}`} className={`mt-1 ${cardStatusStackClassName}`} id={menuId} role="group">
          {cardStages.map((stage) => {
            const active = status === stage.value;

            return (
              <button
                aria-pressed={active}
                className={`${cardStatusClassName} transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine ${
                  active ? "bg-ink! text-paper ring-ink" : "text-ink/65 hover:text-ink"
                }`}
                data-card-action={active ? undefined : "track_stage"}
                data-card-value={stage.value}
                key={stage.value}
                onClick={() => pick(stage.value)}
                title={active ? undefined : `Mark ${hackathonName} as ${stage.label.toLowerCase()}`}
                type="button"
              >
                {stage.label}
                {active ? <Check aria-hidden="true" className="size-2.5 shrink-0 @[26rem]:size-3" strokeWidth={3} /> : null}
              </button>
            );
          })}

          {status ? (
            /* No chip around Clear, just the word, with a shadow so it reads
               on a light photo. It stays with the stages, above the divider. */
            <button
              className={`inline-flex h-6 items-center px-2.5 text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.7)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine ${cardLabelClassName}`}
              data-card-action="track_stage"
              data-card-removed="true"
              data-card-value={status}
              onClick={() => pick(null)}
              title={`Remove ${hackathonName} from your dashboard`}
              type="button"
            >
              Clear
            </button>
          ) : null}

          <CardMenuLinks
            choosingCalendar={choosingCalendar}
            close={() => setMenuOpen(false)}
            hackathon={hackathon}
            onChooseCalendar={() => setChoosingCalendar(true)}
          />
        </div>
      ) : null}
    </div>
  );
}

/* The calendar entry for a card, or null when it has no start date. A
   listing with no end date runs to its start, as on the detail page. */
function cardCalendarEvent(hackathon: HackathonCardData): CalendarEvent | null {
  if (!hackathon.startsAt) {
    return null;
  }

  return {
    description: hackathon.description,
    endsAt: hackathon.endsAt ?? hackathon.startsAt,
    location: hackathon.format === "online" ? "Online" : cardLocationLine(hackathon).line,
    startsAt: hackathon.startsAt,
    title: hackathon.name,
    url: hackathon.websiteUrl,
  };
}

/* The status menu's second section, under a divider: Add to Calendar and
   Chat on Discord. Each shows only when there's somewhere for it to go (a
   start date, a Discord channel), and with neither there's no divider. Add
   to Calendar doesn't leave the page; it swaps in Google Calendar and
   Outlook, which open in a new tab like the detail page's button. */
function CardMenuLinks({
  choosingCalendar,
  close,
  hackathon,
  onChooseCalendar,
}: {
  choosingCalendar: boolean;
  close: () => void;
  hackathon: HackathonCardData;
  onChooseCalendar: () => void;
}) {
  const calendarEvent = cardCalendarEvent(hackathon);
  const discordUrl = hackathon.discordUrl;

  if (!calendarEvent && !discordUrl) {
    return null;
  }

  const itemClassName = `${cardStatusClassName} gap-1.5 text-ink/65 transition-colors hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine`;

  return (
    <>
      <span aria-hidden="true" className="my-1 block h-px w-full bg-white/70 shadow-[0_1px_2px_rgb(0_0_0/0.35)]" />

      {calendarEvent ? (
        choosingCalendar ? (
          calendarProviderLinks(calendarEvent).map((option) => (
            <a
              className={itemClassName}
              data-card-action="add_to_calendar"
              href={option.href}
              key={option.label}
              onClick={close}
              rel="noopener noreferrer"
              target="_blank"
            >
              {option.label}
              <ArrowUpRight aria-hidden="true" className="size-3 shrink-0" strokeWidth={2.5} />
            </a>
          ))
        ) : (
          <button className={itemClassName} onClick={onChooseCalendar} type="button">
            <CalendarDays aria-hidden="true" className="size-3 shrink-0" strokeWidth={2.25} />
            Add to Calendar
          </button>
        )
      ) : null}

      {discordUrl ? (
        <a
          className={itemClassName}
          data-card-action="open_discord"
          href={discordUrl}
          onClick={close}
          rel="noopener noreferrer"
          target="_blank"
        >
          <DiscordGlyph className="size-3 shrink-0" />
          Chat on Discord
        </a>
      ) : null}
    </>
  );
}

/* Keep date-only metadata stable across server and browser timezones. A
   range inside one month stays on one line ("Nov 2 to 11"); one that crosses
   months puts the end on its own line ("Nov 2 to" / "Dec 11"), and one that
   crosses years adds the years. The weekday is returned apart for the date's
   hover tooltip. Listings without a parseable start show their stored date text. */
function cardDateParts(hackathon: HackathonCardData): { lines: string[]; weekday: string | null } {
  const start = hackathon.startsAt ? new Date(hackathon.startsAt) : null;
  const end = hackathon.endsAt ? new Date(hackathon.endsAt) : null;

  if (!start || Number.isNaN(start.getTime())) {
    return { lines: [hackathon.date], weekday: null };
  }

  const weekday = start.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  const sameYear = !end || start.getUTCFullYear() === end.getUTCFullYear();
  const formatDay = (date: Date) => date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(!sameYear ? { year: "numeric" as const } : {}),
  });

  if (!end || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
    return { lines: [formatDay(start)], weekday };
  }

  const sameMonth = sameYear && start.getUTCMonth() === end.getUTCMonth();

  if (sameMonth) {
    const sameDay = start.getUTCDate() === end.getUTCDate();
    return { lines: [sameDay ? formatDay(start) : `${formatDay(start)} to ${end.getUTCDate()}`], weekday };
  }

  return { lines: [`${formatDay(start)} to`, formatDay(end)], weekday };
}

/* The text under the cover sits above the card's stretched link so it can
   react to hover (the name underlines, the date shows its weekday). A click
   on it is passed on to the link, so the whole card still opens the same
   place. */
function openCardLink(event: MouseEvent<HTMLElement>) {
  event.currentTarget
    .closest("article")
    ?.querySelector<HTMLAnchorElement>("a[data-card-link]")
    ?.click();
}

/* The date, where a listing would show its price: one line, or two when the
   range crosses months. Hovering it shows the start's weekday in a tooltip
   that hangs to the left so it never runs off the card's right edge. Touch
   screens have no hover, so there a tap just opens the card's link. */
function CardDate({
  date,
  onOpen,
}: {
  date: { lines: string[]; weekday: string | null };
  onOpen?: (event: MouseEvent<HTMLElement>) => void;
}) {
  return (
    <div
      className={`group/day relative z-[2] shrink-0 pt-0.5 ${onOpen ? "cursor-pointer" : ""}`}
      onClick={onOpen}
    >
      <p className="text-right font-mono text-[15.6px] leading-6 text-ink/80 @[22rem]:text-[16.8px] @[22rem]:leading-[26px]">
        {date.lines.map((line) => (
          <span className="block whitespace-nowrap" key={line}>
            {line}
          </span>
        ))}
      </p>
      {date.weekday ? (
        <span className="pointer-events-none absolute bottom-full right-0 z-30 mb-1.5 translate-y-0.5 whitespace-nowrap rounded-md bg-ink px-2 py-1 font-sans text-xs font-medium text-paper opacity-0 shadow-sm transition-[opacity,translate] duration-150 group-hover/day:translate-y-0 group-hover/day:opacity-100 motion-reduce:transition-none">
          Starts {date.weekday}
        </span>
      ) : null}
    </div>
  );
}

/* Splits a title so its last word can stay glued to the ↗ after it. */
function splitLastWord(text: string) {
  const space = text.lastIndexOf(" ");
  return space === -1 ? { head: "", last: text } : { head: text.slice(0, space + 1), last: text.slice(space + 1) };
}

/* The name, at most two lines, always ending in the ↗ ("Build Your Balanced
   Team: A Miro x…↗"). CSS line-clamp would cut the arrow off with the text,
   so a long name is shortened here instead: a hidden copy of the title is
   filled with shorter and shorter cuts (binary search) until name + "…" + ↗
   fits two lines. The last word and the arrow never break apart, so the
   arrow can't wrap onto a line of its own. line-clamp-2 stays on as a
   fallback for the server render and the first paint. The title takes at
   most 85% of its column, so a long name leaves a clear gap before the date.
   With onOpen, the words underline on hover and a click on them opens the
   card's link. Only the words react, not the empty space beside them. */
function CardTitle({ name, onOpen }: { name: string; onOpen?: (event: MouseEvent<HTMLElement>) => void }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const [shortened, setShortened] = useState<string | null>(null);

  useEffect(() => {
    const title = titleRef.current;
    const text = title?.firstElementChild;

    if (!title || !(text instanceof HTMLElement)) {
      return;
    }

    let measuredWidth = -1;

    const measure = () => {
      const width = title.clientWidth;

      if (width === 0 || width === measuredWidth) {
        return;
      }

      measuredWidth = width;
      const lineHeight = Number.parseFloat(getComputedStyle(text).lineHeight);
      const maxHeight = lineHeight * 2 + 1;
      const probe = text.cloneNode(true) as HTMLElement;
      const head = probe.querySelector<HTMLElement>("[data-title-head]");
      const last = probe.querySelector<HTMLElement>("[data-title-last]");

      if (!head || !last || !Number.isFinite(lineHeight)) {
        return;
      }

      probe.classList.remove("line-clamp-2");
      Object.assign(probe.style, { position: "absolute", left: "0", top: "0", width: `${width}px`, visibility: "hidden" });
      title.append(probe);

      const fits = (candidate: string) => {
        const parts = splitLastWord(candidate);
        head.textContent = parts.head;
        last.textContent = parts.last;
        return probe.scrollHeight <= maxHeight;
      };
      const cut = (length: number) => `${name.slice(0, length).replace(/[\s·:,;|/–—-]+$/, "")}…`;

      if (fits(name)) {
        setShortened(null);
      } else {
        let low = 1;
        let high = name.length - 1;

        while (low < high) {
          const middle = Math.ceil((low + high) / 2);

          if (fits(cut(middle))) {
            low = middle;
          } else {
            high = middle - 1;
          }
        }

        setShortened(cut(low));
      }

      probe.remove();
    };

    // Old browsers and test DOMs without ResizeObserver measure once.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    measure();
    observer?.observe(title);
    // A web font landing can re-wrap the name without resizing its box.
    void document.fonts?.ready.then(() => {
      measuredWidth = -1;
      measure();
    });

    return () => observer?.disconnect();
  }, [name]);

  const { head, last } = splitLastWord(shortened ?? name);

  return (
    <h2
      /* Always the full name, so screen readers and tests never get the cut. */
      aria-label={name}
      className="relative min-w-0 max-w-[85%] text-[1.2rem] font-normal leading-[1.2] tracking-[-0.03em] text-ink @[22rem]:text-[1.35rem]"
      ref={titleRef}
      title={shortened ? name : undefined}
    >
      <span className="line-clamp-2">
        <span
          className={onOpen ? "relative z-[2] cursor-pointer underline-offset-[3px] hover:underline" : undefined}
          onClick={onOpen}
        >
          <span data-title-head="">{head}</span>
          <span className="whitespace-nowrap">
            <span data-title-last="">{last}</span>
            <ArrowUpRight aria-hidden="true" className="ml-1 inline-block size-[0.8em] align-[-0.08em]" strokeWidth={1.75} />
          </span>
        </span>
      </span>
    </h2>
  );
}

function themeTagsFromDescription(description?: string | null) {
  const match = description?.trim().match(/^Themes?\s*:\s*(.+)$/i);

  return match?.[1]
    ? match[1]
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean)
    : [];
}

function cardDescription(hackathon: HackathonCardData) {
  const description = hackathon.description?.trim();

  if (description && themeTagsFromDescription(description).length === 0) {
    return description;
  }

  return `${hackathon.name} brings hackers together to build, learn, and connect.`;
}

function BookmarkCardLogo({ hackathon, preview }: { hackathon: HackathonCardData; preview: boolean }) {
  const logoSrc = hackathon.image
    ? preview
      ? hackathon.image
      : hackathonLogoSrc(hackathon.id, hackathon.image)
    : null;

  return (
    <div className="relative grid size-14 shrink-0 place-items-center overflow-hidden bg-ink/5">
      {logoSrc ? (
        <Image
          alt={`${hackathon.name} logo`}
          className="object-contain"
          fill
          sizes="56px"
          src={logoSrc}
          unoptimized
        />
      ) : (
        <div className="grid size-full place-items-center bg-[rgb(var(--hackathon-accent-rgb)/0.92)] px-2 text-center text-lg font-semibold text-white">
          {getInitials(hackathon.name) || "HN"}
        </div>
      )}
    </div>
  );
}

/* The square cover photo. A plain <img> rather than next/image: covers are never
   sent through the image optimizer, and next/image's `unoptimized` mode cannot
   emit a srcset. With thumbnails the browser picks the 600w or 1200w WebP for
   the slot; without them, or if a thumbnail fails to load, it shows the
   organizer's original. The attributes match what next/image rendered before
   (lazy, async decode, absolutely filling the cover), so the look is the same.
   The page's preload hint is built from the same coverImageAttributes(). */
function CardCoverImage({ hackathon }: { hackathon: HackathonCardData }) {
  const [useOriginal, setUseOriginal] = useState(false);
  const cover = coverImageAttributes(hackathon, useOriginal);

  if (!cover) {
    return null;
  }

  /* Prop order matters on the client: React sets attributes in order, and a
     browser starts fetching as soon as `src` is set, so `loading`, `sizes`
     and `srcSet` must come before it (next/image orders them the same way). */
  return (
    // eslint-disable-next-line @next/next/no-img-element -- see the comment above.
    <img
      alt={`${hackathon.name} cover`}
      className="absolute inset-0 size-full object-cover"
      decoding="async"
      loading="lazy"
      onError={cover.srcSet ? () => setUseOriginal(true) : undefined}
      sizes={cover.sizes}
      srcSet={cover.srcSet}
      src={cover.src}
    />
  );
}

/* The cover's bottom-right corner on a card that opens the organizer's site:
   a plain white ›, with no chip or shadow around it. Hovering the arrow (or
   focusing the cover's link, which this sits in) slides "Website" out
   leftward from behind it over one second, and the label stays out while
   the pointer is over it too: the label's grid column opens 0fr -> 1fr, so the label grows to
   the left while the arrow stays put, and the word eases in from the right.
   The transitions are marked important because app/layout.tsx gives every
   element a short color-only transition, which would otherwise replace them
   and make the label jump. */
const websiteSlideClassName =
  "duration-[1000ms]! ease-in-out! motion-reduce:transition-none!";

function CardWebsiteOverlay() {
  return (
    <span
      aria-hidden="true"
      className="group/website absolute bottom-3 right-3 inline-flex h-8 items-center text-[13px] font-medium text-white @[26rem]:bottom-4 @[26rem]:right-4 @[26rem]:text-sm"
    >
      <span
        className={`grid grid-cols-[0fr] transition-[grid-template-columns]! group-hover/website:grid-cols-[1fr] group-focus-visible/cover:grid-cols-[1fr] ${websiteSlideClassName}`}
      >
        <span className="overflow-hidden">
          <span
            className={`block translate-x-3 whitespace-nowrap pl-3.5 opacity-0 transition-[translate,opacity]! group-hover/website:translate-x-0 group-hover/website:opacity-100 group-focus-visible/cover:translate-x-0 group-focus-visible/cover:opacity-100 ${websiteSlideClassName}`}
          >
            Website
          </span>
        </span>
      </span>
      <span className="grid size-8 shrink-0 place-items-center">
        <ChevronRight className="size-4" strokeWidth={2.25} />
      </span>
    </span>
  );
}

/* Makes the whole cover card clickable. Opens the organizer's site in a new
   tab so the user keeps their place in the results; listings with no site
   fall back to our detail page, and get no Website overlay. The card draws
   two of these: the real one over the cover, which also carries the overlay
   (keyboard focus on it opens the label), and a mouse-only copy over the text
   (`decorative`), hidden from keyboards and screen readers. Both sit at
   z-[1], under the controls on the cover (z-20). The name and date sit above
   the text copy so they can react to hover, and pass their clicks on to the
   link (openCardLink). Preview cards never navigate but still show the
   overlay. */
function CardStretchedLink({
  decorative = false,
  hackathon,
  preview,
}: {
  decorative?: boolean;
  hackathon: HackathonCardData;
  preview: boolean;
}) {
  const panelOpen = useHackathonPanelOpen();
  const overlay = !decorative && hackathon.websiteUrl ? <CardWebsiteOverlay /> : null;

  if (preview) {
    return overlay ? <span className="group/cover absolute inset-0 z-[1]">{overlay}</span> : null;
  }

  /* The cover clips its children, so the focus ring is drawn inside it. */
  const className = decorative
    ? "absolute inset-0 z-[1]"
    : "group/cover absolute inset-0 z-[1] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine";
  const shared = {
    "data-card-link": "",
    ...(decorative ? { "aria-hidden": true, tabIndex: -1 } : {}),
  };

  if (hackathon.websiteUrl) {
    return (
      <a
        {...shared}
        aria-label={`Open the ${hackathon.name} website`}
        className={className}
        data-card-action="open_website"
        draggable={false}
        href={hackathon.websiteUrl}
        rel="noopener noreferrer"
        target="_blank"
      >
        {overlay}
      </a>
    );
  }

  if (!hackathon.slug) {
    return null;
  }

  return (
    <IntentPrefetchLink
      {...shared}
      aria-label={`View ${hackathon.name} details`}
      className={className}
      data-card-action="open_details"
      draggable={false}
      href={`/hackathons/${hackathon.slug}`}
      replace={panelOpen}
      scroll={false}
    />
  );
}

function BookmarkPageCard({
  cornerAction,
  hackathon,
  preview,
}: {
  cornerAction?: ReactNode;
  hackathon: HackathonCardData;
  preview: boolean;
}) {
  const panelOpen = useHackathonPanelOpen();
  const { code: countryCode, line: location } = cardLocationLine(hackathon);

  return (
    <article
      className={`group relative flex min-w-0 flex-col border border-ink/15 bg-paper p-4 ${
        hackathon.isPast ? "opacity-70 hover:opacity-100 focus-within:opacity-100" : ""
      }`}
      style={getAccentStyle(hackathon.name)}
    >
      {hackathon.slug && !preview ? (
        <IntentPrefetchLink
          aria-label={`View ${hackathon.name} details`}
          className="absolute inset-0 z-[1]"
          draggable={false}
          href={`/hackathons/${hackathon.slug}`}
              replace={panelOpen}
          scroll={false}
        />
      ) : null}

      <div className="flex items-start gap-3">
        <div className="flex w-14 shrink-0 flex-col items-center gap-2">
          <BookmarkCardLogo hackathon={hackathon} preview={preview} />
          {hackathon.source ? (
            <span className="relative z-10 max-w-full truncate font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-ink/55">
              {hackathon.source.label}
            </span>
          ) : null}
        </div>

        <div className="min-w-0 pt-1">
          <h2 className="line-clamp-2 text-lg font-semibold leading-6 tracking-tight text-ink">
            {hackathon.name}
          </h2>
          {hackathon.isPast ? (
            <p className="mt-2 text-[15px] leading-5 text-ink/40">
              Last held {hackathon.date} · next edition TBA
            </p>
          ) : (
            <p className="mt-2 text-[15px] leading-5 text-ink/55">{hackathon.date}</p>
          )}
          <p className="mt-1 truncate text-[15px] leading-5 text-ink/55" title={location}>
            {hackathon.location}
            {countryCode ? (
              <>
                {hackathon.location ? ", " : null}
                <span className={countryUnderlineClass(countryCode)}>{countryCode}</span>
              </>
            ) : null}
          </p>

          {hackathon.beginnerFriendly ||
          hackathon.travelReimbursement ||
          hackathon.highSchoolersOnly ||
          hackathon.hasDiscord ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {hackathon.beginnerFriendly ? (
                <span className="relative z-10 inline-flex items-center bg-pine/10 px-2.5 py-1 text-[11px] font-medium text-pine">
                  Beginner friendly
                </span>
              ) : null}
              {hackathon.travelReimbursement ? (
                <span className="relative z-10 inline-flex items-center bg-pine/10 px-2.5 py-1 text-[11px] font-medium text-pine">
                  Travel support
                </span>
              ) : null}
              {hackathon.highSchoolersOnly ? (
                <span className="relative z-10 inline-flex items-center bg-pine/10 px-2.5 py-1 text-[11px] font-medium text-pine">
                  High school only
                </span>
              ) : null}
              {hackathon.hasDiscord ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-[0.08em] text-[#5865F2] dark:text-[#8b93ff]">
                  <DiscordGlyph className="size-3.5" />
                  Discord
                </span>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {cornerAction ? (
        <div className="relative z-10 mt-auto pt-3 text-base leading-6">
          <div className="flex items-center justify-end gap-2">
            <div className="relative z-20 shrink-0">{cornerAction}</div>
          </div>
        </div>
      ) : null}
    </article>
  );
}

export function HackathonCard({
  analytics,
  compact = false,
  cornerAction,
  hackathon,
  layout = "cover",
  preview = false,
}: {
  /* Reports clicks on this card to analytics (catalog grid only). */
  analytics?: HackathonCardAnalytics;
  /* Keeps pipeline-board cards shorter while preserving the shared layout. */
  compact?: boolean;
  /* Optional footer control, such as the pipeline board's remove button. */
  cornerAction?: ReactNode;
  hackathon: HackathonCardData;
  /* The bookmark page keeps the original compact, square-logo card design. */
  layout?: "cover" | "bookmark";
  preview?: boolean;
}) {
  if (layout === "bookmark") {
    return (
      <BookmarkPageCard
        cornerAction={cornerAction}
        hackathon={hackathon}
        preview={preview}
      />
    );
  }

  return (
    <CoverCard
      analytics={analytics}
      compact={compact}
      cornerAction={cornerAction}
      hackathon={hackathon}
      preview={preview}
    />
  );
}

function CoverCard({
  analytics,
  compact,
  cornerAction,
  hackathon,
  preview,
}: {
  analytics?: HackathonCardAnalytics;
  compact: boolean;
  cornerAction?: ReactNode;
  hackathon: HackathonCardData;
  preview: boolean;
}) {
  /* One status drives both the top-left chip and the stage stack. Clicks show
     instantly and save in the background; failures roll back with a toast
     (see useTrackStatus). */
  const { status, select } = useTrackStatus(hackathon.id, hackathon.trackedStatus, {
    hackathonName: hackathon.name,
  });
  const date = cardDateParts(hackathon);
  const locationLine = cardLocationLine(hackathon).line;
  /* A cover with no image gets a seeded brown-to-color wash instead. */
  const coverWash = hackathon.image ? null : getCoverWash(hackathon.name);
  const handleTrackedClick =
    analytics && !preview ? (event: MouseEvent<HTMLElement>) => trackCardClick(event, hackathon, analytics) : undefined;
  /* The name and date pass clicks on to the card's link, when it has one. */
  const openText = !preview && (hackathon.websiteUrl || hackathon.slug) ? openCardLink : undefined;

  /* Laid out like a gallery listing: the cover on its own, then the name and
     the location under it with the date to their right, and the blurb below
     in small mono. No box around it. The cover carries the status menu
     top-left and, when the card opens a website, a › bottom-right that
     slides out "Website" on hover. */
  return (
    <article
      onAuxClickCapture={handleTrackedClick}
      onClickCapture={handleTrackedClick}
      className={`hackathon-cover-card group @container relative flex w-full max-w-[56rem] min-w-0 flex-col ${
        /* Past editions read as faded — dimmed just enough to signal "already
           happened" without hurting text legibility. Hover restores full
           strength so the card is still easy to inspect. */
        hackathon.isPast ? "opacity-70 transition-opacity hover:opacity-100 focus-within:opacity-100" : ""
      }`}
    >
      <div
        className={`relative shrink-0 overflow-hidden bg-ink/[0.04] ${
          /* Square, the shape of the thumbnails and of most organizer
             covers. The admin importer's compact previews keep a short band
             so a column of them stays scannable. */
          compact ? "aspect-[5/2]" : "aspect-square"
        }`}
      >
        <CardStretchedLink hackathon={hackathon} preview={preview} />

        {hackathon.image ? (
          /* Keyed by the image so a new cover gets a new <img>. Swapping
             `src` on the same element leaves the old picture up until the
             new file downloads (seconds for a large organizer PNG), which
             showed the previous card's cover on the next import card. A new
             element starts empty instead, and its thumbnail-failed fallback
             (useOriginal) starts over too. */
          <CardCoverImage hackathon={hackathon} key={hackathon.image} />
        ) : coverWash ? (
          /* No image: a brown-to-color gradient and its grain fill the
             cover, with the full name set as a title in the top-left corner,
             under the status menu. The name is aria-hidden
             because the card's h2 already says it. */
          <span
            aria-hidden="true"
            className="relative block size-full bg-paper"
            style={{ backgroundImage: coverWash.wash }}
          >
            <span
              className="pointer-events-none absolute inset-0 opacity-70 mix-blend-overlay"
              style={{
                backgroundImage: STREAK_NOISE_URI,
                maskImage: coverWash.mask,
                WebkitMaskImage: coverWash.mask,
              }}
            />
            <span
              className={`absolute left-4 max-w-[80%] text-left text-[1.6rem] font-semibold leading-[1.05] tracking-[-0.045em] text-[#f3ece1] @[26rem]:left-5 @[26rem]:text-[2rem] ${
                "top-13 @[26rem]:top-14"
              } ${compact ? "line-clamp-2" : "line-clamp-3"}`}
            >
              {hackathon.name}
            </span>
          </span>
        ) : null}

        <CardStatusMenu hackathon={hackathon} preview={preview} select={select} status={status} />

        {/* Extra controls from the screen showing the card (the admin's Edit,
            Repeat and HNA buttons), top-right, clear of the Website line. */}
        {cornerAction ? (
          <div
            className={`absolute right-3 top-3 z-20 flex items-center gap-1 px-0.5 @[26rem]:right-4 @[26rem]:top-4 ${coverChipClassName}`}
          >
            <div className="shrink-0">{cornerAction}</div>
          </div>
        ) : null}
      </div>

      <div className="relative flex min-w-0 flex-1 flex-col pt-3.5">
        <CardStretchedLink decorative hackathon={hackathon} preview={preview} />

        <div className="flex items-start justify-between gap-3">
          {/* The location shares the title's column so it always sits right
              under the name, even when a two-line date beside them is
              taller than a one-line title. */}
          <div className="min-w-0 flex-1">
            <CardTitle name={hackathon.name} onOpen={openText} />

            {/* Location and blurb share one small mono face, size and color. */}
            {locationLine ? (
              <p
                className="mt-1.5 truncate font-mono text-[12px] leading-[18px] text-ink/70 @[22rem]:text-[13px] @[22rem]:leading-5"
                title={locationLine}
              >
                {locationLine}
              </p>
            ) : null}
          </div>
          <CardDate date={date} onOpen={openText} />
        </div>

        {hackathon.descriptionPending ? (
          /* Three bars at the blurb's line height, so the card barely moves
             when the text lands. */
          <div aria-hidden="true" className="mt-1.5 space-y-[7px] py-[3.5px]">
            {["w-full", "w-11/12", "w-3/5"].map((width) => (
              <div className={`${width} h-[11px] rounded-sm bg-ink/[0.06] motion-safe:animate-pulse`} key={width} />
            ))}
          </div>
        ) : (
          <p
            className={`mt-1.5 font-mono text-[12px] leading-[18px] text-ink/70 @[22rem]:text-[13px] @[22rem]:leading-5 ${
              compact ? "line-clamp-2" : "line-clamp-3"
            }`}
          >
            {cardDescription(hackathon)}
          </p>
        )}
      </div>
    </article>
  );
}
