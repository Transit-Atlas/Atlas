/**
 * The MCP's Live tools (CIV-1860): route_reliability and route_bunching, from Atlas Live's recordings through
 * shared/liveReliability.ts. Each answer states what Live has recorded for the agency (shared/liveCoverage.ts).
 */
import { withScheduleStopNames } from '../shared/liveStopIds';
import { PERIOD_LABELS, periodWithHours } from '../shared/config';
import { DAY_TYPES, dayInSentence, dayPlural } from '../shared/rules/days';
import { ALL_DAY_LABEL } from './allDayLabel';
import * as data from './atlasData';
import { liveReader } from './liveData';
import { liveArchiveSlugsNow, liveHeldBack } from '../shared/liveAccess';
import { coverageLimits, recordedRouteNames, recordsWholeFeed, routeIsRecorded } from '../shared/liveCoverage';
import { RELIABILITY_BANDS, reliabilityDefinitionText, thinEvidence } from '../shared/liveReliability';
import { needPublicAgency, type Args } from './toolHelpers';
import { MCP_ANSWER_NOTES } from './answerNotes';
import { PAGE_NAMES } from '../shared/pageNames';
import { cutoffsFrom, figuresAtCutoffs, type CutoffCounts, type Cutoffs } from '../shared/liveCutoffs';
import { inputError } from '../shared/mcpInputError';
import { joinList } from '../shared/overflowText';
import { LIVE_MIN_SAMPLE } from '../shared/rules/live';
import { excludingText, excludingWeeksText, notMatchedReason } from '../shared/liveWording';

// #2329 (CIV-4552): headways.ts reads every recorded day, so route_bunching names every day type, in the shared day words.
export const BUNCHING_DAYS = `Every day of each recorded week: ${DAY_TYPES.map(dayPlural).join(', ')} together. Atlas has no ${dayInSentence('Weekday')}-only bunching figure.`;
// CIV-5492 (Atlas-Internal#1702): since CIV-5237 a part of the day can carry a weekdays block (Monday to Friday only). The day
// text and the weekdays definition follow the file: with the block, the main figures are every day and weekdays gives the
// weekday ones; without it (a file built before), Atlas has no weekday-only figure and the definition is left out.
export const BUNCHING_DAYS_WITH_WEEKDAYS = `Every day of each recorded week (${DAY_TYPES.map(dayPlural).join(', ')} together) in each part of the day's main figures; its weekdays block gives the same weeks over ${dayPlural('Weekday')} only.`;
export const hasWeekdays = (bands: Record<string, unknown>) => Object.values(bands).some(v => !!(v as { weekdays?: unknown } | null)?.weekdays);
export const weekdaysDefinition = (on: boolean) => (on ? { weekdays: MCP_ANSWER_NOTES.weekdays } : {});
// CIV-6367 (Ryan: "Then we need to unify that dont we"): files built since carry Saturday-only and Sunday-only blocks too,
// the map's own days; each is defined only where the answer's parts of the day have it.
const hasDayBlock = (bands: Record<string, unknown>, key: string) => Object.values(bands).some(v => !!(v as Record<string, unknown> | null)?.[key]);
export const singleDaysDefinition = (bands: Record<string, unknown>) => ({
  ...(hasDayBlock(bands, 'saturdays') ? { saturdays: MCP_ANSWER_NOTES.saturdays } : {}),
  ...(hasDayBlock(bands, 'sundays') ? { sundays: MCP_ANSWER_NOTES.sundays } : {}),
});
const LIVE_SOURCE = `${PAGE_NAMES.liveProduct}'s recordings of where vehicles were, matched to the timetable: past service, not how the route is running right now.`;
/** The meaning of every Live figure, worded from the shared rules (shared/rules/live.ts), at the agency's own on-time window (CIV-2222). */
const liveDefinitions = (slug: string) => ({
  ...reliabilityDefinitionText(slug),
  shares: 'Shares are fractions: 0.093 means 9.3% of departures. Give them as percentages, never as "1 in N" or "4 in 10".',
});
const bandLabel = (k: string) => (k === 'all' ? ALL_DAY_LABEL : periodWithHours(k as keyof typeof PERIOD_LABELS));

/**
 * CIV-5166 (Atlas-Internal#1597): the days a route's late stops are counted over (every good recorded day of both weeks), where
 * any part of the day lists them, so their departures aren't read against one week's route count.
 */
