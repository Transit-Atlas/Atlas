/**
 * Feature dedupe: which pattern draws a route line (#596, #716, #740, #772, #844).
 *
 * Phase 2 produces one result per (route, direction, day, headsign, shape). The map draws one
 * line per (route group, direction, day, headsign, branch) slot, so the results of a slot
 * compete for it. The rules below decide, in order, whether a candidate replaces the pattern
 * already holding the slot; each is named after the case that introduced it. They are a pure
 * function of the two patterns' summaries, so the order and the exceptions are in one place.
 */
import { leavesBeyondFlag } from './tripsLeavingPeriods.js';
import { computeDepartureSpan, computeHourDepartureCounts, computeHourFigures, computeHourMaxGaps, computePeriodCoverageHeadways, computePeriodHeadwayRanges, computePeriodHeadways, computePeriodMaxGaps, computePeriodSustained, countDayDepartures, HEADLINE_WINDOWS, MIN_ALL_DAY_TERMINAL_DEPARTURES, sparseOvernightHeadway } from './headway-utils.js';
import { haversineDistance } from './utils.js';
import { WEEKDAYS, type AnalysisResult, type DayName, type GtfsData } from '../types/gtfs.js';
import { PERIOD_KEYS, SPARKLINE_HOURS, type PeriodKey } from '../shared/config.js';
import { resolveDisplayHeadsign } from '../shared/headsignDisplay.js';
import { headsignBranchCode, letterBranchCode } from '../shared/branchCode.js';
import { deriveRouteBranch } from '../shared/routeBranch.js';
import { detectBusSubType, type computeRouteBaseFares } from './route-metadata.js';
import { routeDataQualityWarningForShape } from './routeDataQuality.js';
import { projectStopsOntoShape } from './geometry.js';
import { joinsAsLeg, type ShapeSelectionContext } from './shape-selection.js';
import { readsPoolReadOnly } from './sharedStretch.js';
import { periodSustainedMid } from './stretchPeriods.js';
import { routeGroupName } from './terminalReadings.js';
import { OWN_ROW_MIN_DAY_TRIPS } from '../shared/rules/frequency.js';
import { createShapeLegLookup } from './shapeLegLookup.js';
import type { createMetricHeadsign } from './originRows.js';
import type { GeoJsonFeature } from './geojson-types.js';
import type { ProcessOptions } from './process-core.js';

/**
 * #740: a thin no-daytime result (fewer than MIN_ALL_DAY_TERMINAL_DEPARTURES departures, none
 * 09:00-19:00) only loses the drawn line to a daytime sibling with at least this many unique
 * departures, twice the thin cutoff. Set from the 2026-10-12 catalog scan of the 185 decisions
 * the rule changed: every CapMetro per-trip-shape block that regressed had a daytime sibling of
 * 5 or fewer departures, the intended cases 8 or more (TTC 97A 19, 100 31, 73B 44, 96B 51,
 * 129B 72, 504A 124; NJT 161 26-34).
 */
export const MIN_THIN_REPLACING_DEPARTURES = 8;

/**
 * CIV-4218 (Ryan, 2026-12-06, "1" to the rule word for word, the 3-minute number included): in an unrated tie, a pattern
 * two of whose own trips arrive less than this many minutes apart does not take the slot on trip count.
 */
export const UNRATED_TIE_CLOSE_TRIPS_MINUTES = 3;

/** CIV-4218: the shortest gap in minutes between two of a pattern's own trips, null with fewer than two. */
export function closestTripsMinutes(times: readonly number[]): number | null {
  const sorted = [...times].sort((a, b) => a - b);
  let best: number | null = null;
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i] - sorted[i - 1];
    if (best == null || gap < best) best = gap;
  }
  return best;
}

/** What dedupe knows about a pattern, candidate or incumbent. */
export interface DedupePattern {
  /** Drawn as a LineString (a route shape), not a mapless Point. */
  hasShape: boolean;
  /** The plain-median midday headway dedupe compares (#772), null when the pattern is not rated. */
  dedupeHeadway: number | null;
  /** The displayed headway (typical reading), null when not rated. */
  headway: number | null;
  /** Unique departure times at the pattern's terminal sample. */
  departures: number;
  /** #2195: the trips the row shows for the day (departuresInDay), read only by the unratedTieMoreTrips tie-break. */
  dayDepartures?: number;
  /** CIV-4218: the pattern's stops in order (its shape's trips, or the mapless sequence), read by the unratedTieMoreTrips tie-break and the short-turn step (CIV-4916). */
  stops?: readonly string[];
  /** CIV-4218: the shortest gap in minutes between two of the pattern's own trips (its times), null with fewer than two; read only by the unratedTieMoreTrips tie-break. */
  closestTripsMinutes?: number | null;
  /** Any departure 09:00-19:00. */
  hasDaytime: boolean;
  /** A period value in the AM peak, midday, PM peak or evening (#746). */
  runsInDay: boolean;
  /** A midday period value (#746). */
  runsMidday: boolean;
  /** Weekday only: the pattern runs on the slot's representative weekday. */
  runsOnRepDay: boolean;
  /** Weekday only: the pattern has at least half of the slot's departures on that weekday. */
  carriesRepDay: boolean;
  /** The drawn line as [lon, lat] points (#844), absent for a mapless pattern. */
  line?: number[][];
  /** Rush-hour-only limited service (#720): rated, but runs only in the AM and/or PM peak. */
  rushHourOnly?: boolean;
}

/** Two drawn patterns are the same line when their lengths differ by under 2% (#844). */
const SAME_LINE_LENGTH_RATIO = 0.98;
/** Ends further apart than this are different terminals, not two platforms of one (#844). */
export const SAME_TERMINAL_METERS = 100;
/**
 * A midday pattern stands for the same service as a no-midday sibling only when its midday reads
 * within 20% of the sibling's own headway (Lethbridge 4: 35 vs 33; REM A3: 15 vs 14). CapMetro
 * gives every 4-9 trip block its own shape (#737): a 9-trip block with an uneven midday must not
 * take 337 Mopac's slot from a 30-minute block.
 */
const SAME_SERVICE_HEADWAY_RATIO = 1.2;

function lineLengthMeters(line: number[][]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += haversineDistance(line[i - 1][1], line[i - 1][0], line[i][1], line[i][0]);
  return total;
}

