import { and, inArray, isNotNull } from "drizzle-orm";

import { hackathons } from "@/lib/db/schema";

/* "archived" is viewable (unlike the catalog) so old links to pre-half-year
   rows never land on a 404. */
export const publicDetailStatuses = ["upcoming", "live", "completed", "archived"] as const;

/** A hackathon with a public detail page. Writes that can surface an event on a public profile (tracking, check-in) require it too. */
export function hasPublicDetailPage() {
  return and(isNotNull(hackathons.publishedAt), inArray(hackathons.status, publicDetailStatuses));
}
