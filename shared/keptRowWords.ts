/**
 * A row's trips in a period and the hours they run, in the stop card's words ("2 trips from 7–9 PM"). Shared by the route
 * card's kept rows (CIV-3676) and the stop card's rows with no figure in the period (CIV-3966, Ryan 2026-12-04 picked 1).
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { isHourInPeriod, TIME_PERIODS } from './rules/periods';
import { joinList } from './overflowText';
import { totalDepartures } from './combinedService';
import { formatPeriodRangeLong } from './config';
import { stopRunsOnlyText } from './noticeCopy';
import { periodTripRanges } from './periodActiveRanges';
import { readCardAtMapStop } from './routeCardMapStop';
import { rowOwnStop } from './measuringStop';
import { HOURS_ARE_ARRIVALS_ROUTES } from './arrivalHourCards';
import { MIN_CARD_ROW_DEPARTURES } from './rules/frequency';
import { ownDeparturesAtMapStop, ownTripsKnown, rowRunsAllItsStretch } from './rowTrips';

/**
 * The row's own trips in the period, or null where the data has no trips by hour. Counted at the map's stop where the row's
 * stretch is the row's alone (the stretch runs as many trips in the day as the row); on a stretch other rows share, the
 * stretch's count holds their trips too, so the row's own count is used.
 */
function byHourAtMapStop(feature: ShapeProperties): Record<number, number> | undefined {
  const atMap = readCardAtMapStop(feature);
  const ownStretch = atMap.departuresInDay != null && atMap.departuresInDay === feature.departuresInDay;
  return ownStretch ? atMap.departuresByHour : feature.departuresByHour;
}

/**
 * CIV-4537: the hours' trip counts with the stop's lone trips (RouteProperties.stopLoneDepartures, minutes of day) added: a trip
 * that runs alone on its pattern never counts in a row's own figures, but it is a trip at the stops it serves.
 */
export function withLoneTrips(byHour: Record<number, number> | undefined, loneMinutes: readonly number[] | undefined): Record<number, number> | undefined {
  if (!loneMinutes?.length) return byHour;
  const out: Record<number, number> = { ...byHour };
  for (const mins of loneMinutes) {
    const hour = Math.floor(mins / 60);
    out[hour] = (out[hour] ?? 0) + 1;
  }
  return out;
}

/** Whether the row's hours, read at this stop, are when its buses arrive there, not when they leave. */
const hoursAreArrivals = (d: ShapeProperties, readAt: string | null | undefined): boolean =>
  HOURS_ARE_ARRIVALS_ROUTES.has(`${d.agencySlug}::${d.routeId}`) || (readAt != null && !!d.arriveOnlyStops?.includes(readAt));

/** A row's trips in words ("2 trips from 7–9 PM") with the count the words give; `trips` is left out where they are the no-number word. */
export interface TripWords { words: string; trips?: number; /** The one span a card row's 1 to 3 trips name, first hour to end, which can hide a break (oneSpanWords). */ span?: [number, number]; /** The runs of hours those trips are in, where they are known; none where the words give the whole period for want of them. */ hours?: Array<[number, number]> }

/** CIV-6775's one form for a card row's 1 to 3 trips (Ryan, 2026-12-22: "3 trips from 3–7 PM"): one span, from the first trip's hour to the last's. */
const oneSpanWords = (span: [number, number], trips: number): TripWords => ({ words: stopRunsOnlyText(formatPeriodRangeLong(...span), trips), trips, span });

/** The trips by hour in the stop card's words ("2 trips from 7–9 PM"), or the no-number word where there are none in the period. */
export function tripsByHourWords(byHour: Record<number, number> | undefined, period: TimePeriod, noNumberWord: string, tripsAtStop?: number): string {
  return tripsByHour(byHour, period, noNumberWord, tripsAtStop).words;
}

