/**
 * CIV-7057 (Strategy, 2026-12-24 and 25): a direction runs in a part of the day when a bus sets off in it, though none passes the stop the
 * card counts at (MBTA 9 to City Point, weekday 6-9 AM: 20 buses and no row). Its buses are counted as they leave their first stop: 1 to 3
 * say their trips, 4 or more give the wait where it's regular, else "Irregular". Where every one of them ends before the full line does, the
 * row is named for their own last stop (YRT 5: "to Glen Shields Av / Dufferin St").
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { totalDepartures } from './combinedService';
import { formatPeriodRangeLong } from './config';
import { frequencyShown, frequencyText } from './frequencyDisplay';
import { MIN_CARD_ROW_DEPARTURES } from './rules/frequency';
import { directionStretch } from './measuringStop';
import { nameCase } from './nameCase';
import { stopRunsOnlyText } from './noticeCopy';
import { joinList } from './overflowText';
import { rowBoardsAt } from './ownDepartures';
import { periodTripRanges } from './periodActiveRanges';
import { PERIOD_COVERAGE_MAX_HEADWAY } from './periodEligibility';
import type { CardRow } from './routeCardRowTypes';
import { isHourInPeriod, TIME_PERIODS, type PeriodKey } from './rules/periods';

/** When a direction's trips set off, from the published file's runningTimePatterns (each pattern's first and last stop, and trips by hour) and runningTimes (the hours alone). */
export interface TripStarts {
  patterns?: readonly { t: string; n?: Record<string, number> }[];
  hours?: readonly number[];
}

type PublishedLayer = { runningTimePatterns?: Record<string, { p?: { t: string; n?: Record<string, number> }[] }>; runningTimes?: Record<string, { h?: Record<string, number> }> };

/** The trip starts of one feature's route, direction and day; empty where the file has none. */
export function tripStartsOf(layer: unknown, p: Pick<ShapeProperties, 'routeId' | 'directionId'>, day: string): TripStarts {
  const { runningTimePatterns, runningTimes } = (layer ?? {}) as PublishedLayer;
  const key = `${p.routeId}::${p.directionId ?? 0}::${day}`;
  const patterns = runningTimePatterns?.[key]?.p;
  const hours = runningTimes?.[key]?.h;
  return { ...(patterns ? { patterns } : {}), ...(hours ? { hours: Object.keys(hours).map(Number) } : {}) };
}

export interface SetOffRow {
  feature: ShapeProperties;
  /** The feature as the row names it: with its buses' own last stop where they all end early. */
  shown: ShapeProperties;
  trips: number;
  /** The wait in minutes where it's regular all through the part of the day. */
  every: number | null;
  /** The longest wait there, where it's enough longer than `every` to be named (MBTA 9 to City Point: every 7 min, 14 before 7:25 AM). */
  longest: number | null;
  /** The hours its buses set off in; null where the file doesn't say. */
  hours: number[] | null;
  /** Its count is known to be wrong, so the row gives none. */
  uncounted?: true;
}

const signOf = (d: ShapeProperties) => (d.headsign ?? '').trim().toLowerCase();
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Stopgaps until CIV-7174 counts each trip once at its first stop: it moves these rows to that count and deletes both lists. Keyed
 * agency::route short name::day::part of the day::direction, and the destination where the direction's other rows are right.
 */