/** CIV-5311: no part of the day, this week or last, has a delivered figure, while the route has other figures (its trips all too short). */
export function noDeliveredAnywhere(bands: Record<string, { thisWeek?: { delivered?: unknown; lateShare?: unknown } | null; lastWeek?: { delivered?: unknown } | null } | null | undefined>): boolean {
  const weeks = Object.values(bands).flatMap(b => (b ? [b.thisWeek, b.lastWeek] : [])).filter(w => w != null);
  return weeks.length > 0 && weeks.every(w => w!.delivered == null);
}

/** The recorded days a figure counts, as the first and last date and how many (the days stamp lateStopsDays and byDirectionDays share). */
export function recordedDays(dates: readonly string[] | undefined): { from: string; to: string; days: number } | null {
  if (!dates?.length) return null;
  const sorted = [...dates].sort();
  return { from: sorted[0], to: sorted[sorted.length - 1], days: sorted.length };
}

type RecordedDays = { from: string; to: string; days: number };

/** CIV-5623: the recorded days a band list states, as `<key>Days` plus its note, when any band has `key` rows. */
function daysOf<K extends 'lateStops' | 'byDirection'>(key: K, bands: Record<string, { [P in K]?: readonly unknown[] } | null | undefined>, dates: readonly string[] | undefined) {
  const days = recordedDays(dates);
  if (!days || !Object.values(bands).some(v => (v?.[key] as readonly unknown[] | undefined)?.length)) return null;
  return days;
}

/**
 * The recorded days figures left out for bad recordings, in the Live pages' own words; nothing when every day counted.
 * The weekly answers pass both weeks ("Excluding Oct 11 and Oct 4"); Speed passes its window's weekdays as one list
 * ("Excluding Oct 13, 14").
 */
export function leftOutDaysOf(leftOut: { thisWeek: readonly string[]; lastWeek: readonly string[]; notMatched?: readonly string[] } | readonly string[] | null | undefined, notMatched?: readonly string[]): { leftOutDays?: string; daysNotMatched?: string } {
  if (!leftOut) return {};
  // CIV-6543: a day left out because it doesn't match the timetable is named with that reason too.
  const named = Array.isArray(leftOut) ? leftOut as readonly string[] : [...(leftOut as { thisWeek: readonly string[] }).thisWeek, ...(leftOut as { lastWeek: readonly string[] }).lastWeek];
  const why = notMatchedReason((notMatched ?? (leftOut as { notMatched?: readonly string[] }).notMatched ?? []).filter(d => named.includes(d)), 'timetable')?.replaceAll('’', "'"); // Studio's text has straight apostrophes
  const reason = why ? { daysNotMatched: `${why}.` } : {};
  if (Array.isArray(leftOut)) {
    const text = excludingText(leftOut);
    return text ? { leftOutDays: text, ...reason } : {};
  }
  // Array.isArray does not narrow a readonly array union away, so the weeks shape is named here.
  const weeks = leftOut as { thisWeek: readonly string[]; lastWeek: readonly string[] };
  const text = excludingWeeksText(weeks.thisWeek, weeks.lastWeek);
  return text ? { leftOutDays: text, ...reason } : {};
}

export function lateStopsDaysOf(bands: Record<string, { lateStops?: readonly unknown[] } | null | undefined>, dates: readonly string[] | undefined): { lateStopsDays?: RecordedDays; lateStopsDaysNote?: string } {
  const days = daysOf('lateStops', bands, dates);
  return days ? { lateStopsDays: days, lateStopsDaysNote: MCP_ANSWER_NOTES.lateStopsDays } : {};
}

/**
 * CIV-5362 (Atlas-Internal#1673): route_bunching's byDirection rows count every good recorded day of the window, not one week,
 * and stated no days at all; they now carry them, as lateStops do.
 */
export function byDirectionDaysOf(bands: Record<string, { byDirection?: readonly unknown[] } | null | undefined>, dates: readonly string[] | undefined): { byDirectionDays?: RecordedDays; byDirectionDaysNote?: string } {
  const days = daysOf('byDirection', bands, dates);
  return days ? { byDirectionDays: days, byDirectionDaysNote: MCP_ANSWER_NOTES.byDirectionDays } : {};
}

/** Atlas-Internal#2135: the one block a route's answer gives: the part of the day asked for, or the whole day where "All day" was asked for; null (every block) where none was. */
const onlyBand = (p: unknown, band: string | null): string | null => band ?? (/^all/i.test(String(p ?? '')) ? 'all' : null);

