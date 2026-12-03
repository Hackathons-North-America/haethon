import { NextResponse } from "next/server";

import { readJsonBody } from "@/lib/api/request";
import { publicErrorMessage } from "@/lib/api/errors";
import { getCurrentIdentity, isOrganizerRole } from "@/lib/auth";
import { updatePublishedHackathon } from "@/lib/hackathons/admin-service";
import { canManageHackathon } from "@/lib/hackathons/checkin-service";
import { adminHackathonUpdateSchema } from "@/lib/validations/hackathon";

type RouteContext = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: Request, context: RouteContext) {
  const userContext = await getCurrentIdentity();

  if (!userContext) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  if (!isOrganizerRole(userContext.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = adminHackathonUpdateSchema.safeParse(await readJsonBody(request));

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { id } = await context.params;

  if (!(await canManageHackathon({ userId: userContext.userId, role: userContext.role, hackathonId: id }))) {
    return NextResponse.json({ error: "You don't organize this hackathon." }, { status: 403 });
  }

  try {
    // hnaApproved is the admins' curation flag, not the organizer's to see.
    const data: Partial<Awaited<ReturnType<typeof updatePublishedHackathon>>> = await updatePublishedHackathon(
      id,
      parsed.data
    );
    delete data.hnaApproved;

    return NextResponse.json({ data });
  } catch (error) {
    return NextResponse.json(
      { error: publicErrorMessage(error, "Unable to update hackathon.") },
      { status: 400 }
    );
  }
}
