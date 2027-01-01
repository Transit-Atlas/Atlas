/**
 * route_now (CIV-1870): how a route is running right now, from the Live recorder's last half hour. CIV-3173 (the Live
 * core): each direction's vehicles and the gaps between them come from shared/liveCore.ts, the Live map's and Studio's own
 * calculation, so route_now says what the map's card says; the stop-by-stop extras (bunched and gapped stretches, longest
 * wait) come from shared/liveNow.ts. Served by the local MCP and the hosted Worker (workers/atlas-mcp).
 */
import { periodWithHours } from '../shared/config';
import { routeInLiveFiles } from './liveTools';
import { routeName } from './routeName';
import { clockMinutesBetween, clockTime } from '../shared/timeText';
import { weekdayDate } from '../shared/dateText';
import { serviceDayOf } from '../shared/serviceDay';
import { agencyNow } from './nowClock';
import { localParts } from '../shared/liveVehicleDelay';
import { DAY_TYPES, type DayType } from '../shared/rules/days';
import { MINUTES_PER_DAY, periodKeyForHour } from '../shared/rules/periods';
import { LIVE_AGENCY_TIMEZONES } from '../shared/livePollingConfig';
import { liveArchiveSlugsNow, liveHeldBack, recordingSlugsNow } from '../shared/liveAccess';
import { routeIsRecorded } from '../shared/liveCoverage';
import { bunchedText, cutoffsFrom, gappedText } from '../shared/liveCutoffs';
import { NOW_RECENT_MIN, NOW_WINDOW_MIN, directionOtherPatternStops, directionStopsInOrder, gapKind, loneTripTowards, nowDirections, routeNow, type NowRouteRow } from '../shared/liveNow';
import { isLiveEligibleSlug } from '../shared/livePollingConfig';
import { readLiveStop, readLiveVehicles } from './liveStopData';
import { vehicleCardName } from '../shared/vehicleCardModel';
import { GENERIC_VEHICLE } from '../shared/format';
import { AT_STOP_LABEL, NEXT_STOP_LABEL } from '../shared/liveWording';
import { STOP_NOW_DEFAULT_ARRIVALS, STOP_NOW_MAX_ARRIVALS, STOP_NOW_MAX_SIDES } from '../shared/rules/live';
import { liveAgencyCoverage, recentFromSnapshots, routeDirectionsNow, type DirectionNow } from '../shared/liveCore';
import { inferLiveDirection } from '../shared/liveDirection';
import type { SegmentDelayData } from '../shared/liveSegmentData';
import { liveLineText, type LiveRowGap } from '../shared/liveWording';
import { liveFiles } from '../local-api/liveFiles';
import * as data from './atlasData';
import { nowSec, nowSource } from './liveNowData';
import { routeKeyForShortName } from '../shared/routeKey';
import { routeDirectionOverrides } from '../shared/routeCardDirectionGroups';
import { liveScheduledRows, notRunningLine, scheduledAtMinute } from '../shared/liveScheduledHeadway';
import { liveDirectionName, liveDirectionNamesFromFeatures, liveDirectionNamesFromRows } from '../shared/liveGrouping';
import { cutList, needPublicAgency, noExactRouteNameNote, type Args } from './toolHelpers';
import { latestSnapshot } from '../shared/liveSource';
import { liveRecorderFeed } from '../shared/liveRecorderFeeds';
import { networkCountAnswer, networkCountFrom } from '../shared/liveNetworkCount';
import { fleetNetworkText } from '../shared/studioWording';
import { MCP_ANSWER_NOTES } from './answerNotes';

import { PRODUCT_NAMES } from '../shared/pageNames';
import { STUDIO_FLEET_PAGE } from './pageWords';
import { livePaceSec } from '../shared/rules/live';
import { joinList } from '../shared/overflowText';
import { inputError } from '../shared/mcpInputError';
import { sixtiethsToTenth } from '../shared/liveFormat';
/**
 * Where route_now's and vehicles_now's figures come from. CIV-5437 (#1690): each agency's reading pace, from the recorder's
 * own setting (livePaceSec: the TTC every 30 s, Hamilton every minute, SF every 90 s), never one fixed "one a minute".
 */
