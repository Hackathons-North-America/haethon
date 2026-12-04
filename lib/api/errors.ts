import * as Sentry from "@sentry/nextjs";
import { DrizzleQueryError } from "drizzle-orm";

/* Route handlers pass service errors through to the client, because most are
   written to be read ("A hackathon with this slug already exists."). Database
   errors are the exception: drizzle's message is `Failed query: <SQL>
   params: <values>`, so echoing it would hand out the schema and the bound
   values. Those are reported to Sentry and replaced with the route's own
   fallback message. */

function isDatabaseError(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 5; depth += 1) {
    // The message check is a backstop in case a second copy of drizzle is
    // ever loaded and instanceof misses.
    if (current instanceof DrizzleQueryError || (current instanceof Error && current.message.startsWith("Failed query:"))) {
      return true;
    }

    if (current instanceof Error && current.name === "NeonDbError") {
      return true;
    }

    current = current instanceof Error ? current.cause : undefined;
  }

  return false;
}

/** A message safe to send to the client for an error a route caught. */
export function publicErrorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error)) {
    return fallback;
  }

  if (isDatabaseError(error)) {
    Sentry.captureException(error);
    console.error(fallback, { error });

    return fallback;
  }

  return error.message;
}