export function liveBand(p: unknown): string | null {
  if (p == null || p === '' || /^all/i.test(String(p))) return null;
  // The one period parser (CIV-4001), limited to the parts of the day Live measures.
  const key = data.parsePeriod(p);
  const k = RELIABILITY_BANDS.find(b => b !== 'all' && b === key);
  if (!k) throw inputError(`Part of the day must be one of: ${ALL_DAY_LABEL}, ${RELIABILITY_BANDS.filter(b => b !== 'all').map(b => PERIOD_LABELS[b as keyof typeof PERIOD_LABELS]).join(', ')}.`);
  return k;
}
const liveWeeks = (m: { thisWeek: { from: string; to: string } | null; lastWeek: { from: string; to: string } | null }) => ({ thisWeek: m.thisWeek, lastWeek: m.lastWeek });
/**
 * #1598: a route's own weeks, from the days its figures count (its whole-day band), not the agency manifest's. The
 * manifest joins every route's weeks, and TTC's routes end on different days, so it read 8-day weeks sharing a day.
 */
type WeekDates = { dates?: readonly string[] } | null | undefined;
const span = (w: WeekDates) => (w?.dates?.length ? { from: w.dates[0], to: w.dates[w.dates.length - 1] } : null);
export const routeWeeks = (bands: Partial<Record<string, { thisWeek?: WeekDates; lastWeek?: WeekDates } | null | undefined>>, m: Parameters<typeof liveWeeks>[0]) => {
  const b = bands.all ?? Object.values(bands).find(v => v?.thisWeek?.dates?.length);
  const thisWeek = span(b?.thisWeek), lastWeek = span(b?.lastWeek);
  return thisWeek || lastWeek ? { thisWeek, lastWeek } : liveWeeks(m);
};
/** Any public agency, whether or not its route files are on hand: Live figures don't need them. */
/** Atlas-Internal#1560: the recorded routes a ranking neither lists nor holds. `recorded` is already in the ranking's names
 *  (recordedRouteNames, Atlas-Internal#1579: MBTA 741 is SL1, Mattapan stays Mattapan), so the two lists compare as they are. */
export function recordedNotRanked(recorded: readonly string[], rankedOrHeld: readonly string[]): string[] {
  const listed = new Set(rankedOrHeld);
  return [...new Set(recorded)].filter(x => !listed.has(x));
}
/** The routes Live has figures for, by the names its files use. */
export const liveRouteNames = async (slug: string): Promise<readonly string[] | null> => (await liveReader().manifest(slug))?.routes ?? null;
export async function liveAgencyFor(q: unknown) {
  return needPublicAgency(q);
}
async function liveAgency(a: Parameters<typeof data.routeIdNames>[0]) {
  const [manifest, coverage] = await Promise.all([liveReader().manifest(a.slug), liveReader().coverage(a.slug)]);
  // Atlas-Internal#1579: the recorded routes by the names Live's ranking uses, read from the agency's own route ids, so limits
  // and the ranking name the same routes (MBTA SL1, not 741; Mattapan, which the stored number-only list leaves out).
  // CIV-5493 (Atlas-Internal#1703): read for every agency, not only where the stored list is a list: the stored reading
  // tries route numbers only, so a letter-named filter (SF Muni's J, K, L, M, N, T) found none and fell back to "every route".
  // CIV-7235 (Atlas-Internal#2278): with the ones out for a break, which the schedule doesn't have (MiWay's 126 and 135 over the holidays).
  const stopped = coverage ? await data.stoppedRouteIdNames(a).catch(() => []) : [];
  const recorded = coverage
    ? recordedRouteNames(a.slug, new Map([...stopped, ...await data.routeIdNames(a).catch(() => new Map())])) ?? coverage.routes
    : undefined;
  // Each answer states what Live has recorded for the agency (CIV-1860, Ryan: "mention the limits right now if applicable").
  const limits = coverage ? coverageLimits(coverage, manifest?.routes.length ?? 0, undefined, recorded) : undefined;
  if (!manifest) {
    const note = !liveArchiveSlugsNow().includes(a.slug)
      ? MCP_ANSWER_NOTES.liveNotRecorded(a, liveHeldBack(a.slug))
      : MCP_ANSWER_NOTES.liveNoFiguresYet(a);
    return { none: { agency: a.name, live: null, note, ...(limits ? { limits } : {}) } };
  }
  return { manifest, limits, recorded };
}
/**
 * CIV-5320 (Atlas-Internal#1662): Live names a route as the ranking does (the GTFS short name, else the route id; shortOf in
 * scripts/live/liveArchiveAnalysis.ts). A route's own short name, then its route ids, is the name Live has for it; null where
 * none matches, or where one tier matches more than one of Live's names (never a guess).
 */
