"use client";

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import Image from "next/image";
import { ArrowUpRight, Check, Eye } from "lucide-react";

import { DiscordGlyph } from "@/components/discord-glyph";
import { HackathonVoteControl } from "@/components/hackathon-vote-control";
import { IntentPrefetchLink } from "@/components/intent-prefetch-link";
import type { TrackableStatus } from "@/components/hackathon-status-tracker";
import { useHackathonPanelOpen } from "@/components/hackathon-panel-open";
import { trackEvent, type HackathonCardAction } from "@/lib/analytics/events";
import { coverImageAttributes } from "@/lib/hackathons/cover-image";
import { useCoverTone } from "@/lib/hackathons/cover-tone";
import { hackathonLogoSrc } from "@/lib/hackathons/logo-hosts";
import type { HackathonSourceBadge } from "@/lib/hackathons/source-badges";
import { useTrackStatus } from "@/lib/hackathons/use-track-status";
import { isVotingClosed, type VoteValue } from "@/lib/hackathons/vote-state";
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
  /** Live vote totals and the viewer's own vote. Cards render the vote
      control only when these are present (catalog, board, detail). */
  upvotes?: number;
  downvotes?: number;
  viewerVote?: VoteValue | null;
  travelReimbursement?: boolean;
  /** The organizer's own site. Clicking anywhere on a cover card opens it in a
      new tab; cards without one link to our detail page instead. */
  websiteUrl?: string | null;
};

/* Only Canada and the United States get flag-colored treatment; every other
   country renders in the line's default ink color. */
function getCountryDisplay(country: string): {
  label: string;
  textClass: string;
  underlineClass: string;
} {
  const key = country.trim().toLowerCase();

  if (key === "united states" || key === "united states of america" || key === "usa") {
    return {
      label: "United States",
      textClass: "text-[#5A6CFF] dark:text-[#8f9bff]",
      underlineClass: "underline decoration-[#5A6CFF] underline-offset-2 dark:decoration-[#8f9bff]",
    };
  }

  if (key === "canada") {
    return {
      label: "Canada",
      textClass: "text-[#D9043D] dark:text-[#ff5c84]",
      underlineClass: "underline decoration-[#D9043D] underline-offset-2 dark:decoration-[#ff5c84]",
    };
  }

  return { label: country.trim(), textClass: "", underlineClass: "" };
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
  "more_info",
  "track_stage",
  "vote",
] satisfies HackathonCardAction[]);

