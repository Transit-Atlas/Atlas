import type { ShapeProperties, TimePeriod } from './cardTypes';
import { periodEdgeText } from './effectiveHeadway';
import { routeCardPeriodShapeEdge, type PeriodEdge } from './periodEdgeWords';
import { rowOwnTreatment, rowRuleWords, rowTrips } from './rowTrips';
import { PERIOD_MINUTES, type PeriodKey } from './config';
import { MINUTES_PER_DAY } from './rules/periods';
import { edgeHasTimes } from './periodEdge';
import type { StopOffPace } from './stopEdges';
import type { PieceTreatment } from './pieceReadings';

/** CIV-5414: the stop card's from / until words for a row at a stop (split from stopRoutes.ts, output unchanged). */

/**
 * CIV-3128 (#1914): the route card's words for a row whose own trips start or stop inside the period (its rowPeriodEdge, CIV-1959
 * B3 follow-up), as the card reads them (rowTrips with branch readings, or the piece treatment rowOwnTreatment). Only the from /
 * until words: the card's other own-trip words (one gap) say nothing a bare number overstates, so the stop card keeps its number.
 */
export function rowOwnEdgeText(p: ShapeProperties, period: TimePeriod): string | undefined {
  if (period === 'all') return undefined;
  // CIV-3745 (#2078): a main or tail row reads its own trips' edge at its measuring stop, where the data has it, not at its
  // last stop, which short-turning trips never reach (KCM 7 toward Downtown at Rainier Ave S & S Andover St, weekday PM peak:
  // "every 11 min until 5:51 PM, then every 19 min" where every 8 pass).
  const atMeasuringStop = measuringStopEdges(p);
  if (atMeasuringStop) {
    const own = atMeasuringStop[period];
    return edgeHasTimes(own) ? periodEdgeText(own) : undefined;
  }
  return lastStopEdgeText(p, period);
}

/**
 * CIV-5390 (Atlas-Internal#1613): the row's own late start or early end at this stop, for a period its measuring stop has no
 * trips in (stopPeriodEdges' ownEdge), in the card's from / until words: YRT 85 toward Leslie Street at Rutherford GO Platform 4,
 * weekday Evening, "every 16 min until 7:34 PM" (was a bare "every 16 min" for its 3 trips, 7:02-7:34 PM). The stop card and
 * the MCP's stop_frequency both read it here.
 */
export function stopOwnEdgeText(p: Pick<ShapeProperties, 'stopPeriodEdges'>, stopId: string, period: TimePeriod): string | undefined {
  const edge = period === 'all' ? undefined : p.stopPeriodEdges?.[stopId]?.ownEdge?.[period as PeriodKey];
  return edge && edgeHasTimes(edge) ? periodEdgeText(edge) : undefined;
}

/**
 * CIV-7587: this stop's own late start or early end where only some of the paths the row reads together serve it, and the row has another
 * time at its measuring stop, which every path passes: Oakville 10 toward Oakville GO at stop 1222, weekday PM peak, last leaves at 5:48 PM,
 * not 5:58. Only at the pace the row shows, so the words change a time and never a number. The pipeline writes an own edge beside a measuring stop's edge for such a stop alone, or where both are a change of pace (CIV-5413).
 */
export function stopOnOnePathEdge(p: ShapeProperties, stopId: string, period: TimePeriod): PeriodEdge | undefined {
  if (period === 'all') return undefined;
  const changesPace = (e: PeriodEdge) => e.then != null || e.before != null;
  const here = p.stopPeriodEdges?.[stopId]?.ownEdge?.[period as PeriodKey], measured = measuringStopEdges(p)?.[period];
  return edgeHasTimes(here) && edgeHasTimes(measured) && here.every === measured.every && !(changesPace(here) && changesPace(measured)) ? here : undefined;
}

/**
 * CIV-5405 (Ryan, 2026-12-13, picked 1: "Read the end time at a stop those trips do pass"): a row whose measuring stop has no
 * trips in the period reads its from / until where most of its trips pass (rowSubstituteEdge): YRT 85 toward Leslie St via
 * Rutherford GO, weekday evening, "until 7:48 PM" read at stop 3068 (was "every 30 min" with no until). Words only, used last.
 */
export function substituteEdgeText(p: Pick<ShapeProperties, 'rowSubstituteEdge'>, period: TimePeriod, hasFigure: boolean): string | undefined {
  // Only beside a figure: a row reading "Irregular" or "2 trips from 8–9 AM" has no cadence for "every 23 min until 7:58 PM" to
  // continue (the 5405 dry run's AVTA 785 and CATA 08), and Ryan's pick was the until / from of a row that has one.
  if (!hasFigure) return undefined;
  const edge = period === 'all' ? undefined : p.rowSubstituteEdge?.[period as PeriodKey];
  return edge && edgeHasTimes(edge) ? periodEdgeText(edge) : undefined;
}

