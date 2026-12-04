import { NextResponse } from "next/server";

import { publicErrorMessage } from "@/lib/api/errors";
import { requireAdminUser } from "@/lib/auth";
import { switchToDuplicateDiscordChannel } from "@/lib/discord/sync";
import { revalidateHackathonCaches } from "@/lib/hackathons/catalog";
import { discordDuplicateSwitchSchema } from "@/lib/validations/hackathon";

/**
 * Keeps a duplicate channel instead of the one the sync made: the hackathon
 * moves onto it, the sync renames and files it, and a fresh intro with the
 * reminder reactions is pinned there. The channel it leaves stays on Discord
 * for the admin to delete.
 */
export async function POST(request: Request) {
  const gate = await requireAdminUser();

  if (!gate.ok) {
    return NextResponse.json({ error: gate.reason }, { status: gate.reason === "unauthenticated" ? 401 : 403 });
  }

  const parsed = discordDuplicateSwitchSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const data = await switchToDuplicateDiscordChannel(parsed.data.hackathonId, parsed.data.channelSnowflake);
    // Cards link to the hackathon's channel.
    revalidateHackathonCaches();

    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, "Unable to switch the Discord channel.") },
      { status: 400 }
    );
  }
}
