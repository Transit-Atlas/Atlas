import type { ShapeProperties, TimePeriod } from './cardTypes';
import { PERIOD_COVERAGE_MAX_HEADWAY, periodFilterValue } from './periodEligibility';
import { routeCardDisplayHeadway, infrequentRowNoCadence, rowCarriesStretchWords, rowGapWaits } from './rowHeadwayRules';
import { periodEdgeText, routeCardPeriodShapeEdge, routeCardPeriodShapeEvery, routeCardPeriodShapeGap, routeCardPeriodShapeThen, routeCardPeriodShapeText, rowReadsPeriodEdge } from './periodEdgeWords';
import { headwayPeriodShape } from './headwayText';
import { isOneGapRow } from './routeContract';
import { rowStretchReading, SHARED_STRETCH_RATIO, type StretchRowReading } from './stretchCard';
import { pairedTripSafeHeadway } from './pairedTripFloor';
import { periodKeyForHour } from './config';
import { isHourInPeriod } from './rules/periods';
import { rowBoardsAt, rowHasNoOwnTrips } from './ownDepartures';
import { COUNTS_BY_ARRIVAL_ROWS } from './arrivalHourCards';
import { countsDropOffOnlyBus } from './dropOffOnlyRows';
import { mayMissUntimedBus } from './untimedStopRows';
import { copyPeriodEdge, type PeriodEdge, edgeHasTimes } from './periodEdge';

type PeriodKey = Exclude<TimePeriod, 'all'>;

/** One card row's reading of a period, every part from the same trips (CIV-1069). */
export interface RowTrips {
  /** The row's own value ("every N"), or null. */
  value: number | null;
  /** The longest gap of the departures `value` reads; null when the data has none for them. */
  longestGap: number | null;
  /** #934 / D6 wording for a main stretch's late start, early end or one gap inside steady service. */
  partPeriod: string | undefined;
  /**
   * CIV-4831: the words every rule read, where the gap-word swap at the end changed partPeriod (up to two long waits named,
   * none with three or more). Readers that act on whether a row has words (the stop card, the card's word rows) use
   * rowRuleWords, so only the words themselves change.
   */
  ruleWords?: string | undefined;
  /** The number `partPeriod`'s words name ("every 31 min, …" -> 31), so a notice can name the same number (CIV-1199). */
  partPeriodEvery?: number;
  /** #1771: the later number the words name ("…, then every 6 min"), where they name one. */
  partPeriodThen?: number;
  /** CIV-4318: the late start or early end `partPeriod` words, where its words are one (its longest wait sets the row's colour). */
  partPeriodEdge?: PeriodEdge;
  /** The headsign runs under three times itself in the period: its value is other headsigns' (CTA 77 Belmont & Octavia). */
  noOwnService: boolean;
  /** #773, as #962: the row's only number was a full-window wait over PERIOD_COVERAGE_MAX_HEADWAY, so it reads no regular service. */
  waitNotCadence?: boolean;
  /**
   * CIV-2232: a row whose evenly spaced trips are over an hour apart reads their range ("every 58–71 min"), shortest to longest
   * gap; `value` is the longest. Absent when the gaps are all one number or the row has no such reading.
   */
  range?: { low: number; high: number };
  /** CIV-2232: the row reads Runs irregularly only because its trips past an hour are not evenly spaced (rule D). */
  irregularPastHour?: boolean;
}

const NONE: RowTrips = { value: null, longestGap: null, partPeriod: undefined, noOwnService: false };

/** The stretch slot a main or tail row stands for, from its stretchMeta; null for a variant or data without it. */
function stretchSlot(d: ShapeProperties) {
  return rowStretch(d);
}

import { INFREQUENT_STRETCH_GAP_RATIO, MIN_CARD_ROW_DEPARTURES, MIN_SCHEDULE_DEPARTURES } from './rules/frequency';
import { pooledListIsEven, totalDepartures } from './combinedService';
import { directionStretch, rowCardPeriodEdge, rowOwnStop, rowStretch, tailStretches } from './measuringStop';
import { isLongWait, namesTwoLongWaits } from './oneLongWait';

/**
 * #1239 (Ryan, 2026-10-31): a main stretch's row reads the number the filter decides on: its direction's filter value
 * (directionFilterHeadwayByPeriod), one value for the row and the filter (AC Transit 281 AM to NewPark Mall: every 66,
 * where the row read 60 from its own trips). When one gap between buses is what sets that value
 * (a wait over PERIOD_COVERAGE_MAX_HEADWAY, #524) and it is at least ROW_GAP_WORDS_RATIO times the stretch's steady spacing,
 * the row says both: the spacing and the gap ("every 42 min, with a 65 min gap"). Only a steady period on a direction with
 * no tail of its own in it, where the stretch's value is the main stretch's. null otherwise.
 */
function mainFilterReading(d: ShapeProperties, key: PeriodKey): { every: number; gap?: number } | null {
  if (d.stretchRole !== 'main' || d.stretchPeriodSustained?.[key] !== true || d.stretchPeriodOneGap?.[key] === true) return null;
  if (d.stretchPeriodTypical?.[key] != null || directionStretch(d)?.noRegular?.includes(key)) return null;
  if (tailStretches(d).some(t => t.period?.[key] != null)) return null;
  const every = d.stretchPeriodHeadway?.[key];
  if (typeof every !== 'number') return null;
  // The stretch's spacing counts every trip at its stop: the row reads it only when its own trips are all of them (SEPTA 19
  // Saturday midday: two destinations every 120 on a stretch every 63 keep their own), and a period with a late start or
  // early end keeps its own reading (A2).
  const ownTrips = totalDepartures(Object.values(d.departuresByHour ?? {}));
  if (ownTrips !== directionStretch(d)?.trips || rowReadsPeriodEdge(d, key)) return null;
  const filter = d.directionFilterHeadwayByPeriod?.[key];
  const gap = directionStretch(d)?.maxGap?.[key];
  if (typeof filter !== 'number') return null;
  const gapSetsFilter = filter > PERIOD_COVERAGE_MAX_HEADWAY && filter > every && gap === filter;
  // A filter value over the limit that no gap between buses explains is the full-period wait of service that starts late or
  // stops early (settled rule 3, #1268: AC Transit 22 Sunday midday, every 30 then nothing, 168). Data with the branch's edge
  // (CIV-1241) on a row that covers it (#1276) words it before this (TTC 110 weekday PM via 30th Street: "every 30 until 5:55 PM"); without it, the row reads the stretch's steady spacing there
  // ("every 30"), never a bare "every 168", and never its own faster trips.
  if (filter > PERIOD_COVERAGE_MAX_HEADWAY && filter > every && !gapSetsFilter) return { every };
  return gapSetsFilter && isLongWait(gap, every) ? { every, gap } : { every: filter };
}