/**
 * #844: two drawn lines are the same line: lengths within 2% and both ends within
 * SAME_TERMINAL_METERS (REM A3's two Anse-a-l'Orme platforms are 13 m apart; Brantford 3073's
 * Sinclair Blvd and Medical Centre variants, 203 m apart, are different terminals, #865).
 */
export function isSameLine(a: number[][] | undefined, b: number[][] | undefined): boolean {
  if (!a || !b || a.length < 2 || b.length < 2) return false;
  const lenA = lineLengthMeters(a);
  const lenB = lineLengthMeters(b);
  if (!(lenA > 0 && lenB > 0 && Math.min(lenA, lenB) >= Math.max(lenA, lenB) * SAME_LINE_LENGTH_RATIO)) return false;
  const near = (p: number[], q: number[]) => haversineDistance(p[1], p[0], q[1], q[0]) <= SAME_TERMINAL_METERS;
  return near(a[0], b[0]) && near(a[a.length - 1], b[b.length - 1]);
}

/** #844: a midday headway close enough to another pattern's headway to be the same service. */
function readsAsSameService(midday: number | null, other: number | null): boolean {
  return midday != null && other != null && midday <= other * SAME_SERVICE_HEADWAY_RATIO;
}

/**
 * CIV-4916: the pattern is a short turn of the other: it ends at a stop the other passes and goes on from, and every one of
 * its stops is on the other's line (no share threshold: Ryan's words name no number). TTC 305's "Short Turn towards Broadview" (33 stops, ends at stop 2115) beside the
 * full line to Broadview Station (stop 1759 after it).
 */
export function endsPartWayAlong(pattern: DedupePattern, other: DedupePattern): boolean {
  if (!pattern.stops?.length || !other.stops?.length) return false;
  const at = other.stops.indexOf(pattern.stops[pattern.stops.length - 1]);
  if (at < 0 || at >= other.stops.length - 1) return false;
  const line = new Set(other.stops);
  return pattern.stops.every(stop => line.has(stop));
}

/** CIV-4218: the pattern's line ends at a stop the other pattern never reaches (false when either's stops are unknown). */
function endsOffOther(pattern: DedupePattern, other: DedupePattern): boolean {
  if (!pattern.stops?.length || !other.stops?.length) return false;
  return !other.stops.includes(pattern.stops[pattern.stops.length - 1]);
}

/** #746: the pattern has a period value somewhere in the day (AM peak to evening). */
export function runsInDay(p: Partial<{ amPeak: number | null; midday: number | null; pmPeak: number | null; evening: number | null }> | undefined): boolean {
  return p != null && (p.amPeak != null || p.midday != null || p.pmPeak != null || p.evening != null);
}

/** #740: no daytime departures and fewer than the all-day sample minimum. */
export function isThinNoDaytime(pattern: Pick<DedupePattern, 'hasDaytime' | 'departures'>): boolean {
  return !pattern.hasDaytime && pattern.departures < MIN_ALL_DAY_TERMINAL_DEPARTURES;
}

export type DedupeDecision = 'keep' | 'replace';
/** Agency-level dedupe settings (config/agencies/{slug}.json). */
export interface DedupeRules {
  /** #2195: with neither side rated, the pattern whose row shows more trips holds the slot. */
  unratedTieMoreTrips?: boolean;
}

/** Whether `winner` beats `loser` under one dedupe step. */
type DedupeTest = (winner: DedupePattern, loser: DedupePattern) => boolean;
/** The rule that decided a dedupe, named for traces and dry-run output. */
export type DedupeReason =
  | 'empty-slot'
  | 'drawn-over-mapless'
  | 'representative-weekday'
  | 'midday-over-no-daytime'
  | 'midday-on-same-line'
  | 'daytime-over-thin'
  | 'full-route-over-short-turn'
  | 'headway';
export interface DedupeExplanation { decision: DedupeDecision; reason: DedupeReason }
/** One step: whether the incumbent holds the slot, and whether the candidate would take it. */
interface DedupeStep { reason: DedupeReason; holds: DedupeTest; takes: DedupeTest }
/** A step whose hold and take are the same test, read from either side. */
const mirrored = (reason: DedupeReason, test: DedupeTest): DedupeStep => ({ reason, holds: test, takes: test });

/**
 * Whether `candidate` takes the slot from `incumbent` (undefined: the slot is empty).
 * `repWeekday` is the slot's representative weekday for Weekday slots, undefined otherwise.
 */
export function decideDedupe(
  incumbent: DedupePattern | undefined,
  candidate: DedupePattern,
  repWeekday: DayName | undefined,
  rules?: DedupeRules,
): DedupeDecision {
  return explainDedupe(incumbent, candidate, repWeekday, rules).decision;
}

/**
 * decideDedupe with the rule that decided it: the step under which the incumbent held, else the
 * first step the candidate won, else 'headway' (Step 5), so a dedupe reads in one line.
 */
