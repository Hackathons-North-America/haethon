import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { cache } from "react";

import { AccountProfileEditor } from "@/components/account/account-profile-editor";
import { MyHackathonsSection } from "@/components/account/my-hackathons-section";
import type { DevpostImportState } from "@/components/forms/devpost-import-dialog";
import { ProfileHeader } from "@/components/profile/profile-header";
import { buildProfileLinks, ProfilePinnedSection } from "@/components/profile/profile-sections";
import { ProfileStats } from "@/components/profile/profile-stats";
import { getCurrentUserId, getCurrentUserRecord, recoverOwnProfileRecord, syncCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { userProfiles } from "@/lib/db/schema";
import { devpostVerificationState } from "@/lib/devpost/import-service";
import { loadProfilePageData } from "@/lib/profile/profile-page-data";
import { getCachedProfileUserId, getPublicProfile } from "@/lib/profile/public-profile";
import { sanitizeSkills } from "@/lib/profile/skills";

type PageProps = { params: Promise<{ username: string }> };

const inlineLinkClassName =
  "font-semibold text-pine underline decoration-1 underline-offset-4 hover:no-underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pine";

/* One column for the whole page, in the centered profile's width; the
   section spacing matches /p/<username>. */
const mainClassName = "min-h-[calc(100vh-80px)] px-4 pb-16 pt-8 sm:px-8 sm:pt-12 lg:px-12";
const columnClassName = "mx-auto w-full max-w-[760px] space-y-12 sm:space-y-14";

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { username } = await params;
  const profile = (await getPublicProfile(username))?.profile ?? null;
  const displayName = [profile?.firstName, profile?.lastName].filter(Boolean).join(" ").trim();

  return {
    title: displayName ? `${displayName} · HNA` : "Hacker profile · HNA",
    robots: { index: false, follow: false, nocache: true },
  };
}

type ProfileRow = typeof userProfiles.$inferSelect;

/* Read by both the header (edit form values, Devpost card) and the Past
   section (its import button); cache() makes that one query per request. */
const getProfileRow = cache(async (userId: string) => {
  const [row] = await db.select().from(userProfiles).where(eq(userProfiles.userId, userId)).limit(1);

  return row ?? null;
});

async function getDevpostImportState(userId: string): Promise<DevpostImportState> {
  const profile = await getProfileRow(userId);
  const state = profile
    ? devpostVerificationState(profile)
    : { handle: null, code: null, verified: false, lastImportedAt: null };

  return {
    handle: state.handle,
    code: state.code,
    verified: state.verified,
    lastImportedAt: state.lastImportedAt?.toISOString() ?? null,
  };
}

/**
 * One page per hacker: the profile header and stats, then Pinned, then
 * (owner only) the Upcoming and Past lists that used to be /my. Anyone can
 * open it; only the owner gets the edit controls and the lists. The full
 * public résumé (attended table, activity, skills) stays on /p/<username>.
 */
export default async function AccountProfilePage({ params }: PageProps) {
  const { username } = await params;
  // Both are cheap: a cached username → id lookup and the session token claim.
  const [cachedOwnerId, viewerId] = await Promise.all([getCachedProfileUserId(username), getCurrentUserId()]);
  let ownerId = cachedOwnerId;

  if (!ownerId) {
    // No row for this handle. If it is the viewer's own (their users row was
    // wiped while Clerk kept the mirrored identity), recreate it rather than
    // 404 them out of their own page. See recoverOwnProfileRecord.
    const recovered = await recoverOwnProfileRecord(username);

    if (!recovered) {
      notFound();
    }

    if (recovered.username !== username) {
      redirect(`/account/${encodeURIComponent(recovered.username)}`);
    }

    ownerId = recovered.id;
  } else if (viewerId !== ownerId) {
    return <VisitorView username={username} />;
  }

  return (
    <main className={mainClassName}>
      {/* Sibling async components render concurrently, so the lists' query
          runs alongside the profile's Clerk sync instead of after it. */}
      <div className={columnClassName}>
        <OwnerProfile userId={ownerId} />
        <MyHackathonsSection devpostImport={getDevpostImportState(ownerId)} userId={ownerId} />
      </div>
    </main>
  );
}

function editableValues(
  user: { firstName: string | null; lastName: string | null },
  profile: ProfileRow | null
) {
  // Only the editable columns go to the client, never the whole profile row
  // (it also holds the Devpost verification bookkeeping).
  return {
    firstName: user.firstName ?? "",
    lastName: user.lastName ?? "",
    headline: profile?.headline ?? "",
    bio: profile?.bio ?? "",
    locationCity: profile?.locationCity ?? "",
    locationRegion: profile?.locationRegion ?? "",
    school: profile?.school ?? "",
    githubUrl: profile?.githubUrl ?? "",
    linkedinUrl: profile?.linkedinUrl ?? "",
    instagramUrl: profile?.instagramUrl ?? "",
    xUrl: profile?.xUrl ?? "",
    devpostUrl: profile?.devpostUrl ?? "",
    portfolioUrl: profile?.portfolioUrl ?? "",
    skills: sanitizeSkills(profile?.skills ?? []),
  };
}

async function OwnerProfile({ userId }: { userId: string }) {
  // The owner's view is where profile data is shown and edited, so refresh it
  // from Clerk here. The sync is a network call to Clerk's API and the
  // slowest thing on the page, so the profile queries run alongside it.
  const [syncedUser, profile, profileData, devpostImport] = await Promise.all([
    syncCurrentUser(),
    getProfileRow(userId),
    loadProfilePageData(userId),
    getDevpostImportState(userId),
  ]);
  const user = syncedUser ?? (await getCurrentUserRecord());

  if (!user) {
    notFound();
  }

  return (
    <AccountProfileEditor
      devpostImport={devpostImport}
      stats={<ProfileStats data={profileData} />}
      username={user.username}
      values={editableValues(user, profile)}
    >
      <ProfilePinnedSection
        empty={
          <p className="text-sm text-ink/55">
            Pin wins and attended events from{" "}
            <a className={inlineLinkClassName} href="#past">
              Past
            </a>{" "}
            below to feature them here.
          </p>
        }
        items={profileData.pinnedItems}
      />
    </AccountProfileEditor>
  );
}

/* What anyone but the owner sees: the same header, stats and pinned cards as
   /p/<username>, from the same cache. */
async function VisitorView({ username }: { username: string }) {
  const data = await getPublicProfile(username);

  if (!data) {
    notFound();
  }

  const { profile, profileData } = data;
  const displayName = [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim();

  return (
    <main className={mainClassName}>
      <div className={columnClassName}>
        <div className="space-y-8">
          <ProfileHeader
            bio={profile.bio}
            links={buildProfileLinks(profile)}
            name={displayName}
            school={profile.school}
            username={profile.username}
          />
          <ProfileStats data={profileData} />
        </div>

        {profileData.pinnedItems.length > 0 ? (
          <ProfilePinnedSection empty={null} items={profileData.pinnedItems} />
        ) : null}
      </div>
    </main>
  );
}
