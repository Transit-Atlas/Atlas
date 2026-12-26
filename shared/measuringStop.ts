import type { ShapeProperties } from './cardTypes';
/**
 * CIV-3513 (Ryan, 2026-11-30, picked 1: "Build CIV-3513 that way: one shared source for the measuring stop, plus a guard
 * test"): the one place that picks the stop a route's figures are measured at. The pipeline chooses each stretch's
 * reference stop (tripSets: the agency's refStopOverrides, else the stretch's middle stop) and publishes it in stretchMeta;
 * everything that reads a route (map, route card rows and hour chart, notices, Atlas Studio and the MCP) gets the stretch,
 * and so the stop, from here and nowhere else. A guard test (measuringStopGuard) fails if any of them reads stretchMeta's
 * slots itself.
 *
 * - directionStretch: the direction's main stretch, the stop the map grades a direction at and the hour chart counts at
 *   (CIV-3615). Atlas Studio's hour-by-hour figures read here too (CIV-3513).
 * - rowStretch: the stretch a card row stands for (its main or tail slot), whose stop its own values are measured at.
 *
 * Imports only types, so the pipeline, the app, the MCP and tests can all read it.
 */
import type { HeadwayByHour, RouteProperties } from './routeProperties';
import type { PeriodKey } from './config';
import type { PeriodEdge } from './periodEdge';

type Meta = NonNullable<RouteProperties['stretchMeta']>;
export type MainStretch = NonNullable<Meta['main']>;
export type TailStretch = Meta['tails'][number];

type HasMain<M> = { stretchMeta?: { main?: M | null } | null };
type HasTails<T> = { stretchMeta?: { tails?: T[] } | null };
type HasRole = { stretchRole?: RouteProperties['stretchRole']; stretchIndex?: RouteProperties['stretchIndex'] };

/**
 * CIV-5194 (#1605): the stop a direction row's period times are read at: its main stretch's measuring stop, else the stop its
 * own late start or early end is read at (rowPeriodEdgeStop; Kingston 2, whose rows have no stretches). Null where neither.
 * CIV-6986: the direction's stop, not the row's: a branch row is read at another one (rowOwnStop).
 */
export function directionReadStop(p: (HasMain<{ refStop?: string }> & { rowPeriodEdgeStop?: string }) | null | undefined): string | null {
  return directionStretch(p)?.refStop ?? p?.rowPeriodEdgeStop ?? null;
}

/** The direction's main stretch (every feature of a direction carries the same one), or null on data without it. */
export function directionStretch<M = MainStretch>(p: HasMain<M> | null | undefined): M | null {
  return p?.stretchMeta?.main ?? null;
}

/**
 * CIV-4408: the direction's coverage read at its main stretch: the stretch's longest gap in the period, where it runs
 * steadily through it (a figure, not Irregular, and no late start or early end, whose hole its gaps alone would miss);
 * else null.
 */
export function mainStretchCoverage(p: HasMain<MainStretch> | null | undefined, period: PeriodKey): number | null {
  const main = directionStretch(p);
  if (main?.period?.[period] == null || main.noRegular?.includes(period) || main.edge?.[period]) return null;
  return main.maxGap?.[period] ?? null;
}

/** The direction's tails, in order (empty on data without them). */
export function tailStretches<T = TailStretch>(p: HasTails<T> | null | undefined): T[] {
  return p?.stretchMeta?.tails ?? [];
}

/** Every stretch of the direction, main first then tails in order. */
export function allStretches<S>(p: (HasMain<S> & HasTails<S>) | null | undefined): S[] {
  const main = directionStretch(p);
  return [...(main ? [main] : []), ...tailStretches(p)];
}

/** Replaces each of a row's stretches with what `change` makes of it, keeping the row's own object where none changes (CIV-6903). */
export function mapStretches(p: { stretchMeta?: Meta | null }, change: <S extends MainStretch | TailStretch>(stretch: S) => S): void {
  const meta = p.stretchMeta;
  if (!meta) return;
  const main = meta.main && change(meta.main), tails = (meta.tails ?? []).map(t => change(t));
  if (main !== meta.main || tails.some((t, i) => t !== meta.tails[i])) p.stretchMeta = { ...meta, main, tails };
}

/** The stretch a main or tail row stands for; null for a variant or data without it. */
export function rowStretch<M = MainStretch, T = TailStretch>(p: (HasMain<M> & HasTails<T> & HasRole) | null | undefined): M | T | null {
  if (p?.stretchRole === 'main') return directionStretch(p);
  if (p?.stretchRole === 'tail') return tailStretches(p)[p.stretchIndex ?? 0] ?? null;
  return null;
}

