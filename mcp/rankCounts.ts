/**
 * CIV-4790: how many routes each agency runs, and how many meet a frequency, in a part of the day, read from the ranking
 * files' waits alone. The one count rank_agencies (its rows, shares and places) and compare_agencies (each agency's place
 * among all of them) both read, so the two never rank differently.
 */
import type { RankAgency, RankWait } from '../shared/mcpStore';
import type { DayType } from '../shared/rules/days';
import { groupAgencies, groupHome } from '../shared/agencyGroups';
import { RANK_AGENCIES_MAX, RANK_PLACES_MAX } from '../shared/rules/limits';
import { PARENT_AGENCIES } from '../shared/parentAgencyList';
import * as data from './atlasData';
import { cutList } from './listCut';
import { MCP_ANSWER_NOTES } from './answerNotes';

/**
 * CIV-5241 (Strategy, 2026-12-24): agencies a "similar size" counts by every route, because commuter, intercity or campus service is
 * what they run, not an extra: by regular routes alone they would be compared with networks of one to three routes.
 */
const SIZED_BY_ALL_ROUTES: ReadonlySet<string> = new Set(['tricounty-link', 'bustang', 'duke', 'xpress-ga']);

export interface RankEntry { slug: string; name: string; region: string | null; country: string | null; partOf: string | null; kind: 'bus' | 'rail' | 'ferry'; hasRail: boolean; weekdayRoutes: number; /** CIV-5241: the routes a "similar size" counts: weekdayRoutes without the occasional ones, or all of them where every one is, or for SIZED_BY_ALL_ROUTES. */ size: number; occasionalRoutes: number; members: RankAgency[] }
export interface RankCount { a: RankEntry; routesOnDay: number; /** Routes running in the part of the day (hasPeriodWait, as routes_at_frequency counts): the base of a share. */ running: number; meeting: Array<{ slug: string; i: number; wait: number | null }> }

const labelKey = ([route, name]: [string, string | null]) => `${route}\u0000${name ?? ''}`;
const parentSlug = (name: string | null) => (name ? PARENT_AGENCIES.find(p => p.name === name)?.slug : undefined);

/** The size a "similar size" reads: the regular routes, or every route where the agency has none or is sized by all of them. */
const sizeOf = (all: number, regular: number, byAll: boolean) => ({ size: byAll || regular === 0 ? all : regular, occasionalRoutes: all - regular });

/**
 * One entry per agency or region (shared/agencyGroups.ts): a parent's feeds rank as one agency, a route in two of them
 * counted once. `parts` lists the feeds on their own instead.
 */
export async function rankEntries(feeds: readonly RankAgency[], parts: boolean): Promise<RankEntry[]> {
  const groups = groupAgencies(feeds.map(a => ({ ...a, parentAgency: parts ? undefined : parentSlug(a.partOf) })));
  return Promise.all(groups.map(async g => {
    const home = groupHome(g);
    if (!g.parent) return { slug: home.slug, name: home.name, region: home.region, country: home.country, partOf: home.partOf, kind: home.kind, hasRail: home.railRoutes > 0, weekdayRoutes: home.weekdayRoutes, ...sizeOf(home.weekdayRoutes, home.weekdayRoutes - (home.occasional?.length ?? 0), SIZED_BY_ALL_ROUTES.has(home.slug)), members: [home] };
    const weekday = new Set<string>(), regular = new Set<string>();
    for (const m of g.members) (await data.rankLabels(m.slug, 'Weekday')).forEach((l, i) => { weekday.add(labelKey(l)); if (!m.occasional?.includes(i)) regular.add(labelKey(l)); });
    // #2237 (CIV-4375): a parent is rail or ferry only when every feed is, as kindOfAgency reads one feed's routes (CIV-2025);
    // exo's train feed beside its bus feeds made it "rail only" with 222 weekday routes.
    const kinds = g.members.map(m => m.kind);
    return { slug: g.slug, name: g.parent.name, region: home.region, country: home.country, partOf: null, kind: kinds.every(k => k === 'rail') ? 'rail' as const : kinds.every(k => k === 'ferry') ? 'ferry' as const : 'bus' as const, hasRail: g.members.some(m => m.railRoutes > 0), weekdayRoutes: weekday.size, ...sizeOf(weekday.size, regular.size, SIZED_BY_ALL_ROUTES.has(g.slug)), members: g.members };
  }));
}

