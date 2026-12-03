import { clerkClient } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";

import { readJsonBody } from "@/lib/api/request";
import { getCurrentIdentity } from "@/lib/auth";
import { db } from "@/lib/db";
import { userProfiles, users } from "@/lib/db/schema";
import { revalidatePublicProfiles } from "@/lib/profile/public-profile-cache";
import { consumeRateLimit } from "@/lib/security/rate-limit";
import { profileUpdateSchema } from "@/lib/validations/hackathon";

/* A name change is a call to Clerk's Backend API, whose quota the whole app
   shares, and every save drops the cached public profile. */
const PROFILE_LIMIT = 30;
const PROFILE_WINDOW_MS = 10 * 60 * 1000;

function stripUndefined<T extends Record<string, unknown>>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as Partial<T>;
}

export async function PATCH(request: Request) {
  const context = await getCurrentIdentity();

  if (!context) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const parsed = profileUpdateSchema.safeParse(await readJsonBody(request));

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const rateLimit = await consumeRateLimit({
    key: `profile-update:${context.userId}`,
    limit: PROFILE_LIMIT,
    windowMs: PROFILE_WINDOW_MS,
  });

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many profile updates. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
    );
  }

  const { firstName: submittedFirstName, lastName: submittedLastName, ...profileData } = parsed.data;
  const { firstName, lastName } = await changedNameFields(context.userId, {
    firstName: submittedFirstName,
    lastName: submittedLastName,
  });

  // The name lives on the users table and is mirrored from Clerk on every
  // sync, so Clerk has to be updated first or the change would be reverted
  // on the next account page load. The profile form sends the name with
  // every save, so an unchanged name is dropped here and never reaches Clerk.
  if (firstName !== undefined || lastName !== undefined) {
    const client = await clerkClient();

    // Clerk's REST API accepts null to clear a name; its TS type only admits
    // strings, hence the cast.
    await client.users.updateUser(context.clerkUserId, {
      ...(firstName !== undefined ? { firstName: firstName ?? null } : {}),
      ...(lastName !== undefined ? { lastName: lastName ?? null } : {}),
    } as Parameters<typeof client.users.updateUser>[1]);

    await db
      .update(users)
      .set({
        ...(firstName !== undefined ? { firstName } : {}),
        ...(lastName !== undefined ? { lastName } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, context.userId));
  }

  const values = stripUndefined(profileData);

  const [profile] = await db
    .insert(userProfiles)
    .values({
      userId: context.userId,
      ...values,
    })
    .onConflictDoUpdate({
      target: userProfiles.userId,
      set: {
        ...values,
        updatedAt: new Date(),
      },
    })
    .returning();

  revalidatePublicProfiles([context.userId]);

  return NextResponse.json({ data: profile });
}

type NameFields = { firstName?: string | null; lastName?: string | null };

/** The submitted name fields that differ from the stored name (undefined = leave alone). */
async function changedNameFields(userId: string, submitted: NameFields): Promise<NameFields> {
  if (submitted.firstName === undefined && submitted.lastName === undefined) {
    return {};
  }

  const [current] = await db
    .select({ firstName: users.firstName, lastName: users.lastName })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  return {
    firstName: submitted.firstName !== undefined && submitted.firstName !== current?.firstName ? submitted.firstName : undefined,
    lastName: submitted.lastName !== undefined && submitted.lastName !== current?.lastName ? submitted.lastName : undefined,
  };
}
