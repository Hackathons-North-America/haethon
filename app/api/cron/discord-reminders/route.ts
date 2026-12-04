import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";

import { startReminderRun } from "@/lib/discord/reminder-worker";
import { env } from "@/lib/env";
import { hasBearerSecret } from "@/lib/security/bearer-secret";

export const maxDuration = 60;

/* Starts the day's reminder run: a queue worker then DMs everyone who reacted
   ❤️/1️⃣/2️⃣ on an event's pinned intro and has a reminder due, a chunk every
   five minutes (lib/discord/reminder-worker.ts). A failure to queue it is a
   500, so the cron run shows as failed and Sentry hears about it. */
export async function GET(request: Request) {
  if (!env.CRON_SECRET) {
    return NextResponse.json({ error: "CRON_SECRET is not configured." }, { status: 503 });
  }

  if (!hasBearerSecret(request.headers.get("authorization"), env.CRON_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    return NextResponse.json({ data: await startReminderRun() });
  } catch (error) {
    Sentry.captureException(error);
    console.error("Discord reminder run failed.", { error });

    return NextResponse.json({ error: "Discord reminders failed." }, { status: 500 });
  }
}