export function explainDedupe(
  incumbent: DedupePattern | undefined,
  candidate: DedupePattern,
  repWeekday: DayName | undefined,
  rules?: DedupeRules,
): DedupeExplanation {
  if (!incumbent) return { decision: 'replace', reason: 'empty-slot' };
  // #2195: read before #720 unrates a rush-hour-only side, which must not then win on trip count.
  const neitherRated = incumbent.dedupeHeadway == null && candidate.dedupeHeadway == null;
  // #720: steady rush-hour-only service is rated, but that changes how it is classed, not which
  // pattern draws a slot. Against a pattern that is not rush-hour-only it competes unrated, as it
  // did when it was one-off: otherwise its peak headway wins the slot from the all-day line under
  // the same destination (MBTA 7 City Point every 6 in place of every 36 all day, centro 21980
  // every 40 in place of every 80) and the all-day line reads part-time. Two rush-hour-only
  // patterns still compete on headway.
  // #1174: only against a pattern rated somewhere in the day. Against one with no headway and no
  // period value (Pittsburgh G3 inbound's 2 PM trips), unrating left both null, so whichever
  // arrived first held the slot and the 5 AM trips every 30 lost their line.
  const other = incumbent.rushHourOnly === true ? candidate : incumbent;
  const otherRated = other.headway != null || other.runsInDay;
  if ((incumbent.rushHourOnly === true) !== (candidate.rushHourOnly === true) && otherRated) {
    const unrated = (p: DedupePattern): DedupePattern => p.rushHourOnly ? { ...p, headway: null, dedupeHeadway: null } : p;
    incumbent = unrated(incumbent);
    candidate = unrated(candidate);
  }
  // Conditions on the pair, the same whichever side holds the slot.
  const replacesMaplessWithShape = !incumbent.hasShape && candidate.hasShape;
  const bothDrawn = incumbent.hasShape && candidate.hasShape && repWeekday != null;
  const bothTimed = !replacesMaplessWithShape && candidate.headway != null && incumbent.headway != null;
  const sameLine = bothTimed && incumbent.hasShape && candidate.hasShape && isSameLine(incumbent.line, candidate.line);

  // Each step reads one pattern against the other. In order, the first step under which the
  // incumbent holds keeps the slot; if none does, the candidate takes it when it wins any step,
  // and otherwise the headway rule (Step 5) decides. Most steps are one test read both ways
  // (mirrored), so a change to a rule moves the keep and the take together (#877 had to edit
  // both lines by hand); Step 4 holds and takes on different terms.
  const steps: DedupeStep[] = [
    // Step 1 (#596): a drawn line always beats a mapless point for the same slot, whichever is
    // more frequent and whichever arrives first, so reprocessing never turns a line into a point.
    mirrored('drawn-over-mapless', (winner, loser) => winner.hasShape && !loser.hasShape),

    // Step 2 (#716): between two drawn lines on a Weekday slot, the one that carries the
    // representative weekday holds against one that does not run on it, and a pattern carrying
    // that day takes the slot from one that does not run on it (cata-state-college VE Campus
    // drew the Friday-only shape although the route's typical weekday is Mon-Thu). Every other
    // case falls through to the headway rule.
    mirrored('representative-weekday', (winner, loser) => bothDrawn && winner.carriesRepDay && !loser.runsOnRepDay),

    // Step 3 (#746): a pattern that runs only late at night or before dawn never wins the slot
    // from one that runs through the midday, whatever its headway: YRT Viva Blue's 11 pre-dawn
    // Richmond Hill-Newmarket trips (median 11) took the Newmarket slot from the 85 all-day Finch
    // trips. Only that pair: a pattern with some daytime service but none at midday (a night
    // route's first Sunday-morning trips, TTC 304 and 320) keeps the headway rule. Only between
    // two rated patterns, and the midday side must be a real sample (MIN_THIN_REPLACING_DEPARTURES,
    // the same floor as Step 4): in a feed that gives every 3-5 trip block its own shape (CapMetro,
    // #737) a midday block reads its own few trips (320 Springdale Sunday 110 -> 153).
    // #877: the same for a pattern with no departure at all between 09:00 and 19:00, even when
    // its early-morning or evening trips give it a period value: TTC 86 Saturday's 58-trip
    // morning-and-evening shape (every 8 at its terminal, nothing 9-19h) held the Kennedy slot
    // against the 69-trip all-day shape, and the direction read limited with no midday value.
    // Unlike Step 3b this has no same-line guard, so a longer peak-only line to the same
    // destination (#728, #865) also gives up the slot to a midday pattern; the catalog scan of
    // the change lost or gained no headline, so it stays unguarded until a case needs one.
    mirrored('midday-over-no-daytime', (winner, loser) => bothTimed && winner.runsMidday && winner.departures >= MIN_THIN_REPLACING_DEPARTURES
      && (!loser.runsInDay || !loser.hasDaytime)),

    // Step 3b (#844, #842): between two drawings of the same line whose headways read as one
    // service, a pattern with no midday trips never takes or keeps the slot from one that runs
    // through the midday. Lethbridge 4 Saturday's morning-and-evening shape scored its all-day
    // median (33) against the midday shape's midday headway (35), won, and drew a 339 minute
    // midday gap; REM A3's afternoon pattern to one platform beat the morning pattern to the other.
    // Same line only: a longer peak-only line keeps its own geometry (#728) and a variant to
    // another terminal keeps its slot (#865). The midday side must be a real sample, as in Step 3.
    mirrored('midday-on-same-line', (winner, loser) => sameLine && winner.runsMidday && winner.departures >= MIN_THIN_REPLACING_DEPARTURES
      && !loser.runsMidday && readsAsSameService(winner.dedupeHeadway, loser.dedupeHeadway)),

    // Step 4 (#740): a thin result with no daytime service never holds the drawn line against a
    // sibling with daytime service under the same destination (TTC 100 via Linkwood's 3 trips
    // before 06:30 scored their own median, 15, against the 31-trip peak shape's 18). The daytime
    // sibling must be a real sample (MIN_THIN_REPLACING_DEPARTURES): in a feed that gives every
    // 3-5 trip block its own shape (CapMetro, #737) every block is thin-sized and the thin-shape
    // rescue's pooled headline is the right one, so those feeds keep the headway rule.
    // Not mirrored: the hold needs both patterns drawn, the take needs a rated candidate instead.
    {
      reason: 'daytime-over-thin',
      holds: (incumbent, candidate) => incumbent.hasShape && candidate.hasShape && isThinNoDaytime(candidate)
        && incumbent.hasDaytime && incumbent.departures >= MIN_THIN_REPLACING_DEPARTURES,
      takes: (candidate, incumbent) => isThinNoDaytime(incumbent) && candidate.hasDaytime && candidate.headway != null
        && candidate.departures >= MIN_THIN_REPLACING_DEPARTURES,
    },

    // Step 4b (CIV-4916): a short turn (it ends part-way along the other pattern's line) never holds or takes the slot from
    // the full line to the same destination, when that line is rated and a real sample. TTC 305 weekday eastbound: the
    // 14-trip short turn read the better median and won, so the row drew 33 stops and left out Broadview Station (1759).
    // Ryan's rule (2026-12-10): the full version needs OWN_ROW_MIN_DAY_TRIPS trips that day at a regular frequency
    // (a rated headway).
    mirrored('full-route-over-short-turn', (winner, loser) => bothTimed && winner.hasShape && loser.hasShape && winner.headway != null
      && (winner.dayDepartures ?? winner.departures) >= OWN_ROW_MIN_DAY_TRIPS && endsPartWayAlong(loser, winner)),
  ];
  let candidateWon: DedupeReason | null = null;
  for (const step of steps) {
    if (step.holds(incumbent, candidate)) return { decision: 'keep', reason: step.reason };
    if (candidateWon == null && step.takes(candidate, incumbent)) candidateWon = step.reason;
  }
  if (candidateWon != null) return { decision: 'replace', reason: candidateWon };

  // Step 5 (#772): otherwise the slot goes to the better plain-median headway. A span result
  // (null) never beats a rated one, and the incumbent keeps an equal headway; the plain median
  // decides so that reading alternating gaps honestly never swaps which shape is drawn.
  // #2195 (agency setting unratedTieMoreTrips): when neither side is rated, the pattern whose row shows
  // more trips holds the slot, whichever arrives first (SEPTA 130 Saturday drew 2 trips and dropped 6); an
  // equal count keeps the incumbent. Agency-level: across every agency it moved 13 rated headlines (dry run
  // 47589731123). Elsewhere the incumbent keeps an unrated tie, as before.
  // CIV-4218 (Ryan, 2026-12-06, word for word): "When neither kind of trip has a rating, the row shows the kind with more trips,
  // unless that kind's line ends at a stop the other kind never reaches, or two of its own trips arrive less than 3 minutes apart."
  // Either exception leaves the tie to the incumbent, as without the setting.
  if (neitherRated && rules?.unratedTieMoreTrips) {
    const trips = (p: DedupePattern) => p.dayDepartures ?? p.departures;
    if (trips(candidate) > trips(incumbent) && !endsOffOther(candidate, incumbent)
      && !((candidate.closestTripsMinutes ?? Infinity) < UNRATED_TIE_CLOSE_TRIPS_MINUTES)) return { decision: 'replace', reason: 'headway' };
    return { decision: 'keep', reason: 'headway' };
  }
  const keepsOnHeadway = candidate.dedupeHeadway == null
    || (incumbent.dedupeHeadway != null && incumbent.dedupeHeadway <= candidate.dedupeHeadway);
  return { decision: keepsOnHeadway ? 'keep' : 'replace', reason: 'headway' };
}

