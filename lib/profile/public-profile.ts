import { unstable_cache } from "next/cache";
import { eq } from "drizzle-orm";
import { cache } from "react";

import { db } from "@/lib/db";
import { userProfiles, users } from "@/lib/db/schema";
import { loadProfilePageData, type ProfilePageData } from "@/lib/profile/profile-page-data";
import { publicProfileCacheTag } from "@/lib/profile/public-profile-cache";
import { isProfileUsername } from "@/lib/profile/username";

/**
 * Columns are listed explicitly — email, Clerk id, and notification state are
 * deliberately absent so they cannot leak into the page or its RSC payload.
 */
async function loadSharedProfile(username: string) {
  if (!isProfileUsername(username)) {
    return null;
  }

  const [row] = await db
    .select({
      userId: users.id,
      firstName: users.firstName,
      lastName: users.lastName,
      username: users.username,
      bio: userProfiles.bio,
      school: userProfiles.school,
      skills: userProfiles.skills,
      githubUrl: userProfiles.githubUrl,
      linkedinUrl: userProfiles.linkedinUrl,
      instagramUrl: userProfiles.instagramUrl,
      xUrl: userProfiles.xUrl,
      devpostUrl: userProfiles.devpostUrl,
      portfolioUrl: userProfiles.portfolioUrl,
    })
    .from(users)
    .innerJoin(userProfiles, eq(userProfiles.userId, users.id))
    .where(eq(users.username, username))
    .limit(1);

  return row ?? null;
}

/* A username never changes owner (usernames are permanent), so its user id
   is cached without a tag. */
export const getCachedProfileUserId = unstable_cache(
  async (username: string) => {
    if (!isProfileUsername(username)) {
      return null;
    }

    const [row] = await db.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1);

    return row?.id ?? null;
  },
  ["public-profile-user-id"],
  { revalidate: 600 }
);

/* Everything on this page that isn't viewer-specific — the profile row plus
   the whole hackathon-history fan-out — cached across requests per username,
   so a shared profile link stops re-running four join-heavy queries on every
   view. Tagged with the owner's id, which is why the id is looked up first:
   another user's writes leave this profile's cache alone. */
async function getCachedPublicProfile(username: string) {
  const userId = await getCachedProfileUserId(username);

  if (!userId) {
    return null;
  }

  return unstable_cache(
    async () => {
      const profile = await loadSharedProfile(username);

      if (!profile) {
        return null;
      }

      return { profile, profileData: await loadProfilePageData(profile.userId) };
    },
    ["public-profile", username],
    { revalidate: 600, tags: [publicProfileCacheTag(userId)] }
  )();
}

/* unstable_cache round-trips through JSON, so pinned items' Date columns come
   back as ISO strings on a cache hit; revive them for the components. */
function revivePinnedDates(profileData: ProfilePageData): ProfilePageData {
  return {
    ...profileData,
    pinnedItems: profileData.pinnedItems.map((item) => ({
      ...item,
      startsAt: item.startsAt ? new Date(item.startsAt) : null,
      endsAt: item.endsAt ? new Date(item.endsAt) : null,
    })),
  };
}

/* React cache() dedupes within a request: generateMetadata and the page body
   share one cached lookup. Used by /p/<username> and by visitors (not the
   owner) on /account/<username>. */
export const getPublicProfile = cache(async (username: string) => {
  const data = await getCachedPublicProfile(username);

  if (!data) {
    return null;
  }

  return { profile: data.profile, profileData: revivePinnedDates(data.profileData) };
});
