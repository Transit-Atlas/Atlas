/**
 * CIV-4073 (CIV-4070 M2): route_speed and network_slow_spots, from Live's Speed files (shared/liveSpeed.ts SpeedFile,
 * one per route, built by Studio's Live run and named in studio-live/current.json). Both rank through
 * shared/liveSpeedRank.ts, the one ranking Studio's slowest stretches use too. Stuck time (M4) is not in these answers
 * until it ships and Ryan OKs it.
 */
import { periodWithHours } from '../shared/config';
import { SPEED_MINIMUMS } from '../shared/rules/live';
import { SPEED_LIST_DEFAULT, SPEED_LIST_MAX } from '../shared/rules/limits';
import { LIVE_PERIOD_KEYS, type LivePeriodKey } from '../shared/rules/periods';
import { SPEED_FILE_SCHEMA, SPEED_FILE_SUFFIX, speedFileName, speedNetworkFileName, type SpeedFile, type SpeedNetworkFile } from '../shared/liveSpeed';
import { rankNetworkStretches, rankRouteStretches, type SlowStretch } from '../shared/liveSpeedRank';
import { liveArchiveSlugsNow, liveHeldBack } from '../shared/liveAccess';
import { STUDIO_LIVE_PENDING } from '../shared/liveWording';
import { liveFiles } from '../local-api/liveFiles';
import { liveReader } from './liveData';
import { leftOutDaysOf, liveAgencyFor, liveBand, scheduleStopName } from './liveTools';
import { withScheduleStopNames } from '../shared/liveStopIds';
import { cutList, validThrough, type Args } from './toolHelpers';
import * as data from './atlasData';
import { routeName } from './routeName';
import { MCP_ANSWER_NOTES } from './answerNotes';


import { PRODUCT_NAMES } from '../shared/pageNames';
import { inputError } from '../shared/mcpInputError';
const SPEED_SOURCE = `${PRODUCT_NAMES.live}'s recordings of where vehicles were, on recorded weekdays: past service, not how the route is running right now.`;
export const SPEED_DEFINITIONS = {
  kmh: 'Average speed in km/h over the stretch in that part of the day: the total distance over the total time of the recorded weekday trips, from leaving the stretch\'s first stop to reaching its last, so time stopped at stops along the way counts.',
  stretch: `A stretch is consecutive stops joined until it is at least ${SPEED_MINIMUMS.stretchM} m long.`,
  minimums: minimumsText(SPEED_MINIMUMS.weekdays),
  // CIV-5276 (Atlas-Internal#1635): a PM peak figure on 20 trips read as under the 30-trip minimum, which is the whole day's.
  trips: `trips is how many recorded weekday trips the figure counts in its own part of the day (at least ${SPEED_MINIMUMS.tripsPerSlot}); it can be under ${SPEED_MINIMUMS.trips}, as that minimum is the stretch's across the whole day.`,
};
function minimumsText(weekdays: number): string {
  return `A figure needs a stretch recorded on at least ${weekdays} weekdays, with at least ${SPEED_MINIMUMS.trips} trips across the whole day and at least ${SPEED_MINIMUMS.tripsPerSlot} in the part of the day the figure is for; below that Atlas gives no figure.`;
}
/** CIV-4488: under a Mac-only demo weekdays minimum (the file's minWeekdays), the minimums say its number. */
const definitionsFor = (minWeekdays?: number) => (minWeekdays == null ? SPEED_DEFINITIONS : { ...SPEED_DEFINITIONS, minimums: minimumsText(minWeekdays) });

/** CIV-5508 (D2): the limit used, and a note when the one asked for was more than the most. */
function listLimit(limit: unknown): { n: number; clamped?: { limitNote: string } } {
  const n = limit == null || limit === '' ? SPEED_LIST_DEFAULT : Math.floor(Number(limit));
  if (!Number.isFinite(n) || n < 1) throw inputError(`limit must be a number from 1 to ${SPEED_LIST_MAX}.`);
  return n > SPEED_LIST_MAX ? { n: SPEED_LIST_MAX, clamped: { limitNote: MCP_ANSWER_NOTES.limitClamped(n, SPEED_LIST_MAX) } } : { n };
}