type NamedRows = ReadonlySet<string>;
/** Rows whose published trips or hours don't match the timetable (December 25, 2026; GCRTA 26-26A reads 3 trips of 8), so they say no count. */
export const WRONG_COUNT_ROWS: NamedRows = new Set([
  'akron::22::Sunday::amPeak::0', 'cape-cod::::Saturday::evening::0', 'cttransit::212::Weekday::late::1', 'exo-terrebonne::30::Weekday::pmPeak::0',
  'exo-terrebonne::30::Weekday::evening::0', 'gcrta::26-26A::Weekday::overnight::0', 'gptc::R3::Weekday::overnight::1',
  'modesto::90::Weekday::pmPeak::1', 'mta-maryland::70::Weekday::late::0', 'njt::67::Saturday::amPeak::0', 'omniride::60::Saturday::amPeak::0',
  'pace-bus::530::Saturday::amPeak::1', 'samtrans::292::Weekday::overnight::1', 'sbmtd::5::Weekday::amPeak::1', 'smart::730::Saturday::amPeak::1',
  'stjoseph-mo::6::Weekday::overnight::0', 'summit-stage::::Weekday::amPeak::1', 'summit-stage::::Saturday::amPeak::1',
  'summit-stage::::Sunday::amPeak::1', 'tor::59::Saturday::amPeak::1', 'valley-regional-transit::40::Weekday::pmPeak::0',
  'vvta::27::Weekday::amPeak::1', 'broward-transit::11::Sunday::amPeak::0', 'rtcsnv::103::Weekday::overnight::1::decatur & blue diamond',
  'rtcsnv::103::Sunday::overnight::1::decatur & blue diamond',
]);
/** Directions the published file counts buses in where none sets off in the agency's own file (December 25, 2026; the 3 on Santa Cruz 2N are the 2's). */
export const NO_BUS_ROWS: NamedRows = new Set([
  'njt::163S::Weekday::late::0', 'santa-cruz-metro::2N::Sunday::amPeak::0', 'victoria::70X::Saturday::amPeak::1', 'victoria::70X::Sunday::amPeak::1',
]);
/** Directions whose wait names a start later than their first bus (Strategy, December 25, 2026), so they keep "Irregular"; CIV-7477 deletes these. NJ Transit 133's one row is two branches, and MWRTA RT302's leaves at 3:20, 4:45, 5:30 and 6:20. */
export const LATE_START_ROWS: NamedRows = new Set(['njt::133::Weekday::pmPeak::1', 'mwrta::RT302::Weekday::pmPeak::0']);
/** Whether a row is on one of these lists: by its own short name, never the card's (the check after each refresh asks this too, CIV-7589). */
export const isNamedRow = (rows: NamedRows, d: ShapeProperties, period: TimePeriod): boolean => {
  const key = `${d.agencySlug}::${d.routeShortName ?? ''}::${d.day}::${period}::${Number(d.directionId ?? 0)}`;
  return rows.has(key) || rows.has(`${key}::${signOf(d)}`);
};

export const startsLate = (direction: readonly ShapeProperties[], period: TimePeriod): boolean => direction.some(d => isNamedRow(LATE_START_ROWS, d, period));

/** The direction's own trips leaving its first stop in the period, with the ones that run alone on their pattern that day (Beeline 45: 1 and 1). */
function tripsSettingOff(d: ShapeProperties, period: PeriodKey): { trips: number; stop: string } | null {
  const stop = d.stopOrder?.find(id => d.stopOwnDepartures?.[id] != null);
  const alone = stop == null ? 0 : (d.stopLoneDepartures?.[stop] ?? []).filter(minute => isHourInPeriod(Math.floor(minute / 60), period)).length;
  const trips = stop == null ? 0 : (d.stopOwnDepartures![stop][period] ?? 0) + alone;
  return stop != null && trips > 0 ? { trips, stop } : null;
}

/** Where every bus of the row ends short of the full line: that stop's name. Null where the full line runs, or the data doesn't say. */
function ownLastStop(d: ShapeProperties, ends: readonly string[], stopNames: ReadonlyMap<string, string>): string | null {
  if (ends.length === 0 || !ends.every(end => sameName(end, ends[0]))) return null;
  const names = (d.stopOrder ?? []).map(id => stopNames.get(id) ?? '');
  const lineEnd = names.at(-1);
  // A stop the row's line doesn't have is another branch's end, which its destination names.
  if (!lineEnd || sameName(lineEnd, ends[0]) || !names.slice(0, -1).some(name => sameName(name, ends[0]))) return null;
  return nameCase(ends[0], 'stop');
}

