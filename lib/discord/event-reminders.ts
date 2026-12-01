import { createHash } from "node:crypto";

import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, or, sql } from "drizzle-orm";
import type { REST } from "@discordjs/rest";
import * as Sentry from "@sentry/nextjs";
import { ButtonStyle, ComponentType, Routes, type APIUser } from "discord-api-types/v10";

import { db } from "@/lib/db";
import {
  discordChannels,
  discordGuilds,
  discordReminderDeliveries,
  discordReminderOptOuts,
  hackathonDates,
  hackathons,
} from "@/lib/db/schema";
import { escapeDiscordMarkdown, REMINDER_REACTIONS, type ReminderKind } from "@/lib/discord/channel-intro";
import { discordRest, isRateLimitError } from "@/lib/discord/rest";
import { formatDateRange } from "@/lib/hackathons/card-format";
import { env } from "@/lib/env";

/*
 * Reminder DMs for hackers who reacted on a channel's pinned intro:
 *   ❤️ applications opened, 1️⃣ a day before it starts, 2️⃣ a week before.
 *
 * The bot has no gateway connection, so it never hears reactions as they
 * happen. Instead the daily cron starts a worker that reads who reacted on
 * each upcoming event's pin and DMs whoever is due, a small chunk every five
 * minutes (sendReminderChunk). The reactions are the subscription list:
 * removing one is all it takes to stop. Each DM also has buttons to stop
 * reminders for that event, or all of them.
 */

const HOUR = 60 * 60 * 1000;
/* The cron runs once a day at a loosely kept time, so each window reaches a
   few hours past its nominal day; the delivery log keeps a reminder that two
   runs both see from being sent twice. */
export const DAY_REMINDER_WINDOW_MS = 30 * HOUR;
export const WEEK_REMINDER_WINDOW_MS = 7 * 24 * HOUR + 6 * HOUR;

const REMINDER_KINDS = Object.keys(REMINDER_REACTIONS) as ReminderKind[];

export const STOP_EVENT_PREFIX = "er:stop:";
export const STOP_ALL_ID = "er:stopall";
export const RESUME_ALL_ID = "er:resume";

const CANNOT_DM_USER = 50007;
const UNKNOWN_MESSAGE = 10008;

export type ReminderEvent = {
  applicationClosesAt: Date | null;
  applicationOpensAt: Date | null;
  applicationUrl: string | null;
  channelSnowflake: string;
  hackathonId: string;
  messageSnowflake: string;
  name: string;
  slug: string;
  startsAt: Date;
  websiteUrl: string | null;
};

/* Which reminders an event has due right now. */
export function dueReminderKinds(
  event: Pick<ReminderEvent, "applicationClosesAt" | "applicationOpensAt" | "startsAt">,
  now: Date
): ReminderKind[] {
  const untilStart = event.startsAt.getTime() - now.getTime();

  if (untilStart <= 0) {
    return [];
  }

  const kinds: ReminderKind[] = [];

  if (
    event.applicationOpensAt &&
    event.applicationOpensAt <= now &&
    (!event.applicationClosesAt || event.applicationClosesAt > now)
  ) {
    kinds.push("applications");
  }

  if (untilStart <= DAY_REMINDER_WINDOW_MS) {
    kinds.push("day");
  }

  // Past the day window it is no longer "a week before"; whoever also wants
  // the day-before reminder gets that one.
  if (untilStart > DAY_REMINDER_WINDOW_MS && untilStart <= WEEK_REMINDER_WINDOW_MS) {
    kinds.push("week");
  }

  return kinds;
}

/* "Hey! This is your reminder that …", with the stop buttons. One DM covers
   every reminder due for the event, so 1️⃣ and 2️⃣ both due send one. */
