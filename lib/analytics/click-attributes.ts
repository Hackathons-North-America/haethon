import type { AnalyticsEventProperties } from "@/lib/analytics/events";

/* Click events declared on the element instead of in an onClick handler.

   The landing page is a server component and stays static, so its links can't
   call trackEvent themselves. Spreading these attributes onto an element marks
   it instead, and the one document-level listener in
   components/providers/analytics-click-listener.tsx sends the event when it is
   clicked. Only events whose properties are fixed at render time belong here;
   anything that depends on state at click time calls trackEvent directly. */

export const ANALYTICS_EVENT_ATTRIBUTE = "data-analytics-event";
export const ANALYTICS_PROPS_ATTRIBUTE = "data-analytics-props";

export type DeclarativeAnalyticsEvent = "landing_clicked" | "nav_clicked";

export function analyticsClickAttributes<Name extends DeclarativeAnalyticsEvent>(
  event: Name,
  properties: AnalyticsEventProperties<Name>
) {
  return {
    [ANALYTICS_EVENT_ATTRIBUTE]: event,
    [ANALYTICS_PROPS_ATTRIBUTE]: JSON.stringify(properties),
  };
}

/* The event a click on `target` declares, from the nearest marked element. */
export function readAnalyticsClick(target: EventTarget | null) {
  if (!(target instanceof Element)) {
    return null;
  }

  const element = target.closest(`[${ANALYTICS_EVENT_ATTRIBUTE}]`);
  const event = element?.getAttribute(ANALYTICS_EVENT_ATTRIBUTE);

  if (!element || !event) {
    return null;
  }

  let properties: Record<string, unknown> | undefined;

  try {
    const parsed: unknown = JSON.parse(element.getAttribute(ANALYTICS_PROPS_ATTRIBUTE) ?? "null");
    properties = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    properties = undefined;
  }

  return { event, properties };
}