export function liveNameOf(found: { shortName: string; routeIds?: readonly string[] }, live: readonly string[]): string | null {
  for (const tier of [[found.shortName], found.routeIds ?? []]) {
    const wanted = new Set(tier.filter(Boolean).map(n => n.toLowerCase()));
    const hits = [...new Set(live.filter(r => wanted.has(r.toLowerCase())))];
    if (hits.length) return hits.length === 1 ? hits[0] : null;
  }
  return null;
}
/** The one of Live's route names a route typed by its full name ("Viva Yellow") is, found with route_frequency's matcher (data.findRoute) over the schedule's routes. */
async function liveNameFor(a: Parameters<typeof data.routeList>[0], route: unknown, live: readonly string[]): Promise<string | null> {
  const q = String(route ?? '').trim();
  if (!q || !live.length) return null;
  for (const day of DAY_TYPES) {
    const found = data.findRoute(await data.routeList(a, day).catch(() => []), q);
    const name = found && liveNameOf(found, live);
    if (name) return name;
  }
  return null;
}
async function inSchedule(a: Parameters<typeof data.routeList>[0], route: unknown): Promise<boolean> {
  for (const day of DAY_TYPES) if (data.findRoute(await data.routeList(a, day).catch(() => []), String(route ?? '').trim())) return true;
  return false;
}
/** CIV-5258: the schedule's name for a stop ID (stop_frequency's), for Live files built with the map's stop IDs. */
export async function scheduleStopName(a: Parameters<typeof data.stopsOf>[0]): Promise<(id: string) => string | undefined> {
  const names = new Map((await data.stopsOf(a).catch(() => [])).map(s => [s.id, s.name]));
  return id => names.get(id);
}
/**
 * CIV-7150 (Atlas-Internal#2249): whether Live's own files hold anything for a route: figures, or a reason they are held back. The TTC's
 * recorder keeps every route the feed sends, and the feed never sends the subway, so Line 2 has neither. Neither doesn't prove it isn't
 * recorded: Hamilton 12, seen on Live at 8:35 AM on Dec 24, had dropped out of both. So an answer says only that Live has no figures.
 * True where the files can't be read, and where the recorder names its routes: those are recorded with or without figures (MBTA's B).
 */
export async function routeInLiveFiles(slug: string, route: { shortName: string; routeIds: readonly string[] }): Promise<boolean> {
  if (!recordsWholeFeed(slug)) return true;
  const reader = liveReader();
  const [manifest, ranking] = await Promise.all([reader.manifest(slug), reader.ranking(slug)]).catch(() => [null, null] as const);
  if (!manifest || !ranking) return true;
  const own = new Set([route.shortName, ...route.routeIds].filter(Boolean).map(n => n.toLowerCase()));
  return [...manifest.routes, ...ranking.held.map(h => h.route)].some(n => own.has(n.toLowerCase()));
}
async function liveRoute(a: Parameters<typeof data.routeList>[0], m: { routes: string[] }, route: unknown, limits?: string[]) {
  const q = String(route ?? '').trim().toLowerCase();
  const id = m.routes.find(r => r.toLowerCase() === q) ?? m.routes.find(r => q.startsWith(`${r.toLowerCase()} `)) ?? await liveNameFor(a, route, m.routes);
  if (!id) {
    // CIV-4555: a route Live records but has no figures for is held back by the quality check, or has none yet; only a
    // route it doesn't record at all is "not one of them" (the limits line lists what it records).
    const heldRoutes = (await liveReader().ranking(a.slug))?.held ?? [];
    const heldName = heldRoutes.some(h => h.route.toLowerCase() === q) ? null : await liveNameFor(a, route, heldRoutes.map(h => h.route));
    const held = heldRoutes.find(h => h.route.toLowerCase() === q) ?? heldRoutes.find(h => h.route === heldName);
    if (held) return { none: { agency: a.name, route: held.route, live: null, held: true, ...(held.reason ? { note: held.reason } : {}), ...(limits ? { limits } : {}) } };
    // CIV-5248: a recorder that keeps every route (the TTC's) matches any name, so the route must also be in the schedule.
    if (q && routeIsRecorded(a.slug, [String(route).trim()]) && await inSchedule(a, route)) return { none: { agency: a.name, live: null, note: MCP_ANSWER_NOTES.noLiveRoute(String(route).trim()), ...(limits ? { limits } : {}) } };
    return { none: { agency: a.name, live: null, routesWithFigures: m.routes, note: MCP_ANSWER_NOTES.liveRoutesOnly(a, route), ...(limits ? { limits } : {}) } };
  }
  const raw = await liveReader().route(a.slug, id);
  if (!raw) return { none: { agency: a.name, live: null, note: MCP_ANSWER_NOTES.noLiveRoute(id) } };
  // CIV-5258 (Atlas-Internal#1615): a file built with the map's stop IDs names its stops as the schedule does.
  const file = raw.stopIdsOnMap ? withScheduleStopNames(raw, await scheduleStopName(a)) : raw;
  return { file };
}

