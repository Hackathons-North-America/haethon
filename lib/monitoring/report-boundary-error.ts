/* Reports an error caught by one of the app's error boundaries (error.tsx,
   global-error.tsx) to Sentry.

   The SDK is loaded on demand: a static import would put the whole browser
   SDK in the chunks every page downloads, just for the rare time a boundary
   shows. Without a DSN there is nowhere to report to, so it is never fetched.

   Errors thrown while rendering on the server reach the boundary as a stripped
   copy carrying a `digest`; the original was already reported, with its real
   message and stack, by onRequestError in instrumentation.ts. Only errors
   thrown in the browser (no digest) are sent from here, so a server error is
   not counted twice. */
export function reportBoundaryError(error: unknown, boundary: "route" | "global") {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) {
    return;
  }

  if (isServerError(error)) {
    return;
  }

  void import("@/lib/monitoring/sentry-browser")
    .then((sentry) => sentry.captureException(error, { tags: { boundary } }))
    .catch(() => undefined);
}

function isServerError(error: unknown) {
  return error instanceof Error && typeof (error as Error & { digest?: unknown }).digest === "string";
}
