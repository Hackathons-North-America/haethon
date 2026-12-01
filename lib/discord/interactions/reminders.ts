/* The buttons on reminder DMs (lib/discord/event-reminders.ts). They arrive
   from a DM, so there is no guild or member: the clicker is interaction.user.
   Each click rewrites the DM in place to say what changed. */
import * as Sentry from "@sentry/nextjs";
import {
  ButtonStyle,
  ComponentType,
  InteractionResponseType,
  type APIMessageComponentInteraction,
} from "discord-api-types/v10";

import {
  removeUserReminderReactions,
  RESUME_ALL_ID,
  setReminderOptOut,
  STOP_ALL_ID,
  STOP_EVENT_PREFIX,
  stopAllButton,
  stopEventReminders,
} from "@/lib/discord/event-reminders";
import { ephemeral, interactionUser, type InteractionOutcome } from "@/lib/discord/interactions/respond";
import { discordRest } from "@/lib/discord/rest";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function updatedDirectMessage(interaction: APIMessageComponentInteraction, note: string, button: object): InteractionOutcome {
  return {
    response: {
      data: {
        allowed_mentions: { parse: [] },
        components: [{ components: [button], type: ComponentType.ActionRow }],
        content: `${interaction.message.content}\n\n${note}`.slice(-2000),
      },
      type: InteractionResponseType.UpdateMessage,
    },
  } as InteractionOutcome;
}

export async function handleReminderButton(interaction: APIMessageComponentInteraction): Promise<InteractionOutcome> {
  const id = interaction.data.custom_id;
  const userId = interactionUser(interaction).id;

  if (userId === "unknown") {
    return ephemeral("That didn't work. Try again.");
  }

  if (id === STOP_ALL_ID) {
    await setReminderOptOut(userId, true);

    return updatedDirectMessage(interaction, "🔕 Done. You won't get any more HNA reminder DMs.", {
      custom_id: RESUME_ALL_ID,
      label: "Turn reminders back on",
      style: ButtonStyle.Secondary,
      type: ComponentType.Button,
    });
  }

  if (id === RESUME_ALL_ID) {
    await setReminderOptOut(userId, false);

    return updatedDirectMessage(interaction, "🔔 Reminders are back on for the events you've reacted to.", stopAllButton());
  }

  const hackathonId = id.slice(STOP_EVENT_PREFIX.length);

  if (!id.startsWith(STOP_EVENT_PREFIX) || !UUID.test(hackathonId)) {
    return ephemeral("That's out of date.");
  }

  const pin = await stopEventReminders(userId, hackathonId);
  const outcome = updatedDirectMessage(interaction, "🔕 Done. You won't get any more reminders for this event.", stopAllButton());

  // Takes the reactions off the pin too, so it shows they are off. The DMs
  // are already stopped, so a failure here (e.g. a missing Manage Messages
  // permission) is only reported.
  outcome.after = async () => {
    const rest = discordRest();

    if (!pin || !rest) {
      return;
    }

    try {
      await removeUserReminderReactions(rest, pin, userId);
    } catch (error) {
      Sentry.captureException(error, { extra: { hackathonId } });
    }
  };

  return outcome;
}