export const nowSourceText = (slug: string) => `${PRODUCT_NAMES.live}'s recordings of where each vehicle was, one reading ${paceWords(livePaceSec(slug))}, over the last half hour: gaps are measured from when vehicles passed stops, not guessed from speed.`;
// The recorder's pace, not a headway, so it is worded here rather than by frequencyDisplay.
const paceWords = (sec: number) => (sec === 60 ? 'every minute' : 'every ' + (sec % 60 === 0 ? `${sec / 60} minutes` : `${sec} seconds`));
/** What each part of a route_now answer means. */
const WENT_PAST_MEANING = "Stops a vehicle was seen before and after, but not passing, since the last vehicle seen there (#1573): it went another way (a diversion) or its readings there were lost. Atlas can't tell which; don't call these a gap or say no vehicle came. Each stretch lists its stops in stopNames. They are left out of gappedNow, noneSeen and longestWait.";
const NOW_MEANING = {
  gap: 'A gap is the time between two vehicles passing the same stop, whichever branch they run.',
  readingSummary: "Each direction's counts now, ahead of the detail: the vehicles on it, how many are standing, and how many bunched, gapped and none-seen stretches it has. Give every direction's counts, and name each stretch counted by its stops (the direction's own lists below).",
  bunchedNow: `Stretches of stops where the last two vehicles passed within the bunched cutoff, the later one in the last ${NOW_RECENT_MIN} minutes; minutes is the closest pair, minAgo when the later one passed.`,
  gappedNow: 'Stretches of stops where the time since the last vehicle seen there is longer than the gapped cutoff; minutes is the longest wait so far.',
  noneSeen: `Stops where the route is scheduled now but no vehicle was seen passing in the whole ${NOW_WINDOW_MIN} minutes: either none ran there, or vehicles ran another way (a diversion). Say both are possible; don't call it a gap.`,
  longestWait: 'The stop with the longest time since the last vehicle seen there.',
  stopsInOrder: "Each direction's stops in order along its main pattern (the one most trips run), first to the last listed stop: use it to say whether a stop is before or after a bunched or gapped stretch. Where a direction has continuesTo, its stopsInOrder list stops short there: the route continues to that stop, and the stops between the last listed stop and it are not listed. otherPatterns counts its branches and short turns, which share most of these stops.",
  otherPatternStops: "The stops the direction's other patterns (branches, short turns, a different street) serve that stopsInOrder doesn't, in order: after is the stopsInOrder stop just before them, then the one just after (null where the pattern ends there). A vehicle or stretch at one of these stops is on that other pattern, not off the route.",
  stopNames: "Each bunchedNow, gappedNow and noneSeen stretch lists every stop in it, in order (stopNames): a stop is inside the stretch when it is in that list. A stretch on a branch or short turn can hold stops that stopsInOrder doesn't.",
  vehicles: `vehiclesNow counts the vehicles on this direction now, as the Live map's route card counts them; standingNow, of the vehicles seen on it, those that haven't moved in ${NOW_RECENT_MIN} minutes (at a terminal, held, out of service).`,
  vehiclesWhere: `Where each vehicle on this direction is now, front of the line first (by how close each is to the end of its own trip's line, so a branch or short turn that ends elsewhere mixes in by that measure): the last stop it was seen passing in the last ${NOW_WINDOW_MIN} minutes and how many minutes ago (passedMinAgo), and its number and stop as the Live map's vehicle card shows them (nextStop for the card's "${NEXT_STOP_LABEL}", atStop for "${AT_STOP_LABEL}"; left out when the feed gives none or the map doesn't show the vehicle now). stopsNotSeenPassed: how many of the line's stops lie between the last stop passed and that next stop, which Atlas didn't see it pass: say the next stop is that many stops on, never that it comes right after the last stop passed. standing: it hasn't moved in ${NOW_RECENT_MIN} minutes. Atlas gives a passing time only for that last stop: asked when a vehicle passed any other stop, say Atlas has no time for it rather than estimate one (#2217). Each vehicle is under the direction the Live map's card gives its trip, so a car that has just turned at a terminal is at the back of its new direction; the list can differ by one or two from vehiclesNow while cars turn.`,
  gapsNow: "The gaps between this direction's vehicles now, in the Live map's route card's own words (\"3–5 min apart now\"): how long ago the vehicle ahead passed the spot where the one behind is. Missing when too few were measured. This is the vehicles' spacing along the line, not a verdict: whether gaps are too far apart or bunched comes from bunchedNow and gappedNow, measured where vehicles pass stops.",
  lastHalfHour: `Every gap at every stop in the last ${NOW_WINDOW_MIN} minutes, and the shares bunched and gapped. A wait since the last vehicle already long enough to count as gapped (gappedNow) is counted as a gapped gap (CIV-5277).`,
};

/** The agency's local clock: day of the week, hour and minutes after midnight. */
function localClock(sec: number, timeZone: string) {
  const p = localParts(sec, timeZone);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { dow: new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay(), hour: p.hour, minutes: p.hour * 60 + p.minute, date: `${p.year}-${pad(p.month)}-${pad(p.day)}` };
}

/** A reading's local day and time, from the shared date and time words (CIV-4001): "Thu, Dec 4, 5:40 PM". */
function localStamp(sec: number, timeZone: string) {
  const c = localClock(sec, timeZone);
  return `${weekdayDate(c.date)}, ${clockTime(c.minutes)}`;
}

/**
 * CIV-4002: a route's directions named as the Live map names them. The map reads the whole route file, every day's
 * shapes, so this reads the route's rows for every day type.
 */
async function liveNames(a: Parameters<typeof data.routeList>[0], route: { name: string; shortName?: string | null }) {
  const short = route.shortName || route.name;
  // CIV-4019: a store with the route file (local) names directions from the shapes, as the map does; the split release
  // (hosted) has no shapes, so its rows carry the map's label, stamped when the release is built.
  const features = await data.currentStore().routeFeatures(a.slug);
  if (features) return liveDirectionNamesFromFeatures(features as unknown as GeoJSON.Feature[], short);
  const rows = (await Promise.all(DAY_TYPES.map(async day => {
    const r = await data.findRouteOn(a, short, day);
    return r ? (await data.routeWithRows(a, day, r)).rows as unknown as NowRouteRow[] : [];
  }))).flat();
  return liveDirectionNamesFromRows(rows);
}

