import { createHmac, timingSafeEqual } from "node:crypto";

/* The queue worker routes (/api/discord/*-worker) are public URLs, and the
   @vercel/queue SDK runs the handler on the payload in a "binary mode"
   request's body before it checks anything with the queue service. So a
   forged POST could run a worker (and start a reminder chain) on its own
   payload. Every message this app sends carries an HMAC of its topic and
   fields, and the workers drop anything that doesn't verify. The key is
   derived from CRON_SECRET, which every deployment already has. */

const SIGNATURE_FIELD = "sig";

type QueuePayload = Record<string, string | number | boolean>;

function signingKey() {
  const secret = process.env.CRON_SECRET;

  if (!secret) {
    throw new Error("CRON_SECRET is not configured, so queue messages cannot be signed.");
  }

  return createHmac("sha256", secret).update("haethon-queue-message:v1").digest();
}

/* Sorted keys, so the signature doesn't depend on property order. */
function canonical(topic: string, payload: QueuePayload) {
  const fields = Object.keys(payload)
    .filter((key) => key !== SIGNATURE_FIELD)
    .sort()
    .map((key) => [key, payload[key]]);

  return JSON.stringify([topic, fields]);
}

function signature(topic: string, payload: QueuePayload) {
  return createHmac("sha256", signingKey()).update(canonical(topic, payload)).digest("hex");
}

/** The payload with its signature attached, ready for `send`. */
export function signQueueMessage<T extends QueuePayload>(topic: string, payload: T): T & { sig: string } {
  return { ...payload, [SIGNATURE_FIELD]: signature(topic, payload) } as T & { sig: string };
}

/** Whether a received message was signed by this app for this topic. */
export function isSignedQueueMessage(topic: string, message: unknown): message is QueuePayload & { sig: string } {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return false;
  }

  const payload = message as Record<string, unknown>;
  const given = payload[SIGNATURE_FIELD];

  if (typeof given !== "string") {
    return false;
  }

  for (const value of Object.values(payload)) {
    if (!["string", "number", "boolean"].includes(typeof value)) {
      return false;
    }
  }

  const expected = Buffer.from(signature(topic, payload as QueuePayload));
  const received = Buffer.from(given);

  return received.length === expected.length && timingSafeEqual(received, expected);
}
