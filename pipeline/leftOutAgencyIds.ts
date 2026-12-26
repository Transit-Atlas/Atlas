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

/** Whether the config names the id to leave it out (Guadalajara's exclude list): a decision already made, never "not in the config". */
const leftOutByName = (pick: AgencyIdPick, id: string): boolean => typeof pick === 'object' && !Array.isArray(pick) && !agencyIdMatches(pick, id);

/** `routes`: the feed's count now, kept on the agency only once the change has its issue (scripts/ops/agency-id-issues.ts). */
export interface AgencyIdChange { id: string; text: string; routes: number; leftOut?: true }

/** One change per id that is new since the last refresh or has more routes than it had then. `before` is that refresh's counts. An id left out by name is no news when first seen. */
export function agencyIdChanges(now: Readonly<Record<string, number>>, before: Readonly<Record<string, number>>, pick: AgencyIdPick): AgencyIdChange[] {
  const routes = (n: number) => `${n} route${n === 1 ? '' : 's'}`;
  return Object.entries(now).flatMap(([id, n]) => {
    const was = before[id], leftOut = leftOutByName(pick, id);
    if (was === undefined) return leftOut ? [] : [{ id, text: `not in the config, ${routes(n)}`, routes: n }];
    return n > was ? [{ id, text: `${leftOut ? 'left out by the config, ' : ''}went from ${routes(was)} to ${n}`, routes: n, ...(leftOut ? { leftOut } : {}) }] : [];
  });
}

/**
 * Compares a downloaded feed with the counts kept from the last refresh, and returns what to report. The new counts are kept
 * on the agency, except those of an id to report: it stays as it was until its issue exists, so a failed report is made again
 * next time. An id the feed no longer lists stays at 0, so it is reported again if its routes come back.
 */
export async function noteAgencyIds(agency: { agencyId?: unknown; otherAgencyIdRoutes?: Record<string, number> }, buf: Buffer): Promise<AgencyIdChange[]> {
  const pick = agencyIdPickFrom(agency.agencyId);
  if (!pick) return [];
  const feed = await peekAgencyRoutes(buf);
  if (!feed) return [];
  const before = agency.otherAgencyIdRoutes ?? {};
  const now = unnamedAgencyRoutes(feed, pick);
  const gone = Object.keys(before).filter(id => !(id in now) && reported(pick, id)).map(id => [id, 0]);
  const changes = agencyIdChanges(now, before, pick);
  const kept: Record<string, number> = { ...Object.fromEntries(gone), ...now };
  for (const { id } of changes) if (id in before) kept[id] = before[id]; else delete kept[id];
  agency.otherAgencyIdRoutes = kept;
  return changes;
}

export type AgencyIdNote = AgencyIdChange & { slug: string };

/** What a refresh leaves for scripts/ops/agency-id-issues.ts. */
export const AGENCY_ID_NOTES_FILE = 'tmp/agency-ids-not-in-config.json';

export const agencyIdLine = (n: AgencyIdNote): string => `${n.slug}: agency id ${n.id} ${n.text}`;

/** The run page's section. */
export function agencyIdReport(notes: readonly AgencyIdNote[]): string {
  return `\n### Agency ids the config leaves out or doesn't name (${notes.length})\n\nEach is new in the feed, or has more routes than when it was last reported. Nothing was held or added.\n\n${notes.map(n => `- ${agencyIdLine(n)}`).sort().join('\n')}\n`;
}

/** The issue's title. A feed's id is outside text: line breaks and tabs go. */
export const agencyIdIssueTitle = (n: AgencyIdNote): string => `${n.slug}: agency id ${n.id} ${n.leftOut ? 'is left out by its config and gained routes' : "isn't in its config"}`.replace(/\s+/g, ' ');
