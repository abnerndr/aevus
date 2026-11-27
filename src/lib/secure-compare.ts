import { timingSafeEqual } from "node:crypto";

/**
 * Constant-time string compare (UTF-8 buffers).
 * Different lengths still return false without short-circuiting the equal path.
 */
export function timingSafeEqualString(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

/** Accepts `Bearer ${secret}` or the raw secret. */
export function authorizationMatchesSecret(
  authorizationHeader: string | null | undefined,
  secret: string,
): boolean {
  if (!authorizationHeader || !secret) return false;
  const bearer = `Bearer ${secret}`;
  return (
    timingSafeEqualString(authorizationHeader, bearer)
    || timingSafeEqualString(authorizationHeader, secret)
  );
}
