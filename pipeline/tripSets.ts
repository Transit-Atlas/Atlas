/**
 * The direction trip-set selector (frequency focus step 3, `_reports/step3-tripsets-spec.md`).
 *
 * One answer to "which trips speak for a route direction": the direction's main stretch (the stops
 * every regular pattern serves) and its tails (a regular pattern's own run of at least
 * PIECE_PARAMS.minStops stops and PIECE_PARAMS.minKm off the main stretch). Every other
 * pattern is a variant: it forms no stretch, and its trips count wherever they serve. A stretch is
 * measured at its middle stop (decision D2) with every trip that serves it, at that trip's own
 * time there.
 *
 * Shadow only: processing stamps the results as JSON-only fields that nothing reads yet. Pure: no
 * I/O and no feature access. The scripts/handcheck/stretch-departures.py oracle (`--at mid`)
 * computes the same stretches from the feed zip.
 *
 * The selector itself (directionStretches) lives in stretchDirections.ts (CIV-4126) and the rollups (rollupDirection,
 * rollupRoute) in tripSetRollups.ts (CIV-4127); their types stay here.
 */
import { type PeriodKey } from '../shared/config.js';
import { stopNightWait, directionNightValue } from './stretchNight.js';

import { STRETCH_NIGHT_END_MIN, STRETCH_NIGHT_START_MIN } from '../shared/rules/periods.js';
import { stretchFilterValue, encodeStopRuns, stretchPeriods, PERIOD_WINDOWS } from './stretchPeriods.js';

/** Night for the stretch fields (D7): 2-5am, GTFS 26:00 to 29:00, in shared/rules/periods.ts (rules audit, move 4). */
export { STRETCH_NIGHT_END_MIN, STRETCH_NIGHT_START_MIN };

export interface TripVisit {
  stopId: string;
  /** GTFS clock minutes at this stop (24:00+ kept). */
  minutes: number;
  /** A departure on a genuinely overnight-only service (#297): also counts at minutes + 1440 for night. */
  overnightOnly?: boolean;
  /**
   * false: the visit shapes the trip's pattern but is not a departure stopDepsByGroup counts (a
   * chained trip's end, where the next trip of the block departs instead). Default true.
   */
  counted?: boolean;
  /**
   * true: the trip's last stop_time (an arrival, #1425). It shapes the pattern and the per-stop reads
   * like any visit. A stretch's times leave it out at the reading stop only when the trip touches the
   * stretch nowhere else and other trips leave from that stop. Default false.
   */
  final?: boolean;
}

/** One trip of a route direction day: its first visit of each stop, in stop_sequence order. */
export interface DirectionTrip {
  tripId: string;
  visits: readonly TripVisit[];
}

export interface Stretch {
  kind: 'main' | 'tail';
  /** CIV-1959 B4: a tail under the legacy 5 stops / 1 km that exists only because of ATLAS_PIECES_BY_TRIPS. It speaks in a period only where it is regular (rule D), and night verdicts leave it out. */
  byTrips?: true;
  /** B4: the daytime periods where this by-trips tail is a boundary: some regular pattern serves it and another regular pattern of the same period does not, and its own trips pass rule D. */
  activeIn?: readonly PeriodKey[];
  /** CIV-3802: an end section an agency names in endSectionRows (pipeline/endSectionRows.ts): a by-trips tail whose row is never hidden for not running through a period. */
  endSection?: true;
  /** CIV-4083: a side stretch an agency names in quietTails (pipeline/quietTails.ts): it never counts for the direction's figure. */
  quiet?: true;
  /** CIV-4405: an end part of the main stretch that runs clearly less often than its busier part (THIN_PART in pieceParams.ts). It keeps its own row and section but never counts for the direction's figure. */
  thin?: true;
  /** CIV-4198: an endSectionRows section ('ending') reads this tail's run, so it is no card line of its own. It still counts toward the direction's figures. */
  coveredByEndSection?: true;
  /** CIV-1959 #1636: where a tail sits against the main stretch in its pattern's travel order (a tail that follows it, comes before it, or neither). Read only to name a piece; nothing published changes with it. */
  position?: 'after' | 'before' | 'between';
  /** CIV-4956: on a tail before the main stretch, whether any regular pattern starts on it. Where none does, its trips all come in from
   * another origin leg (RTD 31 toward Evans: the stretch from Federal Blvd & W 104th Ave carries the Front Range CC buses), so it names no row. */
  originStarts?: boolean;
  /** Travel order. */
  stops: readonly string[];
  /** D2: the middle of the stops most of the stretch's trips serve. */
  refStop: string;
  lengthKm: number;
  /** Sorted unique departures at refStop, every trip that serves it. */
  times: readonly number[];
  /** times plus the #297 overnight-only shift, as nightServiceDepartureTimes builds them. */
  nightTimes: readonly number[];
  /** Trips serving refStop. */
  tripCount: number;
  /** CIV-995 (b): the ids of the trips the reading counts at refStop (a frequencies trip as tripId@offset). */
  countedTrips?: ReadonlySet<string>;
  /** CIV-995 (b): those of countedTrips that leave refStop (it is not their last stop). */
  departingTrips?: ReadonlySet<string>;
  /** CIV-1332: whether other service picks up riders at refStop (or within 400 m) soon after a night-only route's last bus (nightHandover). */
  handover?: NightHandover;
  /** CIV-1384: the mornings after this service day's evening at refStop (nightServicePasses nextDays). */
  nextDays?: ReadonlyArray<NextMorning>;
}

