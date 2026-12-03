"use client";

import { RouteError } from "@/components/route-error";

/* Catches errors in every page below the root layout that has no closer
   boundary (the landing page, /about, /organizer, /admin, ...). Errors in the
   root layout itself fall through to global-error.tsx. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} />;
}