/**
 * CIV-995 (b): the stretch reading a row's value uses, with the guards routeCardDisplayHeadway applies to the row's own
 * value: an infrequent row whose longest gap is over 1.5 times the cadence shows no stretch number (MBTA SLW Saturday
 * midday: 100 beside a 162 gap keeps its own reading), and the paired-trip floor (#761) still raises it. Null keeps the
 * row's own trips. The hovered hour reads the same way (rowStretchHourValue).
 */
export function rowStretchValue(d: ShapeProperties, period: TimePeriod): (StretchRowReading & { cadence: number }) | null {
  const r = rowStretchReading(d, period);
  if (!r || r.cadence == null) return null;
  // CIV-3802: a row the agency named stands for its stretch (stretchNamedRow), so the infrequent-row guards below leave it alone.
  const named = d.stretchNamedRow === true;
  if (!named && d.tier === 'infrequent' && r.longestGap != null && r.longestGap > r.cadence * INFREQUENT_STRETCH_GAP_RATIO) return null;
  // #773: a row the all-day grade called infrequent that now runs steadily in the period keeps its own value where the stretch
  // is materially better than its own trips (the card's Combined rule's ratio, which then shows the "Shared stretch every N"
  // row): TTC 43 PM, Village Green Square every 20 on a stretch of 7.
  const own = d.headwayByPeriodSustained?.[period as Exclude<TimePeriod, 'all'>] === true ? d.headwayByPeriod?.[period as Exclude<TimePeriod, 'all'>] : null;
  // A row that carries the stretch's words for the period (#934 / D6) keeps the stretch's number beside them (Regina 1 Saturday
  // evening to Dieppe: "every 30 min, with one 55 min gap" reads the stretch's 37, not its own 67).
  const carriesStretchWords = rowCarriesStretchWords(d, period);
  if (!named && d.tier === 'infrequent' && own != null && r.cadence < own * SHARED_STRETCH_RATIO && !carriesStretchWords) return null;
  const cadence = pairedTripSafeHeadway(d, period, r.cadence);
  return cadence == null ? null : { ...r, cadence };
}

/** CIV-995 (b): the hovered hour's number from the row's stretch, under the row's own checks; undefined keeps the row's own hours. */
export function rowStretchHourValue(d: ShapeProperties, hour: number): number | null | undefined {
  const period = periodKeyForHour(hour);
  if (!period || !rowStretchValue(d, period)) return undefined;
  return pairedTripSafeHeadway(d, period, rowStretchReading(d, period)?.hourly?.[hour] ?? null);
}

/**
 * One row's value, longest gap and part-period words for a period, all from the trips the value reads (CIV-1069).
 * - A headsign with no service of its own in the period (noOwnServiceByPeriod) reads nothing: the row shows Irregular.
 * - A period that is not steady for the row's own trips reads its stretch's value where the stretch runs regularly and is not
 *   materially better than the row's own trips (a short burst never takes the stretch's number), else its own value on a
 *   stretch, or its full-window wait off one, unless a main stretch's words (late start, early end, one gap) say it.
 * - A main or tail row whose value is its stretch's pairs it with that stretch's longest gap (stretchMeta maxGap, the same pooled
 *   departures; Sun Metro 205's "Mesa Inbound" no longer reads one headsign's 315-minute hole). A row with a value of its own,
 *   faster or slower than its stretch (NYCT R late; Phoenix 35's branch rows), keeps its own trips' gap.
 * - Otherwise the row's own value and its own longest gap (maxGapByPeriod follows the value's source, #281).
 */