/** CIV-4437 (#2272): the row's own departures at a stop in a period, [first, last, count], where they differ from its measuring stop's. */
export function stopPeriodEdge(p: ShapeProperties, stopId: string, period: TimePeriod): [number, number, number] | undefined {
  return period === 'all' ? undefined : p.stopPeriodEdges?.[stopId]?.[period];
}

/**
 * CIV-4437 (#2272): a row's words that are its measuring stop's own late start or early end (rowOwnEdgeText, or the route
 * card's part-period words where they say the same), read at another stop with that stop's own first or last departure:
 * Metro Transit Gold line toward Woodbury at Tamarack Rd, Late, reads "every 30 min until 12:40 AM", its last bus there, not
 * 12:26 AM, its last at the measuring stop. Only words equal to the measuring stop's plain edge move; a slow start or end
 * (before / then) reads the stop's own such edge, where the pipeline wrote one (CIV-5413). Undefined: no change at this stop.
 */
export function rowOwnEdgeTextAtStop(p: ShapeProperties, period: TimePeriod, stopId: string, shown: string, loneMinutes?: ReadonlySet<number>): string | undefined {
  const edge = rowOwnEdgeAtStop(p, period, stopId, shown, loneMinutes);
  return edge ? periodEdgeText(edge) : undefined;
}

/**
 * rowOwnEdgeTextAtStop's edge: the words' edge with this stop's own time, and (CIV-6221) its `est` read at this stop: a time moved
 * to this stop's first or last bus is estimated where the stop-edges entry says so (StopEdgesByPeriod.est), any other time the
 * edge names keeps the measuring stop's own flag.
 */
export function rowOwnEdgeAtStop(p: ShapeProperties, period: TimePeriod, stopId: string, shown: string, loneMinutes?: ReadonlySet<number>): PeriodEdge | undefined {
  // CIV-4659: p is the row with its edges widened to the lone trips (withLoneEdges); the stop's own first / last bus counts them too.
  const loneRange = loneEdgeRange(period, loneMinutes);
  const stopEdge = stopPeriodEdge(p, stopId, period);
  const atStop: [number, number, number] | undefined = stopEdge && loneRange
    ? [Math.min(stopEdge[0], loneRange.first), Math.max(stopEdge[1], loneRange.last), stopEdge[2]]
    : stopEdge;
  const own = period !== 'all' ? measuringStopEdges(p)?.[period] : undefined;
  // CIV-7590: the build says this stop's words are exactly the measuring stop's.
  const entry = p.stopPeriodEdges?.[stopId];
  if (own && edgeHasTimes(own) && entry?.same?.includes(period as PeriodKey)) {
    if (shown !== periodEdgeText(own)) return undefined;
    const { est: _est, ...edge } = own;
    const estHere = entry.est?.[period as PeriodKey];
    return estHere?.length ? { ...edge, est: estHere } : edge;
  }
  // CIV-5413 (#1647): a slowdown or slow start ("every 31 min until 8:54 PM, then every 60 min") reads this stop's own such
  // edge, from its own trips (stopPeriodEdges' ownEdge), where the pipeline wrote one: OC Transpo 19 at Hurdman, weekday Evening.
  if (own && (own.then != null || own.before != null)) {
    const here = p.stopPeriodEdges?.[stopId]?.ownEdge?.[period as PeriodKey];
    return here && (here.then != null || here.before != null) && shown === periodEdgeText(own) ? here : undefined;
  }
  if (!atStop || atStop[2] === 0 || !own || (own.from == null) === (own.until == null)) return undefined;
  if (shown !== periodEdgeText(own)) return undefined;
  const moved = own.from != null ? atStop[0] : atStop[1];
  const est = [...(own.est ?? []).filter(t => t !== own.from && t !== own.until), ...(p.stopPeriodEdges?.[stopId]?.est?.[period as PeriodKey]?.includes(moved) ? [moved] : [])];
  const { est: _measuringEst, ...rest } = own;
  return { ...rest, ...(own.from != null ? { from: moved } : { until: moved }), ...(est.length > 0 ? { est } : {}) };
}

/**
 * CIV-6931: the row's own from / until at a stop where the direction's words don't hold: its measuring stop's edge there, else this stop's own
 * first or last bus (rowOwnEdgeAtStop). Undefined where the row has no such edge, the data has no time of its own for this stop, or
 * that bus is within one wait of the period's edge.
 */
