/**
 * Adds the reminder section (❤️ / 1️⃣ / 2️⃣) to the pinned intros posted
 * before reminders existed: for every channel of an upcoming hackathon, edits
 * the bot's newest pin to append the section, adds the three reactions, and
 * records the pin so the daily reminder check reads it.
 *
 * Anyone who already reacted with one of those emoji did it before the pin
 * offered reminders (a ❤️ meant "nice", not "DM me"), so those reactions are
 * logged as handled and never send a DM. Safe to re-run: a pin already
 * recorded is skipped, and the section is never appended twice.
 *
 * Usage: pnpm discord:add-reminder-reactions [--dry-run]
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
config({ quiet: true });

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  // The db client validates env at import time, so import after dotenv runs.
  const { and, eq, gt, isNotNull, isNull, or } = await import("drizzle-orm");
  const { Routes } = await import("discord-api-types/v10");
  const { db } = await import("../../lib/db");
  const { discordChannels, hackathonDates } = await import("../../lib/db/schema");
  const { REMINDER_SECTION, REMINDER_REACTIONS, withReminderSection } = await import("../../lib/discord/channel-intro");
  const { addReminderReactions, listReactors, suppressReminders } = await import("../../lib/discord/event-reminders");
  const { discordRest } = await import("../../lib/discord/rest");
  const { botPinnedMessageIds } = await import("../../lib/discord/sync");

  const rest = discordRest();

  if (!rest) {
    console.error("Set DISCORD_BOT_TOKEN and DISCORD_GUILD_ID first.");
    process.exit(1);
  }

  const channels = await db
    .select({
      channelSnowflake: discordChannels.channelSnowflake,
      hackathonId: discordChannels.hackathonId,
      id: discordChannels.id,
      name: discordChannels.name,
    })
    .from(discordChannels)
    .leftJoin(hackathonDates, eq(hackathonDates.hackathonId, discordChannels.hackathonId))
    .where(
      and(
        isNotNull(discordChannels.hackathonId),
        isNull(discordChannels.introMessageSnowflake),
        or(isNull(hackathonDates.startsAt), gt(hackathonDates.startsAt, new Date()))
      )
    );

  console.log(`${channels.length} channel(s) of upcoming hackathons without a recorded pin.`);
  const sectionMarker = REMINDER_SECTION.split("\n")[0];
  const kinds = Object.keys(REMINDER_REACTIONS) as Array<keyof typeof REMINDER_REACTIONS>;

  for (const channel of channels) {
    const hackathonId = channel.hackathonId!;

    try {
      const [messageId] = await botPinnedMessageIds(rest, channel.channelSnowflake);

      if (!messageId) {
        console.log(`- #${channel.name}: no pin from the bot, skipped`);
        continue;
      }

      const message = (await rest.get(Routes.channelMessage(channel.channelSnowflake, messageId))) as { content: string };
      const needsSection = !message.content.includes(sectionMarker);

      if (dryRun) {
        console.log(`- #${channel.name}: ${needsSection ? "would append the section" : "section already there"}`);
        continue;
      }

      let earlierReactions = 0;

      // Only reactions from before the section was added, and only for their
      // own emoji: a ❤️ from back then does not hold back a later 1️⃣.
      if (needsSection) {
        for (const kind of kinds) {
          const reactors = await listReactors(rest, channel.channelSnowflake, messageId, kind);

          await suppressReminders(reactors, hackathonId, [kind]);
          earlierReactions += reactors.length;
        }

        await rest.patch(Routes.channelMessage(channel.channelSnowflake, messageId), {
          body: { allowed_mentions: { parse: [] }, content: withReminderSection(message.content) },
        });
      }

      await addReminderReactions(rest, channel.channelSnowflake, messageId);
      await db
        .update(discordChannels)
        .set({ introHackathonId: hackathonId, introMessageSnowflake: messageId })
        .where(eq(discordChannels.id, channel.id));
      console.log(`- #${channel.name}: done (${earlierReactions} earlier reaction(s) will not send a DM)`);
    } catch (error) {
      console.error(`- #${channel.name}: failed`, error);
    }
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
