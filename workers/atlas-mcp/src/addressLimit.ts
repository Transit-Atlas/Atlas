/**
 * A per-address limit on attempts with a link that does not work. The caller's address (CF-Connecting-IP) is hashed with
 * the Worker's own secret before it is used as a key, so a stored hash can't be matched back to an address by trying
 * them all; the raw address is never stored or logged. Only a refused attempt counts (through the TESTER_LIMIT binding),
 * and past the limit the address's further refusals do no database work for the rest of the window. It never decides
 * whether a link works: a good link is looked up first and always answered, whoever else shares its address.
 */
/** How long an address stays over the limit: the TESTER_LIMIT period in wrangler.jsonc (60 seconds). */
export const FAILED_BLOCK_MS = 60_000;
const blockedUntil = new Map<string, number>();

/** A short hash of the caller's address from CF-Connecting-IP, or null when the request carries none. */
export async function addressHashOf(request: Request, secret = ''): Promise<string | null> {
  const address = request.headers.get('CF-Connecting-IP')?.trim();
  if (!address) return null;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${secret}:${address}`)));
  return [...digest].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

/** Whether this address is past its failed-attempt limit; an expired mark is dropped. */
export function addressBlocked(key: string, now = Date.now()): boolean {
  const until = blockedUntil.get(key);
  if (until === undefined) return false;
  if (now < until) return true;
  blockedUntil.delete(key);
  return false;
}

/** Counts one failed attempt for an address; at the limit, marks the address turned away for the rest of the window. */
export async function noteFailedAttempt(env: { TESTER_LIMIT?: RateLimit }, key: string, now = Date.now()): Promise<void> {
  const limiter = env.TESTER_LIMIT;
  if (!limiter) return;
  try {
    const { success } = await limiter.limit({ key });
    if (!success) blockedUntil.set(key, now + FAILED_BLOCK_MS);
  } catch {
    // Counting a failed attempt must never change the answer the attempt gets.
  }
  if (blockedUntil.size > 1000) for (const [k, until] of blockedUntil) if (until <= now) blockedUntil.delete(k);
}