export function rowTrips(d: ShapeProperties, period: TimePeriod, opts: { ownTrips?: boolean; stretch?: boolean; branchReadings?: boolean; /** #1823: another destination's row runs this row's stretch (rowStretchRunByOthers): the row reads its own trips only. */ stretchRunByOthers?: boolean; /** CIV-3911: the row is run by others and the card's Shared stretch line already shows the stretch's words: the row leaves them out and reads its own buses. */ ownWordsUnderShared?: boolean; /** CIV-6793: a row showing the longer of two long waits names both (the card's own rows only: the lists keep their number and words). */ namesLongerOfTwo?: boolean } = {}): RowTrips {
  if (period === 'all') return { ...NONE, value: routeCardDisplayHeadway(d, period) };
  const key = period as PeriodKey;
  if (d.noOwnServiceByPeriod?.includes(key)) return { ...NONE, noOwnService: true };
  // CIV-3911 (Ryan, 2026-12-03, "1"): a main row other destinations' buses also run, under a Shared stretch line with the same words,
  // leaves the stretch's words to that line and reads its own buses (OC Transpo 40 to Elmvale, weekday PM: every 31, not the line's every 15).
  const wordsLeftToShared = opts.ownWordsUnderShared === true && opts.stretchRunByOthers === true && d.stretchRole === 'main' && !rowReadsPeriodEdge(d, period);
  const readsShape = (d.stretchRole === 'main' || rowReadsPeriodEdge(d, period)) && !isOneGapRow(d, period) && !wordsLeftToShared;
  let partPeriod = readsShape ? routeCardPeriodShapeText(d, period) : undefined;
  let partPeriodEvery = partPeriod != null ? routeCardPeriodShapeEvery(d, period) : undefined;
  let partPeriodThen = partPeriod != null ? routeCardPeriodShapeThen(d, period) : undefined;
  // CIV-2171: the gap the words name, if any, for the one-hour cap below.
  let partPeriodGap = partPeriod != null ? routeCardPeriodShapeGap(d, period) : undefined;
  // CIV-4318: the edge behind the words, kept only while the words are still that edge's (checked at the end).
  let edgeSource: PeriodEdge | undefined = partPeriod != null ? routeCardPeriodShapeEdge(d, period) : undefined;
  // CIV-4831, CIV-5029: gap words settled only at the end, so no number rule reads them (see the end of this function).
  let gapWords: { text: string; every: number; gaps: number[] | null } | undefined;
  let d6TwoGaps: { every: number; gap: number; gaps?: number[] } | undefined;
  // CIV-995 (b): a main or tail row reads its stretch's own values (every trip at the stretch's stop) where the stretch runs
  // through the period: its cadence, steadiness and longest gap. Elsewhere, and on older data, the row's own trips. The
  // shared and pooled rows' comparison (ownTrips) and the stop card (stretch: false) keep reading the row's own trips.
  const stretch = opts.ownTrips || opts.stretch === false || opts.stretchRunByOthers ? null : rowStretchValue(d, period);
  let value = stretch ? stretch.cadence : routeCardDisplayHeadway(d, period);
  // #1823: a row's own trips are some of its stretch's, so they never run more often than the stretch: where its own reading
  // is shorter (a few trips' median, CTtransit 55 AM to Middletown: 40 on 6:00, 6:30, 7:20, 8:20), it keeps the stretch's.
  if (opts.stretchRunByOthers && value != null) {
    const shared = rowStretchValue(d, period)?.cadence;
    if (shared != null && shared > value) value = shared;
  }
  // ownTrips: the card's shared and pooled rows compare the rows' own trips with the stretch's, so they stay as they are
  // (SEPTA 19 Saturday midday keeps "Shared stretch every 63" over its two destinations every 120).
  const filterReading = partPeriod == null && value != null && !opts.ownTrips ? mainFilterReading(d, key) : null;
  if (filterReading) {
    value = filterReading.every;
    if (filterReading.gap != null) { partPeriod = headwayPeriodShape(filterReading); partPeriodEvery = filterReading.every ?? undefined; partPeriodThen = undefined; partPeriodGap = filterReading.gap; }
  }
  const slot = stretchSlot(d);
  const slotGap = slot?.maxGap?.[key];
  const slotValue = slot?.period?.[key];
  // CIV-1074 2a: a period that is not steady for the row's own trips reads the trips its riders get. A main or tail row on a
  // stretch with regular service reads the stretch (CTA 9 Ashland & 95th midday: every 10 at 74th-95th, where its own 8 trips
  // start at 13:04); any other row reads its full-window wait (the settled rule, #567-#571), not the median of its gaps.
  const unsteady = value != null && !partPeriod && !filterReading && (stretch ? stretch.consistent === false : d.headwayByPeriodSustained?.[key] === false);
  const wait = d.periodCoverageHeadway?.[key];
  let waitNotCadence = false;
  // CIV-2232: the row was left without a number only because a wait or gap is over an hour (the rules below).
  let overHour = false;
  if (unsteady && typeof slotValue === 'number' && !slot?.noRegular?.includes(key)) {
    // A short burst can't take the shared stretch's number. Where the stretch is materially better than the row's own trips
    // (by the card's Combined rule's ratio, which then shows a "Shared stretch every N" row), the burst rides on other trips and the row
    // keeps its own value: SEPTA 66 PM, 7 Express trips every 12 on locals every 12, pooled 6; TTC 63 AM, 63B to St Clair every 9
    // from 7:07 on a stretch of 5. Otherwise the row's trips are the stretch's (CTA 9: 13 on its own trips, every 10 at
    // 74th-95th; TTC 25: 6 and 5).
    if (slotValue > value! * SHARED_STRETCH_RATIO) value = slotValue;
  } else if (unsteady && typeof wait === 'number' && wait > value!) {
    // #773, as #962: for a row the all-day grade called infrequent (it read limited before #773), a full-window wait over
    // PERIOD_COVERAGE_MAX_HEADWAY is the filter's eligibility bound, not a cadence, so the row reads no regular service (CTA 9
    // to Vincennes midday: two bursts 313 minutes apart, never "every 313"). A shorter wait keeps the period's number, and the
    // gap is named below (gap words).
    if (d.tier !== 'infrequent') value = wait;
    else if (wait > PERIOD_COVERAGE_MAX_HEADWAY) { value = null; waitNotCadence = true; overHour = true; }
  }
  // CIV-1959 follow-up (CIV-1241, CIV-1411, #934): a row that starts late, stops early or starts slowly on its own trips (rowPeriodEdge, read
  // from its own departures with the test stretches use) says when, with its in-service spacing, never the bare wait or a number that
  // hides the edge. The value stays what it was, so the colour and the filter are unchanged (CIV-1411: card wording only).
  if (opts.branchReadings && !opts.ownTrips && !partPeriod && !filterReading && value != null) {
    const own = rowCardPeriodEdge(d, key, { substitute: true });
    if (edgeHasTimes(own)) { partPeriod = periodEdgeText(own); partPeriodEvery = own.every; partPeriodThen = own.then ?? undefined; partPeriodGap = undefined; edgeSource = own; }
    // D6 (settled): the row's own steady service with one gap in it keeps the card's usual words, "every 28 min, with one 55 min gap".
    // CIV-5029: a reading with two long waits (gaps) takes no part here, so every number rule below reads the row as before;
    // its words are added at the end (twoGapWords).
    const gap = !partPeriod ? d.rowPeriodGap?.[key] : undefined;
    if (gap?.gaps) d6TwoGaps = gap;
    else if (gap && isLongWait(gap.gap, gap.every)) { partPeriod = headwayPeriodShape(gap); partPeriodEvery = gap.every; partPeriodThen = undefined; partPeriodGap = gap.gap; }
  }
  // #773 (Strategy's pick for Ryan, 2026-11-22: gap words): a row the all-day grade called infrequent, with no words of its
  // own, names its one long gap where it is at least ROW_GAP_WORDS_RATIO times its number (#1239), "every 30 min, with one
  // 60 min gap". A gap over PERIOD_COVERAGE_MAX_HEADWAY is no cadence (#962): the row reads "Irregular"
  // (CTA 9 to Vincennes midday, two bursts 313 minutes apart; LA Metro 108 Mesmer / Major PM, 167).
  if (d.tier === 'infrequent' && !partPeriod && value != null && !stretch && !waitNotCadence) {
    const g = d.maxGapByPeriod?.[key];
    if (typeof g === 'number' && isLongWait(g, value)) {
      if (g > PERIOD_COVERAGE_MAX_HEADWAY) { value = null; waitNotCadence = true; overHour = true; }
      else {
        // The one-gap words stand while the number rules below run, so they read the row as before; CIV-4831's up to two
        // long waits (rowGapWaits), or none with three or more, replace them at the end (gapWords).
        partPeriod = headwayPeriodShape({ every: value, gap: g }); partPeriodEvery = value; partPeriodThen = undefined;
        gapWords = { text: partPeriod, every: value, gaps: rowGapWaits(d, period, value, g) };
      }
    }
  }
  // #773: a row with no cadence by the shared gap-words test reads "Irregular", never its direction's
  // filter value (Chatham-Kent 5 midday: every 45 with a 75 min gap, not "every 75").
  if (!stretch && !partPeriod && infrequentRowNoCadence(d, period)) { value = null; waitNotCadence = true; }
  // CIV-2171 (Ryan, 2026-11-23, "1"): no card names a gap over an hour, as #773's gap words: words that would name one
  // (D6's "every 5 min, with one 169 min gap", #1239's) read "Irregular" instead (#962: a wait over
  // PERIOD_COVERAGE_MAX_HEADWAY is no cadence). Card wording only: the colour and the filter are unchanged.
  if (partPeriodGap != null && partPeriodGap > PERIOD_COVERAGE_MAX_HEADWAY) { partPeriod = undefined; partPeriodEvery = undefined; partPeriodThen = undefined; value = null; waitNotCadence = true; overHour = true; }
  // CIV-2232 (Ryan, 2026-11-24: "if it is a persistent like 58-71 minutes or something then I think we should put that range ... but
  // if it is like 2 trips or 3 trips or not regular intervals then I think we should put Irregular"): past an hour, the row's own
  // trips decide. Evenly spaced by rule D (rowOwnTripsEven: MIN_SCHEDULE_DEPARTURES trips or more, the longest gap within the
  // evenness bound) reads their range, shortest to longest gap, however long (Bustang "every 120 min"); anything else reads
  // "Irregular" (TTC 101 to Wilson midday, two trips 320 minutes apart). Words that explain the wait (a late
  // start or early end) keep them. Card wording only: the map colour and the filter are unchanged.
  let range: RowTrips['range'];
  let irregularPastHour = false;
  const longNumber = value != null && value > PERIOD_COVERAGE_MAX_HEADWAY && partPeriod == null && !stretch;
  if (overHour || longNumber) {
    const even = rowOwnTripsEven(d, key);
    // A number the row already shows from even trips stays as it is; only a row the hour cap left without one gains a reading.
    const own = even && overHour ? longReading(d, key) : null;
    if (own) {
      value = own.high; waitNotCadence = false; partPeriod = undefined; partPeriodEvery = undefined; partPeriodThen = undefined;
      if (own.low < own.high) range = own;
    } else if (!even) { value = null; waitNotCadence = true; partPeriod = undefined; partPeriodEvery = undefined; partPeriodThen = undefined; irregularPastHour = true; }
    // Even trips that already show a number, or whose gaps are all within the hour, read as before.
  }
  // CIV-2232 (Ryan, 2026-11-24, "1": "Need at least 4 trips in the period to show a number; 2–3 trips read Irregular", then "1":
  // only on cards without "from …"/"until …" words): a row whose period wait is over an hour and that has fewer than
  // MIN_CARD_ROW_DEPARTURES of its own trips in the period reads "Irregular". So does a row reading the filter's stretch value.
  // CIV-4873 (Ryan, 2026-12-09, "1": "a row whose schedule starts or ends in the period keeps its figure with the time, even with
  // under 4 trips"): the start or end time decides (the row's own, rowStartsOrEndsIn, which rowOwnTreatment shares, or the edge its
  // words were read from), not the words; a row that has the time but no words yet says it ("every 25 min until 7:55 PM").
  // CIV-6775: a row read at the map's stop (CIV-3676) counts its own buses there, never another branch's (NJ Transit 410 to Mantua,
  // Saturday midday), and a row reading the filter's value is held to the rule too (TARTA 10, Saturday PM peak: 3 buses, "every 90").
  // Both only where the wait at that stop is over an hour, so a row on a busier shared stretch keeps the stretch's number.
  // CIV-6775: or the number it would show is (NJ Transit 508 to Atlantic City, weekday late: 3 buses, "every 61").
  const countKnown = !d.withoutTripWords && ownTripsKnown(d, key);
  const longWait = Math.max(d.periodCoverageHeadway?.[key] ?? 0, countKnown ? value ?? 0 : 0) > PERIOD_COVERAGE_MAX_HEADWAY;
  // Never the Night card's rows, whose word is the Night Service verdict, words that name a gap of an hour or less, nor a figure of an
  // hour or less whose stretch waits no longer there (Space Coast 25, weekday AM peak: every 60; its 120 min gap is at its last stop).
  const spread = d.periodGapSpread?.[key];
  const waitsWithinHour = (value != null && Math.max(value, d.stretchPeriodCoverage?.[key] ?? Infinity) <= PERIOD_COVERAGE_MAX_HEADWAY)
    || (partPeriodGap != null && partPeriodGap <= PERIOD_COVERAGE_MAX_HEADWAY)
    || ((value ?? 0) <= PERIOD_COVERAGE_MAX_HEADWAY && spread != null && spread.buses >= MIN_CARD_ROW_DEPARTURES && spread.high <= PERIOD_COVERAGE_MAX_HEADWAY);
  const longWaitAtStop = countKnown && period !== 'overnight' && !waitsWithinHour && Math.max(value ?? 0, d.maxGapByPeriod?.[key] ?? 0) > PERIOD_COVERAGE_MAX_HEADWAY;
  const atMapStop = longWaitAtStop ? ownDeparturesAtMapStop(d, key) : null;
  // A row whose few buses there have no wait of their own already says their trips and hours ("3 trips from 3–5 PM", ownBusesReading).
  const saysOwnTrips = filterReading != null && atMapStop != null && atMapStop.wait == null && atMapStop.count < ownDeparturesIn(d, key);
  if (longWait && (longWaitAtStop || !filterReading) && !saysOwnTrips && !opts.ownTrips && (value != null || partPeriod != null)) {
    const own = longWaitAtStop ? ownDeparturesForNumber(d, key) : ownDeparturesIn(d, key);
    // The words' own edge counts too (a tail whose stretch ends in the period, #1277): the time, wherever the card reads it.
    const edge = rowStartsOrEndsIn(d, key) ?? (edgeHasTimes(edgeSource) ? edgeSource : null);
    if (own > 0 && own < MIN_CARD_ROW_DEPARTURES && !edge) { value = null; waitNotCadence = true; partPeriod = undefined; partPeriodEvery = undefined; partPeriodThen = undefined; range = undefined; irregularPastHour = true; }
    else if (own > 0 && own < MIN_CARD_ROW_DEPARTURES && edge && partPeriod == null && value != null) {
      partPeriod = periodEdgeText(edge); partPeriodEvery = edge.every; partPeriodThen = edge.then ?? undefined; edgeSource = edge; range = undefined;
    }
  }
  // The stretch's gap goes with the stretch's value: a row with a value of its own, faster (NYCT R late: 13 beside the
  // stretch's 165, CIV-1074 2c) or slower (Phoenix 35: 30 on a shared 15), keeps its own trips' gap. A row with no value of its
  // own, or on data without the slot's period (public tails: it lives in the sections file), takes its stretch's gap.
  // CIV-4831, CIV-5029, CIV-5037 (Ryan, 2026-12-10: "A card names up to two long waits ('with two 35 min gaps', 'with gaps of 48
  // and 58 min'); with three or more it names none."): words only, set last so no number rule above reads them.
  const ruleWords = partPeriod;
  // #773's words, still as the rules left them: both long waits, or none with three or more (the number stays).
  if (gapWords && partPeriod === gapWords.text) {
    if (gapWords.gaps) partPeriod = headwayPeriodShape({ every: gapWords.every, gaps: gapWords.gaps });
    else { partPeriod = undefined; partPeriodEvery = undefined; }
  }
  // Only where the row had no gap words of its own: a row whose own three or more long waits cleared them names none, never
  // other waits (exo L'Assomption 400 weekday PM peak: its own 40, 30 and 29, never the stretch's "gaps of 29 and 30").
  // Nor where the row's own longest wait is longer than the waits the words would name.
  const ownLongest = d.maxGapByPeriod?.[key];
  const fitsOwn = (gaps: readonly number[]) => typeof ownLongest !== 'number' || ownLongest <= Math.max(...gaps);
  const twoGapWords = partPeriod == null && value != null && !waitNotCadence && !range && !gapWords;
  // A row's own steady service with two long waits (D6), up to an hour as CIV-2171's cap.
  if (twoGapWords && d6TwoGaps && d6TwoGaps.gap <= PERIOD_COVERAGE_MAX_HEADWAY && fitsOwn(d6TwoGaps.gaps ?? [d6TwoGaps.gap])) { partPeriod = headwayPeriodShape(d6TwoGaps); partPeriodEvery = d6TwoGaps.every; }
  // A main row whose stretch runs steady but for two long waits, where its number is the stretch's usual wait or, on the card's own rows,
  // the longer of the two (CIV-6793, namesLongerOfTwo; never in the lists or the Shared stretch line's comparison, so their numbers stay).
  const twoGaps = twoGapWords && partPeriod == null && readsShape ? d.stretchPeriodTwoGaps?.[key] : undefined;
  if (twoGaps && (opts.namesLongerOfTwo ? namesTwoLongWaits(twoGaps, value) : twoGaps.every === value) && fitsOwn(twoGaps.gaps)) { partPeriod = headwayPeriodShape(twoGaps); partPeriodEvery = twoGaps.every; }
  const fromSlot = typeof slotGap === 'number' && (value == null || typeof slotValue !== 'number' || value === slotValue);
  const ownGap = d.maxGapByPeriod?.[key];
  const partPeriodEdge = partPeriod != null && edgeSource != null && periodEdgeText(edgeSource) === partPeriod ? edgeSource : undefined;
  return {
    value,
    ...(partPeriod !== ruleWords ? { ruleWords } : {}),
    longestGap: stretch ? stretch.longestGap : fromSlot ? slotGap : typeof ownGap === 'number' ? ownGap : null,
    partPeriod,
    ...(partPeriodEvery != null ? { partPeriodEvery } : {}),
    ...(partPeriodThen != null ? { partPeriodThen } : {}),
    ...(partPeriodEdge != null ? { partPeriodEdge } : {}),
    noOwnService: false,
    ...(waitNotCadence ? { waitNotCadence } : {}),
    ...(range ? { range } : {}),
    ...(irregularPastHour ? { irregularPastHour } : {}),
  };
}

