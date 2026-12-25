import { MCP_LINK_KIND_KEPT } from '../../../shared/mcpLinks';

/**
 * Calls a day per link: the link's own cap (testers.daily_cap, set on the MCP page), or DAILY_CALL_CAP for everyone else.
 * CIV-4222 (Ryan, 2026-12-05: "I don't think any links should be hardcoded right"): this replaces the old
 * name-to-cap list in the deploy config (Ryan, via MCP Breaker, 2026-11-22: the internal testing link gets about 2,000).
 */
export interface CapEnv { DAILY_CALL_CAP: string }

export function dailyCapFor(own: number | null | undefined, env: CapEnv): number {
  const mine = Number(own);
  return own != null && Number.isFinite(mine) && mine > 0 ? mine : Number(env.DAILY_CALL_CAP);
}

/**
 * Whether a link has used up its calls for the day. CIV-4347 (Ryan, 2026-12-06, picked "letting Internal links skip the
 * daily limit"): Internal links skip the shared daily cap. Ryan, 2026-12-10: "Then for internal we should be able to change
 * limits if needed": an Internal link with its own cap set keeps to it; with none it stays unlimited. Every link keeps its
 * limit a minute (minuteLimiter below), which is checked before this.
 */
export function overDailyCap(link: { kind: string | null | undefined; dailyCap: number | null | undefined; used: number }, env: CapEnv): boolean {
  if (link.kind === MCP_LINK_KIND_KEPT && !(Number(link.dailyCap) > 0)) return false;
  return link.used >= dailyCapFor(link.dailyCap, env);
}

/**
 * The same rule for a testers (t) query: whether the link has a daily limit at all. CIV-7286: the count of its last 24 hours
 * is read only then, because on an unlimited link nothing uses it and every call would read all the calls before it.
 */
export const HAS_DAILY_CAP_SQL = `(t.kind IS NOT '${MCP_LINK_KIND_KEPT}' OR t.daily_cap > 0)`;

/**
 * The calls-a-minute limiter for a link, by its kind and never its name (CIV-7286): Internal links have their own, higher
 * limit, since every chat's checks share one link. The numbers are in wrangler.jsonc; a config without the Internal one
 * (the pilot test and perf Workers) holds every link to the shared limit.
 */
export function minuteLimiter(kind: string | null | undefined, env: { TESTER_LIMIT: RateLimit; INTERNAL_LIMIT?: RateLimit }): RateLimit {
  return kind === MCP_LINK_KIND_KEPT ? env.INTERNAL_LIMIT ?? env.TESTER_LIMIT : env.TESTER_LIMIT;
}