/**
 * Planners' own cutoffs (CIV-1869, Ryan: defaults stay, rankings use the defaults, a custom cutoff is labelled beside
 * its figure). The standard figures stay as they are; each week gains `atYourCutoffs`, worked out from the counts the
 * route file keeps, which are then left out of the answer.
 */
const STANDARD_RANKING = 'Rankings and ranked stops always use the standard cutoffs in definitions.';
type WeekWithCounts = { cutoffCounts?: CutoffCounts } | null;
function withoutCounts<T extends WeekWithCounts>(w: T): T {
  if (!w) return w;
  const { cutoffCounts: _drop, ...rest } = w;
  return rest as T;
}
function weekAtCutoffs<T extends WeekWithCounts>(w: T, cut: Cutoffs, custom: Array<keyof Cutoffs>) {
  if (!w) return w;
  return { ...withoutCounts(w), ...(custom.length ? { atYourCutoffs: figuresAtCutoffs(w.cutoffCounts, cut, custom) } : {}) };
}

/**
 * CIV-1615 (Atlas-Internal#1615): Live's direction numbers aren't the schedule's (TTC 505's 0 is westbound in Live, eastbound
 * in route_frequency), so, as CIV-5258 did for the directions list, the delivered-by-hour rows carry the direction's label
 * (directions[directionId]), never the number.
 */
export function withDirectionLabels<T>(value: T, labels: Readonly<Record<string, string>>): T {
  if (Array.isArray(value)) return value.map(v => withDirectionLabels(v, labels)) as T;
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'byHourDirection' && Array.isArray(v)
    ? v.map(({ directionId, ...row }: { directionId?: number }) => ({ direction: labels[String(directionId)] ?? null, ...row }))
    : withDirectionLabels(v, labels)])) as T;
}

/** CIV-5478: the parts of the day left out for too few trips (the one asked, or all of them), said, so none reads as unmeasured. */
function fewTripsNote(fewTrips: readonly string[] | undefined, band: string | null): { fewTrips?: string } {
  const parts = (fewTrips ?? []).filter(k => !band || k === band).map(k => bandLabel(k));
  return parts.length ? { fewTrips: MCP_ANSWER_NOTES.fewTripsParts(joinList(parts)) } : {};
}

/**
 * CIV-5923 (Atlas-Internal#1792): a part of the day whose weeks have no bunching figure and no stop with a gap counted says
 * why, so null weeks and an empty stop list aren't read as missing data.
 */
export function bunchingNoGapsNote(band: string, v: { thisWeek: unknown; lastWeek: unknown; byDirection: ReadonlyArray<{ worstStops: ReadonlyArray<{ departures?: number | null }> }> }): { noGapsNote?: string } {
  const noStop = v.byDirection.every(d => d.worstStops.every(st => !st.departures));
  return v.thisWeek == null && v.lastWeek == null && noStop ? { noGapsNote: MCP_ANSWER_NOTES.bunchingNoGaps(bandLabel(band)) } : {};
}

/** The Live tools (CIV-1860). The hosted pilot hides them until Ryan decides whether testers see Live figures. */
export const LIVE_TOOLS: readonly string[] = ['route_reliability', 'route_bunching', 'route_now', 'network_now', 'stop_now', 'route_speed', 'network_slow_spots'];

/**
 * CIV-5442 (#1693): a part of the day's direction rows with each worst stop that counts fewer departures than Live's
 * minimum (thinEvidence) marked thin, and the note that says so where any is.
 */