/**
 * CIV-2232: the reading of a row whose own trips in the period are evenly spaced (rule D, rowOwnTripsEven) more than an hour
 * apart: shortest to longest gap between them (headwayRangeByPeriod, the row's own departures). Null when they are not even,
 * or the data has no gaps for them.
 */
function longReading(d: ShapeProperties, key: PeriodKey): { low: number; high: number } | null {
  const gaps = d.headwayRangeByPeriod?.[key];
  const longest = d.maxGapByPeriod?.[key];
  const high = typeof longest === 'number' ? longest : gaps?.max;
  if (typeof high !== 'number' || high <= PERIOD_COVERAGE_MAX_HEADWAY) return null;
  const low = typeof gaps?.min === 'number' ? Math.min(gaps.min, high) : high;
  return { low: Math.round(low), high: Math.round(high) };
}

/**
 * #962 (Ryan picked option 1): a main-stretch row with no value of its own falls back to its direction's filter value. Where
 * the direction's stretch is not steady in the period and that value is over PERIOD_COVERAGE_MAX_HEADWAY, it is the
 * full-window worst wait, an eligibility bound for the filter, not a cadence (exo MA weekday midday: "every 301"), so the row
 * reads no regular service. A wait of an hour or less keeps its number: the pipeline also calls uneven but frequent service
 * unsteady (Lexington 5 to Wal Mart midday, about 3 buses an hour, "every 37"), and a short worst wait only understates it.
 * A steady stretch keeps its value, as does a row with part-period words. Overnight reads the Night Service verdict (#1267).
 */
