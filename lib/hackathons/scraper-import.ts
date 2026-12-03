import { asc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { hasBearerSecret } from "@/lib/security/bearer-secret";

/** Whether an Authorization header carries the scraper's bearer secret (constant-time; see hasBearerSecret). */
export const hasScraperSecret = hasBearerSecret;

/**
 * The user an unattended import is recorded under. Import submissions must
 * name a reviewer, and no admin is signed in when the scraper calls, so the
 * longest-standing admin account is used.
 */
export async function findScraperImportReviewerId() {
  const [admin] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.role, "admin"))
    .orderBy(asc(users.createdAt))
    .limit(1);

  return admin?.id ?? null;
}