export function reminderDirectMessage(event: ReminderEvent, kinds: ReminderKind[], appUrl: string) {
  const name = `**${escapeDiscordMarkdown(event.name)}**`;
  const reasons: string[] = [];

  if (kinds.includes("applications")) {
    reasons.push(`applications for ${name} are open`);
  }

  if (kinds.includes("day") || kinds.includes("week")) {
    // The date as the site and the pin show it: many start times are a bare
    // date stored as midnight UTC, so a Discord timestamp would show the
    // evening before in North America.
    reasons.push(`${name} starts on ${formatDateRange(event.startsAt, null)}`);
  }

  const lines = [`Hey! This is your reminder that ${reasons.join(", and ")}.`];
  const applyUrl = event.applicationUrl ?? event.websiteUrl;

  if (kinds.includes("applications") && applyUrl) {
    lines.push(`Apply: <${applyUrl}>`);
  }

  lines.push(`${appUrl}/hackathons/${event.slug}`);
  lines.push("");
  lines.push(
    `You get this because you reacted in <#${event.channelSnowflake}>. Remove your reaction there, or press a button below, to stop.`
  );

  return {
    allowed_mentions: { parse: [] },
    components: [
      {
        components: [
          {
            custom_id: `${STOP_EVENT_PREFIX}${event.hackathonId}`,
            label: "Stop reminders for this event",
            style: ButtonStyle.Secondary,
            type: ComponentType.Button,
          },
          stopAllButton(),
        ],
        type: ComponentType.ActionRow,
      },
    ],
    content: lines.join("\n").slice(0, 2000),
  };
}

export function stopAllButton() {
  return {
    custom_id: STOP_ALL_ID,
    label: "Stop all HNA reminders",
    style: ButtonStyle.Danger,
    type: ComponentType.Button,
  } as const;
}

function discordErrorCode(error: unknown) {
  return error instanceof Error && "code" in error ? (error as { code?: unknown }).code : undefined;
}

function encodedReaction(kind: ReminderKind) {
  return encodeURIComponent(REMINDER_REACTIONS[kind]);
}

/* The bot adds each reminder reaction under its intro, so hackers only have
   to click one. */
export async function addReminderReactions(rest: REST, channelSnowflake: string, messageSnowflake: string) {
  for (const kind of REMINDER_KINDS) {
    await rest.put(Routes.channelMessageOwnReaction(channelSnowflake, messageSnowflake, encodedReaction(kind)));
  }
}

/* Everyone who reacted with one emoji, bots (including this one) left out. */
export async function listReactors(rest: REST, channelSnowflake: string, messageSnowflake: string, kind: ReminderKind) {
  const ids: string[] = [];
  let after: string | undefined;

  for (;;) {
    const query = new URLSearchParams({ limit: "100" });

    if (after) {
      query.set("after", after);
    }

    const page = (await rest.get(Routes.channelMessageReaction(channelSnowflake, messageSnowflake, encodedReaction(kind)), {
      query,
    })) as APIUser[];

    ids.push(...page.filter((user) => !user.bot).map((user) => user.id));

    if (page.length < 100) {
      return ids;
    }

    after = page[page.length - 1].id;
  }
}

/* Upcoming events whose pin carries the reminder reactions and that could have
   a reminder due: starting within the week window, or taking applications. */
async function reminderEvents(now: Date): Promise<ReminderEvent[]> {
  const rows = await db
    .select({
      applicationClosesAt: hackathonDates.applicationClosesAt,
      applicationOpensAt: hackathonDates.applicationOpensAt,
      applicationUrl: hackathons.applicationUrl,
      channelSnowflake: discordChannels.channelSnowflake,
      hackathonId: hackathons.id,
      messageSnowflake: discordChannels.introMessageSnowflake,
      name: hackathons.name,
      slug: hackathons.slug,
      startsAt: hackathonDates.startsAt,
      websiteUrl: hackathons.websiteUrl,
    })
    .from(discordChannels)
    .innerJoin(hackathons, eq(hackathons.id, discordChannels.introHackathonId))
    .innerJoin(hackathonDates, eq(hackathonDates.hackathonId, hackathons.id))
    .where(
      and(
        isNotNull(discordChannels.introMessageSnowflake),
        isNotNull(hackathons.publishedAt),
        gt(hackathonDates.startsAt, now),
        or(
          lte(hackathonDates.startsAt, new Date(now.getTime() + WEEK_REMINDER_WINDOW_MS)),
          and(
            lte(hackathonDates.applicationOpensAt, now),
            or(isNull(hackathonDates.applicationClosesAt), gt(hackathonDates.applicationClosesAt, now))
          )
        )
      )
    )
    // Soonest first, so a run that runs out of time leaves the ones with slack.
    .orderBy(asc(hackathonDates.startsAt));

  return rows.flatMap((row) => (row.messageSnowflake ? [{ ...row, messageSnowflake: row.messageSnowflake }] : []));
}