export function unsteadyDirectionFallback(d: ShapeProperties, period: TimePeriod, trips: RowTrips = rowTrips(d, period)): boolean {
  if (period === 'all' || period === 'overnight' || d.stretchRole !== 'main') return false;
  if (trips.value != null || trips.partPeriod != null || trips.noOwnService) return false;
  const key = period as PeriodKey;
  const value = d.directionFilterHeadwayByPeriod?.[key];
  return typeof value === 'number' && value > PERIOD_COVERAGE_MAX_HEADWAY && d.stretchPeriodSustained?.[key] === false;
}

/**
 * CIV-1959 (Ryan: "any piece with 3 or more evenly spaced trips gets a number"): whether a row's own trips in a period pass rule D: 3 or
 * more departures, evenly spaced (the pooled evenness test, pooledListIsEven, since CIV-4883). A row that passes keeps its own
 * reading even where the piece it sits on has no number (the piece's list is thin or bunched at its reference stop by other destinations' trips).
 */
/** A row's own departures in a period (departuresByHour), the count rule D and MIN_CARD_ROW_DEPARTURES read. */
function ownDeparturesIn(d: ShapeProperties, period: Exclude<TimePeriod, 'all'>): number {
  return totalDepartures(Object.entries(d.departuresByHour ?? {}).filter(([h]) => isHourInPeriod(Number(h), period)).map(([, n]) => n));
}