export function withThinStops<S extends { departures?: number | null }, D extends { worstStops: S[]; stopsMeasured?: number }>(byDirection: D[]): { byDirection: Array<Omit<D, 'stopsMeasured'> & { worstStops: Array<S & { thin?: true }>; worstStopsMore?: string }>; thinStopsNote?: string } {
  // CIV-5508 (D12): worstStops is the worst few of the stops measured; where the file counts them, a cut says how many were.
  // CIV-5923: a file written before routeBunching left out unmeasured stops can still list one with 0 departures.
  const rows = byDirection.map(({ stopsMeasured, ...d }) => ({
    ...d, worstStops: d.worstStops.filter(st => st.departures !== 0).map(st => (thinEvidence(st.departures) ? { ...st, thin: true as const } : st)),
    ...(stopsMeasured != null && stopsMeasured > d.worstStops.length ? { worstStopsMore: MCP_ANSWER_NOTES.shownOf(d.worstStops.length, stopsMeasured, 'these are the stops with the largest share of bunched or gapped departures; Atlas gives no list of the rest') } : {}),
  }));
  return { byDirection: rows, ...(rows.some(d => d.worstStops.some(st => 'thin' in st)) ? { thinStopsNote: MCP_ANSWER_NOTES.bunchingThinStops } : {}) };
}

/**
 * CIV-5534 (Atlas-Internal#1719): route_reliability's and route_bunching's answer for a part of the day the route has no
 * figure for: a note naming the parts that do, never an empty byPartOfDay with no reason (TTC 510 and 310, "Late").
 */
export function partOfDayMissing(band: string | null | undefined, fileBands: Record<string, unknown>, fewTrips?: readonly string[]): { partOfDayNote?: string } {
  // A part of the day held back for too few trips has its own reason (fewTripsNote, CIV-5478).
  if (!band || fileBands[band] || fewTrips?.includes(band)) return {};
  const have = Object.entries(fileBands).filter(([, v]) => v).map(([k]) => bandLabel(k));
  return { partOfDayNote: MCP_ANSWER_NOTES.partOfDayMissing(bandLabel(band), have) };
}

type BandWeeks = { thisWeek?: { late?: { share: number; departures: number } | null } | null; lastWeek?: { late?: { share: number; departures: number } | null } | null } | null;
/**
 * Atlas-Internal#2063: the parts of the day whose late share changed most between the two weeks (every one tied at the most,
 * at the precision given), leaving out the whole day and any week under Live's own minimum of departures.
 */
export function lateMovedMost(bands: Readonly<Record<string, BandWeeks>>): Array<{ partOfDay: string; lastWeek: number; thisWeek: number }> {
  const rows = Object.entries(bands).flatMap(([k, v]) => {
    const now = v?.thisWeek?.late, was = v?.lastWeek?.late;
    return k === 'all' || !now || !was || now.departures < LIVE_MIN_SAMPLE || was.departures < LIVE_MIN_SAMPLE ? [] : [{ partOfDay: bandLabel(k), lastWeek: was.share, thisWeek: now.share }];
  });
  const moved = (r: { lastWeek: number; thisWeek: number }) => Math.round(Math.abs(r.thisWeek - r.lastWeek) * 1000);
  const most = Math.max(0, ...rows.map(moved));
  return rows.length > 1 && most > 0 ? rows.filter(r => moved(r) === most) : [];
}