/* Marks reminders as already handled without sending anything: used by "Stop
   reminders for this event", and by the backfill for reactions made before
   the pin offered reminders. */
export async function suppressReminders(discordUserIds: string[], hackathonId: string, kinds: ReminderKind[] = REMINDER_KINDS) {
  if (discordUserIds.length === 0) {
    return;
  }

  await db
    .insert(discordReminderDeliveries)
    .values(discordUserIds.flatMap((discordUserId) => kinds.map((kind) => ({ discordUserId, hackathonId, kind }))))
    .onConflictDoNothing();
}

/* Discord nonces are at most 25 characters. */
function reminderNonce(discordUserId: string, hackathonId: string, kinds: ReminderKind[]) {
  return createHash("sha256").update(`${discordUserId}:${hackathonId}:${kinds.join(",")}`).digest("hex").slice(0, 25);
}

/* The worker sends at most CHUNK_SIZE DMs per run, one run every five
   minutes (lib/discord/reminder-worker.ts), so 1,000 reminders go out over
   about two hours instead of in one burst Discord could take for spam. */
export const CHUNK_SIZE = 45;
export const CHUNK_INTERVAL_SECONDS = 5 * 60;
/* How long the bot stops DMing after Discord says it is opening DMs too fast. */
export const BLOCKED_COOLDOWN_SECONDS = 15 * 60;
/* While DMs are blocked, a day-before reminder for an event starting this soon
   is posted once in the event's channel instead, so nobody gets nothing. */
export const CHANNEL_FALLBACK_WINDOW_MS = 6 * HOUR;
/* Stands in for the user id on a channel post's delivery row. Discord ids
   are numbers, so it can never match a hacker. */
const CHANNEL_RECIPIENT = "channel";
/* Taken for the whole gap before the next step, so a step redelivered after
   a crash (the queue retries after 90 s) cannot send a second chunk early. */
const LEASE_MS = CHUNK_INTERVAL_SECONDS * 1000;
const OPENING_DMS_TOO_FAST = 40003;
const URGENCY: Record<ReminderKind, number> = { applications: 2, day: 0, week: 1 };

type PendingReminder = { event: ReminderEvent; kinds: ReminderKind[]; userId: string };

function urgency(kinds: ReminderKind[]) {
  return Math.min(...kinds.map((kind) => URGENCY[kind]));
}

/* Discord pushing back on DMs: a rate limit the client would not wait out,
   or "You are opening direct messages too fast". */
function isBlocked(error: unknown) {
  return isRateLimitError(error) || discordErrorCode(error) === OPENING_DMS_TOO_FAST;
}

/* An outage or timeout rather than an answer: worth trying again in five
   minutes. A 4xx (missing access, unknown user) would fail the same way. */
function isTransient(error: unknown) {
  const status = error instanceof Error && "status" in error ? (error as { status?: unknown }).status : undefined;

  return isRateLimitError(error) || typeof status !== "number" || status >= 500;
}

/* One sender at a time across all workers and deployments. Holding the lease
   past the run is also how the cooldown after a block is kept. */
async function takeReminderLease() {
  const now = new Date();
  const [row] = await db
    .update(discordGuilds)
    .set({ reminderLeaseUntil: new Date(now.getTime() + LEASE_MS) })
    .where(
      and(
        eq(discordGuilds.guildSnowflake, env.DISCORD_GUILD_ID!),
        or(isNull(discordGuilds.reminderLeaseUntil), lt(discordGuilds.reminderLeaseUntil, now))
      )
    )
    .returning({ id: discordGuilds.id });

  return Boolean(row);
}

async function setReminderLease(until: Date | null) {
  await db
    .update(discordGuilds)
    .set({ reminderLeaseUntil: until })
    .where(eq(discordGuilds.guildSnowflake, env.DISCORD_GUILD_ID!));
}