function tripsByHour(byHour: Record<number, number> | undefined, period: TimePeriod, noNumberWord: string, tripsAtStop?: number): TripWords {
  const bounds = TIME_PERIODS.find(p => p.key === period);
  if (!byHour || period === 'all' || !bounds) return { words: noNumberWord };
  const counted = totalDepartures(Object.entries(byHour).map(([hour, n]) => (isHourInPeriod(Number(hour), period) ? Number(n) || 0 : 0)));
  // CIV-5410: the count is the stop's own where the data has it; byHour counts trips by the hour
  // they leave their first stop, so a trip that starts after the period but passes the stop within it was left out (RIPTA 54
  // Greystone at Canal after Smith, midday: "1 trip from 2–3 PM" while 2 pass).
  const trips = tripsAtStop ?? counted;
  if (!trips) return { words: noNumberWord };
  // CIV-6506: the hours are those of the trips counted by hour; where the stop's own count differs from those, they are another
  // set of trips' hours and can name the wrong ones (TTC 320 Eglinton at 11902, weekday overnight: 8 leave from 4:46 AM, the
  // hours held 3 at 5–6 AM; exo Sud-Ouest T-25 at 78093, weekday overnight: its 1 trip leaves at 5:46 AM, the hours held 2, one
  // at 2–3 AM), so the row gives the whole period, as where no counted hour falls in it.
  if (tripsAtStop != null && tripsAtStop !== counted) return { words: stopRunsOnlyText(formatPeriodRangeLong(bounds.startHour, bounds.endHour), trips), trips };
  const ranges = periodTripRanges([{ departuresByHour: byHour }], bounds.startHour, bounds.endHour);
  // With no hour of the first-stop counts inside the period, the stop's trips are given across the whole period.
  const hours = ranges.length ? joinList(ranges.map(([start, end]) => formatPeriodRangeLong(start, end))) : tripsAtStop ? formatPeriodRangeLong(bounds.startHour, bounds.endHour) : '';
  return hours ? { words: stopRunsOnlyText(hours, trips), trips, hours: ranges.length ? ranges : undefined } : { words: noNumberWord };
}

/**
/**
 * CIV-4437 (#2272): a stop's own trips in a period (stopPeriodEdges: first, last, count) as one run of hours, from its first
 * trip's hour to its last's, for the hour words; the count is the stop's.
 */
function stopHours([first, last]: readonly [number, number, number]): Record<number, number> {
  const out: Record<number, number> = {};
  for (let hour = Math.floor(first / 60); hour <= Math.floor(last / 60); hour++) out[hour] = 1;
  return out;
}

/**
 * What a kept row reads: its trips and the hours they run in, in the stop card's words (CIV-3421, Ryan 2026-11-30: "2 trips
 * from 7-9 but bolded same style as every 29 until 804 etc"), or the card's no-number word where there are none. `atStop`: the
 * row's own trips at the stop card's stop where they differ from the map stop's (CIV-4437). CIV-4537: at a stop, the lone
 * trips there count too.
 */
export function keptRowWords(feature: ShapeProperties, period: TimePeriod, noNumberWord: string, atStop?: readonly [number, number, number], loneMinutes?: readonly number[], ownTripsAtStop?: number, countedLone: readonly number[] = []): string {
  return stopRowTrips(feature, period, noNumberWord, atStop, loneMinutes, ownTripsAtStop, countedLone).words;
}

/**
 * keptRowWords for a route card row, with the count its words give (CIV-6775: the hide rule reads the count, never the words).
 * CIV-6925: 1 to 3 trips name one span as every other card row's do (fewOwnTripsWords), so one card never writes both "3 trips from
 * 3–7 PM" and "3 trips from 3–4 PM and 5–7 PM" (NJ Transit 400, weekday PM peak). 4 or more, and overnight rows, keep each run of hours.
 */
export function keptRowTrips(...args: Parameters<typeof stopRowTrips>): TripWords {
  const row = stopRowTrips(...args);
  const { hours, trips } = row;
  return args[1] !== 'overnight' && hours && hours.length > 1 && trips != null && trips < MIN_CARD_ROW_DEPARTURES ? { ...oneSpanWords([hours[0][0], hours[hours.length - 1][1]], trips), hours } : row;
}

function stopRowTrips(feature: ShapeProperties, period: TimePeriod, noNumberWord: string, atStop?: readonly [number, number, number], loneMinutes?: readonly number[], ownTripsAtStop?: number, countedLone: readonly number[] = []): TripWords {
  // CIV-5410: without the stop's own edges, its own trip count (stopOwnDepartures) still counts, with its lone trips.
  // `countedLone` (stopLoneInOwn): the lone trips both of the stop's own counts already hold, never added twice.
  const lone = (loneMinutes ?? []).filter(mins => !countedLone.includes(mins) && isHourInPeriod(Math.floor(mins / 60), period)).length;
  // CIV-6506: where every one of the stop's own trips in the period is a lone trip there, their minutes are the stop's own times, so
  // the hours come from them (exo Sud-Ouest T-25 at 78093, weekday overnight: its 1 trip, 5:46 AM, reads "from 5–6 AM").
  const loneHere = (loneMinutes ?? []).filter(mins => isHourInPeriod(Math.floor(mins / 60), period));
  if (!atStop && ownTripsAtStop != null && loneHere.length > 0 && loneHere.length === ownTripsAtStop + lone) return tripsByHour(withLoneTrips({}, loneHere), period, noNumberWord);
  if (!atStop) return tripsByHour(withLoneTrips(byHourAtMapStop(feature), loneMinutes), period, noNumberWord, ownTripsAtStop != null ? ownTripsAtStop + lone : undefined);
  return tripsAtStop(atStop, period, noNumberWord, lone, loneMinutes);
}