export const liveHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  route_reliability: async ({ agency: q, route, period: p, late_after_min, early_before_min }) => {
    const band = liveBand(p);
    const only = onlyBand(p, band);
    const { cutoffs, custom } = cutoffsFrom({ late_after_min, early_before_min });
    const a = await liveAgencyFor(q);
    const live = await liveAgency(a);
    if ('none' in live) return live.none;
    if (route == null || String(route).trim() === '') {
      const r = await liveReader().ranking(a.slug);
      if (!r) return { agency: a.name, ranking: null, note: MCP_ANSWER_NOTES.noLiveRanking };
      const routes = [...r.routes].sort((x, y) => (y.lateShare ?? -1) - (x.lateShare ?? -1)).map(x => ({ route: x.route, name: x.titleLabel, lateShare: x.lateShare, lateShareLastWeek: x.lateLastWeek, departures: x.lateN, bunchedOrGappedShare: x.bunchingShare, deliveredShare: x.deliveredShare }));
      // #2319 (CIV-4542): the routes late more often than last week, listed, so a claim like "the only one" is read, not worked out.
      const lateMore = routes.filter(x => x.lateShare != null && x.lateShareLastWeek != null && x.lateShare > x.lateShareLastWeek).map(x => x.route);
      // Atlas-Internal#1560: routes Live records that the ranking can't list (the TTC's buses: Live publishes route figures for its
      // streetcars only) are named with the reason, so the ranking's count never silently disagrees with limits.
      const unlisted = recordedNotRanked(Array.isArray(live.recorded) ? live.recorded : [], [...routes.map(x => x.route), ...r.held.map(h => h.route)]);
      return { agency: a.name, ...liveWeeks(live.manifest), weekNote: MCP_ANSWER_NOTES.rankingWeek, ...leftOutDaysOf(r.weekly?.leftOutEverywhere, r.weekly?.notMatched), measured: 'Whole day, this week, most often late first.', ...(band ? { periodNotApplied: MCP_ANSWER_NOTES.rankingWholeDay(bandLabel(band)) } : {}), routesListed: routes.length, // CIV-4902 (round 5 LL4): the count, not the assistant's
         ...(unlisted.length ? { recordedNotRanked: unlisted, recordedNotRankedNote: MCP_ANSWER_NOTES.recordedNotRanked(unlisted.length) } : {}), ...(custom.length ? { cutoffs: `${STANDARD_RANKING} Ask about one route for figures at your own cutoff.` } : {}), routes, lateMoreThanLastWeek: lateMore, lateMoreThanLastWeekNote: MCP_ANSWER_NOTES.lateMoreThanLastWeek, held: r.held.map(h => ({ route: h.route, ...(h.reason ? { reason: h.reason } : {}) })), ...(live.limits ? { limits: live.limits } : {}), definitions: liveDefinitions(a.slug), source: LIVE_SOURCE };
    }
    const f = await liveRoute(a, live.manifest, route, live.limits);
    if ('none' in f) return f.none;
    const bands = Object.fromEntries(Object.entries(f.file.reliability.bands).filter(([k]) => !only || k === only)
      .map(([k, v]) => [bandLabel(k), v && withDirectionLabels({ ...v, thisWeek: weekAtCutoffs(v.thisWeek, cutoffs, custom), lastWeek: weekAtCutoffs(v.lastWeek, cutoffs, custom) }, f.file.reliability.directions)]));
    const missingRel = partOfDayMissing(only, f.file.reliability.bands, f.file.reliability.fewTrips);
    // #2320 (CIV-4540): every part of the day's late stops in one list, so a claim about all of them is read, not assembled.
    const everyPart = new Map<string, { stopId: string; name: string; direction: string; mostDelayMin: number; partsOfDay: string[] }>();
    // Atlas-Internal#1559: read from every part of the day, not only the one asked, so the list is what its name says (the 501's
    // Evening-only call called Jarvis and Church late "in the evening only", though both are Midday late stops too).
    for (const [part, v] of Object.entries(f.file.reliability.bands).map(([k, v]) => [bandLabel(k), v] as const)) for (const s of v?.lateStops ?? []) {
      const k = `${s.stopId}::${s.direction}`;
      const e = everyPart.get(k) ?? everyPart.set(k, { stopId: s.stopId, name: s.name, direction: s.direction, mostDelayMin: s.typicalDelayMin, partsOfDay: [] }).get(k)!;
      e.mostDelayMin = Math.max(e.mostDelayMin, s.typicalDelayMin);
      e.partsOfDay.push(part);
    }
    const movedMost = !only && f.file.reliability.weeksComparable ? lateMovedMost(f.file.reliability.bands) : [];
    const lateStopsEveryPart = [...everyPart.values()].sort((x, y) => y.mostDelayMin - x.mostDelayMin);
    return { agency: a.name, route: f.file.routeTitle, ...routeWeeks(f.file.reliability.bands, live.manifest), // CIV-5258: Live's direction numbers aren't the schedule's (TTC 505's 0 is westbound there, eastbound in route_frequency), so
    // only the labels are given.
    directions: Object.values(f.file.reliability.directions), weeksComparable: f.file.reliability.weeksComparable, ...(movedMost.length ? { movedMost, movedMostNote: MCP_ANSWER_NOTES.lateMovedMost } : {}), days: hasWeekdays(bands) ? MCP_ANSWER_NOTES.reliabilityDaysWithWeekdays : MCP_ANSWER_NOTES.reliabilityDays, byPartOfDay: bands, ...leftOutDaysOf(f.file.reliability.leftOut), ...fewTripsNote(f.file.reliability.fewTrips, only), ...missingRel, ...(band ? { onePartOfDay: MCP_ANSWER_NOTES.reliabilityOnePart(bandLabel(band)) } : {}), ...lateStopsDaysOf(bands, f.file.reliability.dates), ...(Object.values(bands).some(v => (v as { lateStops?: unknown[] } | null)?.lateStops?.length) ? { lateStopsVsRoute: MCP_ANSWER_NOTES.lateStopsVsRoute } : {}), ...(lateStopsEveryPart.length ? { lateStopsEveryPart, lateStopsNote: MCP_ANSWER_NOTES.lateStopsEveryPart } : {}), ...(live.limits ? { limits: live.limits } : {}), definitions: { ...liveDefinitions(a.slug), typicalDelayMin: MCP_ANSWER_NOTES.typicalDelayMin, deliveredByHourDirection: MCP_ANSWER_NOTES.deliveredByHourDirection, ...weekdaysDefinition(hasWeekdays(bands)), ...singleDaysDefinition(bands) }, ...(custom.length ? { cutoffs: `atYourCutoffs gives each figure at the cutoff asked for, worded beside it: share, and count of outOf (count meets the cutoff; outOf is every departure or gap counted); give it with that wording. ${STANDARD_RANKING}` } : {}), ...(noDeliveredAnywhere(f.file.reliability.bands) ? { deliveredNote: MCP_ANSWER_NOTES.noDelivered } : {}), source: LIVE_SOURCE };
  },
  route_bunching: async ({ agency: q, route, period: p, bunched_within_min, gapped_factor }) => {
    const band = liveBand(p);
    const only = onlyBand(p, band);
    const { cutoffs, custom } = cutoffsFrom({ bunched_within_min, gapped_factor });
    const a = await liveAgencyFor(q);
    const live = await liveAgency(a);
    if ('none' in live) return live.none;
    const f = await liveRoute(a, live.manifest, route, live.limits);
    if ('none' in f) return f.none;
    const bands = Object.fromEntries(Object.entries(f.file.bunching.bands).filter(([k]) => !only || k === only).map(([k, v]) => {
      if (!v) return [bandLabel(k), v];
      const { cutoffCounts, ...rest } = v;
      // CIV-5258: each direction by its label only; Live's direction numbers aren't the schedule's.
      return [bandLabel(k), { ...rest, ...withThinStops(rest.byDirection.map(({ directionId: _n, ...d }) => d)), ...bunchingNoGapsNote(k, rest), ...(custom.length ? { atYourCutoffs: { thisWeek: figuresAtCutoffs(cutoffCounts?.thisWeek, cutoffs, custom), lastWeek: figuresAtCutoffs(cutoffCounts?.lastWeek, cutoffs, custom) } } : {}) }];
    }));
    return { agency: a.name, route: f.file.routeTitle, ...routeWeeks(f.file.reliability.bands, live.manifest), days: hasWeekdays(bands) ? BUNCHING_DAYS_WITH_WEEKDAYS : BUNCHING_DAYS, byPartOfDay: bands, ...leftOutDaysOf(f.file.bunching.leftOut), ...fewTripsNote(f.file.bunching.fewTrips, only), ...partOfDayMissing(only, f.file.bunching.bands, f.file.bunching.fewTrips), ...byDirectionDaysOf(bands, f.file.bunching.dates), ...(live.limits ? { limits: live.limits } : {}), definitions: { ...liveDefinitions(a.slug), typicalGapMin: MCP_ANSWER_NOTES.typicalGapMin, ...weekdaysDefinition(hasWeekdays(bands)), ...singleDaysDefinition(bands) }, ...(custom.length ? { cutoffs: `Only atYourCutoffs uses the cutoffs asked for. badShare, bunchedShare and byDirection (pattern, formsAt, worstStops) keep the standard cutoffs in definitions, so they differ from atYourCutoffs: never mix them. atYourCutoffs gives bunched and gapped at the cutoffs asked for, each worded beside it: share, and count of outOf (count is the gaps bunched or gapped; outOf is every gap counted); give them with that wording. At your own cutoffs there is no combined bunched-or-gapped share, since one gap could count as both. ${STANDARD_RANKING}` } : {}), source: LIVE_SOURCE, note: MCP_ANSWER_NOTES.bunchingStart };
  },
};
