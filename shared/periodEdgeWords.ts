/**
 * CIV-4109: the period-edge and part-period words a card row can carry ("every 30 min until 5:55 PM", "every 5 min, with a
 * 169 min gap"), and which rows carry them. A leaf of the card-headway rules: it reads only the row's own fields and the
 * stretch readers (measuringStop), never the rules or the list/stretch helpers, so those can import it without a cycle.
 * Moved verbatim from effectiveHeadway.ts and stretchCard.ts; both still re-export every name.
 */
import type { ShapeProperties, TimePeriod } from './cardTypes';
import { MINUTES_PER_DAY, PERIOD_MINUTES, type PeriodKey } from './config';
import { headwayPeriodShape } from './headwayText';
import { clockTime, timeRange } from './timeText';
import { joinList } from './overflowText';
import { ON_PART_OF_ROUTE, stopRunsOnlyText } from './noticeCopy';
import { type PeriodEdge as SharedPeriodEdge, edgeHasTimes } from './periodEdge';
import { directionStretch, tailStretches } from './measuringStop';

/**
 * #1115 (Ryan, 2026-10-26): a tail whose branch does not run through the period (the main stretch's rule, read over every
 * trip at the tail's reference stop) has no row on the card for that period (TTC 84 to Pioneer Village at midday read
 * "every 21"; TTC 927 to Humber College via Attwell read the trunk's "every 10"). False on data without the field.
 */
export function tailNotThroughPeriod(f: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all' || f.stretchRole !== 'tail') return false;
  return tailStretches(f)[f.stretchIndex ?? 0]?.notThrough?.includes(period as PeriodKey) ?? false;
}

/**
 * #934 and D6: the main stretch's row names a late start or early end ("every 9 min from 7:17 AM")
 * or one gap inside steady service ("every 5 min, with a 169 min gap") instead of a long wait or
 * "limited". Wording: headwayPeriodShape. An edge goes on the rows that cover its stretch (#1276).
 */
/** The number routeCardPeriodShapeText's words name ("every 31 min, with one 56 min gap" -> 31), from the same branch (CIV-1199). */
export function routeCardPeriodShapeEvery(p: ShapeProperties, period: TimePeriod): number | undefined {
  if (period === 'all') return undefined;
  const own = tailOwnEdge(p, period);
  if (own) return own.every ?? undefined;
  const edge = p.stretchPeriodEdge?.[period];
  if (edgeHasTimes(edge)) {
    if (edge.stretch !== undefined && !rowReadsPeriodEdge(p, period)) return undefined;
    return edge.every ?? undefined;
  }
  return p.stretchPeriodGap?.[period]?.every ?? undefined;
}

/** #1771: the later number routeCardPeriodShapeText's words name ("every 4 min until 9:17 AM, then every 6 min" -> 6), or undefined. */
export function routeCardPeriodShapeThen(p: ShapeProperties, period: TimePeriod): number | undefined {
  if (period === 'all') return undefined;
  const own = tailOwnEdge(p, period);
  if (own) return own.then ?? undefined;
  const edge = p.stretchPeriodEdge?.[period];
  if (edgeHasTimes(edge)) return edge.stretch !== undefined && !rowReadsPeriodEdge(p, period) ? undefined : edge.then ?? undefined;
  return undefined;
}

/** CIV-2171: the gap routeCardPeriodShapeText's words name (D6's one-gap form), or undefined when they name none. */
export function routeCardPeriodShapeGap(p: ShapeProperties, period: TimePeriod): number | undefined {
  if (period === 'all' || tailOwnEdge(p, period)) return undefined;
  const edge = p.stretchPeriodEdge?.[period];
  if (edgeHasTimes(edge)) return undefined;
  return p.stretchPeriodGap?.[period]?.gap;
}

export function routeCardPeriodShapeText(p: ShapeProperties, period: TimePeriod): string | undefined {
  if (period === 'all') return undefined;
  const own = tailOwnEdge(p, period);
  if (own) return periodEdgeText(own);
  const edge = p.stretchPeriodEdge?.[period];
  if (edgeHasTimes(edge)) {
    if (edge.stretch !== undefined && !rowReadsPeriodEdge(p, period)) return undefined;
    return periodEdgeText(edge);
  }
  const gap = p.stretchPeriodGap?.[period];
  return gap ? headwayPeriodShape({ every: gap.every, gap: gap.gap }) : undefined;
}

/**
 * CIV-4318: the edge routeCardPeriodShapeText words, where its words are a late start or early end (not D6's one-gap form);
 * undefined where it words none or a gap. Same branches as routeCardPeriodShapeText, so the two never disagree.
 */
