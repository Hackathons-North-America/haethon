"use client";

import { RouteError } from "@/components/route-error";

/* Errors in the app's pages (/hackathons, /account, /submit) render here,
   inside the (app) layout, so the top nav stays on screen to leave by. */
export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  return <RouteError error={error} retry={retry} />;
}