/** What the feature dedupe reads, and the feature-side maps and sets it fills in place (process-core owns them). */
export interface FeatureDedupeContext {
  results: AnalysisResult[];
  gtfs: GtfsData;
  options: Pick<ProcessOptions, 'slug' | 'unratedTieMoreTrips' | 'sharedLineNamesBranches'> | undefined;
  routeById: Map<string, NonNullable<GtfsData['routes']>[number]>;
  stopsById: Map<string, { lat: number; lon: number }>;
  stopTimesByTripId: ReadonlyMap<string, GtfsData['stopTimes']>;
  shapeById: ShapeSelectionContext['shapeById'];
  headsignDisplayShape: ShapeSelectionContext['headsignDisplayShape'];
  headsignDisplayShapeByDay: ShapeSelectionContext['headsignDisplayShapeByDay'];
  routeDirToHeadsign: ShapeSelectionContext['routeDirToHeadsign'];
  routeDirToDisplayShape: ShapeSelectionContext['routeDirToDisplayShape'];
  dayPickShapes: ShapeSelectionContext['dayPickShapes'];
  representativeWeekday: { group: Map<string, DayName>; headsign: Map<string, DayName>; shape: Map<string, DayName> };
  weekdayCounts: { group: Map<string, number[]>; headsign: Map<string, number[]>; shape: Map<string, number[]> };
  metricHeadsign: ReturnType<typeof createMetricHeadsign>['metricHeadsign'];
  featureMetricHeadsign: ReturnType<typeof createMetricHeadsign>['featureMetricHeadsign'];
  routeBaseFares: ReturnType<typeof computeRouteBaseFares>;
  addsToSharedPool: (feature: GeoJsonFeature) => boolean;
  readsRushPool: (feature: GeoJsonFeature) => boolean;
  maplessStopSequence: Map<GeoJsonFeature, string[]>;
  featureShapeId: Map<GeoJsonFeature, string>;
  /** CIV-3943: each row's absorbed patterns (shape id and the headsigns the slot took it under), and the drawn shape's headsigns, filled here. */
  absorbedShapesOf: Map<GeoJsonFeature, AbsorbedPatterns>;
  /**
   * CIV-4916: a row drawn on the full line because a short turn to the same place ended part-way along it (step 4b): the
   * short turn's last stop and its own headline and tier, so the headline is read only on the stretch both serve. Filled here.
   */
  headlineStretchEndOf: Map<GeoJsonFeature, HeadlineStretch>;
  /** CIV-4215: a route direction's short-turn shapes, which the analysis left out (shape-selection.ts shortTurnShapes). */
  shortTurnShapesOf: (routeDirKey: string) => string[];
  sparseOvernightBranchHw: Map<GeoJsonFeature, number>;
  featureGroupName: Map<GeoJsonFeature, string>;
  featureBranchTripCount: Map<GeoJsonFeature, number>;
  partialWeekdayFeatures: Set<GeoJsonFeature>;
  rushHourOnlyFeatures: Set<GeoJsonFeature>;
  featureStopHeadwaySlots: Map<GeoJsonFeature, { shortName: string; dirId: string; day: string }>;
  sharedEligibleHeadsigns: Set<string>;
  rushEligibleHeadsigns: Set<string>;
  readOnlyEligibleHeadsigns: Set<string>;
}

/**
 * Builds one route feature per dedupe slot (moved from process-core, CIV-4151). Returns the features;
 * the maps and sets in ctx are filled in place, so every later reader in process-core sees the same objects.
 */
/** CIV-3943: a row's absorbed patterns, each with the headsigns its slot took it under, and the drawn shape's headsigns. */
/** `shortTurn` (CIV-4215): a short-turn shape the analysis left out; its trips give values only at stops no rated pattern serves. */
/** CIV-4916: the stretch a full line shares with the short turn it was drawn over: the short turn's last stop, stops and shape, and the stretch's starting headline and tier. */
export type HeadlineStretch = { end: string; stops: readonly string[]; shortShape: string | null; headway: number | null; tier: string };
export type AbsorbedPatterns = { shapes: { shapeId: string; headsigns: string[]; shortTurn?: true }[]; drawnHeadsigns: string[] };