export function rowOwnWordsAtStop(p: ShapeProperties, period: TimePeriod, stopId: string, atMeasuringStop: boolean, loneMinutes?: ReadonlySet<number>): PeriodEdge | undefined {
  const pace = period === 'all' ? undefined : measuringStopEdges(p)?.[period];
  if (!edgeHasTimes(pace)) return undefined;
  // A change of pace ("every 27 min, then every 10 from 7:55 AM") isn't the first or last bus, so a lone trip never moves it here (TTC 45 at
  // 4302, Sunday AM peak, read "from 7:28 AM").
  const row = pace.before != null || pace.then != null ? p : withLoneEdges(p, period, loneMinutes);
  const own = measuringStopEdges(row)?.[period as PeriodKey];
  if (!edgeHasTimes(own)) return undefined;
  const here = rowOwnEdgeAtStop(row, period, stopId, periodEdgeText(own), loneMinutes) ?? (atMeasuringStop ? own : undefined);
  // A first or last bus here within one wait of the period's edge is neither a late start nor an early end at this stop (TTC 96 at 11576,
  // Saturday evening: 10:56 PM, every 18, with the next at 11:16).
  return nearPeriodEdge(here, period as PeriodKey) ? undefined : here;
}

/** Whether a plain first or last bus is within one wait of the period's edge, so it is neither a late start nor an early end. */
export function nearPeriodEdge(edge: PeriodEdge | undefined, period: PeriodKey): boolean {
  if (edge == null || edge.before != null || edge.then != null) return false;
  const { start, end } = PERIOD_MINUTES[period];
  return (edge.from != null && edge.from - start <= edge.every) || (edge.until != null && end - edge.until <= edge.every);
}

/**
 * CIV-6221: which clock times in a stop row's period words are ones Atlas worked out, as minutes after midnight (the card marks
 * exactly those "about"). The words are matched to the edge that wrote them (the row's measuring-stop, last-stop and stretch
 * edges, this stop's own edge, the substitute edge), whose `est` names them; words no edge wrote, and edges with none, name none.
 * Pass `atStop` (rowOwnEdgeAtStop) when the words are the stop's own first or last bus.
 */
export function estimatedMinutesOfWords(p: ShapeProperties, period: TimePeriod, stopId: string, text: string, atStop?: PeriodEdge): readonly number[] | undefined {
  const est = edgeOfWords(p, period, stopId, text, atStop)?.est;
  return est?.length ? est : undefined;
}

/** The edge that wrote a stop row's period words (estimatedMinutesOfWords); undefined for words no edge wrote. */
export function edgeOfWords(p: ShapeProperties, period: TimePeriod, stopId: string, text: string, atStop?: PeriodEdge): PeriodEdge | undefined {
  if (period === 'all') return undefined;
  const own = rowOwnTreatment(p, period);
  const candidates: Array<PeriodEdge | undefined> = [
    atStop, measuringStopEdges(p)?.[period], p.rowPeriodEdge?.[period], routeCardPeriodShapeEdge(p, period), own?.t === 'tail' ? own : undefined,
    p.stopPeriodEdges?.[stopId]?.ownEdge?.[period as PeriodKey], p.rowSubstituteEdge?.[period as PeriodKey],
  ];
  return candidates.find(c => c != null && edgeHasTimes(c) && periodEdgeText(c) === text);
}

/** CIV-4659: the first and last lone departure inside the period (a time after midnight counts on the previous day's late period). */
export function loneEdgeRange(period: TimePeriod, loneMinutes: ReadonlySet<number> | undefined): { first: number; last: number } | undefined {
  if (period === 'all' || !loneMinutes?.size) return undefined;
  const { start, end } = PERIOD_MINUTES[period as PeriodKey];
  const inPeriod = [...loneMinutes].map(m => (m >= start && m < end ? m : m + MINUTES_PER_DAY >= start && m + MINUTES_PER_DAY < end ? m + MINUTES_PER_DAY : null)).filter((m): m is number => m != null);
  return inPeriod.length === 0 ? undefined : { first: Math.min(...inPeriod), last: Math.max(...inPeriod) };
}

/**
 * CIV-4659 (Ryan: "A trip that runs alone on its pattern counts in the figures at the stops it serves"): the row with its own
 * from / until edges for the period (rowPeriodEdge, rowMeasuringStopEdge) widened to the lone trips at the stop: an earlier lone
 * departure becomes the from time, a later one the until time. Edges the row has no from / until on are left as they are.
 */