/** The rows of a direction no bus of which passes the card's stop in the period, one for each destination. Empty where none sets off in it. */
export function setOffRowsOf(dirId: number, directions: readonly ShapeProperties[], agencyFeatures: readonly GeoJSON.Feature[] | undefined, period: TimePeriod, cardRoute?: string | null): SetOffRow[] {
  const bounds = TIME_PERIODS.find(p => p.key === period);
  if (period === 'all' || !bounds) return [];
  const best = new Map<string, { feature: ShapeProperties; trips: number; stop: string }>();
  for (const feature of directions) {
    // Only the card's own reading carries the trip starts, so the lists and the map read as before.
    if (Number(feature.directionId ?? 0) !== Number(dirId) || !feature.tripStarts || !signOf(feature) 
      // Named by the card's route: the line can be its sibling's, whose own card is right (Santa Cruz 2N draws the 2's 3 trips).
      || isNamedRow(NO_BUS_ROWS, { ...feature, routeShortName: cardRoute ?? feature.routeShortName }, period)) continue;
    const found = tripsSettingOff(feature, period);
    if (found && found.trips > (best.get(signOf(feature))?.trips ?? 0)) best.set(signOf(feature), { feature, ...found });
  }
  const only = best.size === 1;
  return [...best.values()].map(({ feature, trips: atFirstStop, stop }): SetOffRow => {
    if (isNamedRow(WRONG_COUNT_ROWS, feature, period)) return { feature, shown: feature, trips: atFirstStop, every: null, longest: null, hours: null, uncounted: true };
    const { patterns, hours: published } = feature.tripStarts!;
    const inPeriod = (byHour: Record<string, number> | undefined) => Object.entries(byHour ?? {}).filter(([hour, n]) => n > 0 && isHourInPeriod(Number(hour), period));
    const running = (patterns ?? []).filter(p => inPeriod(p.n).length > 0);
    // The patterns are the direction's, so they speak for a row only where it is the direction's one row and they count the same trips.
    const counted = running.flatMap(p => inPeriod(p.n)).reduce((sum, [, n]) => sum + n, 0);
    // Buses that start further along never pass the first stop, but their pattern counts them (Dayton 17 southbound: 1 there, 3 in all).
    const trips = only ? Math.max(atFirstStop, counted) : atFirstStop;
    const known = only && counted === trips;
    const starts = known ? running.flatMap(p => inPeriod(p.n).map(([hour]) => Number(hour))) : only && !patterns ? (published ?? []).filter(hour => isHourInPeriod(hour, period)) : [];
    const hours = starts.length > 0 ? [...new Set(starts.map(hour => (hour < bounds.startHour ? hour + 24 : hour)))].sort((a, b) => a - b) : null;
    const names = known ? new Map((agencyFeatures ?? []).flatMap(f => (f.properties?.stopId != null && f.properties.stopName ? [[String(f.properties.stopId), String(f.properties.stopName)] as const] : []))) : new Map<string, string>();
    const to = known ? ownLastStop(feature, running.map(p => p.t), names) : null;
    const wait = feature.stopOwnPeriodHeadways?.[stop]?.[period] ?? null;
    const waitedMost = feature.stopPeriodCoverageHeadways?.[stop]?.[period] ?? null;
    const every = trips >= MIN_CARD_ROW_DEPARTURES && wait != null && wait <= PERIOD_COVERAGE_MAX_HEADWAY && (hours ? runsThrough(hours, wait, bounds) : waitedMost != null && fillsPeriod(trips, wait, bounds) && !hidesLongWait(wait, waitedMost)) ? wait : null;
    const longest = every == null ? null : frequencyShown(every, waitedMost)?.top ?? null;
    return { feature, shown: to ? { ...feature, headsign: to } : feature, trips, every, longest, hours };
  });
}

/** Whether buses set off all through the part of the day: in its first and last hour, with no empty hour a wait of that length can't explain. */
function runsThrough(hours: readonly number[], wait: number, { startHour, endHour }: { startHour: number; endHour: number }): boolean {
  return hours[0] === startHour && hours.at(-1) === endHour - 1 && hours.every((hour, i) => i === 0 || hour - hours[i - 1] <= (wait > 30 ? 2 : 1));
}

/** Without the hours, whether that many buses at that wait take up most of the part of the day (MBTA 9: 20 every 7 minutes fill 140 of 180). */
const fillsPeriod = (trips: number, wait: number, { startHour, endHour }: { startHour: number; endHour: number }): boolean => trips * wait >= (endHour - startHour) * 60 * 2 / 3;

/** Whether the longest wait, the ones at the period's start and end included, is too long to say beside the usual one (Houston 204, weekday 3-7 PM: every 15 min, and none after 5:57 PM). */
const hidesLongWait = (wait: number, longest: number): boolean =>
  frequencyShown(wait, longest, { maxRatio: Infinity })?.top != null && frequencyShown(wait, longest)?.top == null;

/** The row's words where it gives no wait: its trips and their hours, or the no-number word from 4 trips. */
function setOffWords({ trips, hours, uncounted }: SetOffRow, period: TimePeriod, noNumberWord: string): string {
  if (uncounted) return noNumberWord;
  const { startHour, endHour } = TIME_PERIODS.find(p => p.key === period)!;
  // More hours than trips: the published hours hold another day's or pattern's trips.
  const own = hours && hours.length <= trips ? hours : null;
  // Four or more that all set off in one part of the period keep their trips and hours, as a direction beside one with words does (CIV-6218).
  if (trips >= MIN_CARD_ROW_DEPARTURES && !(own && (own[0] > startHour || own.at(-1)! < endHour - 1))) return noNumberWord;
  const ranges = own ? periodTripRanges([{ departuresByHour: Object.fromEntries(own.map(hour => [hour, 1])) }], startHour, endHour) : [[startHour, endHour]];
  return stopRunsOnlyText(joinList(ranges.map(([from, to]) => formatPeriodRangeLong(from, to))), trips);
}