/* Who still waits for which reminders of one event, read fresh every run so
   a removed reaction or a stop button counts within five minutes: everyone
   reacting for a due kind, minus reminders already handled and hackers who
   stopped all. Once the day-before reminder went to the channel, no DM
   repeats it. */
async function pendingReminders(rest: REST, event: ReminderEvent, now: Date): Promise<PendingReminder[]> {
  const kindsByUser = new Map<string, ReminderKind[]>();

  for (const kind of dueReminderKinds(event, now)) {
    for (const userId of await listReactors(rest, event.channelSnowflake, event.messageSnowflake, kind)) {
      kindsByUser.set(userId, [...(kindsByUser.get(userId) ?? []), kind]);
    }
  }

  if (kindsByUser.size === 0) {
    return [];
  }

  const userIds = [...kindsByUser.keys()];
  const [handled, optedOut] = await Promise.all([
    db
      .select({ discordUserId: discordReminderDeliveries.discordUserId, kind: discordReminderDeliveries.kind })
      .from(discordReminderDeliveries)
      .where(
        and(
          eq(discordReminderDeliveries.hackathonId, event.hackathonId),
          inArray(discordReminderDeliveries.discordUserId, [...userIds, CHANNEL_RECIPIENT])
        )
      ),
    db
      .select({ id: discordReminderOptOuts.discordUserId })
      .from(discordReminderOptOuts)
      .where(inArray(discordReminderOptOuts.discordUserId, userIds)),
  ]);
  const done = new Set(handled.map((row) => `${row.discordUserId}:${row.kind}`));
  const stopped = new Set(optedOut.map((row) => row.id));
  const postedInChannel = done.has(`${CHANNEL_RECIPIENT}:day`);

  return userIds.flatMap((userId) => {
    const kinds = kindsByUser
      .get(userId)!
      .filter((kind) => !done.has(`${userId}:${kind}`) && !(kind === "day" && postedInChannel));

    return kinds.length > 0 && !stopped.has(userId) ? [{ event, kinds, userId }] : [];
  });
}

/* The last check before a DM, in one statement: writes the delivery rows only
   if the hacker has not stopped all reminders, and only for kinds nobody
   handled meanwhile (a "stop this event" wins through the unique key).
   Returns the kinds this call won. */
async function claimReminders(discordUserId: string, hackathonId: string, kinds: ReminderKind[]) {
  const result = await db.execute(sql`
    insert into discord_reminder_deliveries (discord_user_id, hackathon_id, kind)
    select ${discordUserId}, ${hackathonId}::uuid, wanted.kind
    from (values ${sql.join(
      kinds.map((kind) => sql`(${kind})`),
      sql`, `
    )}) as wanted(kind)
    where not exists (select 1 from discord_reminder_opt_outs where discord_user_id = ${discordUserId})
    on conflict do nothing
    returning kind`);

  return (result.rows as Array<{ kind: ReminderKind }>).map((row) => row.kind);
}

type SendOutcome = "blocked" | "failed" | "retry" | "sent" | "skipped" | "undeliverable";

/**
 * One reminder DM. The DM channel is opened before anything is logged, so a
 * block there leaves the reminder for the run after the cooldown. Once the
 * message request has left, the log row stays whatever happens: Discord may
 * have created the message even if the request failed, and a missed
 * reminder beats a duplicate. The nonce lets Discord drop the REST client's
 * own retry of a message it already created.
 */
async function sendReminder(rest: REST, { event, kinds, userId }: PendingReminder, appUrl: string): Promise<SendOutcome> {
  let channel: { id: string };

  try {
    channel = (await rest.post(Routes.userChannels(), { body: { recipient_id: userId } })) as { id: string };
  } catch (error) {
    if (isBlocked(error)) {
      return "blocked";
    }

    // Nothing was sent: an outage is tried again in five minutes.
    if (discordErrorCode(error) !== CANNOT_DM_USER && isTransient(error)) {
      return "retry";
    }

    // Logged as handled, so the worker does not try it again every five minutes.
    await claimReminders(userId, event.hackathonId, kinds);

    if (discordErrorCode(error) === CANNOT_DM_USER) {
      return "undeliverable";
    }

    Sentry.captureException(error, { extra: { discordUserId: userId, hackathonId: event.hackathonId } });
    return "failed";
  }

  const claimed = await claimReminders(userId, event.hackathonId, kinds);

  if (claimed.length === 0) {
    return "skipped";
  }

  try {
    await rest.post(Routes.channelMessages(channel.id), {
      body: {
        ...reminderDirectMessage(event, claimed, appUrl),
        enforce_nonce: true,
        nonce: reminderNonce(userId, event.hackathonId, claimed),
      },
    });
    return "sent";
  } catch (error) {
    if (discordErrorCode(error) === CANNOT_DM_USER) {
      return "undeliverable";
    }

    if (isBlocked(error)) {
      return "blocked";
    }

    Sentry.captureException(error, { extra: { discordUserId: userId, hackathonId: event.hackathonId } });
    return "failed";
  }
}

