import { createHmac, timingSafeEqual } from "node:crypto";

/* Defense in depth for the queue workers (/api/discord/*-worker). Vercel
   documents queue/v2beta consumers as private (only its queue infrastructure
   can invoke them), but the @vercel/queue SDK runs the handler on a "binary
   mode" request's body before it checks anything with the queue service, so
   if a worker were ever reachable, a forged POST could run it (and start a
   reminder chain) on its own payload. Every message this app sends carries an
   HMAC of its topic and fields, and the workers drop anything that doesn't
   verify. The key is derived from CRON_SECRET, which every deployment has. */

const SIGNATURE_FIELD = "sig";
const SIGNED_AT_FIELD = "signedAt";

/* Older than this, a message is refused even with a valid signature, so a
   captured body can't be replayed later. Well past the queue's 24-hour
   message retention plus the longest send delay, so a legitimate retry or
   redelivery always fits. */
const MAX_MESSAGE_AGE_MS = 2 * 24 * 60 * 60 * 1000;
/* Clock skew allowed between the sending and receiving instance. */
const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;

type QueuePayload = Record<string, string | number | boolean>;
type SignedQueuePayload<T extends QueuePayload> = Omit<T, "signedAt" | "sig"> & { signedAt: number; sig: string };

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

/** The payload with its signing time and signature attached, ready for `send`. */
export function signQueueMessage<T extends QueuePayload>(
  topic: string,
  payload: T,
  now = Date.now()
): SignedQueuePayload<T> {
  const signed = { ...payload, [SIGNED_AT_FIELD]: now };

  return { ...signed, [SIGNATURE_FIELD]: signature(topic, signed) } as SignedQueuePayload<T>;
}

/** Whether a received message was signed by this app for this topic, recently enough to act on. */
export function isSignedQueueMessage(
  topic: string,
  message: unknown,
  now = Date.now()
): message is QueuePayload & { signedAt: number; sig: string } {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return false;
  }

  const payload = message as Record<string, unknown>;
  const given = payload[SIGNATURE_FIELD];
  const signedAt = payload[SIGNED_AT_FIELD];

  if (typeof given !== "string" || typeof signedAt !== "number" || !Number.isFinite(signedAt)) {
    return false;
  }

  // No key, nothing can verify: drop the message rather than throw (a throw
  // would make the queue retry it). Sending still throws, so producers fail loud.
  if (!process.env.CRON_SECRET) {
    return false;
  }

  if (now - signedAt > MAX_MESSAGE_AGE_MS || signedAt - now > MAX_CLOCK_SKEW_MS) {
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