export function runFeatureDedupe(ctx: FeatureDedupeContext): GeoJsonFeature[] {
  const {
    results,
    gtfs,
    options,
    routeById,
    stopsById,
    stopTimesByTripId,
    shapeById,
    headsignDisplayShape,
    headsignDisplayShapeByDay,
    routeDirToHeadsign,
    routeDirToDisplayShape,
    dayPickShapes,
    representativeWeekday,
    weekdayCounts,
    metricHeadsign,
    featureMetricHeadsign,
    routeBaseFares,
    addsToSharedPool,
    readsRushPool,
    maplessStopSequence,
    featureShapeId,
    absorbedShapesOf,
    headlineStretchEndOf,
    sparseOvernightBranchHw,
    featureGroupName,
    featureBranchTripCount,
    partialWeekdayFeatures,
    rushHourOnlyFeatures,
    featureStopHeadwaySlots,
    sharedEligibleHeadsigns,
    rushEligibleHeadsigns,
    readOnlyEligibleHeadsigns,
  } = ctx;
  const { maplessStopSequenceForResult, stopSequenceOfShape, legRunsOnOtherPatterns, endsOnOwnStop, shapeIsLoop }
    = createShapeLegLookup(gtfs.trips, stopTimesByTripId, stopsById, routeById);
  // Build route features; deduplicate by (routeShortName, directionId, day) so feeds with
  // multiple schedule-period route IDs (e.g. GO Transit 04260626-LW / 06260926-LW) don't
  // emit two overlapping features per line. When duplicates exist, keep the lower headway
  // (more frequent / more trips active in the analysis window).
  const dedupedFeatures = new Map<string, GeoJsonFeature>();
  // CIV-1456: the branch IDs the raw headsigns of each slot lead with (TTC 52A), before cleaning drops them.
  const slotBranchCodes = new Map<string, Set<string | null>>();
  const slotLeavesInPeriods = new Map<string, Set<PeriodKey>>();
  // CIV-6260: where the file gives branch letters in a column of their own, the letters each headsign's trips carry.
  const letterKey = (route: string, dir: string, headsign: string | null | undefined) => JSON.stringify([route, dir, headsign?.trim() ?? '']);
  const lettersOf = new Map<string, Set<string>>();
  if (gtfs.trips.some(t => t.branch_letter?.trim())) {
    for (const t of gtfs.trips) {
      const key = letterKey(t.route_id, t.direction_id?.trim() || '0', t.trip_headsign);
      (lettersOf.get(key) ?? lettersOf.set(key, new Set()).get(key)!).add(t.branch_letter?.trim() ?? '');
    }
  }
  // What dedupe knows about the pattern holding each slot (featureDedupe.ts).
  const dedupedPattern = new Map<string, DedupePattern>();
  // CIV-4916: per slot, the last stop of the short turn step 4b passed over (the furthest along the drawn line).
  const slotStretchEnd = new Map<string, HeadlineStretch>();
  // CIV-321 S4: per slot, the shapes of its rated patterns (not span, irregular or partial-weekday;
  // rush-hour-only counts, as GO KI's Kitchener trains do) with their stop sequences, to give the kept
  // row a display-only full line. The colours along it count only the trains that run there, per period.
  const fullLineCandidates = new Map<string, Set<string>>();
  // CIV-3943: the headsigns each candidate shape came into its slot under, so an absorbed pattern's stops read only the
  // trips signed for the row's destination, never another row's trips that happen to run the same shape.
  const slotShapeHeadsigns = new Map<string, Map<string, Set<string>>>();
  const dedupeKeyRoute = new Map<string, { routeId: string; dir: string | number }>();
  /** CIV-1719: the shape drawing each dedupe slot, to tell two legs of one route apart. */
  const dedupedShapeId = new Map<string, string>();
  for (const result of results) {
    const key = `${result.route}::${result.dir}`;
    // Use the headsign-specific shape so each pattern (e.g. Bramalea GO vs Kitchener GO, or 
    // bidirectional bus routes with a shared direction_id) maps to its own correctly-lengthed geometry.
    const hKey = (result.headsign) ? `${key}::${result.headsign}` : null;
    const dayHKey = hKey && result.day ? `${hKey}::${result.day}` : null;
    const shapeId = (result.shapeId && shapeById.has(result.shapeId))
      ? result.shapeId
      : (dayHKey && headsignDisplayShapeByDay.has(dayHKey))
      ? headsignDisplayShapeByDay.get(dayHKey)
      : (hKey && headsignDisplayShape.has(hKey))
      ? headsignDisplayShape.get(hKey)
      : routeDirToDisplayShape.get(key);
    const points = shapeId ? shapeById.get(shapeId) : undefined;
    const hasRouteShape = points != null && points.length >= 2;
    const maplessSequence = hasRouteShape ? [] : maplessStopSequenceForResult(result);
    const firstMaplessStop = maplessSequence.length > 0 ? stopsById.get(maplessSequence[0]) : undefined;
    const fallbackPoint = firstMaplessStop
      ? [Math.round(firstMaplessStop.lon * 100000) / 100000, Math.round(firstMaplessStop.lat * 100000) / 100000]
      : null;
    if (!hasRouteShape && !fallbackPoint) continue;

    const route = routeById.get(result.route);
    const shortName = route?.route_short_name ?? result.route;
    // Normalize headsign for dedup using the same clean function as display.
    // This collapses raw variants (e.g. "Hancock", "To Hancock Plaza") that clean to the same label.
    const routeLongName = route?.route_long_name?.trim() ?? null;
    const cleanedForDedup = resolveDisplayHeadsign(result.headsign, shortName, routeLongName);
    // Deduplicate by (shortName, dir, day, headsign) so separate directions and terminuses
    // aren't collapsed together.
    const branchKey = result.routeVariant?.trim() || '';
    const groupName = routeGroupName(route, result.route);
    const dedupeKey = cleanedForDedup
      ? `${groupName}::${result.dir}::${result.day}::${cleanedForDedup}::${branchKey}`
      : `${groupName}::${result.dir}::${result.day}::${branchKey}`;
    if (!slotBranchCodes.has(dedupeKey)) slotBranchCodes.set(dedupeKey, new Set());
    if (result.leavesInPeriods?.length) slotLeavesInPeriods.set(dedupeKey, new Set([...(slotLeavesInPeriods.get(dedupeKey) ?? []), ...result.leavesInPeriods]));
    const letters = lettersOf.get(letterKey(result.route, String(result.dir), result.headsign));
    for (const code of letters ? [...letters].map(l => letterBranchCode(l, shortName)) : [headsignBranchCode(result.headsign, shortName)]) slotBranchCodes.get(dedupeKey)!.add(code);
    const existing = dedupedFeatures.get(dedupeKey);
    const incumbent = dedupedPattern.get(dedupeKey);
    const initialPeriodHeadways = computePeriodHeadways(result.times);
    const notRated = result.partialWeekday || result.previousNightTailOnly || result.serviceClass === 'irregular' || result.tier === 'span';
    const newHeadway = notRated ? null : Math.round(initialPeriodHeadways.midday ?? result.medianHeadway);
    // Dedupe picks the shape that speaks for the slot by the plain median, as before #772, so
    // reading alternating gaps honestly never swaps which shape is drawn.
    const newDedupeHeadway = notRated ? null
      : Math.round(computePeriodHeadways(result.times, false).midday ?? result.plainMedianHeadway ?? result.medianHeadway);
    // The slot's representative weekday (#716) and how much of the slot this pattern carries
    // on it: the dedupe rules themselves are in featureDedupe.ts.
    const repWeekday = result.day === 'Weekday'
      ? (cleanedForDedup ? representativeWeekday.headsign.get(`${groupName}::${result.dir}::${metricHeadsign(result.route, cleanedForDedup, result.routeVariant, result.dir)}`) : undefined)
        ?? representativeWeekday.group.get(`${groupName}::${result.dir}`)
      : undefined;
    // A pattern "carries" the representative weekday when it has at least half of the slot's
    // departures on it. A thin fragment (capmetro gives nearly every trip its own shape) is
    // never preferred over a more frequent pattern just for running on that day.
    const repIndex = repWeekday != null ? WEEKDAYS.indexOf(repWeekday) : -1;
    const slotCounts = repWeekday == null ? undefined
      : (cleanedForDedup ? weekdayCounts.headsign.get(`${groupName}::${result.dir}::${metricHeadsign(result.route, cleanedForDedup, result.routeVariant, result.dir)}`) : undefined)
        ?? weekdayCounts.group.get(`${groupName}::${result.dir}`);
    const shapeCounts = result.shapeId ? weekdayCounts.shape.get(result.shapeId) : undefined;
    const newRunsOnRepDay = repWeekday != null && (result.daysIncluded?.includes(repWeekday) ?? false);
    const newCarriesRepDay = newRunsOnRepDay && shapeCounts != null && slotCounts != null
      && shapeCounts[repIndex] * 2 >= slotCounts[repIndex];
    const candidate: DedupePattern = {
      hasShape: hasRouteShape,
      dedupeHeadway: newDedupeHeadway,
      headway: newHeadway,
      departures: new Set(result.times).size,
      dayDepartures: countDayDepartures(result.times),
      // CIV-4218 (the unratedTieMoreTrips tie-break) and CIV-4916 (a short turn never holds the full line's slot).
      stops: hasRouteShape && shapeId ? stopSequenceOfShape(result.route, result.dir, shapeId) : maplessSequence,
      // CIV-4218: read only by the unratedTieMoreTrips tie-break, so worked out only where the agency has it on.
      ...(options?.unratedTieMoreTrips ? { closestTripsMinutes: closestTripsMinutes(result.times) } : {}),
      hasDaytime: result.times.some(t => t >= HEADLINE_WINDOWS.midday.start && t < HEADLINE_WINDOWS.pmPeak.end),
      runsInDay: runsInDay(initialPeriodHeadways),
      runsMidday: initialPeriodHeadways.midday != null,
      runsOnRepDay: newRunsOnRepDay,
      carriesRepDay: newCarriesRepDay,
      line: hasRouteShape ? points!.map(([lat, lon]) => [lon, lat]) : undefined,
      rushHourOnly: result.rushHourOnly === true,
    };
    if (hasRouteShape && shapeId && !notRated) {
      const list = fullLineCandidates.get(dedupeKey) ?? new Set<string>();
      list.add(shapeId);
      fullLineCandidates.set(dedupeKey, list);
      // The trip index's own headsign key (metricHeadsign of the cleaned headsign), as the weekday lookups above read it.
      const tripHeadsign = cleanedForDedup ? metricHeadsign(result.route, cleanedForDedup, result.routeVariant, result.dir) : null;
      if (tripHeadsign) {
        const byShape = slotShapeHeadsigns.get(dedupeKey) ?? new Map<string, Set<string>>();
        byShape.set(shapeId, (byShape.get(shapeId) ?? new Set<string>()).add(tripHeadsign));
        slotShapeHeadsigns.set(dedupeKey, byShape);
      }
      dedupeKeyRoute.set(dedupeKey, { routeId: result.route, dir: result.dir });
    }
    // CIV-1719 (#1546), CIV-1723 (#1550): of two legs of one route (one ends where the other
    // starts, joinsAsLeg), the slot is drawn by the leg that goes on, so the row reads arrivals where the route ends,
    // not at the stop where the legs meet and the next leg's departures leave (Barrie 8B Sunday:
    // 725 to 9012, then 9012 to Georgian College, hourly each, read "every 30" at 9012). For legs a
    // day's pick joined (CIV-1719), always; otherwise only when the leg ending at the junction has
    // no stop of its own, every stop served by another pattern of the route that way (TTC 63B,
    // peaks only: its first leg runs on 63A's stops to 14743 and read 63A's midday "every 10"
    // there), and the leg that goes on ends at a stop of its own and is not a loop.
    const incumbentShapeId = dedupedShapeId.get(dedupeKey);
    let legOrder: 'incumbent' | 'candidate' | null = null;
    if (existing && incumbentShapeId && shapeId && incumbentShapeId !== shapeId) {
      const before = stopSequenceOfShape(result.route, result.dir, incumbentShapeId);
      const after = stopSequenceOfShape(result.route, result.dir, shapeId);
      const order = joinsAsLeg(before, after) ? (before[before.length - 1] === after[0] ? 'candidate' : after[after.length - 1] === before[0] ? 'incumbent' : null) : null;
      const dayPicked = result.headsign ? dayPickShapes.get(`${result.route}::${result.dir}::${result.headsign}`) : undefined;
      const firstLeg = order === 'candidate' ? incumbentShapeId : shapeId;
      const nextLeg = order === 'candidate' ? shapeId : incumbentShapeId;
      if (order && ((dayPicked?.has(incumbentShapeId) && dayPicked.has(shapeId))
        || (legRunsOnOtherPatterns(result.route, result.dir, firstLeg, [incumbentShapeId, shapeId])
          && endsOnOwnStop(result.route, result.dir, nextLeg, [incumbentShapeId, shapeId])
          && !shapeIsLoop(result.route, result.dir, nextLeg)))) legOrder = order;
    }
    if (legOrder === 'incumbent') continue;
    const explained = legOrder === 'candidate' ? null
      : explainDedupe(incumbent, candidate, repWeekday, { unratedTieMoreTrips: options?.unratedTieMoreTrips });
    // CIV-4916 (Ryan, 2026-12-11): "The headline wait is read on the stretch the full line and its short-turn version both
    // serve." Step 4b keeps the full line drawn; the short turn's last stop ends the stretch the headline reads.
    if (explained?.reason === 'full-route-over-short-turn') {
      const [full, short] = explained.decision === 'keep' ? [incumbent!, candidate] : [candidate, incumbent!];
      const end = short.stops!.at(-1)!;
      // The stretch starts from the better of the two patterns' own figures: the short turn's (OC Transpo 86 weekday to
      // Antares: 31, not the full line's 150) or the full line's, when it is the one that runs more often there (TTC 305
      // Saturday to Broadview: 20, not the short turn's own 27).
      const candidateOwn = { headway: newHeadway, tier: result.tier };
      const incumbentOwn = { headway: existing!.properties.headway as number | null, tier: existing!.properties.tier as string };
      const [shortOwn, fullOwn] = explained.decision === 'keep' ? [candidateOwn, incumbentOwn] : [incumbentOwn, candidateOwn];
      const start = fullOwn.headway != null && (shortOwn.headway == null || fullOwn.headway < shortOwn.headway) ? fullOwn : shortOwn;
      const shortShape = (explained.decision === 'keep' ? shapeId : incumbentShapeId) ?? null;
      const stretch: HeadlineStretch = { end, stops: short.stops!, shortShape, headway: start.headway, tier: start.tier };
      const heldStretch = explained.decision === 'keep' ? slotStretchEnd.get(dedupeKey) : undefined;
      slotStretchEnd.set(dedupeKey, heldStretch != null && full.stops!.indexOf(heldStretch.end) > full.stops!.indexOf(end) ? heldStretch : stretch);
    } else if (explained?.decision !== 'keep') {
      slotStretchEnd.delete(dedupeKey);
    }
    if (explained?.decision === 'keep') continue;

    const newFeature: GeoJsonFeature = {
      type: 'Feature',
      geometry: hasRouteShape
        ? {
            type: 'LineString',
            coordinates: points!.map(([lat, lon]) => [
              Math.round(lon * 100000) / 100000,
              Math.round(lat * 100000) / 100000,
            ]),
          }
        : { type: 'Point', coordinates: fallbackPoint! },
      properties: {
        routeId: result.route,
        directionId: parseInt(result.dir),
        routeDataQualityWarning: hasRouteShape && shapeId
          ? routeDataQualityWarningForShape(shapeId, gtfs.shapeAnomalies)
          : undefined,
        noRouteShape: !hasRouteShape,
        tier: result.tier,
        weekdayTierVariation: result.weekdayTierVariation,
        edgeGapAllowance: result.edgeGapAllowance,
        serviceClass: result.serviceClass ?? (result.tier === 'span' ? 'irregular' : 'regular'),
        headway: newHeadway,
        headwayByPeriod: computePeriodHeadways(result.times),
        periodCoverageHeadway: computePeriodCoverageHeadways(result.times),
        headwayRangeByPeriod: computePeriodHeadwayRanges(result.times),
        maxGapByPeriod: computePeriodMaxGaps(result.times),
        headwayByPeriodSustained: computePeriodSustained(result.times),
        // D8 shadow (frequency focus step 3): nothing reads it.
        headwayByPeriodSustainedMid: periodSustainedMid(result.times),
        partialWeekdayServiceByPeriod: result.partialWeekday
          ? Object.fromEntries(PERIOD_KEYS.map(key => [key, result.partialWeekdayPeriods?.includes(key) ?? false]))
          : undefined,
        // #710: the weekdays it runs on, where fewer than five (the tier is unchanged).
        weekdayDays: result.weekdayDays,
        weekendDays: result.weekendDays,
        headwayByHour: computeHourFigures(result.times, SPARKLINE_HOURS),
        maxGapByHour: computeHourMaxGaps(result.times, SPARKLINE_HOURS),
        departuresByHour: computeHourDepartureCounts(result.ownTripTimes ?? result.times, SPARKLINE_HOURS),
        departuresInDay: countDayDepartures(result.ownTripTimes ?? result.times),
        // CIV-1611: the first and last of those same departures (minutes), for the agency page's hours bar.
        departureSpan: computeDepartureSpan(result.ownTripTimes ?? result.times, SPARKLINE_HOURS),
        routeShortName: shortName,
        routeVariant: result.routeVariant ?? null,
        routeLongName: route?.route_long_name ?? null,
        routeBranch: deriveRouteBranch(options?.slug, shortName, resolveDisplayHeadsign(result.headsign, shortName, routeLongName)),
        routeColor: route?.route_color ?? null,
        routeType: parseInt(result.routeType || '3'),
        busSubType: detectBusSubType(result.routeType, shortName, route?.route_long_name ?? null, options?.slug),
        baseFare: routeBaseFares.get(result.route) ?? null,
        day: result.day,
        headsign: resolveDisplayHeadsign(result.headsign, shortName, routeLongName)
          ?? routeDirToHeadsign.get(key) ?? null,
      },
    };
    if (existing) maplessStopSequence.delete(existing);
    dedupedFeatures.set(dedupeKey, newFeature);
    dedupedPattern.set(dedupeKey, candidate);
    if (shapeId) dedupedShapeId.set(dedupeKey, shapeId);
    else dedupedShapeId.delete(dedupeKey);
    if (!hasRouteShape) maplessStopSequence.set(newFeature, maplessSequence);
    if (hasRouteShape && shapeId) featureShapeId.set(newFeature, shapeId);
    const branchSparseOvernight = sparseOvernightHeadway(result.times);
    if (branchSparseOvernight != null) sparseOvernightBranchHw.set(newFeature, branchSparseOvernight);
    featureGroupName.set(newFeature, groupName);
    featureBranchTripCount.set(newFeature, result.times.length);
    if (result.partialWeekday || result.previousNightTailOnly) partialWeekdayFeatures.add(newFeature);
    else partialWeekdayFeatures.delete(newFeature);
    if (result.rushHourOnly) rushHourOnlyFeatures.add(newFeature);
  }
  // CIV-1456: a row carries a branch ID only when every pattern in its slot names the same one (display only: no key,
  // grouping or value reads it). A slot mixing a coded and an uncoded headsign, or two codes, gets none.
  for (const [dedupeKey, feature] of dedupedFeatures) {
    const codes = slotBranchCodes.get(dedupeKey);
    const only = codes && codes.size === 1 ? [...codes][0] : null;
    if (only) feature.properties.branchCode = only;
    // CIV-6822: periods the part-week flag leaves out where a trip still leaves stops (tripsLeavingPeriods.ts).
    const leaves = leavesBeyondFlag(feature.properties.partialWeekdayServiceByPeriod as Partial<Record<PeriodKey, boolean>> | undefined, slotLeavesInPeriods.get(dedupeKey));
    if (leaves) feature.properties.partialWeekdayLeavesInPeriods = leaves;
    if (options?.sharedLineNamesBranches === false) feature.properties.branchLetter = false;
  }
  // CIV-321 S4: a kept row whose slot has a rated pattern serving every stop it draws and more (GO KI
  // Union-bound: the Kitchener trains past the Mount Pleasant short turns) carries that longer shape as
  // display-only fields (fullLine, fullStopOrder, fullStopPositions), read only by the beta section
  // colours. The row's own geometry, stops and every value stay as they are (Ryan, 2026-10-18).
  for (const [dedupeKey, feature] of dedupedFeatures) {
    const keptShape = featureShapeId.get(feature);
    const route = dedupeKeyRoute.get(dedupeKey);
    const shapes = fullLineCandidates.get(dedupeKey);
    if (!keptShape || !route || !shapes || shapes.size < 2) continue;
    const kept = new Set(stopSequenceOfShape(route.routeId, route.dir, keptShape));
    if (kept.size < 2) continue;
    let best: { shapeId: string; stops: string[] } | null = null;
    for (const shapeId of shapes) {
      if (shapeId === keptShape) continue;
      const stops = stopSequenceOfShape(route.routeId, route.dir, shapeId);
      if (stops.length <= kept.size || ![...kept].every(stop => stops.includes(stop))) continue;
      if (!best || stops.length > best.stops.length) best = { shapeId, stops };
    }
    const points = best ? shapeById.get(best.shapeId) : undefined;
    if (!best || !points || points.length < 2) continue;
    const projected = projectStopsOntoShape(best.stops, stopsById, points).sort((a, b) => a.t - b.t);
    if (projected.length < 2) continue;
    feature.properties.fullLine = points.map(([lat, lon]) => [Math.round(lon * 100000) / 100000, Math.round(lat * 100000) / 100000]);
    feature.properties.fullStopOrder = projected.map(p => p.stopId);
    feature.properties.fullStopPositions = projected.map(p => Math.round(p.t * 10000) / 10000);
  }
  // CIV-3943 (#2149, option 1): the other rated patterns each row's slot absorbed (a branch or an extension under the same
  // destination). Their stops off the drawn shape get stop values on the row (absorbedStopValues in process-core), so the stop
  // card lists the route there; the row's drawn line, stop list and every row figure stay its own.
  // CIV-4215 (#1372): the direction's short-turn shapes count too. The analysis leaves them out (shorter than the line), so
  // they never reach the slot's candidates, and a stop only they leave from had no row for the route (RTD 15 weekday's
  // 7 trips from 13th Ave & Lisbon St). They read the row's own destination's trips only (its drawn headsigns), on its day.
  for (const [dedupeKey, feature] of dedupedFeatures) {
    const keptShape = featureShapeId.get(feature);
    if (!keptShape) continue;
    const headsignsOf = (shapeId: string) => [...(slotShapeHeadsigns.get(dedupeKey)?.get(shapeId) ?? [])].sort();
    const drawnHeadsigns = headsignsOf(keptShape);
    const candidates = fullLineCandidates.get(dedupeKey);
    const rated = candidates && candidates.size >= 2 ? [...candidates].filter(shapeId => shapeId !== keptShape) : [];
    const shortTurns = drawnHeadsigns.length === 0 ? [] : ctx.shortTurnShapesOf(`${feature.properties.routeId}::${feature.properties.directionId ?? '0'}`)
      .filter(shapeId => shapeId !== keptShape && !rated.includes(shapeId));
    if (rated.length === 0 && shortTurns.length === 0) continue;
    absorbedShapesOf.set(feature, {
      shapes: [
        ...rated.map(shapeId => ({ shapeId, headsigns: headsignsOf(shapeId) })),
        ...shortTurns.map(shapeId => ({ shapeId, headsigns: drawnHeadsigns, shortTurn: true as const })),
      ].sort((a, b) => a.shapeId.localeCompare(b.shapeId)),
      drawnHeadsigns,
    });
  }
  for (const [dedupeKey, stretch] of slotStretchEnd) {
    const feature = dedupedFeatures.get(dedupeKey);
    if (feature) headlineStretchEndOf.set(feature, stretch);
  }
  const features = [...dedupedFeatures.values()];

  for (const feature of features) {
    const p = feature.properties;
    if (p.routeShortName != null && p.directionId != null && p.day) {
      featureStopHeadwaySlots.set(feature, {
        shortName: featureGroupName.get(feature) ?? (p.routeShortName as string),
        dirId: String(p.directionId),
        day: p.day as string,
      });
    }
  }

  for (const [feature, slot] of featureStopHeadwaySlots) {
    const headsignKey = `${slot.shortName}::${slot.dirId}::${slot.day}::${feature.properties.routeId}::${featureMetricHeadsign(feature) ?? ''}`;
    if (readsRushPool(feature)) rushEligibleHeadsigns.add(headsignKey);
    if (!partialWeekdayFeatures.has(feature) && !rushHourOnlyFeatures.has(feature) && readsPoolReadOnly(feature)) readOnlyEligibleHeadsigns.add(headsignKey);
    if (!addsToSharedPool(feature)) continue;
    sharedEligibleHeadsigns.add(headsignKey);
  }
  // A headsign another feature already adds to the shared pool reads it there (its trips are pool members).
  for (const key of sharedEligibleHeadsigns) readOnlyEligibleHeadsigns.delete(key);
  return features;
}