/** A stop's trips in a period (first, last, count) in words: one run of hours, from the first trip's to the last's. */
export function tripsAtStopWords(atStop: readonly [number, number, number], period: TimePeriod, noNumberWord: string): string {
  return tripsAtStop(atStop, period, noNumberWord, 0, undefined).words;
}

function tripsAtStop(atStop: readonly [number, number, number], period: TimePeriod, noNumberWord: string, lone: number, loneMinutes: readonly number[] | undefined): TripWords {
  const bounds = TIME_PERIODS.find(p => p.key === period);
  if (period === 'all' || !bounds) return { words: noNumberWord };
  const trips = atStop[2] + lone;
  if (!trips) return { words: noNumberWord };
  const ranges = periodTripRanges([{ departuresByHour: withLoneTrips(stopHours(atStop), loneMinutes) ?? {} }], bounds.startHour, bounds.endHour);
  const hours = joinList(ranges.map(([start, end]) => formatPeriodRangeLong(start, end)));
  return hours ? { words: stopRunsOnlyText(hours, trips), trips, hours: ranges } : { words: noNumberWord };
}

/**
 * CIV-6775 (Strategy, 2026-12-23; CIV-4425: a destination's row shows only its own buses): the trips a filled-in row (CIV-6218) says. Read at
 * the map's stop, the row's hours are the whole stretch's, so its count held other destinations' buses (IndiGO 6 to Walmart, weekday PM peak:
 * "4 trips" where 2 go there). The row's own hours are its last stop's, so the words give the span the stretch's buses run in there, which holds them.
 * Undefined where the row runs every bus on the stretch, where its own can't be told (ownTripsKnown), or where it has none.
 */
export function ownTripsOfFilledRow(feature: ShapeProperties, period: TimePeriod, noNumberWord: string): TripWords | undefined {
  if (period === 'all' || !feature.ownDeparturesByHour || rowRunsAllItsStretch(feature) || !ownTripsKnown(feature, period)) return undefined;
  const atMap = ownDeparturesAtMapStop(feature, period)?.count;
  const own = atMap ?? tripsByHour(feature.ownDeparturesByHour, period, noNumberWord).trips;
  const said = tripsByHour(feature.departuresByHour, period, noNumberWord).trips;
  if (own == null || said == null || own >= said) return undefined;
  // Hours read where its buses only arrive aren't when they leave, so the whole period (fewOwnTripsWords).
  const words = hoursAreArrivals(feature, rowOwnStop(feature)) ? tripsByHourWords({}, period, noNumberWord, own) : tripsInHours(feature.departuresByHour ?? {}, period, own);
  return words ? { words, trips: own } : undefined;
}

/**
 * CIV-7449: the hours of the service day that trip words name ("2 trips from 4–6 AM": 28 and 29), or none where they name none ("Irregular") or can't be read.
 * The words come from stopRunsOnlyText, whose hours are joined runs of formatPeriodRangeLong, so each run is matched whole.
 */
export function hoursNamedIn(words: string, period: TimePeriod): number[] {
  const bounds = TIME_PERIODS.find(p => p.key === period), plain = (text: string) => text.replace(/\u2060/g, '').replace(/\u00a0/g, ' '), said = plain(words).split(/ from /)[1];
  if (!bounds || !said) return [];
  const runs = new Map<string, number[]>();
  for (let start = bounds.startHour; start < bounds.endHour; start++) {
    for (let end = start + 1; end <= bounds.endHour; end++) runs.set(plain(formatPeriodRangeLong(start, end)), Array.from({ length: end - start }, (_, i) => start + i));
  }
  const named = said.split(/ and |, /).map(run => runs.get(run));
  return named.every(run => run) ? named.flatMap(run => run!) : [];
}

/** CIV-4537: a stop whose only service for the route's direction is lone trips: their count and hours, from the stop's minutes. */
export function loneTripWords(loneMinutes: readonly number[], period: TimePeriod, noNumberWord: string): string {
  return tripsByHourWords(withLoneTrips({}, loneMinutes), period, noNumberWord);
}