export function withLoneEdges(p: ShapeProperties, period: TimePeriod, loneMinutes: ReadonlySet<number> | undefined): ShapeProperties {
  const range = loneEdgeRange(period, loneMinutes);
  if (!range) return p;
  const { first, last } = range;
  type Edges = NonNullable<ShapeProperties['rowPeriodEdge']>;
  const widen = (edges: Edges | undefined): Edges | undefined => {
    const edge = edges?.[period as PeriodKey];
    if (!edges || !edgeHasTimes(edge)) return edges;
    return { ...edges, [period]: { ...edge, ...(edge.from != null && first < edge.from ? { from: first } : {}), ...(edge.until != null && last > edge.until ? { until: last } : {}) } };
  };
  const own = widen(p.rowPeriodEdge);
  const measuring = widen(measuringStopEdges(p));
  if (own === p.rowPeriodEdge && measuring === measuringStopEdges(p)) return p;
  return { ...p, ...(own ? { rowPeriodEdge: own } : {}), ...(measuring ? { rowMeasuringStopEdge: measuring } : {}) } as ShapeProperties;
}

export const measuringStopEdges = (p: ShapeProperties) => (p as { rowMeasuringStopEdge?: ShapeProperties['rowPeriodEdge'] }).rowMeasuringStopEdge;

/**
 * CIV-3745 (manager pick 1, 2026-12-01: a route never vanishes from a stop it serves): a row the stop card used to list only
 * because its last stop had from / until words, and whose measuring stop has none, keeps its line with its plain number.
 */
export function keepsLineWithoutWords(p: ShapeProperties, period: TimePeriod): boolean {
  return period !== 'all' && measuringStopEdges(p) != null && rowOwnEdgeText(p, period) == null && lastStopEdgeText(p, period) != null;
}

/** The row's own from / until words at its last stop (rowPeriodEdge), as the route card words them. */
export function lastStopEdgeText(p: ShapeProperties, period: TimePeriod): string | undefined {
  if (period === 'all') return undefined;
  const edge = p.rowPeriodEdge?.[period];
  if (!edgeHasTimes(edge)) return undefined;
  const card = rowTrips(p, period, { stretch: false, branchReadings: true });
  if (rowRuleWords(card) != null) return card.partPeriod === periodEdgeText(edge) ? card.partPeriod : undefined;
  const own = rowOwnTreatment(p, period);
  return own?.t === 'tail' ? periodEdgeText(own) : undefined;
}

/** CIV-7588: whether a line's words are a change of pace the stop's own buses don't run (StopEdgesByPeriod.offPace), its named long wait aside. */
export function isOffPace(offPace: readonly StopOffPace[] | undefined, words: string | undefined): boolean {
  return offPaceOf(offPace, words) != null;
}

const offPaceOf = (offPace: readonly StopOffPace[] | undefined, words: string | undefined) => (words == null ? undefined : offPace?.find(o => words.startsWith(periodEdgeText(o))));

/**
 * CIV-7605: what a row says in place of a slow start whose buses here come late (StopOffPace.late), as it never falls back to its number alone:
 * its own start ("every 21 min from 5:43 PM"), or `trips` where no number holds. Undefined where the words left out are none of those.
 */
export function lateStartInstead(offPace: readonly StopOffPace[] | undefined, leftOut: readonly (string | undefined)[]): Extract<PieceTreatment, { t: 'tail' }> | 'trips' | undefined {
  const off = leftOut.map(w => offPaceOf(offPace, w)).find(o => o?.late);
  return off && (off.instead?.t === 'tail' ? off.instead : 'trips');
}

/**
 * CIV-5405: the stand-in until / from goes only beside a row the card gives a figure (rowTrips' value), never after "Irregular" or a
 * trip count. The row's raw headway is no guide: AVTA 785 weekday evening and CATA 08 Sunday AM peak carry one but read "Irregular"
 * and "2 trips from 8–9 AM" (dry run 49164540608). Read only where a stand-in exists, so other rows pay nothing.
 * Nor at a stop that counts the row's own buses (ownTrips a number, or null for 1 or 2: stopOwnTripsFigure). The pipeline read a
 * late start or early end from those buses (stopOwnEdgeText); where it found none, another stop's clock time is wrong here. GO 41 at
 * stop 00312, weekday late, said "until 12:59 AM" where its last bus is at 1:00 AM (CIV-6061); at stop 00144 it says "2 trips".
 */
export function substituteBesideFigure(p: ShapeProperties, period: TimePeriod, ownTrips: number | null | undefined): boolean {
  if (period === 'all' || p.rowSubstituteEdge?.[period as PeriodKey] == null) return false;
  if (ownTrips !== undefined) return false;
  return rowTrips(p, period).value != null;
}
