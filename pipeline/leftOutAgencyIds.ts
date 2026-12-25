/**
 * CIV-7321: which agency ids of a feed a config's `agencyId` leaves out or doesn't name, with their route counts, and
 * what changed since the last refresh. Report only: it never holds a feed and never adds an id (Breckenridge's 111 and
 * 124 were empty in the fall feed and gained routes in the winter one, and nothing said so).
 */
import { agencyIdMatches, agencyIdPickFrom, type AgencyIdPick } from './filterGtfs.js';
import { peekAgencyRoutes } from './feedPeek.js';

/** Routes with no agency_id in a feed of several agencies: the filter leaves them out too. */
export const NO_AGENCY_ID = '(no agency id)';

interface FeedAgencyTables {
  agencies: ReadonlyArray<{ agency_id?: string; agency_name?: string }>;
  routes: ReadonlyArray<{ agency_id?: string }>;
}

/** Routes per agency id, for every id the config leaves out or doesn't name. Empty when the config has no filter. */
export function unnamedAgencyRoutes(feed: FeedAgencyTables, pick: AgencyIdPick | null | undefined): Record<string, number> {
  if (!pick) return {};
  const sole = feed.agencies.length === 1 ? String(feed.agencies[0].agency_id ?? '') : null;
  if (sole === '') return {}; // one agency with no id: the filter keeps everything
  const counts: Record<string, number> = {};
  for (const a of feed.agencies) counts[a.agency_id || NO_AGENCY_ID] ??= 0;
  for (const r of feed.routes) {
    const id = r.agency_id || sole || NO_AGENCY_ID;
    counts[id] = (counts[id] ?? 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).filter(([id]) => reported(pick, id)));
}

/** An exclude list keeps every id it doesn't name, so all are reported there: a new one goes on the map unseen. */
const reported = (pick: AgencyIdPick, id: string): boolean => (typeof pick === 'object' && !Array.isArray(pick)) || !agencyIdMatches(pick, id);

/** One line per id that is new since the last refresh or has more routes than it had then. `before` is that refresh's counts. */
export function agencyIdChanges(now: Readonly<Record<string, number>>, before: Readonly<Record<string, number>> | null | undefined): string[] {
  const routes = (n: number) => `${n} route${n === 1 ? '' : 's'}`;
  return Object.entries(now).flatMap(([id, n]) => {
    const was = before?.[id];
    if (was === undefined) return [`agency id ${id} is not in the config (${routes(n)})`];
    return n > was ? [`agency id ${id} went from ${routes(was)} to ${n}`] : [];
  });
}

/**
 * Compares a downloaded feed with the counts kept from the last refresh, keeps the new counts on the agency and returns
 * the lines to report. An id the feed no longer lists stays at 0, so it is reported again if its routes come back.
 */
export async function noteAgencyIds(agency: { agencyId?: unknown; otherAgencyIdRoutes?: Record<string, number> }, buf: Buffer): Promise<string[]> {
  const pick = agencyIdPickFrom(agency.agencyId);
  if (!pick) return [];
  const feed = await peekAgencyRoutes(buf);
  if (!feed) return [];
  const before = agency.otherAgencyIdRoutes ?? {};
  const now = unnamedAgencyRoutes(feed, pick);
  const gone = Object.keys(before).filter(id => !(id in now) && reported(pick, id)).map(id => [id, 0]);
  agency.otherAgencyIdRoutes = { ...Object.fromEntries(gone), ...now };
  return agencyIdChanges(now, before);
}

/** The run report, also the comment on the one open issue (refresh-feeds.yml). */
export function agencyIdReport(lines: readonly string[]): string {
  return `### Agency ids the config leaves out or doesn't name (${lines.length})\n\nEach is new in the feed, or has more routes than at the last refresh. Nothing was held or added: check whether they are the agency's own service.\n\n${[...lines].sort().map(l => `- ${l}`).join('\n')}\n`;
}
