import { timingSafeEqual } from "node:crypto";

/**
 * Whether an Authorization header carries `Bearer <secret>`. Compared in
 * constant time so the secret can't be recovered by timing guesses. A missing
 * header or secret matches nothing (never "Bearer undefined").
 */
export function hasBearerSecret(authorization: string | null, secret: string | undefined) {
  if (!authorization || !secret) {
    return false;
  }

  const given = Buffer.from(authorization);
  const expected = Buffer.from(`Bearer ${secret}`);

  return given.length === expected.length && timingSafeEqual(given, expected);
}
