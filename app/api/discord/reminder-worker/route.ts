import { consumeReminderRuns } from "@/lib/discord/reminder-worker";

export const maxDuration = 60;
export const POST = consumeReminderRuns;
