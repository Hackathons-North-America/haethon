"use client";

import { useEffect } from "react";

import { reportBoundaryError } from "@/lib/monitoring/report-boundary-error";

/* The fallback shown by the app's error.tsx boundaries. It replaces only the
   segment that crashed, so the layout around it (the app's top nav, inside
   /hackathons and the rest of the app) stays usable. */
export function RouteError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    reportBoundaryError(error, "route");
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-6 text-center" role="alert">
      <h2 className="text-2xl font-semibold tracking-tight text-ink">Something went wrong</h2>
      <p className="max-w-md text-sm leading-6 text-ink/60">
        This part of the page couldn&apos;t load. Try again, and if it keeps happening, reload the page.
      </p>
      <button
        className="inline-flex min-h-11 items-center justify-center rounded-full border border-ink/15 px-6 text-sm font-semibold text-ink transition-colors hover:border-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine"
        onClick={() => retry()}
        type="button"
      >
        Try again
      </button>
    </div>
  );
}