/**
 * CIV-6775: the row's own buses at the map's stop in a period, and their wait there where they have one; null on a row not read
 * there, or on data without its count (or a count of 0: BART's platforms).
 */
export function ownDeparturesAtMapStop(d: ShapeProperties, period: PeriodKey): { count: number; wait: number | null } | null {
  const ref = d.ownDeparturesByHour ? rowOwnStop(d) : null;
  const count = ref != null ? d.stopOwnDepartures?.[ref]?.[period] ?? 0 : 0;
  return ref != null && count > 0 ? { count, wait: d.stopOwnPeriodHeadways?.[ref]?.[period] ?? null } : null;
}

const tripsInDay = (byHour: Record<string, number>): number => totalDepartures(Object.values(byHour).map(n => Number(n) || 0));

/** CIV-6775: whether the stretch runs as many trips in the day as the row, so its buses are the row's alone. */
export function rowRunsAllItsStretch(d: ShapeProperties): boolean {
  const stop = d.ownDeparturesByHour ? rowStretch(d)?.departuresByHour : undefined;
  return stop != null && tripsInDay(stop) === tripsInDay(d.ownDeparturesByHour!);
}

/**
 * CIV-6775: whether the row's buses are at most half its stretch's over the day, so the stretch's buses are mostly other rows' whatever the
 * row's own count in a period (RIPTA 6 to Kennedy Plaza via Colony House, weekday).
 */
export function rowRunsUnderHalfItsStretch(d: ShapeProperties): boolean {
  const stop = d.ownDeparturesByHour ? rowStretch(d)?.departuresByHour : undefined;
  return stop != null && tripsInDay(d.ownDeparturesByHour!) > 0 && tripsInDay(d.ownDeparturesByHour!) * 2 <= tripsInDay(stop);
}

