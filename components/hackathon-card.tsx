"use client";

import { useState, type CSSProperties, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import Image from "next/image";
import { ArrowUpRight, Check } from "lucide-react";

import { DiscordGlyph } from "@/components/discord-glyph";
import { HackathonVoteControl } from "@/components/hackathon-vote-control";
import { IntentPrefetchLink } from "@/components/intent-prefetch-link";
import type { TrackableStatus } from "@/components/hackathon-status-tracker";
import { useHackathonPanelOpen } from "@/components/hackathon-panel-open";
import { trackEvent, type HackathonCardAction } from "@/lib/analytics/events";
import { coverImageAttributes } from "@/lib/hackathons/cover-image";
import { hackathonLogoSrc } from "@/lib/hackathons/logo-hosts";
import type { HackathonSourceBadge } from "@/lib/hackathons/source-badges";
import { useTrackStatus } from "@/lib/hackathons/use-track-status";
import { isVotingClosed, type VoteValue } from "@/lib/hackathons/vote-state";
import { STREAK_NOISE_URI, streakBloom } from "@/lib/streak-wash";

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

/* The per-card color wash (getCardStreak below) is switched off for now: cards
   render on plain paper, and the hover spotlight falls back to the shared pine
   accent from .card-spotlight. The palette, noise and streak code stay intact
   so flipping this back to true restores the wash, grain and seeded accent. */
const SHOW_CARD_STREAK = false;

/* Pale tints for the body's airbrushed streak (red, orange, yellow, green,
   blue). Each card draws one at random, seeded so the pick is stable. They
   stay pale so the wash reads as background against the beige paper. */
const STREAK_RGB_PALETTE = [
  "248 113 113",
  "251 146 60",
  "250 204 21",
  "74 222 128",
  "96 165 250",
] as const;

/* Moves the invisible spotlight circle with the pointer. Coordinates are set
   per element (the card's outline, and each inner rule under the cover,
   between the columns and above the footer) because each paints its
   radial-gradient in its own box. Writes CSS variables
   directly so mouse movement never re-renders React. Touch has no hover, so it is skipped. */
function trackCardSpotlight(event: PointerEvent<HTMLElement>) {
  if (event.pointerType === "touch") {
    return;
  }

  const card = event.currentTarget;
  const targets = [card, ...card.querySelectorAll<HTMLElement>("[data-card-rule]")];

  for (const target of targets) {
    /* The rect is in screen pixels, which the hover scale enlarges; the
       gradient paints in the element's own unscaled box, so convert back. */
    const rect = target.getBoundingClientRect();
    const scaleX = rect.width / (target.offsetWidth || rect.width) || 1;
    const scaleY = rect.height / (target.offsetHeight || rect.height) || 1;
    target.style.setProperty("--spot-x", `${(event.clientX - rect.left) / scaleX}px`);
    target.style.setProperty("--spot-y", `${(event.clientY - rect.top) / scaleY}px`);
  }
}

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

/* Tiny LCG so a card's streak can be \"random\" yet deterministic: seeding off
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

/* The tinted wash, grain mask and hover accent for one card. Each card uses a
   broad, off-canvas circular bloom whose seeded position, proportions and
   color vary between cards while remaining stable between renders. */
function getCardStreak(name: string) {
  const random = seededRandom(nameSeed(name));
  const entersFromLeft = random() < 0.72;
  const centerX = Math.round(
    entersFromLeft ? -18 + random() * 24 : 94 + random() * 24
  );
  const centerY = Math.round(14 + random() * 72);
  const radiusX = Math.round(48 + random() * 16);
  const radiusY = Math.round(56 + random() * 30);
  const shoulderRadiusX = radiusX + Math.round(2 + random() * 4);
  const shoulderRadiusY = radiusY + Math.round(2 + random() * 5);
  /* Drawn last so adding the color left every card's existing shape as is. */
  const rgb = STREAK_RGB_PALETTE[Math.floor(random() * STREAK_RGB_PALETTE.length)];

  return {
    /* Hover color for the card's lines: the cursor spotlight lights the
       outline and inner divider lines near the pointer in the streak's tint. */
    accentStyle: { "--card-accent": `rgb(${rgb})` } as CSSProperties,
    ...streakBloom(
      { centerX, centerY, radiusX, radiusY, shoulderRadiusX, shoulderRadiusY },
      rgb
    ),
  };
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

const cardStatusStackClassName = "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1";

const cardLabelClassName =
  "font-mono text-[10px] font-medium uppercase tracking-[0.12em] @[26rem]:text-[11px]";

const cardStatusClassName =
  `inline-flex min-h-5 w-max items-center gap-0.5 text-left leading-4 @[26rem]:gap-1 ${cardLabelClassName}`;

/* Selecting a stage tracks the hackathon. Selecting the same stage again removes it. */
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
          <span className={`${cardStatusClassName} text-ink/55`} key={stage.value}>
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
            className={`${cardStatusClassName} group/action relative z-20 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine ${
              active ? "text-ink" : "text-ink/55 hover:text-ink"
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
            <span className="relative -mb-1 pb-1">
              {stage.label}
              <CardActionUnderline />
            </span>
            {active ? <Check aria-hidden="true" className="size-2.5 shrink-0 @[26rem]:size-3" strokeWidth={3} /> : null}
          </button>
        );
      })}
    </div>
  );
}

/* Keep date-only metadata stable across server and browser timezones. Short
   month names so a cross-month range ("Nov 29 to Dec 6 · Sunday") fits on
   one line of a four-column card. */
function cardDateLabel(hackathon: HackathonCardData) {
  const start = hackathon.startsAt ? new Date(hackathon.startsAt) : null;
  const end = hackathon.endsAt ? new Date(hackathon.endsAt) : null;

  if (!start || Number.isNaN(start.getTime())) {
    return hackathon.date;
  }

  const sameYear = !end || start.getUTCFullYear() === end.getUTCFullYear();
  const formatDay = (date: Date) => date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    ...(!sameYear ? { year: "numeric" as const } : {}),
  });
  let range = formatDay(start);

  if (end && !Number.isNaN(end.getTime()) && end.getTime() > start.getTime()) {
    const sameMonth = sameYear && start.getUTCMonth() === end.getUTCMonth();
    const sameDay = sameMonth && start.getUTCDate() === end.getUTCDate();
    if (!sameDay) {
      range += ` to ${sameMonth ? end.getUTCDate() : formatDay(end)}`;
    }
  }

  const weekday = start.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  return `${range} · ${weekday}`;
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

   Covers show in black and white, applied here by the browser (CSS
   `grayscale`) rather than baked into the uploaded files: the filter runs on
   the GPU, so a full grid turns gray within a frame, and the same file can
   show in color wherever it isn't on a card (or behind a future toggle).
   It covers the original too, so a card without thumbnails matches. */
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
      className="absolute inset-0 size-full object-cover grayscale"
      decoding="async"
      loading="lazy"
      onError={cover.srcSet ? () => setUseOriginal(true) : undefined}
      sizes={cover.sizes}
      srcSet={cover.srcSet}
      src={cover.src}
    />
  );
}

/* The underline animates on hover and stays visible for the selected stage. */
function CardActionUnderline() {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] origin-left scale-x-0 bg-moss transition-transform! duration-300! ease-out! group-hover/action:scale-x-100 group-aria-pressed/action:scale-x-100 motion-reduce:transition-none!"
    />
  );
}

/* Just the arrow at rest. On hover/focus the "More info" label slides out
   leftward from behind the arrow: the label's grid column animates 0fr -> 1fr
   while the text eases in from the right. The link sits at the right end of
   the footer, so the arrow stays put and the row grows to its left. */
const cardFooterLinkClassName =
  `group/more relative z-20 inline-flex min-h-8 items-center rounded-full text-ink/70 transition-colors hover:text-pine focus-visible:text-pine focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine ${cardLabelClassName}`;

/* Route to our detail page, on the right of the footer under the rule. Inside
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
   at z-[1], under the status buttons and footer (z-20), which stay clickable
   on their own. Opens the organizer's site in a new tab so the user keeps
   their place in the results; listings with no site fall back to our detail
   page. Preview cards never navigate. */
function CardStretchedLink({ hackathon, preview }: { hackathon: HackathonCardData; preview: boolean }) {
  const panelOpen = useHackathonPanelOpen();

  if (preview) {
    return null;
  }

  const className =
    "absolute inset-0 z-[1] rounded-[7px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-pine";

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

/* The footer's ▲ score ▼. Only rendered when the card was loaded with vote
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
  hideCover = false,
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
  /* The catalog's Simple view: no cover band at all, picture or wash, so the
     card starts at the date/name grid. */
  hideCover?: boolean;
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

  const dateLabel = cardDateLabel(hackathon);
  const countryDisplay = hackathon.country ? getCountryDisplay(hackathon.country) : null;
  const locationLine = [countryDisplay?.label, hackathon.location].filter(Boolean).join(", ");
  const streak = SHOW_CARD_STREAK ? getCardStreak(hackathon.name) : null;
  /* A cover with no image gets a seeded two-bloom wash instead, whatever
     SHOW_CARD_STREAK says: it stands in for the missing picture. */
  const coverStreak = hideCover || hackathon.image ? null : getCoverWash(hackathon.name);
  const handleTrackedClick =
    analytics && !preview ? (event: MouseEvent<HTMLElement>) => trackCardClick(event, hackathon, analytics) : undefined;

  return (
    <article
      onAuxClickCapture={handleTrackedClick}
      onClickCapture={handleTrackedClick}
      className={`card-spotlight group @container relative flex w-full max-w-[56rem] min-w-0 flex-col overflow-hidden rounded-lg ${
        /* Past editions read as faded — dimmed just enough to signal "already
           happened" without hurting text legibility. Hover restores full
           strength so the card is still easy to inspect. */
        hackathon.isPast ? "opacity-70 hover:opacity-100 focus-within:opacity-100" : ""
      }`}
      onPointerMove={trackCardSpotlight}
      style={streak?.accentStyle}
    >
      <CardStretchedLink hackathon={hackathon} preview={preview} />

      {/* The cover rounds only its top corners, with no outline of its own.
          7px is the card's 8px radius less its 1px border, so the top corners
          follow the card's inner edge exactly. The bottom corners stay square
          so the cover meets the divider beneath it flush. */}
      {hideCover ? null : (
        <div
          className={`relative shrink-0 overflow-hidden rounded-t-[7px] ${
            /* Square, the shape of the thumbnails and of most organizer
               covers. The pipeline board's compact cards keep a short band so
               a column of them stays scannable. */
            compact ? "aspect-[5/2]" : "aspect-square"
          }`}
        >
          {hackathon.image ? (
            <CardCoverImage hackathon={hackathon} />
          ) : coverStreak ? (
            /* No image: a brown-to-color gradient and its grain fill the
               cover, with the full name set as a title in the top-left corner.
               The name is aria-hidden because the card's h2 already says it. */
            <span
              aria-hidden="true"
              className="relative block size-full bg-paper"
              style={{ backgroundImage: coverStreak.wash }}
            >
              <span
                className="pointer-events-none absolute inset-0 opacity-70 mix-blend-overlay"
                style={{
                  backgroundImage: STREAK_NOISE_URI,
                  maskImage: coverStreak.mask,
                  WebkitMaskImage: coverStreak.mask,
                }}
              />
              <span
                className={`absolute left-4 top-4 max-w-[80%] text-left text-[1.6rem] font-semibold leading-[1.05] tracking-[-0.045em] text-[#f3ece1] @[26rem]:left-5 @[26rem]:top-5 @[26rem]:text-[2rem] ${
                  compact ? "line-clamp-2" : "line-clamp-3"
                }`}
              >
                {hackathon.name}
              </span>
            </span>
          ) : null}
        </div>
      )}

      {/* The tinted wash (when SHOW_CARD_STREAK is on) is the body's own
          background so it paints under the text; only the grain rides above
          as an overlay. The body's top rule is the line under the cover, drawn here rather than on the
          cover so it spans the card's full width. A
          shade darker than the card's other lines so it reads as the main
          divide. Like every inner line it is a spotlight rule laid over a
          transparent border, so layout keeps the border's 1px. With the cover
          hidden there is nothing to divide, so the rule goes too and the
          card's own outline is the top edge. */}
      <div
        className={`relative flex min-w-0 flex-1 flex-col ${
          hideCover ? "" : "border-t border-transparent"
        }`}
        style={streak ? { backgroundImage: streak.wash } : undefined}
      >
        {streak ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-70 mix-blend-overlay"
            style={{
              backgroundImage: STREAK_NOISE_URI,
              maskImage: streak.mask,
              WebkitMaskImage: streak.mask,
            }}
          />
        ) : null}
        {hideCover ? null : (
          <span
            aria-hidden="true"
            className="card-spotlight-rule pointer-events-none absolute inset-x-0 -top-px h-px"
            data-card-rule="strong"
          />
        )}
        <div
          className={`flex min-w-0 flex-1 flex-col px-5 pb-4 pt-9 @[26rem]:px-7 @[26rem]:pt-10.5 ${
            compact ? "min-h-48" : "min-h-72"
          }`}
        >
          {hackathon.isPast ? (
            <span className="mb-2.5 block font-mono text-[10px] uppercase tracking-[0.12em] text-ink/45">
              Past edition
            </span>
          ) : null}
          <h2 className="line-clamp-2 text-[1.6rem] font-medium leading-[1.05] tracking-[-0.045em] text-ink @[26rem]:text-[1.9rem]">
            {hackathon.name}
          </h2>

          <div className="mt-2 font-sans text-[19.5px] font-normal leading-[28.5px] text-ink/60">
            {locationLine ? (
              <p className="truncate" title={locationLine}>{locationLine}</p>
            ) : null}
            <p className="truncate" title={dateLabel}>{dateLabel}</p>
          </div>

          {/* The footer takes the leftover height, keeping its rule aligned
              across each row of cards. */}
          {hackathon.descriptionPending ? (
            /* Three of the blurb's four lines, at its line height, so the card
               barely moves when the text lands. */
            <div aria-hidden="true" className="mb-5 mt-3 space-y-[7px] py-[3.5px]">
              {["w-full", "w-11/12", "w-3/5"].map((width) => (
                <div className={`${width} h-3 rounded-sm bg-ink/[0.06] motion-safe:animate-pulse`} key={width} />
              ))}
            </div>
          ) : (
            <p className="mb-5 mt-3 line-clamp-4 text-[13px] leading-[19px] text-ink/70">
              {cardDescription(hackathon)}
            </p>
          )}

          {/* Ruled footer: votes and the Interested / Applied / Attending
              stages on the left; More info (and the board's remove button,
              when present) on the right. The left group wraps the stages
              under the votes on narrow cards. The rule is its own element so the cursor
              spotlight can light the stretch under the pointer. `min-h-8`
              matches the link's and the remove button's own height, so every
              card's footer is one height whether or not either exists and a
              row of cards still lines up. */}
          <div className="relative z-20 mt-auto pt-4">
            <span
              aria-hidden="true"
              className="card-spotlight-rule pointer-events-none absolute inset-x-0 top-0 h-px"
              data-card-rule
            />
            <div className="flex min-h-8 items-center justify-end gap-3">
              <div className="mr-auto flex min-w-0 flex-wrap items-center gap-x-5 gap-y-2">
                <CardVotes hackathon={hackathon} preview={preview} />
                <CardStatusStack
                  hackathonId={hackathon.id}
                  hackathonName={hackathon.name}
                  initialStatus={hackathon.trackedStatus}
                  preview={preview}
                />
              </div>
              <CardMoreInfoLink hackathon={hackathon} preview={preview} />
              {cornerAction ? <div className="shrink-0">{cornerAction}</div> : null}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