export function channelReminderMessage(event: ReminderEvent, appUrl: string) {
  return [
    `⏰ Reminder for everyone who reacted ${REMINDER_REACTIONS.day}: **${escapeDiscordMarkdown(event.name)}** starts on ${formatDateRange(event.startsAt, null)}.`,
    `${appUrl}/hackathons/${event.slug}`,
  ].join("\n");
}

/* Posted once per event. The delivery row, under the channel's stand-in id,
   is written only after Discord accepts the post, so a refused post (missing
   permission, rate limit) leaves the day-before DMs due. A post that failed
   ambiguously is left unrecorded too: at worst the channel sees it twice,
   which beats nobody getting a reminder. The nonce lets Discord drop a
   repeat within its dedupe window. */
async function postChannelReminder(rest: REST, event: ReminderEvent, appUrl: string) {
  try {
    await rest.post(Routes.channelMessages(event.channelSnowflake), {
      body: {
        allowed_mentions: { parse: [] },
        content: channelReminderMessage(event, appUrl),
        enforce_nonce: true,
        nonce: reminderNonce(CHANNEL_RECIPIENT, event.hackathonId, ["day"]),
      },
    });
  } catch (error) {
    if (!isRateLimitError(error)) {
      Sentry.captureException(error, { extra: { hackathonId: event.hackathonId } });
    }

    return false;
  }

  await suppressReminders([CHANNEL_RECIPIENT], event.hackathonId, ["day"]);

  return true;
}

export type ReminderChunkResult = {
  channelPosts: number;
  failed: number;
  /* Seconds until the worker should run again. */
  retryAfterSeconds: number;
  sent: number;
  status: "blocked" | "busy" | "done" | "more" | "not-configured";
  undeliverable: number;
};

/**
 * One run of the reminder worker: sends the next CHUNK_SIZE reminders, the
 * most urgent first (day before, then week before, then applications open),
 * and says whether more are waiting. When Discord pushes back it stops at
 * once, keeps the lease for BLOCKED_COOLDOWN_SECONDS so no worker DMs during
 * the cooldown, and posts day-before reminders that cannot wait in their
 * events' channels.
 */