/**
 * CIV-6775 (Strategy, 2026-12-23): no row says more trips than its busiest stop before the last has, counting only buses people can board.
 * Nor fewer than every stop it leaves from has (BC Ferries 12394 to Langdale, weekday midday: 3 leave, 2 of them arrive in the period).
 * True where a row of 1 to 3 buses would: one of them only arrives in the period (Bee-Line 6 to White Plains, Sunday evening: 1 bus at
 * the last stop, none at any other; BC Ferries to Duke Point, Saturday midday: 3 at its two berths, 2 at every stop it leaves from).
 * Drop-off-only stops are left out too (NJ Transit 194 to New York, weekday late: its 1 bus only lets people off in the period).
 * Also true where no such stop has a count, whatever its own hours hold (LeeTran 10 to Edison Mall, weekday PM peak: 4 at one stop, 3 at the map's), so its buses can't be told. A row with no stops in the data at all (a school trip run
 * once a day) counts its buses by the hour they leave, so none of them only arrives: Omaha 120, weekday PM peak, "1 trip".
 */
function mayCountAnArrival(d: ShapeProperties, period: PeriodKey): boolean {
  if (countsDropOffOnlyBus(d, period) || COUNTS_BY_ARRIVAL_ROWS.has(`${d.agencySlug}::${d.routeId}::${d.directionId}|${d.day}|${period}`)) return true;
  if (!d.stopOrder && !d.stopOwnDepartures) return false;
  const leaves = (d.stopOrder ?? []).slice(0, -1).filter(id => rowBoardsAt(d, id)).flatMap(id => d.stopOwnDepartures?.[id] ?? []);
  if (leaves.length === 0) return true;
  const buses = ownDeparturesAtMapStop(d, period)?.count ?? ownDeparturesIn({ departuresByHour: d.ownDeparturesByHour ?? d.departuresByHour } as ShapeProperties, period);
  const there = leaves.map(at => at[period] ?? 0);
  return buses < MIN_CARD_ROW_DEPARTURES && (Math.max(...there) < buses || Math.min(...there) > buses);
}

/**
 * CIV-6775 (Strategy, 2026-12-24): one bus of the row's at the map's stop where 3 or more reach its last stop in the period. In two of three such
 * rows another bus goes round the map's stop or starts after it (AC Transit 65 to Downtown Berkeley, weekday evening: 1 there, 3 run). A row
 * of 2 or 3 there is right far more often, so it keeps its count (CIV-7068).
 */
const oneOfSeveral = (d: ShapeProperties, period: PeriodKey): boolean => ownDeparturesAtMapStop(d, period)?.count === 1
  && ownDeparturesIn({ departuresByHour: d.ownDeparturesByHour } as ShapeProperties, period) >= MIN_SCHEDULE_DEPARTURES;

/**
 * CIV-6775 (Strategy, 2026-12-23): whether the row's own buses in a period can be told where the card reads it. Not where the map's stop
 * has no count of them and its other stops don't agree with its last stop (LeeTran 140 northbound, Sunday AM peak: 1 bus at the last stop
 * in the period, 2 at the map's), nor where 4 or more reach its last stop and that is at least 2 more than the card would say (RTL 99 to St-Bruno,
 * weekday PM peak: 2 there, 7 at the last stop), or, of 4 or more there, half or more never pass it. Such a row reads as it did before the 4-trip rule counted buses at the map's stop.
 */
export function ownTripsKnown(d: ShapeProperties, period: PeriodKey): boolean {
  // None of its buses leaves any of its stops in the period, so the stretch's buses then are other rows' even where both run as many in the
  // day (Cape Cod 14475 to Patriot Square, Saturday AM peak: 2 buses, both to Buzzards Bay).
  if (rowHasNoOwnTrips(d, period) || mayMissUntimedBus(d, period) || mayCountAnArrival(d, period)) return false;
  // Buses the data keeps no row for, and none of the row's own counted at the map's stop: its count may leave some out (tripsLeftOut.ts).
  if (d.tripsLeftOut?.includes(period) && !ownDeparturesAtMapStop(d, period)) return false;
  if (oneOfSeveral(d, period)) return false;
  const stop = d.ownDeparturesByHour ? rowStretch(d)?.departuresByHour : undefined;
  const mostAtAStop = Math.max(0, ...Object.values(d.stopOwnDepartures ?? {}).map(at => at?.[period] ?? 0));
  // A row not read at the map's stop counts its own hours: fewer than one of its stops counts, they leave its buses out (SEPTA 98 to
  // Norristown, weekday evening: 1 in its hours, 3 or 4 at every stop).
  if (!stop) return ownDeparturesIn(d, period) >= mostAtAStop;
  if (rowRunsAllItsStretch(d)) return true;
  const atLastStop = ownDeparturesIn({ departuresByHour: d.ownDeparturesByHour } as ShapeProperties, period);
  const atMapStop = ownDeparturesAtMapStop(d, period);
  if (atMapStop) {
    const missed = atLastStop - atMapStop.count;
    return atLastStop < MIN_CARD_ROW_DEPARTURES || (atMapStop.count < MIN_CARD_ROW_DEPARTURES ? missed < 2 : missed < atMapStop.count);
  }
  return mostAtAStop === atLastStop;
}

/**
 * CIV-6775: the same rule for a row with no number of its own, which would borrow its direction's (TARTA 10 to Amazon Rossford, weekday
 * evening: 3 buses, "every 90"): over an hour, from 1 to 3 buses of its own, with no start or end time to say. `swapped` false: a figure
 * ownBusesReading never replaces (an uneven period's range, a stamped steady number), so its few buses are counted here.
 * `evenWithTime`: also true for a row with a start or end time, for a reader that settles what such a row says itself.
 */
export function tooFewForDirectionNumber(d: ShapeProperties, period: TimePeriod, number: number, swapped = true, evenWithTime = false): boolean {
  if (d.withoutTripWords || period === 'all' || period === 'overnight' || number <= PERIOD_COVERAGE_MAX_HEADWAY || !ownTripsKnown(d, period)) return false;
  const atMapStop = ownDeparturesAtMapStop(d, period);
  if (swapped && atMapStop && atMapStop.wait == null && atMapStop.count < ownDeparturesIn(d, period)) return false; // ownBusesReading says its trips
  const own = swapped ? ownDeparturesForNumber(d, period) : atMapStop?.count ?? ownDeparturesIn(d, period);
  return own > 0 && own < MIN_CARD_ROW_DEPARTURES && (evenWithTime || !rowStartsOrEndsIn(d, period));
}