/** A built row, saying the wait or trips of the buses that set off. */
export function withSetOffValue(row: CardRow, from: SetOffRow, period: TimePeriod, noNumberWord: string): CardRow {
  const { every, longest } = from;
  return {
    ...row,
    id: `${row.id}|setoff`,
    setOff: from.uncounted ? 'uncounted' : true,
    display: hoveredHour => {
      const shown = row.display(hoveredHour);
      const plain = { ...shown.value, rowNoRegular: false, edgeText: undefined, estimated: undefined, headwayLabel: undefined, shownHeadway: undefined, shownThen: undefined, trunkHeadway: undefined };
      return every != null
        ? { ...shown, pieceNumber: undefined, limitedLabel: undefined, value: { ...plain, isLimited: false, headway: every, displayH: every, colorHeadway: every, ...(longest != null ? { headwayLabel: frequencyText(every, longest, 'about') } : {}) } }
        : { ...shown, pieceNumber: undefined, limitedLabel: setOffWords(from, period, noNumberWord), value: { ...plain, isLimited: true, headway: undefined, colorHeadway: null } };
    },
  };
}

/**
 * What a row says for a part of the day in which its direction's buses go somewhere else (CATS 3 Sunday westbound: to Outbound until 5:43 PM, then to
 * 36th Street Station): "none" where not one bus of its own sets off then, its own trips where some do, undefined where the data can't tell them apart.
 * `renamed` is a row named for its buses' own last stop (setOffRowsOf), which only the buses that end there belong to (Strategy, 2026-12-26).
 */
export function otherPlaceWords(d: ShapeProperties, renamed: boolean, directions: readonly ShapeProperties[], agencyFeatures: readonly GeoJSON.Feature[] | undefined, period: PeriodKey, cardRoute: string | null | undefined, noNumberWord: string): string | 'none' | undefined {
  if (!renamed) {
    const here = setOffRowsOf(Number(d.directionId ?? 0), directions, agencyFeatures, period, cardRoute).find(x => signOf(x.feature) === signOf(d));
    // The buses' last stop can have the row's own name while the line's last stop has a longer one (TTC 66 to Old Mill).
    return here && !sameName(here.shown.headsign ?? '', d.headsign ?? '') ? 'none' : undefined;
  }
  const inPart = (d.tripStarts?.patterns ?? []).map(p => ({ to: p.t, starts: Object.entries(p.n ?? {}).filter(([hour, n]) => n > 0 && isHourInPeriod(Number(hour), period)) })).filter(p => p.starts.length > 0);
  const count = (list: typeof inPart) => list.flatMap(p => p.starts).reduce((sum, [, n]) => sum + n, 0);
  // Patterns that hold fewer buses than leave the first stop can't say where the rest go.
  if (inPart.length === 0 || count(inPart) < (tripsSettingOff(d, period)?.trips ?? 0)) return undefined;
  const own = inPart.filter(p => sameName(p.to, d.headsign ?? ''));
  if (own.length === 0) return 'none';
  const { startHour } = TIME_PERIODS.find(p => p.key === period)!;
  const hours = [...new Set(own.flatMap(p => p.starts.map(([hour]) => Number(hour))).map(hour => (hour < startHour ? hour + 24 : hour)))].sort((a, b) => a - b);
  return setOffWords({ feature: d, shown: d, trips: count(own), every: null, longest: null, hours }, period, noNumberWord);
}

/**
 * CIV-7057 (Strategy, 2026-12-26: no row says "No trips from ..." while one of its own buses leaves in that part of the day): what a row says there
 * instead, or null where none leaves. A bus counts by a stop's own count or lone trips, or by a pattern that ends where the row goes, since some
 * set off with no count at any stop (OC Transpo 56 to Tunney's Pasture, Saturday 2-6 AM: 1). The patterns give the trips and their hours; where they
 * hold fewer than a stop does, or `shared` with another row to the same place, the data can't say whose they are. Buses with the row's own sign that
 * end short of its last stop count too (CATS 3 to Outbound, Sunday evening: to 36th Street Station).
 */