/** The routes with a Speed file for an agency, by the route key the file name carries. */
export async function speedRoutes(slug: string): Promise<string[]> {
  const prefix = `${slug}-`;
  return (await liveFiles().list())
    .filter(f => f.startsWith(prefix) && f.endsWith(SPEED_FILE_SUFFIX))
    .map(f => f.slice(prefix.length, -SPEED_FILE_SUFFIX.length))
    .filter(r => r.length > 0)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

type LiveAgency = Awaited<ReturnType<typeof liveAgencyFor>>;
/**
 * #2239 (CIV-4377): Speed files are named by Live's route id (Hamilton's "5789"); each with its rider-facing short name
 * ("11") and long name from the agency's routes (routeIdNames), so a route is asked for and shown as every other tool does.
 */
async function speedRouteNames(a: LiveAgency, ids: readonly string[]) {
  const names = await data.routeIdNames(a).catch(() => new Map<string, { name: string; longName: string | null; mode: string }>());
  return ids.map(id => { const n = names.get(id); return { id, shortName: n?.name ?? id, name: n?.name ?? id, longName: n?.longName ?? null, mode: n?.mode ?? '' }; });
}
const speedLabel = (a: LiveAgency, r: { shortName: string; longName: string | null }) => routeName(a, r.shortName, r.longName);

async function readSpeedFile(slug: string, route: string): Promise<SpeedFile | null> {
  try {
    const raw = await liveFiles().read(speedFileName(slug, route));
    const f = raw ? (JSON.parse(raw) as SpeedFile) : null;
    return f && f.schema === SPEED_FILE_SCHEMA && Array.isArray(f.stretches) ? f : null;
  } catch { return null; }
}

async function readNetworkFile(slug: string): Promise<SpeedNetworkFile | null> {
  try {
    const raw = await liveFiles().read(speedNetworkFileName(slug));
    const f = raw ? (JSON.parse(raw) as SpeedNetworkFile) : null;
    return f && f.schema === SPEED_FILE_SCHEMA && Array.isArray(f.routes) ? f : null;
  } catch { return null; }
}

const weekdaysOf = (f: { dates: string[] }) => ({ count: f.dates.length, from: f.dates[0] ?? null, to: f.dates.at(-1) ?? null });
const directionName = (f: Pick<SpeedFile, 'directionLabels'>, d: number) => f.directionLabels?.[String(d)] ?? `direction ${d}`;
// CIV-4488: under a demo weekdays minimum every figure says how many weekdays it rests on ("based on 4 weekdays").
const row = (f: Pick<SpeedFile, 'directionLabels'>, s: SlowStretch, minWeekdays?: number) => ({
  direction: directionName(f, s.directionId), from: s.fromName, to: s.toName, metres: Math.round(s.metres),
  partOfDay: periodWithHours(s.period), kmh: s.kmh, trips: s.trips,
  ...(minWeekdays != null ? { basedOn: STUDIO_LIVE_PENDING.speedBasedOnWeekdays(s.weekdays) } : {}),
});
const measuredText = (band: LivePeriodKey | null) => (band
  ? `${periodWithHours(band)}, slowest first.`
  : `Each stretch at its slowest part of the day (${LIVE_PERIOD_KEYS.map(k => periodWithHours(k)).join(', ')}), slowest first.`);

/** The agency, or the answer saying Atlas has no Speed figures for it. */
async function speedAgency(q: unknown, found?: LiveAgency) {
  const a = found ?? await liveAgencyFor(q);
  const routes = await speedRoutes(a.slug);
  if (routes.length) return { a, routes };
  const note = !liveArchiveSlugsNow().includes(a.slug)
    ? MCP_ANSWER_NOTES.speedNotRecorded(a, liveHeldBack(a.slug))
    : `${PRODUCT_NAMES.live} records ${a.name} but has no speed figures for it yet. It has the published schedule (trip_time).`;
  return { none: { agency: a.name, speed: null, note, scheduleValidThrough: validThrough(a) } };
}

export const speedHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  route_speed: async ({ agency: q, route, period: p, limit }) => {
    const band = liveBand(p) as LivePeriodKey | null;
    const { n, clamped } = listLimit(limit);
    const got = await speedAgency(q);
    if ('none' in got) return got.none;
    const { a, routes } = got;
    const want = String(route ?? '').trim().toLowerCase();
    const named = await speedRouteNames(a, routes);
    // The rider-facing name first (findRoute, as route_frequency reads it), then Live's own id, which older answers gave.
    // #2322: the route is found among all the agency's routes first, so "29" is the 29 even when only the 929 has speed
    // figures; a substring hit in the speed-only list ("29" inside "929") never stands in for it.
    const allNames = await data.routeIdNames(a).catch(() => new Map<string, { name: string; longName: string | null; mode: string }>());
    const everyRoute = [...new Map([...allNames.values()].map(n => [n.name, { shortName: n.name, name: n.name, longName: n.longName, mode: n.mode, routeIds: [] as string[] }])).values()];
    const asked = data.findRoute(everyRoute, want);
    const hit = asked
      ? named.find(r => r.shortName === asked.shortName) ?? null
      : data.findRoute(named, want) ?? named.find(r => r.id.toLowerCase() === want) ?? named.find(r => want.startsWith(`${r.id.toLowerCase()} `));
    const id = hit?.id;
    if (!id) return { agency: a.name, speed: null, routesWithFiguresCount: named.length, routesWithFigures: named.map(r => speedLabel(a, r)), note: MCP_ANSWER_NOTES.speedRoutesOnly(a, route, named.length), scheduleValidThrough: validThrough(a) };
    // CIV-5258: a file built with the map's stop IDs names its stops as the schedule does.
    const read = await readSpeedFile(a.slug, id);
    const f = read?.stopIdsOnMap ? withScheduleStopNames(read, await scheduleStopName(a)) : read;
    if (!f) return { agency: a.name, route: hit.shortName, speed: null, note: MCP_ANSWER_NOTES.noSpeedRoute(id), scheduleValidThrough: validThrough(a) };
    const { slowest, notMeasured, atLineEnds } = rankRouteStretches(f.stretches, band, f.minWeekdays);
    // CIV-5866: the slowest list is cut at the limit (50 at most, under TTC 501's 103 stretches with a figure), so
    // the fastest stretch was unreachable from it; overallSpeedRange names the extremes over every stretch with a
    // figure, and slowestShown counts the listed stretches beside it (CIV-5849), whatever the limit.
    const fastestStretch = slowest.at(-1);
    const cut = cutList(slowest, n, s => s.kmh);
    const unmeasured = cutList(notMeasured, n);
    return {
      agency: a.name, route: hit.shortName, name: speedLabel(a, hit), weekdays: weekdaysOf(f), ...leftOutDaysOf(f.leftOutDates, f.notMatched), measured: measuredText(band),
      stretches: { total: f.stretches.length, withFigure: slowest.length, withoutFigure: notMeasured.length, atLineEnds },
      ...(slowest.length && fastestStretch ? {
        overallSpeedRange: {
          slowestKmh: slowest[0].kmh, fastestKmh: fastestStretch.kmh,
          slowestStretch: row(f, slowest[0], f.minWeekdays), fastestStretch: row(f, fastestStretch, f.minWeekdays),
        },
        slowestShown: MCP_ANSWER_NOTES.speedSlowestShown(cut.shown, cut.total),
      } : {}),
      // CIV-4234: the list leaves out stretches at a line end, and says why, as Studio's list does.
      lineEnds: STUDIO_LIVE_PENDING.slowestLineEndNote,
      stretchNote: MCP_ANSWER_NOTES.speedStretchRows,
      slowest: cut.rows.map(s => row(f, s, f.minWeekdays)),
      ...(cut.truncated ? { more: `${cut.leftOut} more stretches with a figure; ask with a higher limit (at most ${SPEED_LIST_MAX}).` } : {}),
      ...(notMeasured.length ? { withoutFigure: unmeasured.rows.map(s => ({ direction: directionName(f, s.directionId), from: s.fromName, to: s.toName, why: s.reason })) } : {}),
      ...(unmeasured.truncated ? { withoutFigureMore: MCP_ANSWER_NOTES.moreLeftOut(unmeasured.leftOut, 'stretches without a figure', `ask with a higher limit (at most ${SPEED_LIST_MAX})`) } : {}),
      ...clamped,
      definitions: definitionsFor(f.minWeekdays), scheduleValidThrough: validThrough(a), source: SPEED_SOURCE,
    };
  },
  network_slow_spots: async ({ agency: q, period: p, limit }) => {
    const band = liveBand(p) as LivePeriodKey | null;
    const { n, clamped } = listLimit(limit);
    const a = await liveAgencyFor(q);
    // One read for the whole network (Live's network Speed file), within the hosted MCP's reads a call.
    const read = await readNetworkFile(a.slug);
    const nameOf = read?.routes.some(r => r.stopIdsOnMap) ? await scheduleStopName(a) : null;
    const net = read && nameOf ? { ...read, routes: read.routes.map(r => (r.stopIdsOnMap ? withScheduleStopNames(r, nameOf) : r)) } : read;
    if (!net || !net.routes.length) {
      const got = await speedAgency(q, a);
      return 'none' in got ? got.none : { agency: a.name, speed: null, note: MCP_ANSWER_NOTES.noNetworkSpeed(a), scheduleValidThrough: validThrough(a) };
    }
    const byRoute = new Map(net.routes.map(r => [r.route, r]));
    const named = new Map((await speedRouteNames(a, net.routes.map(r => r.route))).map(r => [r.id, r]));
    const ranked = rankNetworkStretches(net.routes.map(r => ({ route: r.route, stretches: r.stretches, lineEnds: r.lineEnds })), band);
    // CIV-5508 (D4): "network" is the routes with a Speed file; say how many routes Live analysed (route_reliability's list) beside them.
    const recorded = (await liveReader().manifest(a.slug))?.routes;
    const cut = cutList(ranked, n, s => s.kmh);
    return {
      agency: a.name, routesWithFigures: net.routes.length, weekdays: weekdaysOf(net), ...leftOutDaysOf(net.leftOutDates, net.notMatched),
      measured: measuredText(band), stretchesWithFigure: ranked.length, lineEnds: STUDIO_LIVE_PENDING.slowestLineEndNote,
      slowest: cut.rows.map(s => { const r = byRoute.get(s.route)!; const n = named.get(s.route)!; const label = n.shortName !== s.route || n.longName ? speedLabel(a, n) : r.title; return { route: n.shortName, ...(label ? { name: label } : {}), ...row(r, s, net.minWeekdays) }; }),
      ...(cut.truncated ? { more: MCP_ANSWER_NOTES.moreLeftOut(cut.leftOut, 'stretches with a figure', `ask with a higher limit (at most ${SPEED_LIST_MAX})`) } : {}),
      ...clamped,
      ...(Array.isArray(recorded) && recorded.length > net.routes.length ? { routesCoverage: MCP_ANSWER_NOTES.speedCoverage(net.routes.length, recorded.length, definitionsFor(net.minWeekdays).minimums) } : {}),
      ownCountNote: MCP_ANSWER_NOTES.ownCountRows,
      // Atlas-Internal#1838 (round b3 SP4): an answer named 2 of the 10 slowest stretches, then a route the list didn't have.
      ...(Math.min(n, ranked.length) > 1 ? { everyRowNote: MCP_ANSWER_NOTES.giveEveryRow(Math.min(n, ranked.length), 'stretches') } : {}),
      definitions: definitionsFor(net.minWeekdays), scheduleValidThrough: validThrough(a), source: SPEED_SOURCE,
      note: MCP_ANSWER_NOTES.speedWeekdays,
    };
  },
};