export function routeCardPeriodShapeEdge(p: ShapeProperties, period: TimePeriod): PeriodEdge | undefined {
  if (period === 'all') return undefined;
  const own = tailOwnEdge(p, period);
  if (own) return own;
  const edge = p.stretchPeriodEdge?.[period];
  if (!edgeHasTimes(edge)) return undefined;
  return edge.stretch !== undefined && !rowReadsPeriodEdge(p, period) ? undefined : edge;
}

/**
 * CIV-4318 (Ryan, 2026-12-06): an edge row's "longest wait in the period": the wait from the period's start to the first bus
 * (`from`; a slow start's own longest wait, `before`, where the words name one) or from the last bus to the period's end
 * (`until`; the slower spacing after it, `then` / `thenGap`, where the words name one), and never less than the spacing itself.
 * TTC 927D weekday midday, "every 10 min from 2:29 PM": no bus from the period's start until 2:29 PM.
 */
export function periodEdgeLongestWait(edge: PeriodEdge, period: PeriodKey): number {
  const { start, end } = PERIOD_MINUTES[period];
  const inPeriod = (t: number) => (t < start ? t + MINUTES_PER_DAY : t);
  const before = edge.from == null ? 0 : edge.before ?? inPeriod(edge.from) - start;
  const after = edge.until == null ? 0 : edge.then != null ? Math.max(edge.then, edge.thenGap ?? 0) : end - inPeriod(edge.until);
  return Math.max(edge.every, before, after);
}

/**
 * #1276: the rows that carry a period edge's words: those whose stops cover the stretch the edge was read on (TTC 110 weekday
 * PM: only the branch via 30th Street, which runs to 5:55 PM). No row covers it where the branch has no row of its own (AC
 * Transit 22 Sunday midday): no row says another branch's end time. Data without the stretch keeps the main stretch's row.
 */
export function rowReadsPeriodEdge(p: ShapeProperties, period: TimePeriod): boolean {
  if (period === 'all') return false;
  if (tailOwnEdge(p, period)) return true;
  const edge = p.stretchPeriodEdge?.[period];
  if (!edge) return false;
  if (edge.stretch === undefined) return p.stretchRole === 'main';
  if (!(p.stretchCovers?.includes(edge.stretch) ?? false)) return false;
  // CIV-1251 (Ryan, row 8): with each stretch's own edge in the data, the shared main stretch's edge goes on the Shared
  // stretch row, and a branch row reads only its own (TTC 110 Sunday AM: Shared stretch every 15 min from 8:07 AM, Kipling
  // every 30 min from 7:29 AM). Data without stretch edges keeps #1276.
  if (edge.stretch === 'main' && p.stretchRole === 'tail' && hasStretchEdges(p)) return false;
  // #1277: a branch that does not run through the period (#1115) carries the words only when they are its own trips: the
  // edge was read on its own stretch and it has departures of its own there (TTC 131 Sunday late: the Old Finch branch,
  // which stops by 3 PM, never reads the shared stretch's "until 12:37 AM"), on the route card and the stop card alike.
  if (!tailNotThroughPeriod(p, period)) return true;
  if (edge.stretch !== (p.stretchIndex ?? 0)) return false;
  const { start, end } = PERIOD_MINUTES[period as PeriodKey];
  return Object.entries(p.departuresByHour ?? {}).some(([hour, n]) => {
    const h = Number(hour) * 60;
    return n > 0 && ((h >= start && h < end) || (h + MINUTES_PER_DAY >= start && h + MINUTES_PER_DAY < end));
  });
}

/** `partOfRoute`: the time was read on a short tail, not the whole route (#1510); the words say so. */
export type PeriodEdge = SharedPeriodEdge & { partOfRoute?: boolean };

/**
 * CIV-5882 (Ryan, 2026-12-15, picked 1: "1 and next", "it's not every 38 minutes"): a slow start whose slow part is exactly one wait
 * (one bus, then the steady service from `from`: Spokane 25 weekday AM peak, 6:00, 6:38, then every 15) reads the steady spacing
 * from when it starts, after the one earlier bus: "At 6 AM, then every 15 min from 6:38 AM". The bus before `from` leaves `before` minutes earlier; where that bus is
 * less than one more such wait after the part of the day starts, no second slow wait fits before it. A longer slow part
 * (several buses about every 11 before 7:12 AM, TransLink 99) keeps CIV-3135's "every 11 min, then every 6 from 7:12 AM".
 */