/** CIV-6775: the trips MIN_CARD_ROW_DEPARTURES counts: the row's own at the map's stop where it has a wait of its own there, else ownDeparturesIn. */
function ownDeparturesForNumber(d: ShapeProperties, period: PeriodKey): number {
  const atMapStop = d.withoutTripWords ? null : ownDeparturesAtMapStop(d, period);
  // Only where that count can be told (NJ Transit 403 to Camden County College, weekday PM peak: 3 there, 5 at its last stop).
  if (atMapStop?.wait != null && ownTripsKnown(d, period)) return atMapStop.count;
  const atStop = ownDeparturesIn(d, period);
  if (atMapStop != null || d.withoutTripWords || !d.ownDeparturesByHour || !d.stopOwnDepartures) return atStop;
  // None of its own counted at the map's stop in the period: the stop's buses are other branches', so its own day's count holds
  // (NJ Transit 13 to Industrial Way West, Saturday evening: 3 buses, where the shared stretch's stop has 4). With none in its day's
  // count either, the stop's few buses still give no number (NJ Transit 834 to Highlands, weekday AM peak).
  const own = ownDeparturesIn({ departuresByHour: d.ownDeparturesByHour } as ShapeProperties, period);
  return own > 0 ? Math.min(atStop, own) : atStop;
}

/**
 * CIV-4280: the row's own number for a period, from its own trips only (the pipeline's period headway, which it gives only with
 * MIN_SCHEDULE_DEPARTURES or more of the row's own departures in the period); null where the row has no number of its own.
 */
export function rowOwnPeriodNumber(d: ShapeProperties, period: TimePeriod): number | null {
  if (period === 'all' || period === 'overnight' || d.noOwnServiceByPeriod?.includes(period)) return null;
  // CIV-4411: on the route card the row reads at its map stop (readCardAtMapStop); its own figures are kept on the own* fields.
  const own = { departuresByHour: d.ownDeparturesByHour ?? d.departuresByHour } as ShapeProperties;
  if (ownDeparturesIn(own, period) < MIN_SCHEDULE_DEPARTURES) return null;
  const hw = (d.ownHeadwayByPeriod ?? d.headwayByPeriod)?.[period];
  return typeof hw === 'number' ? hw : null;
}

/**
 * CIV-4873: the row's own start or end time inside the period (rowPeriodEdge with a from or until), or null. The one reading of
 * CIV-2232's from / until exception: rowTrips and rowOwnTreatment both ask it, never the words.
 */
export function rowStartsOrEndsIn(d: ShapeProperties, period: TimePeriod): PeriodEdge | null {
  if (period === 'all') return null;
  const edge = d.rowPeriodEdge?.[period];
  return edgeHasTimes(edge) ? edge : null;
}

/**
 * Whether a row's own trips come evenly in the period: 3+ of them, and its longest gap passes the pooled evenness test
 * (pooledListIsEven: the mean clause and the 1.6x-value clause). CIV-4883 (Ryan, 2026-12-11, "1"): one evenness test
 * everywhere, so rows, pieces and pooled stop lists never disagree. The row's headway stands for both its mean and its value.
 */
export function rowOwnTripsEven(d: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all' || period === 'overnight') return false;
  const trips = ownDeparturesIn(d, period);
  const hw = d.headwayByPeriod?.[period];
  const gap = d.maxGapByPeriod?.[period];
  return trips >= MIN_SCHEDULE_DEPARTURES && typeof hw === 'number' && typeof gap === 'number'
    && pooledListIsEven(gap, hw, hw);
}

/**
 * The piece treatment a row's own even trips give (rowOwnTripsEven): the filter's own value for them (a steady period within
 * PERIOD_COVERAGE_MAX_HEADWAY reads its spacing, any other its full-window wait, as stretchFilterValue), with its from / until words
 * when it starts or stops inside the period (rowPeriodEdge). Null when the row's own trips do not pass rule D.
 */
export function rowOwnTreatment(d: ShapeProperties, period: TimePeriod): { t: 'reading'; v: number } | ({ t: 'tail'; v: number } & PeriodEdge) | null {
  if (period === 'all' || period === 'overnight' || d.noOwnServiceByPeriod?.includes(period) || !rowOwnTripsEven(d, period)) return null;
  const hw = d.headwayByPeriod?.[period] as number, cov = d.periodCoverageHeadway?.[period];
  const v = typeof cov !== 'number' ? hw : periodFilterValue({ headway: hw, coverage: cov, sustained: d.headwayByPeriodSustained?.[period] === true }) as number;
  const edge = rowStartsOrEndsIn(d, period);
  // #1827: CIV-2232's 4-trip minimum (Ryan, 2026-11-24), as rowTrips has it: a row whose period wait is over an hour, with fewer than
  // MIN_CARD_ROW_DEPARTURES of its own trips and no start or end time in the period (rowStartsOrEndsIn), gets no number (SEPTA 20 Sunday evening to Frankford
  // Transit Center: 3 trips read "every 171 min").
  if (!edge && (cov ?? 0) > PERIOD_COVERAGE_MAX_HEADWAY && ownDeparturesForNumber(d, period) < MIN_CARD_ROW_DEPARTURES) return null;
  if (edge) return { t: 'tail', v, ...copyPeriodEdge(edge) };
  return { t: 'reading', v };
}

/** CIV-4831: the words a row's rules read (RowTrips.ruleWords), for readers that act on whether a row has words. */
export function rowRuleWords(t: Pick<RowTrips, 'partPeriod' | 'ruleWords'>): string | undefined {
  return 'ruleWords' in t ? t.ruleWords : t.partPeriod;
}