/**
 * CIV-6986: the stop a card row is read at: its own stretch's measuring stop, so a branch row's is its branch's, where directionReadStop
 * gives the direction's. Null where the data doesn't give it (a variant, or data without stretches); never another stop in its place.
 */
export function rowOwnStop(p: (HasMain<{ refStop?: string | null }> & HasTails<{ refStop?: string | null }> & HasRole) | null | undefined): string | null {
  return rowStretch<{ refStop?: string | null }, { refStop?: string | null }>(p)?.refStop ?? null;
}

/**
 * The direction's frequency by hour at its main stretch's stop: the main row carries it in its rows, every other row a copy
 * (CIV-3513). Null on data without it.
 */
export function directionHourly(p: HasMain<Pick<MainStretch, 'rows' | 'hourly'>> | null | undefined): HeadwayByHour | null {
  const main = directionStretch(p);
  return main?.rows?.hourly ?? main?.hourly ?? null;
}

/**
 * CIV-5417 (Atlas-Internal#1689): a row's own late start, early end or slowdown as the route card words it. A main or tail row reads
 * it at its stretch's measuring stop (rowMeasuringStopEdge, CIV-3745), as its number and the settled rule do (CIV-3676: the card's
 * "until" and "from" times read the measuring stop, not the row's last stop): TransLink 99 eastbound, weekday Midday, read "every
 * 4 min until 9:18 AM, then every 16 min" from its drop-off-only last stop while every 4 pass Heather St, steady. Where the
 * measuring stop has no reading for the period (too few trips there: Brampton 20's evening), or for any other row or older data,
 * the row's own last-stop edge (rowPeriodEdge) stands, as before.
 */
export function rowCardPeriodEdge(
  p: HasMain<MainStretch> & HasTails<TailStretch> & HasRole & { rowPeriodEdge?: Partial<Record<PeriodKey, PeriodEdge>>; rowMeasuringStopEdge?: Partial<Record<PeriodKey, PeriodEdge>>; rowSubstituteEdge?: Partial<Record<PeriodKey, PeriodEdge & { stop: string }>> },
  period: PeriodKey,
  /** CIV-5417: the stand-in (CIV-5405) is words only: the card's words read it; the steadiness rule behind the map filter does not. */
  opts: { substitute?: boolean } = {},
): PeriodEdge | undefined {
  const measuring = p.rowMeasuringStopEdge;
  if (measuring?.[period]) return measuring[period];
  // The measuring stop read the period as steady (its stretch's cadence there) and found no edge: the card has none either.
  const read = measuring != null && (rowStretch(p) as { rows?: { cadence?: Partial<Record<PeriodKey, number | null>> } } | null)?.rows?.cadence?.[period] != null;
  if (read) return undefined;
  // CIV-5405 (Ryan's 1): no trips at the measuring stop in the period, so its time is read where most of the row's trips pass
  // (rowSubstituteEdge), as the stop card reads it; the last stop's edge only where there is none.
  return (opts.substitute ? p.rowSubstituteEdge?.[period] : undefined) ?? p.rowPeriodEdge?.[period];
}

/**
 * CIV-3615's stack bar, read through the accessor (CIV-3616 guard): a direction's trips in one hour at its main stretch,
 * from the first branch whose stretch carries an hourly count (stretchMeta.main.departuresByHour); 0 when none does.
 */
/** CIV-5368: the direction's main stretch data (the first branch that has it), as mainStretchTripsInHour reads it. */
export function mainStretchData(branches: readonly ShapeProperties[]) {
  return directionStretch(branches.find(branch => directionStretch(branch)?.departuresByHour));
}

export function mainStretchTripsInHour(branches: readonly ShapeProperties[], hour: number): number {
  return mainStretchData(branches)?.departuresByHour?.[hour] ?? 0;
}

/**
 * CIV-3777 (#2175): the row with its main stretch swapped for `main` (a named direction's main stretch), so the hour chart can
 * read a named row at the main stretch's stop as the card read it before the split. Unchanged without `main` or stretch data.
 */
export function withMainStretch(d: ShapeProperties, main: MainStretch | undefined): ShapeProperties {
  return main && d.stretchMeta ? { ...d, stretchMeta: { ...d.stretchMeta, main } } : d;
}