/** CIV-6775: a stretch's trips in a period (or `count` of them) and the one span they run in, first bus's hour to the last's; null where it has none. */
export function tripsInHours(byHour: Record<string, number>, period: Exclude<TimePeriod, 'all'>, count?: number): string | null {
  const start = TIME_PERIODS.find(p => p.key === period)?.startHour;
  const hours = Object.entries(byHour).filter(([hour, n]) => Number(n) > 0 && isHourInPeriod(Number(hour), period));
  if (start == null || hours.length === 0) return null;
  const at = hours.map(([hour]) => (Number(hour) - start + 24) % 24);
  return stopRunsOnlyText(formatPeriodRangeLong(start + Math.min(...at), start + Math.max(...at) + 1), count ?? totalDepartures(hours.map(([, n]) => Number(n))));
}

/** CIV-7566: `trips` in the runs of hours these buses leave in ("4 trips from 9–10 AM and 2–3 PM"); null where none is in the period. */
export function tripsInHourRuns(hours: readonly number[], period: Exclude<TimePeriod, 'all'>, trips: number): string | null {
  const bounds = TIME_PERIODS.find(p => p.key === period);
  const ranges = bounds ? periodTripRanges([{ departuresByHour: Object.fromEntries(hours.map(hour => [hour, 1])) }], bounds.startHour, bounds.endHour) : [];
  return ranges.length > 0 ? stopRunsOnlyText(joinList(ranges.map(([start, end]) => formatPeriodRangeLong(start, end))), trips) : null;
}

/**
 * CIV-6775 (Ryan, 2026-12-22, picked 1: "Say the trips: 3 trips from 3–7 PM, and the other direction gives its 2 trips the same way"):
 * what a card row with too few buses of its own for a number (1 to 3, MIN_CARD_ROW_DEPARTURES) reads in place of the no-number
 * word: its trips and the hours they run in. Counted at the map's stop, as the 4-trip rule counts them (rowTrips); never
 * overnight, whose word is the Night Service verdict. Undefined where the row keeps the word: no trips counted, or 4 or more.
 */
export function fewOwnTripsWords(d: ShapeProperties, period: TimePeriod): TripWords | undefined {
  if (period === 'all' || period === 'overnight') return undefined;
  const bounds = TIME_PERIODS.find(p => p.key === period);
  if (!bounds || !ownTripsKnown(d, period)) return undefined;
  // The row's own hours are those at its last stop. Where the stretch is the row's alone, its hours at the map's stop are the same
  // buses where the card reads them (Pierce Transit 590, weekday AM peak: 7:15 and 7:45 there, 8:15 and 8:45 at the last stop).
  const own = d.ownDeparturesByHour ?? d.departuresByHour ?? {};
  const atMap = readCardAtMapStop(d).departuresByHour ?? own;
  const dayTotal = (byHour: Record<number, number>) => totalDepartures(Object.values(byHour).map(n => Number(n) || 0));
  const alone = atMap === own || dayTotal(atMap) === dayTotal(own);
  const inPeriod = (byHour: Record<number, number>) => Object.entries(byHour).filter(([hour, n]) => Number(n) > 0 && isHourInPeriod(Number(hour), period));
  const total = (hours: Array<[string, number]>) => totalDepartures(hours.map(([, n]) => Number(n)));
  const ownAtMap = ownDeparturesAtMapStop(d, period)?.count;
  // Where the stop's buses in the period are as many as the row's own there, they are the row's (TARTA 2 to Walmart Oregon, weekday evening).
  const allOwn = ownAtMap != null && total(inPeriod(atMap)) === ownAtMap;
  const atStop = alone || allOwn;
  const hours = inPeriod(atStop ? atMap : own);
  const counted = total(hours);
  const count = ownAtMap ?? counted;
  if (count < 1 || count >= MIN_CARD_ROW_DEPARTURES) return undefined;
  // One span, from the first bus's hour to the last's, as shown to Ryan. Where the hours are another count's or another
  // stop's, the whole period (CIV-6506).
  const at = hours.map(([hour]) => (Number(hour) - bounds.startHour + 24) % 24);
  // Nor where the hours are those of a stop its buses only arrive at: they say when it gets there, not when it leaves (BC Ferries to Powell
  // River, Saturday midday: "from 11 AM–12 PM" for the 9:55 boat).
  const readAt = atMap === own ? d.stopOrder?.[d.stopOrder.length - 1] : rowOwnStop(d);
  const known = counted === count && atStop && !hoursAreArrivals(d, readAt);
  const span: [number, number] = known ? [bounds.startHour + Math.min(...at), bounds.startHour + Math.max(...at) + 1] : [bounds.startHour, bounds.endHour];
  return { ...oneSpanWords(span, count), hours: known ? [span] : undefined };
}