export async function sendReminderChunk({
  budgetMs = 40_000,
  chunkSize = CHUNK_SIZE,
  now = new Date(),
}: { budgetMs?: number; chunkSize?: number; now?: Date } = {}): Promise<ReminderChunkResult> {
  const result: ReminderChunkResult = {
    channelPosts: 0,
    failed: 0,
    retryAfterSeconds: CHUNK_INTERVAL_SECONDS,
    sent: 0,
    status: "done",
    undeliverable: 0,
  };
  const rest = discordRest();

  if (!rest) {
    return { ...result, status: "not-configured" };
  }

  const events = (await reminderEvents(now))
    .map((event) => ({ event, rank: urgency(dueReminderKinds(event, now)) }))
    .filter(({ rank }) => Number.isFinite(rank))
    .sort((a, b) => a.rank - b.rank || a.event.startsAt.getTime() - b.event.startsAt.getTime());

  if (events.length === 0) {
    return result;
  }

  if (!(await takeReminderLease())) {
    return { ...result, status: "busy" };
  }

  const deadline = Date.now() + budgetMs;
  // Reading reactions gets half the budget, so every run leaves time to send.
  const scanDeadline = Date.now() + budgetMs / 2;
  const appUrl = env.NEXT_PUBLIC_APP_URL;
  const pending: PendingReminder[] = [];
  let more = false;

  for (const { event, rank } of events) {
    // Every event from here on only has reminders at least this far down
    // the order, so the chunk is final once it is full of ones no later.
    if (pending.filter(({ kinds }) => urgency(kinds) <= rank).length >= chunkSize || Date.now() > scanDeadline) {
      more = true;
      break;
    }

    try {
      pending.push(...(await pendingReminders(rest, event, now)));
    } catch (error) {
      result.failed += 1;

      if (discordErrorCode(error) === UNKNOWN_MESSAGE) {
        // The pin was deleted by hand: nothing left to read reactions from.
        await db
          .update(discordChannels)
          .set({ introHackathonId: null, introMessageSnowflake: null })
          .where(eq(discordChannels.introMessageSnowflake, event.messageSnowflake));
      } else {
        // An outage must not end the day's run while reminders are due.
        more ||= isTransient(error);

        if (!isRateLimitError(error)) {
          Sentry.captureException(error, { extra: { hackathonId: event.hackathonId } });
        }
      }
    }
  }

  pending.sort((a, b) => urgency(a.kinds) - urgency(b.kinds));
  more ||= pending.length > chunkSize;

  const retrying: PendingReminder[] = [];

  for (const [index, reminder] of pending.slice(0, chunkSize).entries()) {
    if (Date.now() > deadline) {
      more = true;
      break;
    }

    const outcome = await sendReminder(rest, reminder, appUrl);

    if (outcome === "blocked") {
      // The cooldown first, so it holds even if this run dies below.
      await setReminderLease(new Date(Date.now() + BLOCKED_COOLDOWN_SECONDS * 1000));

      // Only events with day-before reminders still outstanding.
      const soon = new Set(
        [...retrying, ...pending.slice(index)]
          .filter(({ event, kinds }) => kinds.includes("day") && event.startsAt.getTime() - now.getTime() <= CHANNEL_FALLBACK_WINDOW_MS)
          .map(({ event }) => event)
      );

      for (const event of soon) {
        result.channelPosts += Number(await postChannelReminder(rest, event, appUrl));
      }

      return { ...result, retryAfterSeconds: BLOCKED_COOLDOWN_SECONDS, status: "blocked" };
    }

    if (outcome === "retry") {
      result.failed += 1;
      more = true;
      retrying.push(reminder);
    } else if (outcome === "sent" || outcome === "failed" || outcome === "undeliverable") {
      result[outcome] += 1;
    }
  }

  // With more to send, the lease taken at the start keeps the five-minute gap.
  // On an error it is left to run out too: DMs may already have gone out.
  if (!more) {
    await setReminderLease(null);
  }

  return { ...result, status: more ? "more" : "done" };
}

/* "Stop reminders for this event": logs every kind as handled, then (after
   replying) removes the hacker's reactions so the pin shows they are off.
   The log alone stops the DMs, so a failed removal changes nothing. */
export async function stopEventReminders(discordUserId: string, hackathonId: string) {
  await suppressReminders([discordUserId], hackathonId);

  const [pin] = await db
    .select({ channelSnowflake: discordChannels.channelSnowflake, messageSnowflake: discordChannels.introMessageSnowflake })
    .from(discordChannels)
    .where(eq(discordChannels.introHackathonId, hackathonId))
    .limit(1);

  return pin?.messageSnowflake ? { channelSnowflake: pin.channelSnowflake, messageSnowflake: pin.messageSnowflake } : null;
}

export async function removeUserReminderReactions(
  rest: REST,
  pin: { channelSnowflake: string; messageSnowflake: string },
  discordUserId: string
) {
  for (const kind of REMINDER_KINDS) {
    await rest.delete(
      Routes.channelMessageUserReaction(pin.channelSnowflake, pin.messageSnowflake, encodedReaction(kind), discordUserId)
    );
  }
}

export async function setReminderOptOut(discordUserId: string, optedOut: boolean) {
  if (optedOut) {
    await db.insert(discordReminderOptOuts).values({ discordUserId }).onConflictDoNothing();
  } else {
    await db.delete(discordReminderOptOuts).where(eq(discordReminderOptOuts.discordUserId, discordUserId));
  }
}