/* One handler on the card reports clicks on any of its controls, each marked
   with data-card-action (the vote arrows mark themselves the same way in
   HackathonVoteControl). It runs in the capture phase, before the control's
   own handler, so aria-pressed still says what was selected before the
   click: a click on the pressed stage or arrow is an undo. */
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
  const removed = element.getAttribute("aria-pressed") === "true";

  trackEvent("hackathon_card_clicked", {
    action: action as HackathonCardAction,
    hackathon_id: hackathon.id,
    hackathon_name: hackathon.name,
    hackathon_slug: hackathon.slug ?? null,
    position: analytics.position,
    section: analytics.section,
    source: hackathon.source?.label ?? null,
    ...(action === "track_stage" ? { stage: value, removed } : {}),
    ...(action === "vote" ? { vote: value === "down" ? ("down" as const) : ("up" as const), removed } : {}),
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

/* Hidden at rest and shown while the card is hovered or holds keyboard focus,
   on devices that can hover. Touch screens always show it (globals.css). */
const revealClassName = "card-overlay-reveal";

const cardStatusStackClassName = "flex flex-col items-start gap-1";

const cardStatusClassName =
  `inline-flex h-6 w-max items-center gap-1 px-2.5 leading-4 ${coverChipClassName} ${cardLabelClassName}`;

/* The Interested / Applied / Attending chips in the cover's bottom-left
   corner. The chosen stage always shows; the others appear on hover (see
   revealClassName), and in previews every chip shows so the landing demo and
   admin screens show the whole card. Selecting a stage tracks the hackathon;
   selecting it again removes it. */
function CardStatusStack({
  hackathonId,
  hackathonName,
  initialStatus,
  preview = false,
}: {
  hackathonId: string;
  hackathonName: string;
  initialStatus?: string | null;
  preview?: boolean;
}) {
  // Clicks show instantly and save in the background; clicking the active
  // stage again untracks. Failures roll back with a toast (see useTrackStatus).
  const { status, select } = useTrackStatus(hackathonId, initialStatus, { hackathonName });

  const isPastPipeline = status === "attended" || status === "won";

  function selectStage(nextStatus: TrackableStatus) {
    if (isPastPipeline) {
      return;
    }

    select(status === nextStatus ? null : nextStatus);
  }

  if (isPastPipeline) {
    return (
      <div className={cardStatusStackClassName}>
        <span className={`${cardStatusClassName} text-pine`}>
          <Check aria-hidden="true" className="size-3 shrink-0" strokeWidth={3} />
          {status === "won" ? "Won" : "Attended"}
        </span>
      </div>
    );
  }

  if (preview) {
    return (
      <div aria-hidden="true" className={cardStatusStackClassName}>
        {cardStages.map((stage) => (
          <span className={`${cardStatusClassName} text-ink/65`} key={stage.value}>
            {stage.label}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div aria-label={`Track ${hackathonName}`} className={cardStatusStackClassName} role="group">
      {cardStages.map((stage) => {
        const active = status === stage.value;

        return (
          <button
            aria-pressed={active}
            data-card-action="track_stage"
            data-card-value={stage.value}
            className={`${cardStatusClassName} relative z-20 transition-[color,opacity] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine ${
              active ? "bg-ink! text-paper ring-ink" : `text-ink/65 hover:text-ink ${revealClassName}`
            }`}
            key={stage.value}
            onClick={() => selectStage(stage.value)}
            title={
              active
                ? `Remove ${hackathonName} from your dashboard`
                : `Mark ${hackathonName} as ${stage.label.toLowerCase()}`
            }
            type="button"
          >
            {stage.label}
            {active ? <Check aria-hidden="true" className="size-2.5 shrink-0 @[26rem]:size-3" strokeWidth={3} /> : null}
          </button>
        );
      })}
    </div>
  );
}

/* Keep date-only metadata stable across server and browser timezones. A
   range inside one month stays on one line ("Nov 2 to 11"); one that crosses
   months puts the end on its own line ("Nov 2 to" / "Dec 11"), and one that
   crosses years adds the years. The weekday is returned apart for the card's
   eye hint. Listings without a parseable start show their stored date text. */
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

/* A small eye in a circle beside the date. Hovering or focusing it shows the
   start's weekday in a tooltip; on touch screens a tap toggles it. The
   tooltip hangs to the left so it never runs off the card's right edge. */
function CardWeekdayHint({ weekday }: { weekday: string }) {
  const [open, setOpen] = useState(false);
  const label = `Starts ${weekday}`;

  return (
    <span className="group/day relative z-20 inline-flex shrink-0">
      <button
        aria-label={label}
        className="grid size-5 place-items-center rounded-full border border-ink/25 text-ink/60 transition-colors hover:border-ink/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((current) => !current)}
        onMouseLeave={() => setOpen(false)}
        type="button"
      >
        <Eye aria-hidden="true" className="size-3" strokeWidth={2} />
      </button>
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-full right-0 z-30 mb-1.5 whitespace-nowrap rounded-md bg-ink px-2 py-1 font-sans text-xs font-medium text-paper shadow-sm transition-[opacity,translate] duration-150 motion-reduce:transition-none ${
          open
            ? "translate-y-0 opacity-100"
            : "translate-y-0.5 opacity-0 group-hover/day:translate-y-0 group-hover/day:opacity-100 group-has-[:focus-visible]/day:translate-y-0 group-has-[:focus-visible]/day:opacity-100"
        }`}
      >
        {label}
      </span>
    </span>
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
   fallback for the server render and the first paint. */
function CardTitle({ name }: { name: string }) {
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
      className="relative min-w-0 text-[1.2rem] font-normal leading-[1.2] tracking-[-0.03em] text-ink @[22rem]:text-[1.35rem]"
      ref={titleRef}
      title={shortened ? name : undefined}
    >
      <span className="line-clamp-2">
        <span data-title-head="">{head}</span>
        <span className="whitespace-nowrap">
          <span data-title-last="">{last}</span>
          <ArrowUpRight aria-hidden="true" className="ml-1 inline-block size-[0.8em] align-[-0.08em]" strokeWidth={1.75} />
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
   The page's preload hint is built from the same coverImageAttributes().

   Covers show in black and white unless the viewer picked Color on the
   catalog's Gray / Color switch (see cover-tone.ts). Gray is applied here by
   the browser (CSS `grayscale`) rather than baked into the uploaded files:
   the filter runs on the GPU, so a full grid switches within a frame and
   nothing new downloads. It covers the original too, so a card without
   thumbnails matches. */
function CardCoverImage({ hackathon }: { hackathon: HackathonCardData }) {
  const [useOriginal, setUseOriginal] = useState(false);
  const tone = useCoverTone();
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
      className={`absolute inset-0 size-full object-cover ${tone === "gray" ? "grayscale" : ""}`}
      decoding="async"
      loading="lazy"
      onError={cover.srcSet ? () => setUseOriginal(true) : undefined}
      sizes={cover.sizes}
      srcSet={cover.srcSet}
      src={cover.src}
    />
  );
}

/* Just the arrow at rest. On hover/focus the "More info" label slides out
   leftward from behind the arrow: the label's grid column animates 0fr -> 1fr
   while the text eases in from the right. The link sits in the cover's
   bottom-right corner, so the arrow stays put and the chip grows to its left. */
const cardFooterLinkClassName =
  `group/more relative z-20 inline-flex min-h-8 items-center rounded-full text-ink/75 transition-colors hover:text-pine focus-visible:text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine ${cardLabelClassName}`;

/* Route to our detail page, in the cover's bottom-right corner. Inside
   the app the navigation is intercepted and opens the side panel over the
   list (app/(app)/@panel). Preview cards show the label but never navigate. */
function CardMoreInfoLink({ hackathon, preview }: { hackathon: HackathonCardData; preview: boolean }) {
  const panelOpen = useHackathonPanelOpen();

  if (!hackathon.slug) {
    return null;
  }

  const label = (
    <>
      <span className="grid grid-cols-[0fr] transition-[grid-template-columns] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/more:grid-cols-[1fr] group-focus-visible/more:grid-cols-[1fr] motion-reduce:transition-none">
        <span className="overflow-hidden">
          <span className="block translate-x-3 whitespace-nowrap pr-1 underline decoration-transparent underline-offset-[3px] opacity-0 transition-[translate,opacity,text-decoration-color] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/more:translate-x-0 group-hover/more:decoration-current group-hover/more:opacity-100 group-focus-visible/more:translate-x-0 group-focus-visible/more:opacity-100 motion-reduce:transition-none">
            More info
          </span>
        </span>
      </span>
      {/* Matches the vote arrows' 28px hit box and 18px glyph, one stroke heavier. */}
      <span className="grid size-7 shrink-0 place-items-center">
        <ArrowUpRight aria-hidden="true" className="size-[18px]" strokeWidth={2.5} />
      </span>
    </>
  );

  return preview ? (
    <span aria-hidden="true" className={cardFooterLinkClassName}>
      {label}
    </span>
  ) : (
    <IntentPrefetchLink
      className={cardFooterLinkClassName}
      data-card-action="more_info"
      href={`/hackathons/${hackathon.slug}`}
      // Swapping hackathons replaces the open panel's history entry, so
      // closing it always goes straight back to the list.
      replace={panelOpen}
      scroll={false}
      aria-label={`More info about ${hackathon.name}`}
      title={`View ${hackathon.name} details`}
    >
      {label}
    </IntentPrefetchLink>
  );
}

/* Makes the whole cover card clickable: an empty link stretched over the card
   at z-[1], under the controls on the cover (z-20), which stay clickable
   on their own. Opens the organizer's site in a new tab so the user keeps
   their place in the results; listings with no site fall back to our detail
   page. Preview cards never navigate. */
function CardStretchedLink({ hackathon, preview }: { hackathon: HackathonCardData; preview: boolean }) {
  const panelOpen = useHackathonPanelOpen();

  if (preview) {
    return null;
  }

  const className =
    "absolute inset-0 z-[1] rounded-[4px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-pine";

  if (hackathon.websiteUrl) {
    return (
      <a
        aria-label={`Open the ${hackathon.name} website`}
        className={className}
        data-card-action="open_website"
        draggable={false}
        href={hackathon.websiteUrl}
        rel="noopener noreferrer"
        target="_blank"
      />
    );
  }

  if (!hackathon.slug) {
    return null;
  }

  return (
    <IntentPrefetchLink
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

/* The cover's ▲ score ▼ chip. Only rendered when the card was loaded with vote
   data, so admin and marketing previews built from bare payloads skip it.
   Ended events keep their final score but no longer take votes. */
function CardVotes({ hackathon, preview }: { hackathon: HackathonCardData; preview: boolean }) {
  if (hackathon.upvotes === undefined) {
    return null;
  }

  return (
    <HackathonVoteControl
      closed={Boolean(hackathon.isPast) || isVotingClosed(hackathon.endsAt)}
      /* The control seeds its own state from these once. On the catalog page
         they change after mount, when the viewer's vote and live totals
         replace the static snapshot's, so a new set gets a fresh control; it
         still prefers any vote the viewer has confirmed since. */
      key={`${hackathon.upvotes}:${hackathon.downvotes ?? 0}:${hackathon.viewerVote ?? 0}`}
      hackathonId={hackathon.id}
      hackathonName={hackathon.name}
      initialState={{
        upvotes: hackathon.upvotes,
        downvotes: hackathon.downvotes ?? 0,
        viewerVote: hackathon.viewerVote ?? null,
      }}
      preview={preview}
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
  const countryDisplay = hackathon.country ? getCountryDisplay(hackathon.country) : null;
  const location = [countryDisplay?.label, hackathon.location].filter(Boolean).join(", ");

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
            {countryDisplay ? (
              <>
                <span className={countryDisplay.underlineClass}>{countryDisplay.label}</span>
                {", "}
              </>
            ) : null}
            {hackathon.location}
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

      {cornerAction || hackathon.upvotes !== undefined ? (
        <div className="relative z-10 mt-auto pt-3 text-base leading-6">
          <div className="flex items-center justify-between gap-2">
            <CardVotes hackathon={hackathon} preview={preview} />
            {cornerAction ? <div className="relative z-20 ml-auto shrink-0">{cornerAction}</div> : null}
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

  const date = cardDateParts(hackathon);
  const countryDisplay = hackathon.country ? getCountryDisplay(hackathon.country) : null;
  const locationLine = [countryDisplay?.label, hackathon.location].filter(Boolean).join(", ");
  /* A cover with no image gets a seeded brown-to-color wash instead. */
  const coverWash = hackathon.image ? null : getCoverWash(hackathon.name);
  const hasVotes = hackathon.upvotes !== undefined;
  const hasCornerControls = Boolean(hackathon.slug) || Boolean(cornerAction);
  /* Previews (landing demo, admin) show every control at once: nobody hovers
     the demo, and admins should see the whole card. */
  const reveal = preview ? "" : revealClassName;
  const handleTrackedClick =
    analytics && !preview ? (event: MouseEvent<HTMLElement>) => trackCardClick(event, hackathon, analytics) : undefined;

  /* Laid out like a gallery listing: the cover on its own, then the name with
     the date to its right, and the location and blurb under it in small mono.
     No box around it. The tracking stages, votes and More info sit on the
     cover as chips (see coverChipClassName). */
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
      <CardStretchedLink hackathon={hackathon} preview={preview} />

      <div
        className={`relative shrink-0 overflow-hidden rounded-[4px] bg-ink/[0.04] ${
          /* Square, the shape of the thumbnails and of most organizer
             covers. The admin importer's compact previews keep a short band
             so a column of them stays scannable. */
          compact ? "aspect-[5/2]" : "aspect-square"
        }`}
      >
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
             under the source chip when there is one. The name is aria-hidden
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
                hackathon.source || hackathon.isPast ? "top-13 @[26rem]:top-14" : "top-4 @[26rem]:top-5"
              } ${compact ? "line-clamp-2" : "line-clamp-3"}`}
            >
              {hackathon.name}
            </span>
          </span>
        ) : null}

        {/* Where the listing came from, and whether it already happened.
            Always shown, like the reference's "● NEW" tag. */}
        {hackathon.source || hackathon.isPast ? (
          <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap gap-1.5 @[26rem]:left-4 @[26rem]:top-4">
            {hackathon.source ? (
              <span className={`inline-flex h-6 items-center gap-1.5 rounded-[5px] border border-white/85 bg-black/30 px-2 text-white backdrop-blur-[2px] ${cardLabelClassName}`}>
                <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
                {hackathon.source.label}
              </span>
            ) : null}
            {hackathon.isPast ? (
              <span className={`inline-flex h-6 items-center rounded-[5px] border border-white/85 bg-black/30 px-2 text-white backdrop-blur-[2px] ${cardLabelClassName}`}>
                Past edition
              </span>
            ) : null}
          </div>
        ) : null}

        {hasVotes ? (
          <div className={`absolute right-3 top-3 z-20 px-0.5 @[26rem]:right-4 @[26rem]:top-4 ${coverChipClassName} ${reveal}`}>
            <CardVotes hackathon={hackathon} preview={preview} />
          </div>
        ) : null}

        <div className="absolute bottom-3 left-3 z-20 @[26rem]:bottom-4 @[26rem]:left-4">
          <CardStatusStack
            hackathonId={hackathon.id}
            hackathonName={hackathon.name}
            initialStatus={hackathon.trackedStatus}
            preview={preview}
          />
        </div>

        {hasCornerControls ? (
          <div
            className={`absolute bottom-3 right-3 z-20 flex items-center gap-1 px-0.5 @[26rem]:bottom-4 @[26rem]:right-4 ${coverChipClassName} ${reveal}`}
          >
            <CardMoreInfoLink hackathon={hackathon} preview={preview} />
            {cornerAction ? <div className="shrink-0">{cornerAction}</div> : null}
          </div>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-1 flex-col pt-3.5">
        <div className="flex items-start justify-between gap-3">
          <CardTitle name={hackathon.name} />
          {/* The date sits where a listing would show its price: one line,
              or two when the range crosses months. The eye beside it shows
              the weekday. */}
          <div className="flex shrink-0 items-start gap-1.5 pt-0.5">
            <p className="text-right font-mono text-[13px] leading-5 text-ink/80 @[22rem]:text-[14px] @[22rem]:leading-[22px]">
              {date.lines.map((line) => (
                <span className="block whitespace-nowrap" key={line}>
                  {line}
                </span>
              ))}
            </p>
            {date.weekday ? <CardWeekdayHint weekday={date.weekday} /> : null}
          </div>
        </div>

        {/* Location and blurb share one small mono face, size and color. */}
        {locationLine ? (
          <p
            className="mt-1.5 truncate font-mono text-[12px] leading-[18px] text-ink/70 @[22rem]:text-[13px] @[22rem]:leading-5"
            title={locationLine}
          >
            {locationLine}
          </p>
        ) : null}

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
