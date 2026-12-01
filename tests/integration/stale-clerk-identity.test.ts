import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/* A database reset that left Clerk alone: the Clerk user still mirrors the
   old appUserId/appUsername, but their users row is gone. Clerk is stubbed;
   the users table is real. */
const OLD_ID = "4f9c2a1e-7b3d-4c8e-9a6f-1d2e3f4a5b6c";

const clerk = vi.hoisted(() => ({
  publicMetadata: {} as Record<string, unknown>,
  claimedUsername: undefined as string | undefined,
  updateUserMetadata: vi.fn(async () => ({})),
}));

vi.mock("next/cache", () => ({ unstable_cache: <Fn>(fn: Fn) => fn }));
vi.mock("@clerk/nextjs/server", () => ({
  auth: async () => ({
    userId: "user_james",
    sessionClaims: { metadata: { appUsername: clerk.claimedUsername } },
  }),
  currentUser: async () => ({
    id: "user_james",
    username: null,
    firstName: "James",
    lastName: "Cao",
    imageUrl: "https://img.example.test/j.png",
    primaryEmailAddress: { emailAddress: "james@example.test", verification: { status: "verified" } },
    publicMetadata: clerk.publicMetadata,
  }),
  clerkClient: async () => ({ users: { updateUserMetadata: clerk.updateUserMetadata } }),
}));

const { db } = await import("@/lib/db");
const { users } = await import("@/lib/db/schema");
const { recoverOwnProfileRecord, syncCurrentUser } = await import("@/lib/auth");

beforeEach(async () => {
  await db.execute(sql`TRUNCATE users CASCADE`);
  clerk.publicMetadata = { appUserId: OLD_ID, appUsername: "jamescao800" };
  clerk.claimedUsername = "jamescao800";
  clerk.updateUserMetadata.mockClear();
});

describe("recreating a wiped users row", () => {
  it("reuses the id and handle Clerk still mirrors, so the old session token is valid again", async () => {
    const row = await syncCurrentUser();

    expect(row).toMatchObject({ id: OLD_ID, username: "jamescao800", clerkUserId: "user_james" });
    // Metadata already matches the row, so no Clerk API write.
    expect(clerk.updateUserMetadata).not.toHaveBeenCalled();
  });

  it("falls back to a fresh id and handle when another row holds them", async () => {
    await db.insert(users).values({ id: OLD_ID, clerkUserId: "user_other", email: "o@example.test", username: "jamescao800" });

    const row = await syncCurrentUser();

    expect(row?.id).not.toBe(OLD_ID);
    expect(row?.username).not.toBe("jamescao800");
    expect(clerk.updateUserMetadata).toHaveBeenCalledWith("user_james", {
      publicMetadata: { appUserId: row?.id, appUsername: row?.username },
    });
  });

  it("creates a normal row for a brand-new account with nothing mirrored", async () => {
    clerk.publicMetadata = {};

    const row = await syncCurrentUser();

    expect(row?.id).not.toBe(OLD_ID);
    expect(row?.username).toMatch(/^james-/);
  });
});

describe("recoverOwnProfileRecord", () => {
  it("recreates and returns the viewer's row for their own claimed handle", async () => {
    const row = await recoverOwnProfileRecord("jamescao800");

    expect(row).toMatchObject({ id: OLD_ID, username: "jamescao800" });
  });

  it("returns the record under its new handle when the claimed one was taken (caller redirects)", async () => {
    await db.insert(users).values({ clerkUserId: "user_other", email: "o@example.test", username: "jamescao800" });

    const row = await recoverOwnProfileRecord("jamescao800");

    expect(row?.username).not.toBe("jamescao800");
  });

  it("still 404s someone else's missing handle", async () => {
    expect(await recoverOwnProfileRecord("nobody-here")).toBeNull();
  });
});