export function ownBusWords(d: ShapeProperties, direction: readonly ShapeProperties[], shared: boolean, period: PeriodKey, noNumberWord: string): string | null {
  // Its own route's only: a card can hold another route's line to the same place (YRT 107 runs late to Pioneer Village Terminal, 107B doesn't).
  const route = direction.filter(x => x.routeId === d.routeId), lines = route.filter(x => signOf(x) === signOf(d));
  const atStops = Math.max(0, ...lines.flatMap(x => (x.stopOrder ?? []).slice(0, -1).filter(stop => rowBoardsAt(x, stop)).map(stop => (x.stopOwnDepartures?.[stop]?.[period] ?? 0)
    + (x.stopLoneDepartures?.[stop] ?? []).filter(minute => !x.stopLoneInOwn?.[stop]?.includes(minute) && isHourInPeriod(Math.floor(minute / 60), period)).length)));
  const running = (route.find(x => x.tripStarts?.patterns)?.tripStarts?.patterns ?? [])
    .map(p => ({ to: p.t, starts: Object.entries(p.n ?? {}).filter(([hour, n]) => n > 0 && isHourInPeriod(Number(hour), period)) })).filter(p => p.starts.length > 0);
  const count = (patterns: typeof running) => totalDepartures(patterns.flatMap(p => p.starts).map(([, n]) => n));
  const own = running.filter(p => sameName(p.to, d.headsign ?? ''));
  const trips = count(own);
  if (!trips && !atStops) return null;
  if (shared || trips < atStops) return noNumberWord;
  const { startHour } = TIME_PERIODS.find(p => p.key === period)!;
  const hours = [...new Set(own.flatMap(p => p.starts.map(([hour]) => (Number(hour) < startHour ? Number(hour) + 24 : Number(hour)))))].sort((a, b) => a - b);
  return setOffWords({ feature: d, shown: d, trips, every: null, longest: null, hours }, period, noNumberWord);
}

/**
 * CIV-7057 (Strategy, 2026-12-27): "A row says 'No trips' only where the saved data shows that no bus with its sign leaves that way in those hours."
 * The data names each bus by its last stop, not its sign, so it shows that only where every bus then ends where another row of the direction
 * goes and this one doesn't (Centro 21941, weekday evening: its buses end at "Finger Lakes Mall", the row goes to "4 State Street - Fingerlakes Mall").
 */
export function noOwnBusProven(d: ShapeProperties, direction: readonly ShapeProperties[], agencyFeatures: readonly GeoJSON.Feature[] | undefined, period: PeriodKey, passesAStop: boolean): boolean {
  const route = direction.filter(x => x.routeId === d.routeId), inPart = (hour: number | string) => isHourInPeriod(Number(hour), period);
  const ends = (route.find(x => x.tripStarts?.patterns)?.tripStarts?.patterns ?? []).filter(p => Object.entries(p.n ?? {}).some(([hour, n]) => n > 0 && isHourInPeriod(Number(hour), period))).map(p => p.t);
  // Each saved count leaves some buses out: the stops' miss Spokane 633's (Sunday 6-9 AM), the starts miss a trip that runs alone on its pattern. So
  // nothing leaves only where not one of them has a bus.
  if (ends.length === 0) return !passesAStop && !direction.some(x => x.tripStarts?.hours?.some(inPart)
    // The day's first and last start, where people can board there (HART 36's 5:55 AM bus takes nobody before 6:03).
    || ((x.stopOrder?.[0] == null || rowBoardsAt(x, x.stopOrder[0])) && [x.tripStartFirst, x.tripStartLast].some(minute => minute != null && inPart(Math.floor(minute / 60))))
    || [x.departuresByHour, directionStretch(x)?.departuresByHour].some(byHour => Object.entries(byHour ?? {}).some(([hour, n]) => Number(n) > 0 && inPart(hour)))
    || Object.values(x.stopLoneDepartures ?? {}).some(minutes => minutes.some(minute => inPart(Math.floor(minute / 60)))));
  const names = new Map((agencyFeatures ?? []).flatMap(f => (f.properties?.stopId != null && f.properties.stopName ? [[String(f.properties.stopId), String(f.properties.stopName)] as const] : [])));
  const goesTo = (x: ShapeProperties, end: string) => sameName(x.headsign ?? '', end) || sameName(names.get(x.stopOrder?.at(-1) ?? '') ?? '', end);
  const own = route.filter(x => signOf(x) === signOf(d)), others = route.filter(x => signOf(x) !== signOf(d));
  // A row whose own last stop isn't known could be where any of them goes (Kamloops 17 to Downtown via Dallas, Saturday 6-9 AM).
  if (!own.every(x => names.has(x.stopOrder?.at(-1) ?? ''))) return false;
  return ends.every(end => !own.some(x => goesTo(x, end)) && others.some(x => goesTo(x, end)));
}
