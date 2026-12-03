import { handleCallback, send } from "@vercel/queue";

import { sendReminderChunk } from "@/lib/discord/event-reminders";
import { isSignedQueueMessage, signQueueMessage } from "@/lib/security/queue-signature";

const REMINDERS_TOPIC = "discord-reminders";
/* A day of five-minute runs. Only a safety stop: a run with nothing left
   ends the chain long before this. */
const MAX_STEPS = 288;

type ReminderRunMessage = { day: string; step: number };

/* Each step is its own message with its own key, so a repeated publish (a
   retried cron, a redelivered step) never starts a second chain. */
async function publishStep(message: ReminderRunMessage, delaySeconds: number) {
  await send(REMINDERS_TOPIC, signQueueMessage(REMINDERS_TOPIC, message), {
    delaySeconds,
    idempotencyKey: `reminders:${message.day}:${message.step}`,
  });
}

/** The daily cron: starts the day's reminder run. Throws if it cannot be queued. */
export async function startReminderRun(now = new Date()) {
  if (process.env.VERCEL === "1") {
    await publishStep({ day: now.toISOString().slice(0, 10), step: 0 }, 0);

    return { queued: true as const };
  }

  // Local development has no queue: one chunk, right away.
  return { chunk: await sendReminderChunk(), queued: false as const };
}

function isReminderRunMessage(message: unknown): message is ReminderRunMessage {
  return (
    isSignedQueueMessage(REMINDERS_TOPIC, message) &&
    typeof message.day === "string" &&
    Number.isInteger(message.step) &&
    Number(message.step) >= 0
  );
}

export const consumeReminderRuns = handleCallback<unknown>(
  async (message, metadata) => {
    if (metadata.topicName !== REMINDERS_TOPIC) return;

    // Unsigned or tampered: not sent by this app (see queue-signature.ts). Dropped, not retried.
    if (!isReminderRunMessage(message)) {
      console.warn("Dropped an unsigned Discord reminder queue message.");
      return;
    }

    const result = await sendReminderChunk();

    if (result.status === "done" || result.status === "not-configured" || message.step + 1 >= MAX_STEPS) {
      return;
    }

    // Queued before this message is acknowledged: if this fails, the queue
    // retries this step, which re-reads who is still waiting and sends no
    // reminder twice.
    await publishStep({ day: message.day, step: message.step + 1 }, result.retryAfterSeconds);
  },
  { visibilityTimeoutSeconds: 90 }
);