export function oneSlowWait(edge: { from?: number; before?: number; early?: readonly number[] }): boolean {
  // CIV-6272: waits that differ (255 min, then 30) pass the time test below with two buses before `from`; the pipeline lists them.
  if (edge.from == null || edge.before == null || edge.early) return false;
  const period = (Object.keys(PERIOD_MINUTES) as PeriodKey[]).find(k => edge.from! > PERIOD_MINUTES[k].start && edge.from! < PERIOD_MINUTES[k].end);
  return period != null && edge.from - edge.before - PERIOD_MINUTES[period].start < edge.before;
}

/**
 * The earlier buses an edge's words name, in minutes after midnight: the one before a single slow wait (CIV-5882), or all of those
 * the pipeline lists (`early`, CIV-6272: "At 9:05 AM and 1:20 PM, then every 15 min from 1:50 PM"). Null where the words name none.
 * All, not two: "every 257 min, then every 17 from 2:10 PM" would be buses at 9:13, 9:33 and 9:53 AM (Staten Island S59).
 * Past MAX_EARLY_BUSES_NAMED the words count them instead (earlyBusesText).
 */
export function earlyBusesNamed(edge: PeriodEdge): readonly number[] | null {
  if (oneSlowWait(edge)) return [edge.from! - edge.before!];
  return edge.from != null && edge.early?.length ? edge.early : null;
}

/** CIV-6272 (Ryan, 2026-12-16: "I think 3 should be the max we list like that though"): the most early buses named one by one. */
const MAX_EARLY_BUSES_NAMED = 3;

/** "At 9:05 AM and 1:20 PM", or past three the kept row's words with the first and last bus's own times: "5 trips from 9:04 AM–12:24 PM" (Beeline 20). */
const earlyBusesText = (early: readonly number[]): string => (early.length > MAX_EARLY_BUSES_NAMED
  ? stopRunsOnlyText(timeRange(early[0], early[early.length - 1]), early.length)
  : `At ${joinList(early.map(t => clockTime(t)))}`);

/** "every 30 min until 5:55 PM" / "every 9 min from 7:17 AM" for one edge. */
export function periodEdgeText(edge: PeriodEdge): string {
  const early = earlyBusesNamed(edge);
  const shape = headwayPeriodShape({
    from: edge.from != null ? clockTime(edge.from) : undefined,
    until: edge.until != null ? clockTime(edge.until) : undefined,
    every: edge.every,
    then: edge.then,
    thenGap: edge.thenGap,
    before: early ? undefined : edge.before,
  });
  // CIV-5882 (Ryan: "But then it doesn't say there is a first trip before 6:38"): the one earlier bus is named, at the time it
  // leaves (`before` minutes before `from`): "At 6 AM, then every 15 min from 6:38 AM".
  // Never "Starts at": the bus is the first one in this part of the day, not always the day's (Spokane 25 runs from 5:20 AM).
  const text = early ? `${earlyBusesText(early)}, then ${shape}` : shape;
  return edge.partOfRoute ? `${text} ${ON_PART_OF_ROUTE}` : text;
}

/** CIV-1251: the data carries each stretch's own edge (stretchMeta main.edge, tails[i].edge). */
function hasStretchEdges(p: ShapeProperties): boolean {
  return directionStretch(p)?.edge != null || tailStretches(p).some(t => t.edge != null);
}

/** CIV-1251: a branch row's own late start or early end, read from its own trips (stretchMeta.tails[i].edge). */
export function tailOwnEdge(p: ShapeProperties, period: TimePeriod): PeriodEdge | undefined {
  if (period === 'all' || p.stretchRole !== 'tail') return undefined;
  const edge = tailStretches(p)[p.stretchIndex ?? 0]?.edge?.[period as PeriodKey];
  return edgeHasTimes(edge) ? edge : undefined;
}

/** CIV-1251: the shared main stretch's own edge, for the Shared stretch row above branch rows. */
export function mainStretchEdge(p: ShapeProperties, period: TimePeriod): PeriodEdge | undefined {
  if (period === 'all') return undefined;
  const edge = directionStretch(p)?.edge?.[period as PeriodKey];
  return edgeHasTimes(edge) ? edge : undefined;
}

/**
 * #934: the part-period wording for a direction with no value in the period ("every 12 min until
 * 9:37 AM"): the route card's main-stretch row shows it, and the stop card the same, so both agree.
 */
export function partPeriodText(p: ShapeProperties, period: TimePeriod): string | undefined {
  if (period === 'all' || !rowReadsPeriodEdge(p, period)) return undefined;
  if (typeof p.directionFilterHeadwayByPeriod?.[period] === 'number') return undefined;
  return routeCardPeriodShapeText(p, period);
}
