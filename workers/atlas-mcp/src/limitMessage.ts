/**
 * CIV-4354 (Ryan, 2026-12-06: "the best flow would be inside the mcp tool right? 'You've hit your limit for Atlas Studio
 * until X hour' or whatever. 'need more use? click here or smth idk"): what a tool answers once a link is over its daily
 * cap. The cap counts the last 24 hours, so calls free up when enough of the oldest counted calls are 24 hours old.
 *
 * Only how long until then is said ("in about 5 hours"): it needs no time zone, which the server can't know (calls come
 * from the assistants' own servers as often as from the person's computer).
 */
import { countText } from '../../../shared/numberText';
import { MCP_ORIGIN, mcpMorePath } from '../../../shared/rules/paths';

import { MCP_SERVER_TITLE } from '../../../shared/pageNames';
export const DAY_MS = 86_400_000;

/** The request-more form's address for a link: its reference, never its token (the answer can end up in a shared chat). */
export const requestMoreUrl = (ref: string, origin: string = MCP_ORIGIN) => `${origin}${mcpMorePath(ref)}`;
/** A link's reference: the start of its token's SHA-256 (already on its record), so the form can find the link. */
export const REF_LENGTH = 16;
export const refOf = (tokenHash: string) => tokenHash.slice(0, REF_LENGTH);
export const isRef = (s: string) => new RegExp(`^[0-9a-f]{${REF_LENGTH}}$`).test(s);

/**
 * How many of the oldest counted calls to skip to reach the one whose ageing out frees a call: with `used` calls counted
 * and a cap of `cap`, the count drops below the cap once the oldest used - cap + 1 calls are out of the window.
 */
export const freeingCallOffset = (used: number, cap: number) => Math.max(0, used - cap);

/** When the call at `at` stops counting. */
export const freesUpAt = (at: string) => new Date(Date.parse(at) + DAY_MS);

/** "in about 5 hours", "in about 20 minutes", "in about a minute". */
export function waitText(ms: number): string {
  const minutes = Math.ceil(Math.max(0, ms) / 60_000);
  if (minutes <= 1) return 'in about a minute';
  if (minutes < 60) return `in about ${countText(minutes)} minutes`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? 'in about an hour' : `in about ${countText(hours)} hours`;
}

/**
 * The whole answer (Ryan, 2026-12-06: no clock time and no UTC, only "in about X hours", said as when they can ask again; the rolling 24 hours stays; no "link",
 * "calls" or "in any 24 hours"; offer the in-app request first and the page as the fallback). `freeAt` is null only when
 * the freeing call couldn't be read: the window is 24 hours, so "within a day" stays true.
 */
export function limitText(freeAt: Date | null, formUrl: string, now: Date = new Date()): string {
  const when = freeAt ? waitText(freeAt.getTime() - now.getTime()) : 'within a day';
  return `You've hit your limit for ${MCP_SERVER_TITLE}. You can ask it questions again ${when}. Need more? Ask me to request more for you, or use this page: ${formUrl}`;
}

/** Retry-After in whole seconds (at least 60), or an hour when the time is unknown. */
export const retryAfterSeconds = (freeAt: Date | null, now: Date = new Date()) =>
  String(freeAt ? Math.max(60, Math.ceil((freeAt.getTime() - now.getTime()) / 1000)) : 3600);
