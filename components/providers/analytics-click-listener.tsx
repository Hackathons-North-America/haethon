"use client";

import { useEffect } from "react";

import { readAnalyticsClick } from "@/lib/analytics/click-attributes";
import { captureAnalyticsEvent } from "@/lib/analytics/client";

/* Sends the click events elements declare with analyticsClickAttributes().

   One capture-phase listener on the document, mounted with the app (not with
   the deferred PostHog chunk) so a click in the first seconds is queued rather
   than missed. Capture phase, so a handler that stops propagation can't hide
   the click, and the event is recorded before a link navigates away. It
   imports no SDK: events go through the queueing handle in lib/analytics. */
export function AnalyticsClickListener() {
  useEffect(() => {
    function handleClick(event: MouseEvent) {
      const click = readAnalyticsClick(event.target);

      if (click) {
        captureAnalyticsEvent(click.event, click.properties);
      }
    }

    // auxclick covers a middle-click opening a link in a new tab.
    document.addEventListener("click", handleClick, true);
    document.addEventListener("auxclick", handleClick, true);

    return () => {
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("auxclick", handleClick, true);
    };
  }, []);

  return null;
}