/** The route's Live analysis (its line, timetable and trips), the file the Live card reads; null where Live has none. */
async function routeAnalysis(slug: string, route: string): Promise<(SegmentDelayData & { tripDirections?: Record<string, string[]>; directionLabels?: Record<string, string> }) | null> {
  try {
    const raw = await liveFiles().read(`${slug}-${route}-segments.json`);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

/** The core's direction that shares most vehicles with one of route_now's (their direction numbers can differ). */
function pairedCore(core: readonly DirectionNow[], ids: readonly string[]): DirectionNow | null {
  const mine = new Set(ids);
  let best: DirectionNow | null = null, most = 0;
  for (const d of core) { const n = d.vehicleIds.filter(id => mine.has(id)).length; if (n > most) { best = d; most = n; } }
  return best;
}

/**
 * CIV-4527: the one agency check every Live tool runs: the agency asked about (or the same "no agency matches" error),
 * whether the Live map covers it (isLiveEligibleSlug: Spokane on the Mac only, CIV-4212), and its recording: not recorded
 * (not in LIVE_ARCHIVE_SLUGS), paused (archived but not in RECORDING_SLUGS) or recording. Each tool keeps its own words.
 */
async function liveToolAgency(q: unknown) {
  const a = await needPublicAgency(q);
  const recording = !liveArchiveSlugsNow().includes(a.slug) ? 'notRecorded' as const : !recordingSlugsNow().includes(a.slug) ? 'paused' as const : 'recording' as const;
  return { a, liveMap: isLiveEligibleSlug(a.slug), recording };
}


/**
 * CIV-5163 (#1594): a live gap at a stop with its kind. Without a scheduled gap there only "bunched" can be told (King & Spadina
 * east, 504: a 13.5 min gap read "even" because the stop had no figure); a longer gap gets no kind rather than "even".
 */
export function gapWithKind(gapSec: number, scheduledGapMin: number | null, cutoffs: Parameters<typeof gapKind>[2]): { minutes: number; kind?: ReturnType<typeof gapKind> } {
  const kind = gapKind(gapSec, scheduledGapMin, cutoffs);
  return { minutes: sixtiethsToTenth(gapSec), ...(scheduledGapMin != null || kind === 'bunched' ? { kind } : {}) };
}

type StopSide = Extract<Awaited<ReturnType<typeof data.matchStopPlace>>, { at: unknown }>['at'][number];
type StopDirections = Map<string, { towards: string; directionId: number; scheduledGapMin: number | null }>;

/**
 * stop_now: each route's direction at each side of the street, with the scheduled gap there now, from the routes' own rows.
 */
async function stopSchedule({ a, day, period, list, names, sides, routeNamesHere, stopsById }: {
  a: Parameters<typeof data.routeList>[0];
  day: Parameters<typeof data.routeList>[1];
  period: ReturnType<typeof periodKeyForHour>;
  list: Awaited<ReturnType<typeof data.routeList>>;
  names: Awaited<ReturnType<typeof data.routeIdNames>>;
  sides: StopSide[];
  routeNamesHere: string[];
  stopsById: Map<string, { name: string; lat: number; lon: number }>;
}): Promise<StopDirections> {
  const at: StopDirections = new Map();
  for (const name of routeNamesHere) {
    const s = data.findRoute(list, name);
    if (!s) continue;
    const rows = (await data.routeWithRows(a, day, s)).rows as unknown as NowRouteRow[];
    // Every stop on the rows is placed, even one the stop list lacks, so each direction keeps its whole pattern and its name.
    const placed = new Map(rows.flatMap(r => r.stopOrder ?? []).map(id => [id, stopsById.get(id) ?? { name: id, lat: 0, lon: 0 }]));
    const dirNames = await liveNames(a, s);
    for (const d of nowDirections(rows, placed, period, dirNames)) {
      // CIV-5388: a stop only a branch serves is named for that branch, not for the pattern most trips run.
      for (const [i, p] of d.patterns.entries()) for (const st of p) if (!at.has(`${name}|${st.stopId}`)) at.set(`${name}|${st.stopId}`, { towards: d.patternLabels?.[i] ?? d.label, directionId: d.directionId, scheduledGapMin: null });
    }
    // CIV-4547: a side only the route's lone trips serve still names their direction, as the stop card lists them (CIV-4659).
    for (const side of sides) {
      const lone = at.has(`${name}|${side.id}`) ? null : loneTripTowards(rows, side.id, dirNames);
      if (lone) at.set(`${name}|${side.id}`, { towards: lone.towards, directionId: lone.directionId, scheduledGapMin: null });
    }
  }
  // CIV-4975 (#2345): each side's scheduled gap is the stop card's figure there (stopCardGaps), never the rows' raw stop values.
  if (period) {
    for (const side of sides) {
      const ids = new Set(side.routeIds.filter(id => { const n = names.get(id)?.name; return !!n && routeNamesHere.includes(n); }));
      if (!ids.size) continue;
      const { gaps, towards } = await data.stopCardGaps(a, day, period, side.id, ids, names);
      for (const name of routeNamesHere) {
        const info = at.get(`${name}|${side.id}`);
        if (!info) continue;
        info.scheduledGapMin = gaps.get(name)?.get(info.directionId) ?? null;
        // CIV-5102 (#1575): named for where its trips here go in this part of the day, as the stop card's rows say.
        const to = towards.get(name)?.get(info.directionId);
        if (to?.length) info.towards = liveDirectionName(to.join(' or '));
      }
    }
  }
  return at;
}

/**
 * stop_now: each side of the stop's live arrivals by route, the next few of each with the gaps between them judged against the
 * scheduled gap there.
 */
function arrivalSides(
  read: Array<{ s: StopSide; live: Awaited<ReturnType<typeof readLiveStop>> }>,
  { at, names, wanted, n, now, clockAt, cutoffs }: {
    at: StopDirections;
    names: Awaited<ReturnType<typeof data.routeIdNames>>;
    wanted: { name: string } | null;
    n: number;
    now: number;
    clockAt: (sec: number) => string;
    cutoffs: Parameters<typeof gapKind>[2];
  },
) {
  return read.flatMap(({ s, live }) => {
    if (!live) return [];
    const byRoute = new Map<string, number[]>();
    // The card names a route by Live's own short name, else by the feed's route id: give the map's name either way.
    for (const x of live.arrivals) { const r = names.get(x.route)?.name ?? x.route; if (wanted && r !== wanted.name) continue; (byRoute.get(r) ?? byRoute.set(r, []).get(r)!).push(x.epoch); }
    if (!byRoute.size) return [];
    return [{
      stop: s.name,
      routes: [...byRoute.entries()].map(([r, times]) => {
        const info = at.get(`${r}|${s.id}`);
        const next = cutList(times, n, t => t).rows;
        return {
          route: r, ...(info ? { towards: info.towards } : {}),
          arrivals: next.map(t => ({ inMin: Math.max(0, clockMinutesBetween(now, t)), at: clockAt(t) })),
          // One decimal, so two cars a few seconds apart don't read as 0 minutes.
          gapsMin: next.slice(1).map((t, i) => gapWithKind(t - next[i], info?.scheduledGapMin ?? null, cutoffs)),
          ...(info?.scheduledGapMin != null ? { scheduledGapMin: info.scheduledGapMin } : {}),
        };
      }),
    }];
  });
}

/** The routes Live has files for and the ones it has nothing for, each in route-number order. */
async function splitByLiveFiles(slug: string, routes: readonly string[], names: Awaited<ReturnType<typeof data.routeIdNames>>) {
  const sorted = [...routes].sort((x, y) => x.localeCompare(y, 'en', { numeric: true }));
  const has = await Promise.all(sorted.map(name => routeInLiveFiles(slug, { shortName: name, routeIds: [...names].filter(([, e]) => e.name === name).map(([id]) => id) })));
  return { inLive: sorted.filter((_, i) => has[i]), notInLive: sorted.filter((_, i) => !has[i]) };
}
/** "29, route 63 and route 505", for a sentence that already says "route". */
const routeListText = (routes: readonly string[]) => joinList(routes.map((name, i) => (i ? `route ${name}` : name)));

/**
 * route_now: each direction's Scheduled lines as the Live route card shows them, for a route's rows.
 */
function scheduledLines(a: Parameters<typeof data.routeList>[0], s: { name: string; shortName?: string | null }, rows: unknown[], day: Parameters<typeof data.routeList>[1], period: ReturnType<typeof periodKeyForHour>, minute: number) {
  // CIV-2055: each direction's Scheduled lines as the Live route card shows them (its shared stretch, each branch and
  // short turn), from the card's own reading, for the agency's day and period, not this server's clock.
  const fc = { type: 'FeatureCollection' as const, features: rows.map(properties => ({ type: 'Feature' as const, geometry: null, properties })) as unknown as GeoJSON.Feature[] };
  const routeKey = routeKeyForShortName(a.slug, fc.features, s.shortName || s.name, day);
  const overrides = routeDirectionOverrides([a as Parameters<typeof routeDirectionOverrides>[0][number]], a.slug, s.shortName || s.name);
  // CIV-5788: no Scheduled lines for a direction with no trip under way now, as Live's card (liveScheduledRowsNow).
  const runs = (dirId: number) => scheduledAtMinute((rows as Array<{ directionId?: unknown }>).filter(p => Number(p.directionId ?? 0) === dirId) as Parameters<typeof scheduledAtMinute>[0], minute)?.running;
  const scheduledFor = (directionId: number, label: string) => {
    const lines = routeKey && period ? liveScheduledRows(fc, routeKey, day, period, directionId, overrides, label) : [];
    const dirId = lines[0]?.cardDirId;
    return dirId != null && runs(dirId) === false ? [] : lines.map(x => ({ label: x.label, value: x.value }));
  };
  return scheduledFor;
}

type NowResult = ReturnType<typeof routeNow>;
type PlacedVehicle = NowResult['directions'][number]['lastPassedNow'][number];

/** CIV-6247: whether a fresh reading has a vehicle of the route in it: then no answer says the route isn't running. */
export const routeHasVehicleOut = (newest: { vehicles: ReadonlyArray<{ r: string }> } | undefined, routeIds: ReadonlySet<string>, stale: boolean): boolean =>
  !stale && (newest?.vehicles ?? []).some(v => routeIds.has(v.r));

/** A route's rows on another day type (the day whose service has begun, before 6 AM); none where it doesn't run then. */
async function rowsOfDay(a: Parameters<typeof data.routeList>[0], day: DayType, name: string): Promise<object[]> {
  const same = await data.findRouteOn(a, name, day);
  return same ? (await data.routeWithRows(a, day, same)).rows as object[] : [];
}

/**
 * route_now: the vehicles listed under each direction, with the counts and the where-they-are lines.
 */
function vehicleLists(r: NowResult, core: readonly DirectionNow[], mapVehicles: Map<string, NonNullable<Awaited<ReturnType<typeof readLiveVehicles>>>[number]>, now: number) {
  // Each vehicle goes under the direction the map's card gives it (its trip's, from the timetable) where that is one of
  // route_now's, so a car that has just turned at a terminal is never listed under the way it came. Turned cars go to
  // the back of their new direction's line, where they start. The map card's count (vehiclesNow, the Live core's) also
  // lists any vehicle it has that route_now didn't place, with no stop passed.
  const dirIds = new Set(r.directions.map(d => d.directionId));
  const byDir = new Map<number, PlacedVehicle[]>(r.directions.map(d => [d.directionId, []]));
  const turned = new Map<number, PlacedVehicle[]>(r.directions.map(d => [d.directionId, []]));
  for (const d of r.directions) for (const x of d.lastPassedNow) {
    const md = mapVehicles.get(x.vehicleId)?.directionId;
    if (md != null && dirIds.has(md) && md !== d.directionId) turned.get(md)!.push(x);
    else byDir.get(d.directionId)!.push(x);
  }
  const listed = (d: (typeof r.directions)[number]): PlacedVehicle[] => {
    const own = [...byDir.get(d.directionId)!, ...turned.get(d.directionId)!];
    const c = pairedCore(core, d.vehicleIdsNow);
    const have = new Set(r.directions.flatMap(x => x.lastPassedNow.map(y => y.vehicleId)));
    const missing = (c?.vehicleIds ?? []).filter(id => !have.has(id)).map(id => ({ vehicleId: id, stop: null, passedAt: null, moving: true }));
    return [...own, ...missing];
  };
  // CIV-4233: the counts come from the same list vehiclesWhere shows, so a direction never says 3 and lists 2.
  const directionCounts = (xs: PlacedVehicle[]) => ({ vehiclesNow: xs.length, standingNow: xs.filter(x => !x.moving).length });
  const vehiclesWhere = (d: (typeof r.directions)[number]) => listed(d).map(x => {
    const m = mapVehicles.get(x.vehicleId);
    // CIV-5162 (#1593): a vehicle the map's reader doesn't list now still has its number, from its own recorded id.
    const name = vehicleCardName({ id: m?.id ?? x.vehicleId, vehicleLabel: m?.vehicleLabel ?? null }, GENERIC_VEHICLE);
    const stop = m?.nextStop?.trim();
    return {
      ...(name ? { vehicle: name } : {}),
      lastStopPassed: x.stop, ...(x.passedAt != null ? { passedMinAgo: Math.max(0, Math.round((now - x.passedAt) / 60)) } : {}),
      ...(stop ? (m!.atStop ? { atStop: stop } : { nextStop: stop }) : {}),
      ...(stop && 'stopsNotSeenPassed' in x && x.stopsNotSeenPassed ? { stopsNotSeenPassed: x.stopsNotSeenPassed } : {}),
      ...(x.moving ? {} : { standing: true }),
    };
  });
  return { listed, directionCounts, vehiclesWhere };
}

/**
 * Atlas-Internal#1812 and #1793 (CIV-5353 b3): sent only when the case is in the answer: a vehicle marked standing (it
 * can mean a terminal, a hold or out of service), and a stop from the vehicle card beside the last stop passed (the two
 * come from different places). A route with neither gets neither note.
 */
export const routeNowVehicleNotes = (directions: ReadonlyArray<ReadonlyArray<{ vehicle?: unknown; lastStopPassed?: unknown; standing?: unknown; nextStop?: unknown; atStop?: unknown }>>) => {
  const vehicles = directions.flat();
  return {
    ...(vehicles.some(v => v.standing) ? { standingNote: MCP_ANSWER_NOTES.standingVehicle(NOW_RECENT_MIN) } : {}),
    ...(vehicles.some(v => v.nextStop || v.atStop) ? { vehicleStopsNote: MCP_ANSWER_NOTES.vehicleStopSources } : {}),
  };
};

export const liveNowHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  // CIV-3233: the next live arrivals at a stop, from the Live stop card's own reader (shared/computeLiveStop.ts through
  // atlas-live-read /live/stop), with each gap between them judged by route_now's bunched and gapped rule at that stop.
  stop_now: async ({ agency: q, stop, route, count, bunched_within_min, gapped_factor }) => {
    const { cutoffs, custom } = cutoffsFrom({ bunched_within_min, gapped_factor });
    const { a, liveMap } = await liveToolAgency(q);
    if (!liveMap) return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.liveNotCovered(a, liveHeldBack(a.slug)) };
    let m = await data.matchStopPlace(a, String(stop ?? ''));
    // CIV-5278 (Atlas-Internal#1637): a route asked for picks, among the names that hold every word typed, the one it stops
    // at: "Spadina Station" with the 510 is its streetcar platform ("Spadina Station Streetcar Platform"), not the station's
    // bus and subway stops, and "Queen and Yonge" with the 501 the stops it uses there.
    if (route != null) {
      const narrowed = await data.matchForRoute(a, m, String(route));
      if (narrowed.routeNotHere) {
        const { route: r, nearest } = narrowed.routeNotHere;
        return { agency: a.name, stop, matched: null, route: r, live: null, ...(nearest.length ? { routeStopsNearest: nearest } : {}), note: MCP_ANSWER_NOTES.routeNotAtStop(r, String(stop), nearest.length > 0) };
      }
      m = narrowed;
    }
    if (m.matched === null) return m.choices.length
      ? { agency: a.name, stop, matched: null, choices: m.choices, ...(m.more ? { more: m.more } : {}), note: MCP_ANSWER_NOTES.severalStops }
      : await data.noStopAnswer(a, String(stop ?? ''));
    // #2326 (CIV-4549): other stops whose names hold every word asked for are named, as stop_frequency names them, so one
    // terminal's arrivals (SEPTA 69th St Transit Center) never read as the whole station's.
    const others = m.alsoNamed ? { otherStopsNamedAlike: m.alsoNamed, ...(m.alsoNamedMore ? { otherStopsMore: MCP_ANSWER_NOTES.otherStopNamesMore(m.alsoNamedMore) } : {}), otherStopsNote: MCP_ANSWER_NOTES.otherStops } : {};
    const n = Math.max(1, Math.min(STOP_NOW_MAX_ARRIVALS, count != null ? Math.round(Number(count)) || STOP_NOW_DEFAULT_ARRIVALS : STOP_NOW_DEFAULT_ARRIVALS));
    const timeZone = LIVE_AGENCY_TIMEZONES[a.slug] ?? (await data.timeZoneOf(a.slug)) ?? 'UTC';
    const now = nowSec();
    const clock = localClock(now, timeZone);
    const { day } = serviceDayOf(clock.dow, clock.hour);
    const period = periodKeyForHour(clock.hour);
    const names = await data.routeIdNames(a);
    const list = await data.routeList(a, day);
    const wanted = route != null ? data.findRoute(list, String(route)) : null;
    if (route != null && !wanted) throw inputError(`No route matches "${route}" at ${a.name} on a ${day.toLowerCase()}.${MCP_ANSWER_NOTES.closestNames(await data.closestRouteNames(a, String(route), day))}`);
    // CIV-5278: a station's stops can be more than are read; the ones the route asked for stops at come first (Spadina
    // Station's streetcar platform is its seventh stop).
    const servesWanted = (x: { routeIds: string[] }) => !!wanted && x.routeIds.some(id => names.get(id)?.name === wanted.name);
    const sidesAll = [...m.at].sort((x, y) => Number(servesWanted(y)) - Number(servesWanted(x)));
    const sides = cutList(sidesAll, STOP_NOW_MAX_SIDES).rows;
    // Each route's direction at each side of the street, and the scheduled gap there now, from the route's own rows.
    const routeNamesHere = [...new Set(sides.flatMap(s => s.routeIds).map(id => names.get(id)?.name).filter((x): x is string => !!x))].filter(x => !wanted || x === wanted.name);
    // CIV-5278 (Atlas-Internal#1637): a route asked for that doesn't stop here says so, with the closest stops it does use,
    // instead of "no arrivals in the next hour" (TTC 501 at Yonge St at Queen St West - Queen Station).
    if (wanted && !routeNamesHere.length) {
      const nearest = await data.routeStopsNearest(a, wanted.name, m.at);
      return { agency: a.name, stop: m.matched, ...others, route: wanted.name, live: null, ...(nearest.length ? { routeStopsNearest: nearest } : {}), note: MCP_ANSWER_NOTES.routeNotAtStop(wanted.name, m.matched, nearest.length > 0) };
    }
    const stopsById = new Map((await data.stopsOf(a)).map(x => [x.id, x]));
    const at = await stopSchedule({ a, day, period, list, names, sides, routeNamesHere, stopsById });
    const read = await Promise.all(sides.map(async s => ({ s, live: await readLiveStop(a.slug, s.id) })));
    if (read.every(r => !r.live)) return { agency: a.name, stop: m.matched, ...others, live: null, note: MCP_ANSWER_NOTES.liveUnreadable(a) };
    const clockAt = (sec: number) => clockTime(localClock(sec, timeZone).minutes);
    const sidesOut = arrivalSides(read, { at, names, wanted, n, now, clockAt, cutoffs });
    if (!sidesOut.length) {
      // CIV-7150: "no arrivals" at a subway stop isn't "no trains" where Live has nothing for the line (TTC Lines 1 and 2 at Bloor-Yonge).
      const { notInLive } = await splitByLiveFiles(a.slug, routeNamesHere, names);
      return { agency: a.name, stop: m.matched, ...others, asOf: clockAt(now), live: null, note: [MCP_ANSWER_NOTES.noArrivals(wanted), ...(notInLive.length ? [MCP_ANSWER_NOTES.noLiveRoute(routeListText(notInLive))] : [])].join(' ') };
    }
    // CIV-5488: a line with no predictions is named when others at the stop have some (TTC Line 2 at Bathurst Station).
    const listed = new Set(sidesOut.flatMap(x => x.routes.map(r => r.route)));
    const readNames = new Set(read.filter(r => r.live).flatMap(r => r.s.routeIds).map(id => names.get(id)?.name));
    const { notInLive, inLive } = await splitByLiveFiles(a.slug, routeNamesHere.filter(r => readNames.has(r) && !listed.has(r)), names);
    const missingNotes = [...(inLive.length ? [MCP_ANSWER_NOTES.noArrivals({ name: routeListText(inLive) })] : []), ...(notInLive.length ? [MCP_ANSWER_NOTES.noLiveRoute(routeListText(notInLive))] : [])];
    return {
      agency: a.name, stop: m.matched, ...others, asOf: localStamp(now, timeZone), timeZone,
      scheduleUsed: period ? `${day}, ${periodWithHours(period)}` : `${day}, overnight: no scheduled gaps, so nothing is called gapped`,
      sides: sidesOut,
      ...(missingNotes.length ? { routesWithoutArrivals: missingNotes.join(' ') } : {}),
      // #1710 (D7, D8): stops of this name read but not listed (no arrivals or no reading), and ones past the cap, are counted.
      ...(read.length > sidesOut.length ? { stopsWithoutArrivals: MCP_ANSWER_NOTES.stopsNoArrivals(read.length - sidesOut.length) } : {}),
      ...(m.at.length > sides.length ? { stopsNotRead: MCP_ANSWER_NOTES.stopsNotRead(m.at.length - sides.length, STOP_NOW_MAX_SIDES) } : {}),
      definitions: {
        arrivals: `The agency's own live predictions for when each vehicle reaches this stop in the next hour, as ${PRODUCT_NAMES.live}'s stop card shows them (inMin from now, at the agency's local time). Predictions, not guarantees.`,
        gapsMin: 'The minutes between one predicted arrival and the next on the same route at this stop. kind: bunched under the bunched cutoff, gapped over the gapped cutoff times the scheduled gap at this stop, else even. Where the stop has no scheduled gap, only a bunched gap has a kind.',
        bunched: bunchedText(cutoffs.bunchedWithinMin),
        gapped: gappedText(cutoffs.gappedFactor),
        sides: 'One entry per stop of this name (each side of the street or platform); towards says which way each route goes from it.',
        ...(custom.length ? { cutoffs: 'Bunched and gapped here use the cutoffs asked for; say so beside each figure.' } : {}),
      },
      note: MCP_ANSWER_NOTES.stopNowReading,
      source: `The agency's live trip predictions, read by ${PRODUCT_NAMES.live}.`,
    };
  },
  // CIV-3207: the agency's vehicles out right now across its whole network, Studio Fleet's "In service" and "Not on a
  // trip" (CIV-2939), from the same recorder count Fleet reads (shared/liveNetworkCount.ts), by the same freshness rule.
  network_now: async ({ agency: q }) => {
    const { a, recording } = await liveToolAgency(q);
    // The agencies Fleet's count is served for (atlas-live-read /live/network-count): recorded, and shown on Live (not Kingston).
    const feed = recording === 'recording' && liveAgencyCoverage(a.slug).hasVehicles ? liveRecorderFeed(a.slug) : null;
    if (recording === 'notRecorded') return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.vehiclesNotRecorded(a, liveHeldBack(a.slug)) };
    // #2214: a recorded agency without the network count (paused, or not shown on Live, as Kingston) still has Live figures;
    // "does not record" here contradicted route_reliability and route_now.
    if (recording === 'paused') return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.vehiclesPaused(a) };
    if (!feed) return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.noNetworkCount(a) };
    const source = nowSource();
    const timeZone = LIVE_AGENCY_TIMEZONES[a.slug];
    if (!source?.store || !timeZone) return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.vehiclesUnreadable(a) };
    const now = nowSec();
    const answer = networkCountAnswer(await latestSnapshot(source.store, a.slug, now, feed.paceSec), now);
    const count = networkCountFrom(answer, feed.paceSec);
    const asOf = answer ? localStamp(answer.at, timeZone) : null;
    if (!count) return { agency: a.name, live: null, ...(asOf ? { latestReading: asOf } : {}), note: MCP_ANSWER_NOTES.noVehicleCount(a, asOf) };
    const words = fleetNetworkText(undefined);
    return {
      agency: a.name, asOf, dataAgeMin: sixtiethsToTenth(answer!.ageSec), timeZone,
      inServiceNow: count.onTrip,
      ...(count.noTrip != null ? { notOnATrip: count.noTrip, ...(count.atGarage != null ? { ofThemAtGarages: count.atGarage } : {}) } : {}),
      definitions: {
        inServiceNow: `"${words.inServiceNow}" on ${STUDIO_FLEET_PAGE}: vehicles reporting a position on a trip, across the agency's whole network, in the recorder's latest reading.`,
        ...(count.noTrip != null ? { notOnATrip: `"${words.notOnTrip}" on ${STUDIO_FLEET_PAGE}: vehicles reporting a position with no trip (at a garage, deadheading, out of service); not counted as in service.` } : {}),
        ...(count.atGarage != null ? { ofThemAtGarages: 'Of the vehicles not on a trip, those standing in a group at one spot, as at a garage.' } : {}),
      },
      note: MCP_ANSWER_NOTES.vehiclesNowReading,
      source: nowSourceText(a.slug),
    };
  },
  route_now: async ({ agency: q, route, bunched_within_min, gapped_factor }) => {
    const { cutoffs, custom } = cutoffsFrom({ bunched_within_min, gapped_factor });
    const { a, recording } = await liveToolAgency(q);
    if (recording === 'notRecorded') return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.routesNotRecorded(a, liveHeldBack(a.slug)) };
    // #1621: an agency whose recording is paused has no readings at all, which isn't a quiet half hour.
    if (recording === 'paused') return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.routesPaused(a) };
    const source = nowSource();
    if (!source) return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.routesServerUnreadable(a) };
    const timeZone = LIVE_AGENCY_TIMEZONES[a.slug];
    if (!timeZone) return { agency: a.name, live: null, note: MCP_ANSWER_NOTES.routesUnreadable(a) };

    const now = nowSec();
    // CIV-5193: the half hour's readings and the map's vehicles don't depend on the schedule files, so they are read while
    // those load, not after (a cold hosted call waited on each in turn). A failed read surfaces where it is awaited.
    const snapshotsRead = source.snapshots(a.slug, now - NOW_WINDOW_MIN * 60, now);
    snapshotsRead.catch(() => {});
    const vehiclesRead = readLiveVehicles(a.slug);
    const clock = localClock(now, timeZone);
    // #1690: the same service day as the schedule tools' "now": after midnight, the previous day's late period.
    const { day } = serviceDayOf(clock.dow, clock.hour);
    const period = periodKeyForHour(clock.hour);
    const s = await data.findRouteOn(a, String(route ?? ''), day);
    if (!s) throw inputError(await data.routeInOtherFileNote(a, String(route ?? ''), day) ?? `No route matches "${route}" at ${a.name} on a ${day.toLowerCase()}.${MCP_ANSWER_NOTES.closestNames(await data.closestRouteNames(a, String(route ?? ''), day))}`);
    // Atlas-Internal#1783 (CIV-5353 b3): a name matched loosely is said to match no route exactly, with the route answered for named.
    const noExactName = noExactRouteNameNote(s, route, routeName(a, s.name, s.longName));
    const analysisRead = routeAnalysis(a.slug, s.shortName || s.name);
    const stopsRead = data.stopsOf(a).then(list => new Map(list.map(x => [x.id, x])));
    const namesRead = liveNames(a, s);
    namesRead.catch(() => {});
    const routeIdsRead = period ? data.routeIdNames(a) : null;
    routeIdsRead?.catch(() => {});
    const [{ rows }, stops] = await Promise.all([data.routeWithRows(a, day, s), stopsRead]);
    // CIV-4002, CIV-5388: each direction named in Live's words ("to Finch & Morningside"), after the pattern whose stops it lists.
    const directions = nowDirections(rows as unknown as NowRouteRow[], stops, period, await namesRead);
    // CIV-5163 (#1594): each stop's scheduled gap is the stop card's figure there, as stop_now reads it (CIV-4975), never one
    // row's raw stop value (TTC 501 west at Gladstone, PM peak: its rows hold 17 and 10, so one stop read both).
    if (period) {
      const names = await (routeIdsRead ?? data.routeIdNames(a));
      const ids = new Set(rows.map(x => String(x.routeId)));
      const card = await data.stopCardGapsAt(a, day, period, [...new Set(directions.flatMap(d => d.patterns.flat().map(st => st.stopId)))], ids, names);
      for (const d of directions) for (const st of d.patterns.flat()) st.scheduledGapMin = card.get(st.stopId)?.get(s.name)?.get(d.directionId) ?? null;
    }
    if (!directions.length) return { agency: a.name, route: s.name, live: null, ...noExactName, note: MCP_ANSWER_NOTES.noStopList(s) };
    const routeIds = [...new Set(rows.map(x => String(x.routeId)))];
    // A route Atlas Live doesn't record has no readings at all, which is not the same as a recorded route with no vehicles on it.
    if (!routeIsRecorded(a.slug, routeIds)) return { agency: a.name, route: routeName(a, s.name, s.longName), live: null, ...noExactName, note: MCP_ANSWER_NOTES.routeNotRecorded };
    const snapshots = await snapshotsRead;
    // CIV-3242: each vehicle's number and next stop as the Live map's vehicle card shows them, from the map's own reader.
    // CIV-4314, CIV-4350: read first, so each vehicle's last stop passed comes before the next stop the map gives it.
    const mapVehicles = new Map((await vehiclesRead ?? []).map(v => [v.id, v]));
    const r = routeNow({ snapshots, routeIds, directions, nowSec: now, cutoffs, nextStopOf: id => mapVehicles.get(id)?.nextStop });
    // CIV-3173: the Live map card's own reading, from the same recordings, where Live has the route's analysis.
    const analysis = await analysisRead;
    const ids = new Set(routeIds);
    const newest = snapshots.at(-1);
    // Each vehicle's direction, as the map gives the core its own: the feed's, else where route_now placed it (the pattern it
    // passed most stops on), else the map's own placement on the route's directional lines (shared/liveDirection.ts,
    // resolveLiveVehicles), here drawn through the route's stops. Feeds often send none (TTC), and trips the analysis's
    // timetable doesn't list (504C replacement buses) are counted only through it.
    const placedDir = new Map(r.directions.flatMap(d => d.vehicleIdsNow.map(id => [id, d.directionId] as const)));
    const lines = directions.flatMap(d => d.patterns.map(p => ({ type: 'Feature' as const, properties: { directionId: d.directionId }, geometry: { type: 'LineString' as const, coordinates: p.map(x => [x.lon, x.lat]) } })));
    const directionOf = (v: { id: string; d: number | null; lat: number; lon: number }) => v.d ?? placedDir.get(v.id) ?? inferLiveDirection({ lat: v.lat, lon: v.lon, directionId: null, headsign: null }, lines).directionId;
    const core = analysis ? routeDirectionsNow(analysis, recentFromSnapshots(snapshots, id => ids.has(id)), now, period, (newest?.vehicles ?? []).filter(v => ids.has(v.r)).map(v => ({ tripId: v.tripId ?? '', directionId: directionOf(v) }))) : [];
    // CIV-5765, CIV-5788: the minute of the service day (after midnight is the previous day's, past 24:00); a route with no
    // trip under way then, or none in this part of the day, says so in Live's own words.
    const minute = (serviceDayOf(clock.dow, clock.hour).afterMidnight ? MINUTES_PER_DAY : 0) + clock.minutes;
    const scheduledFor = scheduledLines(a, s, rows, day, period, minute);
    // CIV-6247: never with a vehicle of the route in this reading, whatever the timetable reads; and before 6 AM the new day's own
    // first trips count (notRunningLine), from that day's rows.
    const outNow = routeHasVehicleOut(newest, ids, r.stale);
    const { newDay } = agencyNow(a, timeZone, now * 1000);
    const noTrips = period && !outNow ? notRunningLine(rows as object[], period, minute, newDay ? await rowsOfDay(a, newDay, s.name) : []) : null;
    const notRunning = noTrips ? { scheduleNow: MCP_ANSWER_NOTES.routeNoTripsNow(noTrips) } : {};

    // The reading's day and time in the agency's time zone ("Mon, Nov 16, 6:01 PM"), so an answer never reads as today's when it isn't.
    const { listed, directionCounts, vehiclesWhere } = vehicleLists(r, core, mapVehicles, now);
    const wheres = r.directions.map(d => vehiclesWhere(d));
    const asOf = r.asOf != null ?localStamp(r.asOf, timeZone) : null;
    const base = { agency: a.name, route: routeName(a, s.name, s.longName), source: nowSourceText(a.slug) };
    // CIV-6046: where a direction's main pattern continues past its listed stops to its real end (endStopId), as route_frequency's stops name it.
    const parentOf = new Map([...stops.values()].filter(s => s.parent).map(s => [s.id, s.parent!] as const));
    const continuesToByDir = new Map(directions.map(d => [d.directionId, data.continuesToForPattern(rows.filter(row => Number(row.directionId ?? '0') === d.directionId), d.patterns[0]?.map(s => s.stopId) ?? [], id => stops.get(id)?.name ?? null, parentOf)] as const));
    if (r.stale) {
      return { ...base, live: null, ...(asOf ? { latestReading: asOf } : {}), ...notRunning, ...noExactName, note: MCP_ANSWER_NOTES.noRouteReading(asOf) };
    }
    // CIV-7150 (Atlas-Internal#2249): a route whose trips run now, with no vehicle seen in the half hour and nothing in Live's files, may be one
    // the agency's feed never sends (TTC Line 2): no stretch of it is called "none seen".
    const seen = snapshots.some(sn => sn.vehicles.some(v => ids.has(v.r)));
    if (!seen && !noTrips && !await routeInLiveFiles(a.slug, { shortName: s.shortName, routeIds })) return { ...base, live: null, ...noExactName, note: MCP_ANSWER_NOTES.noLiveRoute(s.name) };
    return {
      ...base,
      ...noExactName,
      asOf, dataAgeMin: sixtiethsToTenth(r.ageSec ?? 0), timeZone,
      scheduleUsed: period ? `${day}, ${periodWithHours(period)}` : `${day}, overnight: no scheduled gaps, so nothing is called gapped`,
      ...notRunning,
      vehiclesEachNote: MCP_ANSWER_NOTES.vehiclesEach,
      // CIV-6645 (#1781, #1793, #1810-#1813): what an answer must carry comes first: each direction's counts and stretches
      // here, then the vehicle notes, then each direction with its vehicles and stretches ahead of its stop lists (about
      // 70 stop names on the 504, which buried them).
      readingSummary: r.directions.map(d => ({ direction: d.direction, ...directionCounts(listed(d)), bunchedStretches: d.bunchedNow.length, gappedStretches: d.gappedNow.length, noneSeenStretches: d.noneSeen.length })),
      ...routeNowVehicleNotes(wheres),
      directions: r.directions.map((d, i) => { const c = pairedCore(core, d.vehicleIdsNow); const own = directions.find(x => x.directionId === d.directionId); return { direction: d.direction, scheduled: scheduledFor(d.directionId, d.direction), ...directionCounts(listed(d)), vehiclesWhere: wheres[i],...(c?.gaps ? { gapsNow: liveLineText({ from: c.gaps.rangeFrom, longest: c.gaps.longest.min } as Pick<LiveRowGap, 'from' | 'longest'> as LiveRowGap) } : {}), bunchedNow: d.bunchedNow, gappedNow: d.gappedNow, noneSeen: d.noneSeen, ...(d.wentPastNow.length ? { wentPastNow: d.wentPastNow } : {}), longestWait: d.longestWait, lastHalfHour: d.lastHalfHour, ...(own ? directionStopsInOrder(own) : {}), ...(own && continuesToByDir.get(d.directionId) ? { continuesTo: continuesToByDir.get(d.directionId) } : {}), ...(own && directionOtherPatternStops(own).length ? { otherPatternStops: directionOtherPatternStops(own) } : {}) }; }),
      definitions: {
        bunched: bunchedText(cutoffs.bunchedWithinMin),
        gapped: `${gappedText(cutoffs.gappedFactor)} Each stop's scheduled gap is Atlas's own for this period (branches that share a stop count together).`,
        // #2325: TTC 504 at 1-2 AM read scheduled gaps of 6, 8 and 11 min here and "every 10" in route_frequency.
        scheduledGapMin: "The gap scheduled at that stop in this part of the day, so it can differ from stop to stop and from route_frequency's one figure for the route (its typical wait). Give route_frequency's figure as how often the route runs and these as the gaps at each stop; they are not two answers to the same question.",
        ...NOW_MEANING,
        ...(r.directions.some(d => d.wentPastNow.length) ? { wentPastNow: WENT_PAST_MEANING } : {}),
        ...(custom.length ? { cutoffs: 'Bunched and gapped here use the cutoffs asked for; say so beside each figure.' } : {}),
      },
      note: MCP_ANSWER_NOTES.routeNowReading,
    };
  },
};
