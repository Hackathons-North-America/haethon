import { NextResponse } from "next/server";

import { publicErrorMessage } from "@/lib/api/errors";
import { serializeAdminHackathon } from "@/components/admin/hackathon-admin-item";
import { requireAdminUser } from "@/lib/auth";
import {
  assignExistingDiscordChannel,
  pinHackathonChannelIntro,
  syncHackathonDiscordChannelSafely,
  validateExistingDiscordChannel,
} from "@/lib/discord/sync";
import { getAdminHackathon } from "@/lib/hackathons/admin-service";
import { revalidateHackathonCaches } from "@/lib/hackathons/catalog";
import { createPublishedHackathon } from "@/lib/hackathons/review-service";
import { adminHackathonCreateSchema } from "@/lib/validations/hackathon";

/**
 * Instant admin add: publishes the hackathon immediately, with no review
 * queue. Status is derived from the dates, so backfilled past events publish
 * as "completed"; pair with `recurring` to keep them publicly visible as the
 * last edition of a returning series.
 */
export async function POST(request: Request) {
  const gate = await requireAdminUser();

  if (!gate.ok) {
    return NextResponse.json({ error: gate.reason }, { status: gate.reason === "unauthenticated" ? 401 : 403 });
  }

  const parsed = adminHackathonCreateSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { createDiscordChannel, discordChannelId, ...payload } = parsed.data;

  try {
    // Validate before publishing so a typo cannot leave behind a successfully
    // created hackathon while the request reports an error.
    if (discordChannelId) {
      await validateExistingDiscordChannel(discordChannelId);
    }

    const hackathonId = await createPublishedHackathon(payload, {
      // Ticking "create a channel" (or naming one) is the admin's approval;
      // otherwise the hackathon waits for a decision on /admin/import.
      discordChannelDecision: createDiscordChannel || discordChannelId ? "approved" : null,
      syncDiscord: createDiscordChannel && !discordChannelId,
    });

    if (discordChannelId) {
      const { switched } = await assignExistingDiscordChannel(hackathonId, discordChannelId);
      await syncHackathonDiscordChannelSafely(hackathonId);

      // A channel the series didn't already have has no reminder pin for it yet.
      if (switched) {
        await pinHackathonChannelIntro(hackathonId);
      }
      // The catalog was already invalidated when the hackathon was created,
      // before it had this channel; cards carry the channel link.
      revalidateHackathonCaches();
    }

    const created = await getAdminHackathon(hackathonId);

    if (!created) {
      throw new Error("Hackathon not found after creation.");
    }

    return NextResponse.json({ data: serializeAdminHackathon(created) }, { status: 201 });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, "Unable to create the hackathon.") },
      { status: 400 }
    );
  }
}