/** Count from the waits alone (a parent's routes once each by name), then read route names only for the agencies shown. */
export function countRankEntries(pool: readonly RankEntry[], waits: Record<string, Array<Array<RankWait>>>, dayType: DayType, at: number, minutes: number): Promise<RankCount[]> {
  return Promise.all(pool.map(async (a): Promise<RankCount> => {
    if (a.members.length === 1) {
      const routes = waits[a.slug] ?? [];
      const meeting = routes.map((w, i) => ({ slug: a.slug, i, w: w[at], wait: data.rankWaitValue(w[at]) })).filter(r => data.rankWaitRuns(r.w) && data.rankWaitPasses(r.w, minutes)).map(({ slug, i, wait }) => ({ slug, i, wait })).sort((x, y) => x.wait! - y.wait!);
      return { a, routesOnDay: routes.length, running: routes.filter(w => data.rankWaitRuns(w[at])).length, meeting };
    }
    const seen = new Set<string>();
    let routesOnDay = 0, running = 0;
    const meeting: Array<{ slug: string; i: number; wait: number | null }> = [];
    for (const m of a.members) {
      const labels = await data.rankLabels(m.slug, dayType);
      (waits[m.slug] ?? []).forEach((w, i) => {
        const k = labels[i] ? labelKey(labels[i]) : `${m.slug}\u0000${i}`;
        if (seen.has(k)) return;
        seen.add(k);
        routesOnDay++;
        if (data.rankWaitRuns(w[at])) running++;
        if (data.rankWaitRuns(w[at]) && data.rankWaitPasses(w[at], minutes)) meeting.push({ slug: m.slug, i, wait: data.rankWaitValue(w[at]) });
      });
    }
    return { a, routesOnDay, running, meeting: meeting.sort((x, y) => x.wait! - y.wait!) };
  }));
}

/**
 * Atlas-Internal#1776 (CIV-6602): the places a ranking gives past the rows it spells out, up to the number asked for and to
 * the end of the last one's tie, so no agency of a tie is left out; a tie running past RANK_PLACES_MAX (every agency with no
 * route at the bar, fewest first) stops at the number asked for, and the answer names the rest. `counted` is in rank order.
 */
export function placesPastRows<T>(counted: readonly T[], rowsShown: number, asked: number, metric: (c: T) => number): T[] {
  if (asked <= rowsShown) return [];
  const cut = cutList(counted, Math.min(asked, RANK_PLACES_MAX), metric);
  return [...cut.rows.slice(rowsShown), ...(cut.shown + cut.tiedAtCut.length <= RANK_PLACES_MAX ? cut.tiedAtCut : [])];
}

/**
 * The agencies past the last place given that tie with it (CIV-5869), named. A long tie of agencies with no route at the bar
 * gives its count instead (CIV-6746): up to 601 names, about 15 KB, that say nothing about any of them.
 */
export function tieAtCutoff(tied: ReadonlyArray<Pick<RankCount, 'meeting'> & { a: Pick<RankEntry, 'name'> }>, { rank, given, minutes }: { rank: number; given: number; minutes: number }) {
  if (!tied.length) return {};
  if (tied.length > RANK_AGENCIES_MAX && tied.every(c => !c.meeting.length)) return { tiedAtCutoffCount: tied.length, tiedAtCutoffNote: MCP_ANSWER_NOTES.rankTiedAtNone(rank, tied.length, given, minutes) };
  return { tiedAtCutoffAgencies: tied.map(c => c.a.name), tiedAtCutoffNote: MCP_ANSWER_NOTES.rankTiedAtCutoff(rank, tied.length, given) };
}

/** A continued place keeps its schedule's end date; the sentence asking for it is said once, in rankPlacesPast (CIV-6746). */
export function withoutEndDateNote<T extends object>(row: T): Omit<T, 'scheduleValidThroughNote'> {
  const { scheduleValidThroughNote: _note, ...rest } = row as T & { scheduleValidThroughNote?: string };
  return rest;
}

/** A share of the routes running in the part of the day, as a whole percent, or null when none run. */
/** CIV-5196 (#1538): n is counted among the base, so a share over 100% is a counting bug; it throws rather than print "101%". */
export const sharePercent = (n: number, base: number): number | null => {
  // Thrown, it is the tool's normal error (runTool: isError, logged in the hosted call log with ok 0), never a wrong figure.
  if (n > base) throw new Error(`Atlas couldn't answer: its counts disagree (${n} routes meeting the bar but ${base} running), a bug Atlas logs and checks. Give no share or count from this call.`);
  return base > 0 ? Math.round((n / base) * 100) : null;
};
