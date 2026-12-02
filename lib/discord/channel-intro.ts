import { formatDateRange, formatLocationParts } from "@/lib/hackathons/card-format";

/* The message the bot posts and pins as the first message in a new hackathon
   channel:

     Halifax Family Hackathon with CurioSeed
     Nov 28, 2026
     Halifax, Nova Scotia, Canada
     Website: <https://luma.com/81gujx6h>

     A family-friendly hackathon where…
     track it at https://hna.dev/hackathons?open=halifax-family-hackathon-with-curioseed

     React for a DM reminder from HNA Sync:
     ❤️ when applications open
     1️⃣ a day before it starts
     2️⃣ a week before it starts
     Remove your reaction anytime to stop.

   The bot posts it with Discord's suppress-embeds flag (lib/discord/sync.ts),
   so no link turns into a preview card. The website also sits in <>, which
   keeps it from unfurling even if the flag is ever dropped.

   The hna.dev link opens the catalog with the hackathon's side panel on top
   (components/hackathon-catalog.tsx reads ?open=), not the full detail page. */

export type ChannelIntroInput = {
  appUrl: string;
  applicationUrl: string | null;
  city: string | null;
  country: string | null;
  endsAt: Date | null;
  format: string;
  name: string;
  region: string | null;
  shortDescription: string | null;
  slug: string;
  startsAt: Date | null;
  venue: string | null;
  websiteUrl: string | null;
};

/* The reactions the bot adds under its intro, so hackers only have to click
   one. The daily reminder check reads who else reacted with each
   (lib/discord/event-reminders.ts). */
export const REMINDER_REACTIONS = {
  applications: "\u2764\uFE0F",
  day: "1\uFE0F\u20E3",
  week: "2\uFE0F\u20E3",
} as const;

export type ReminderKind = keyof typeof REMINDER_REACTIONS;

/* Its first line marks an intro that already has it (scripts/discord/add-reminder-reactions.ts). */
export const REMINDER_SECTION = [
  "React for a DM reminder from HNA Sync:",
  `${REMINDER_REACTIONS.applications} when applications open`,
  `${REMINDER_REACTIONS.day} a day before it starts`,
  `${REMINDER_REACTIONS.week} a week before it starts`,
  "Remove your reaction anytime to stop.",
].join("\n");

/* Appends the reminder section, cutting the text above it if the whole
   message would pass Discord's limit. */
export function withReminderSection(content: string) {
  const head = content.slice(0, DISCORD_MESSAGE_MAX_LENGTH - REMINDER_SECTION.length - 2);

  return `${head}\n\n${REMINDER_SECTION}`;
}

const BLURB_MAX_LENGTH = 300;
const DISCORD_MESSAGE_MAX_LENGTH = 2000;

/* Names and blurbs come from organizers and scraped feeds, so a stray "_" or
   "*" would otherwise italicize half the message. */
export function escapeDiscordMarkdown(text: string) {
  return text.replace(/[\\*_~`|]/g, "\\$&").replace(/^([#>-])/gm, "\\$1");
}

/* One paragraph, cut at a word boundary so the pin stays a quick read. */
export function channelIntroBlurb(shortDescription: string | null) {
  const blurb = shortDescription?.replace(/\s+/g, " ").trim();

  if (!blurb) {
    return null;
  }

  if (blurb.length <= BLURB_MAX_LENGTH) {
    return blurb;
  }

  const cut = blurb.slice(0, BLURB_MAX_LENGTH - 1);
  const lastSpace = cut.lastIndexOf(" ");

  return `${(lastSpace > BLURB_MAX_LENGTH / 2 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

export function channelIntroLocation(input: Pick<ChannelIntroInput, "city" | "country" | "format" | "region" | "venue">) {
  const { country, locality } = formatLocationParts(input);

  return [locality, country].filter(Boolean).join(", ") || "Location TBA";
}

export function channelIntroMessage(input: ChannelIntroInput) {
  const website = input.websiteUrl ?? input.applicationUrl;
  const blurb = channelIntroBlurb(input.shortDescription);

  const lines = [
    escapeDiscordMarkdown(input.name),
    formatDateRange(input.startsAt, input.endsAt),
    escapeDiscordMarkdown(channelIntroLocation(input)),
  ];

  if (website) {
    lines.push(`Website: <${website}>`);
  }

  lines.push("");

  if (blurb) {
    lines.push(escapeDiscordMarkdown(blurb));
  }

  lines.push(`track it at ${input.appUrl}/hackathons?open=${input.slug}`);

  return withReminderSection(lines.join("\n"));
}
