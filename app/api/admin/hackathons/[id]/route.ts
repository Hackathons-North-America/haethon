import { NextResponse } from "next/server";

import { publicErrorMessage } from "@/lib/api/errors";
import { serializeAdminHackathon } from "@/components/admin/hackathon-admin-item";
import { requireAdminUser } from "@/lib/auth";
import { assignExistingDiscordChannel, pinHackathonChannelIntro } from "@/lib/discord/sync";
import {
  deleteHackathon,
  getAdminHackathon,
  setHackathonHnaApproved,
  setHackathonSource,
  updatePublishedHackathon,
} from "@/lib/hackathons/admin-service";
import { adminHackathonEditSchema } from "@/lib/validations/hackathon";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  const gate = await requireAdminUser();

  if (!gate.ok) {
    return NextResponse.json({ error: gate.reason }, { status: gate.reason === "unauthenticated" ? 401 : 403 });
  }

  const { id } = await context.params;
  const row = await getAdminHackathon(id);

  if (!row) {
    return NextResponse.json({ error: "Hackathon not found." }, { status: 404 });
  }

  return NextResponse.json({ data: serializeAdminHackathon(row) });
}

export async function PATCH(request: Request, context: RouteContext) {
  const gate = await requireAdminUser();

  if (!gate.ok) {
    return NextResponse.json({ error: gate.reason }, { status: gate.reason === "unauthenticated" ? 401 : 403 });
  }

  const parsed = adminHackathonEditSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await context.params;

  try {
    const { discordChannelId, source, hnaApproved, ...payload } = parsed.data;

    const channel = discordChannelId ? await assignExistingDiscordChannel(id, discordChannelId) : null;

    if (source !== undefined) {
      await setHackathonSource(id, source);
    }

    if (hnaApproved !== undefined) {
      await setHackathonHnaApproved(id, hnaApproved);
    }

    // Saving runs the sync, which renames and files the newly attached channel.
    const data = await updatePublishedHackathon(id, payload);

    // A different channel has no reminder pin of this hackathon's yet. Posted
    // after the save so it shows the edit's dates and details.
    if (channel?.switched) {
      await pinHackathonChannelIntro(id);
    }

    return NextResponse.json({ data: serializeAdminHackathon(data) });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, "Unable to update hackathon.") },
      { status: 400 }
    );
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  const gate = await requireAdminUser();

  if (!gate.ok) {
    return NextResponse.json({ error: gate.reason }, { status: gate.reason === "unauthenticated" ? 401 : 403 });
  }

  const { id } = await context.params;

  try {
    const deletedId = await deleteHackathon(id);

    return NextResponse.json({ data: { id: deletedId } });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, "Unable to delete hackathon.") },
      { status: 400 }
    );
  }
}