/**
 * CIV-1384 (Ryan, 2026-11-10: "The gap would be "Sunday" because it is during the Sunday service day"): a night
 * belongs to the service day it starts on, its evening, whichever day its early trips are written on. Each morning
 * that follows a day type's evening: 'own' when it is the same day type (a Weekday evening into a Weekday morning,
 * read from the day's own times with the #297 shift), or the next day type's raw departures at the stop and its
 * daytime handover there (a Weekday evening into Saturday's morning, Saturday's into Sunday's, Sunday's into a
 * Weekday's).
 */
export type NextMorning = 'own' | { times: readonly number[]; handover?: NightHandover };

/**
 * CIV-1332: given a night-only route's last night departure (GTFS minutes, as nightTimes), whether daytime service
 * starts at the stop or within NIGHT_HANDOVER_RADIUS_M of it within NIGHT_HANDOVER_MAX_WAIT_MIN after it. Built by
 * the caller (process-core nightHandoverAt) from every route's departures that day.
 */
export type NightHandover = (lastNightBus: number, writtenOnMorningDay: boolean) => boolean;

/** CIV-1332 (Ryan, 2026-11-03): daytime buses must start within 90 minutes of a night-only route's last trip. */
export const NIGHT_HANDOVER_MAX_WAIT_MIN = 90;
/** CIV-1332: "at the route's own stops (or within 400 m)". */
export const NIGHT_HANDOVER_RADIUS_M = 400;

export interface DirectionStretches {
  key: string;
  /** null: no stop is served by every regular pattern nor by more than half the trips. */
  main: Stretch | null;
  tails: readonly Stretch[];
  regularPatternCount: number;
  /** Trips on patterns that are not regular. */
  variantTripCount: number;
  /**
   * The regular patterns share no stop: disconnected pieces (TTC 25's halves, NYC subway S's
   * three shuttles). Each piece off the main stretch is a tail whatever its length, and at night
   * only the pieces that run at night must pass.
   */
  disconnected?: boolean;
  /** CIV-4405: how many thin runs sit in the middle of the main stretch and were left as they are. Set only when above 0. */
  thinMiddleRuns?: number;
  /**
   * CIV-1959 B1 (ATLAS_HEADLINE_FROM_TRUNK=1, set by the caller; off = today): the direction's value, coverage and filter
   * value are read from the trunk alone, never a branch or tail, where headlineTrunk finds a real shared core.
   */
  headlineFromTrunk?: boolean;
  /**
   * #899's midday input as main's rule reads it: the direction's longest midday wait at its
   * best-served stop over every trip, and whether that stop has a typical midday gap. Set by the
   * caller; without it the main stretch's own midday is read.
   */
  midday899?: { wait: number | null; hasReading: boolean };
  /**
   * The same direction built from only the trips that run in the 2-5am window (nightOnlyTrips):
   * the night version of the route, judged when the daytime main stretch has no night service
   * (Ryan, 2026-10-15: night service on part of the route counts, on the part it runs).
   */
  night?: DirectionStretches;
  /** CIV-1332: the handover check at a stop (nightHandover), set by the caller; each stretch's own is on Stretch.handover. */
  handoverAt?: (stopId: string) => NightHandover | undefined;
  /** CIV-1384: the mornings after this day's evening at a stop (Stretch.nextDays), set by the caller. */
  nextDaysAt?: (stopId: string) => ReadonlyArray<NextMorning>;
  /** CIV-7356: whether any trip of the direction calls at a stop that day, a station's own id included; set by the caller. */
  calledThatDay?: (stopId: string) => boolean;
  /**
   * CIV-321 S1: departures at any stop of the direction, every trip that serves it (the same read
   * a stretch's reference stop gets). Not serialized.
   */
  timesAtStop?: (stop: string, endingOnly?: boolean, onlyTrips?: ReadonlySet<string>) => { times: readonly number[]; nightTimes: readonly number[]; tripCount: number; countedTrips?: ReadonlySet<string>; departingTrips?: ReadonlySet<string> };
  /**
   * CIV-321: along a drawn stop order, each stop's times over every trip that runs THROUGH it (Ryan,
   * 2026-10-18: the line is the track, coloured by the trains running along it, including those that
   * skip a stop). A trip that skips a stop between two it serves passes it at a time interpolated between them.
   */
  throughTimesAlong?: (stops: readonly string[]) => Array<{ times: readonly number[]; nightTimes: readonly number[]; tripCount: number }>;
  /**
   * #1072: for tail `i`, departures at the main stretch's reference stop of the trips that serve the
   * tail (`on`) and of the sibling trips (`off`: they serve none of the tail's stops but leave the
   * main stretch elsewhere), both on regular patterns only. Read by the handover test in
   * rollupDirection. Not serialized.
   */
  tailHandoverTimes?: (tailIndex: number) => { on: readonly number[]; off: readonly number[] };
  /**
   * #1888: how many trips run on the main stretch past an end (or before a start) read at its reference stop without ever
   * serving that stop: short trips that turn back before it or start after it, and trips on another path that skip it. Not serialized.
   */
  tripsPastWithoutStop?: (edge: { from?: number; until?: number }, start: number, end: number) => number;
}

