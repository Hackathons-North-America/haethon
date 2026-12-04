import { z } from "zod";

/** The request's JSON body, or undefined when it isn't valid JSON (so the route's schema answers 400, not a thrown 500). */
export async function readJsonBody(request: Request): Promise<unknown> {
  return request.json().catch(() => undefined);
}

const uuidSchema = z.string().uuid();

/** Whether a path id is a UUID. A malformed id would otherwise reach Postgres and fail as a 500. */
export function isUuid(value: string) {
  return uuidSchema.safeParse(value).success;
}