/**
 * CIV-321: the section colour value at each drawn stop, per period: every trip of the direction that
 * runs through the stop, including those that skip it (throughTimesAlong; the stop's own stopping
 * frequency stays on the stop card), read with the same rules as a whole route (stretchPeriods,
 * stretchFilterValue). One run-length-encoded string per period aligned to the feature's stopOrder
 * (encodeStopRuns), empty where no trip passes. Where every trip stops, it equals the stretch value at
 * that stretch's reference stop. Read by the section colours (S3, beta only).
 *
 * #1094: Overnight reads each stop through the night verdict (directionNightValue over the stop alone), the
 * function the line's own Overnight value reads (#1267), so a stop never turns grey on a line that passes
 * Overnight by the same rule. A stop the verdict does not pass at 60 keeps its full-window wait, never
 * a better one: CIV-1349, that wait is the night's own longest wait as the verdict reads it (stopNightWait),
 * never the plain period reading, which can be smaller (NJT 143 on Sundays: the verdict fails on Saturday's
 * 64-minute gap while the plain reading says 40).
 */
export function stopPeriodValues(stops: readonly string[], throughTimesAlong: NonNullable<DirectionStretches['throughTimesAlong']>, handoverAt?: (stopId: string) => NightHandover | undefined, nextDaysAt?: (stopId: string) => ReadonlyArray<NextMorning>): Record<PeriodKey, string> {
  const perStop = stopPeriodReads(stops, throughTimesAlong, PERIOD_WINDOWS.map(w => w.key), handoverAt, nextDaysAt);
  return Object.fromEntries(PERIOD_WINDOWS.map(({ key }) => [key, encodeStopRuns(perStop.map(p => p[key]))])) as Record<PeriodKey, string>;
}

/**
 * The numbers stopPeriodValues encodes: per stop, per requested period, the stop's section colour value (null where no
 * trip passes); with `spacing`, the stop's typical spacing instead (CIV-4405). Exported for CIV-4405's thin-part split, which reads daytime keys only (asking for 'overnight' adds the
 * night verdict per stop, which is the costly part).
 */
export function stopPeriodReads(stops: readonly string[], throughTimesAlong: NonNullable<DirectionStretches['throughTimesAlong']>, keys: readonly PeriodKey[], handoverAt?: (stopId: string) => NightHandover | undefined, nextDaysAt?: (stopId: string) => ReadonlyArray<NextMorning>, spacing = false): Array<Record<PeriodKey, number | null>> {
  const reads = throughTimesAlong(stops);
  const wantNight = keys.includes('overnight');
  const perStop = stops.map((stop, i) => {
    const read = reads[i];
    if (read.times.length === 0) return null;
    const stretch: Stretch = { kind: 'main', stops: [stop], refStop: stop, lengthKm: 0, ...read, handover: handoverAt?.(stop), nextDays: nextDaysAt?.(stop) };
    const alone: DirectionStretches = { key: stop, main: stretch, tails: [], regularPatternCount: 1, variantTripCount: 0 };
    const night = wantNight ? directionNightValue(alone, true) : null;
    return { periods: stretchPeriods(stretch), night, wait: wantNight && night == null ? stopNightWait(alone) : undefined };
  });
  const value = (p: (typeof perStop)[number], key: PeriodKey) => {
    if (!p) return null;
    // CIV-4405: the thin-part rule compares how far apart buses come ("1.5 times further apart"): the stop's typical spacing,
    // never a wait to the window's edge, which makes stops later along the line look thin when service starts inside a period.
    if (spacing && key !== 'overnight') return p.periods[key].counts ? p.periods[key].headway ?? null : null;
    if (key !== 'overnight') return stretchFilterValue(p.periods[key]);
    if (p.night != null) return p.night;
    return p.wait === undefined ? stretchFilterValue(p.periods[key]) : p.wait;
  };
  return perStop.map(p => Object.fromEntries(keys.map(key => [key, value(p, key)])) as Record<PeriodKey, number | null>);
}
